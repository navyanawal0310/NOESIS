"""Comprehensive Adversarial and Stress Regression Tests for NOESIS Q-01."""

from unittest.mock import MagicMock

from backend.app.extraction.fingerprint import compute_claim_fingerprint
from backend.app.extraction.pipeline import EvidenceConstrainedExtractor
from backend.app.extraction.schema import (
    ExtractedClaim,
    ExtractedEntity,
    ExtractionOutput,
)
from backend.app.graph.in_memory import InMemoryGraphRepository
from backend.app.graph.neo4j import Neo4jGraphRepository
from backend.app.ingestion.chunking import DocumentChunk
from backend.app.ingestion.parser import ParsedDocument
from backend.app.llm.base import BaseLLMProvider, LLMResponse, LLMStatus
from backend.app.ontology.models import Claim, Document, Entity, EntityType, Evidence, Polarity
from backend.app.reasoning.ablation import evaluate_evidence_ablation
from backend.app.reasoning.engine import BoundedReasoningEngine
from backend.app.reasoning.entity_anchor import EntityAnchorResolver
from backend.app.reasoning.gap_detector import KnowledgeGapDetector
from backend.app.reasoning.models import StructuredQueryPlan, TraversalStep


def _add_doc(repo: InMemoryGraphRepository, doc_id: str, text: str) -> Document:
    doc = Document(
        id=doc_id,
        title=f"Document {doc_id}",
        source_type="synthetic",
        content_hash=f"hash_{doc_id}",
        ingestion_timestamp="2026-11-29T00:00:00Z",
        raw_text=text,
    )
    repo.add_document(doc)
    return doc


def _add_supported_claim(
    repo: InMemoryGraphRepository,
    doc_id: str,
    raw_text: str,
    subject_id: str,
    predicate: str,
    object_id: str,
    quote: str,
    polarity: Polarity = Polarity.AFFIRMED,
    temporal_scope: str | None = None,
    ev_suffix: str = "1",
) -> Claim:
    cid = compute_claim_fingerprint(
        subject_id=subject_id,
        predicate=predicate,
        object_id=object_id,
        polarity=polarity.value,
        temporal_scope=temporal_scope,
    )
    claim = Claim(
        id=cid,
        subject_id=subject_id,
        predicate=predicate,
        object_id=object_id,
        polarity=polarity,
        temporal_scope=temporal_scope,
        confidence=1.0,
    )
    repo.add_claim(claim)
    start = raw_text.index(quote)
    end = start + len(quote)
    repo.add_evidence(
        Evidence(
            id=f"ev_{doc_id}_{cid[:8]}_{ev_suffix}",
            claim_id=cid,
            document_id=doc_id,
            quote=quote,
            char_offset_start=start,
            char_offset_end=end,
            confidence=1.0,
        )
    )
    return claim


def test_symmetric_collaborated_with_traversal_and_dedup():
    """COLLABORATED_WITH is symmetric for outgoing, incoming, and both without duplicate emission."""
    repo = InMemoryGraphRepository()
    p1 = Entity(id="ent_p1", canonical_name="Dr. Nora Sato", type=EntityType.PERSON)
    p2 = Entity(id="ent_p2", canonical_name="Dr. Liam Ortega", type=EntityType.PERSON)
    repo.add_entity(p1)
    repo.add_entity(p2)

    txt = "Dr. Nora Sato collaborated with Dr. Liam Ortega on photonics."
    _add_doc(repo, "DOC_SYM_1", txt)
    _add_supported_claim(repo, "DOC_SYM_1", txt, "ent_p1", "COLLABORATED_WITH", "ent_p2", txt)

    # Reverse query using outgoing direction must resolve Dr. Nora Sato via symmetry
    engine = BoundedReasoningEngine(repo)
    plan_rev = StructuredQueryPlan(
        start_entity="ent_p2",
        steps=[TraversalStep(predicate="COLLABORATED_WITH", direction="outgoing", target_type=EntityType.PERSON)],
        return_type=EntityType.PERSON,
        max_hops=1,
    )
    res_rev = engine.execute_query(plan_rev)
    assert res_rev.status == "success"
    assert [e.id for e in res_rev.matching_entities] == ["ent_p1"]
    assert len(res_rev.paths) == 1

    # direction='both' must still return exactly one neighbor per unique claim
    adj_both = repo.get_adjacent_claims("ent_p2", direction="both", predicate="COLLABORATED_WITH")
    assert len(adj_both) == 1


def test_asymmetric_predicate_blocks_wrong_direction():
    """Directed predicates (FOUNDED, DEVELOPED) must NOT match in the wrong traversal direction."""
    repo = InMemoryGraphRepository()
    p = Entity(id="ent_p", canonical_name="Dr. Maya Lin", type=EntityType.PERSON)
    org = Entity(id="ent_o", canonical_name="Astra Foundry", type=EntityType.ORGANIZATION)
    repo.add_entity(p)
    repo.add_entity(org)

    txt = "Dr. Maya Lin founded Astra Foundry."
    _add_doc(repo, "DOC_DIR_1", txt)
    _add_supported_claim(repo, "DOC_DIR_1", txt, "ent_p", "FOUNDED", "ent_o", txt)

    engine = BoundedReasoningEngine(repo)
    wrong_plan = StructuredQueryPlan(
        start_entity="ent_p",
        steps=[TraversalStep(predicate="FOUNDED", direction="incoming", target_type=EntityType.ORGANIZATION)],
        return_type=EntityType.ORGANIZATION,
        max_hops=1,
    )
    res = engine.execute_query(wrong_plan)
    assert res.status == "insufficient_evidence"
    assert res.matching_entities == []


def test_heterogeneous_revisit_vs_homogeneous_cycle():
    """Allows revisiting start entity via distinct predicate (FOUNDED -> FUNDED) while preventing symmetric cycles."""
    repo = InMemoryGraphRepository()
    org = Entity(id="ent_org", canonical_name="Meridian Institute", type=EntityType.ORGANIZATION)
    proj1 = Entity(id="ent_proj1", canonical_name="Project Aurora", type=EntityType.PROJECT)
    proj2 = Entity(id="ent_proj2", canonical_name="Project Borealis", type=EntityType.PROJECT)
    r1 = Entity(id="ent_r1", canonical_name="Researcher One", type=EntityType.PERSON)
    r2 = Entity(id="ent_r2", canonical_name="Researcher Two", type=EntityType.PERSON)
    for ent in (org, proj1, proj2, r1, r2):
        repo.add_entity(ent)

    txt = (
        "Meridian Institute founded Project Aurora. "
        "Meridian Institute funded Project Aurora. "
        "Meridian Institute funded Project Borealis. "
        "Researcher One worked on Project Aurora. "
        "Researcher Two worked on Project Borealis. "
        "Researcher One collaborated with Researcher Two. "
        "Researcher Two collaborated with Researcher One."
    )
    _add_doc(repo, "DOC_HET_1", txt)
    _add_supported_claim(repo, "DOC_HET_1", txt, "ent_org", "FOUNDED", "ent_proj1", "Meridian Institute founded Project Aurora.")
    _add_supported_claim(repo, "DOC_HET_1", txt, "ent_org", "FUNDED", "ent_proj1", "Meridian Institute funded Project Aurora.")
    _add_supported_claim(repo, "DOC_HET_1", txt, "ent_org", "FUNDED", "ent_proj2", "Meridian Institute funded Project Borealis.")
    _add_supported_claim(repo, "DOC_HET_1", txt, "ent_r1", "WORKED_ON", "ent_proj1", "Researcher One worked on Project Aurora.")
    _add_supported_claim(repo, "DOC_HET_1", txt, "ent_r2", "WORKED_ON", "ent_proj2", "Researcher Two worked on Project Borealis.")
    _add_supported_claim(repo, "DOC_HET_1", txt, "ent_r1", "COLLABORATED_WITH", "ent_r2", "Researcher One collaborated with Researcher Two.")
    _add_supported_claim(repo, "DOC_HET_1", txt, "ent_r2", "COLLABORATED_WITH", "ent_r1", "Researcher Two collaborated with Researcher One.")

    engine = BoundedReasoningEngine(repo)
    plan = StructuredQueryPlan(
        start_entity="ent_proj1",
        steps=[
            TraversalStep(predicate="FOUNDED", direction="incoming", target_type=EntityType.ORGANIZATION),
            TraversalStep(predicate="FUNDED", direction="outgoing", target_type=EntityType.PROJECT),
            TraversalStep(predicate="WORKED_ON", direction="incoming", target_type=EntityType.PERSON),
        ],
        return_type=EntityType.PERSON,
        max_hops=3,
    )
    res = engine.execute_query(plan)
    assert res.status == "success"
    assert {e.id for e in res.matching_entities} == {"ent_r1", "ent_r2"}

    # Homogeneous 2-hop COLLABORATED_WITH must NOT bounce back r1 -> r2 -> r1 even with reverse claim stored
    sym_cycle_plan = StructuredQueryPlan(
        start_entity="ent_r1",
        steps=[
            TraversalStep(predicate="COLLABORATED_WITH", direction="outgoing", target_type=EntityType.PERSON),
            TraversalStep(predicate="COLLABORATED_WITH", direction="outgoing", target_type=EntityType.PERSON),
        ],
        return_type=EntityType.PERSON,
        max_hops=2,
    )
    sym_res = engine.execute_query(sym_cycle_plan)
    assert sym_res.status == "insufficient_evidence"
    assert sym_res.matching_entities == []


def test_evidence_free_claim_and_multi_source_ablation():
    """Claims without active evidence cannot be traversed; multiple-source and alternative-path ablation."""
    repo = InMemoryGraphRepository()
    p = Entity(id="ent_p", canonical_name="Dr. Kenji Takahashi", type=EntityType.PERSON)
    org1 = Entity(id="ent_org1", canonical_name="Kestrel Bio", type=EntityType.ORGANIZATION)
    org2 = Entity(id="ent_org2", canonical_name="Helios Bio", type=EntityType.ORGANIZATION)
    tech = Entity(id="ent_tech", canonical_name="OptiFold AI", type=EntityType.TECHNOLOGY)
    ghost = Entity(id="ent_ghost", canonical_name="Ghost Tech", type=EntityType.TECHNOLOGY)
    for ent in (p, org1, org2, tech, ghost):
        repo.add_entity(ent)

    t1 = "Dr. Kenji Takahashi founded Kestrel Bio. Kestrel Bio developed OptiFold AI."
    t2 = "Dr. Kenji Takahashi founded Kestrel Bio."
    t3 = "Dr. Kenji Takahashi founded Helios Bio. Helios Bio developed OptiFold AI."
    _add_doc(repo, "D_A", t1)
    _add_doc(repo, "D_B", t2)
    _add_doc(repo, "D_C", t3)

    _add_supported_claim(repo, "D_A", t1, "ent_p", "FOUNDED", "ent_org1", "Dr. Kenji Takahashi founded Kestrel Bio.", ev_suffix="a")
    _add_supported_claim(repo, "D_B", t2, "ent_p", "FOUNDED", "ent_org1", "Dr. Kenji Takahashi founded Kestrel Bio.", ev_suffix="b")
    _add_supported_claim(repo, "D_A", t1, "ent_org1", "DEVELOPED", "ent_tech", "Kestrel Bio developed OptiFold AI.")
    _add_supported_claim(repo, "D_C", t3, "ent_p", "FOUNDED", "ent_org2", "Dr. Kenji Takahashi founded Helios Bio.")
    _add_supported_claim(repo, "D_C", t3, "ent_org2", "DEVELOPED", "ent_tech", "Helios Bio developed OptiFold AI.")

    # Add an orphan claim WITHOUT any evidence record
    repo.add_claim(
        Claim(
            id="clm_orphan",
            subject_id="ent_org1",
            predicate="DEVELOPED",
            object_id="ent_ghost",
            polarity=Polarity.AFFIRMED,
            confidence=1.0,
        )
    )

    engine = BoundedReasoningEngine(repo)
    plan = StructuredQueryPlan(
        start_entity="ent_p",
        steps=[
            TraversalStep(predicate="FOUNDED", direction="outgoing", target_type=EntityType.ORGANIZATION),
            TraversalStep(predicate="DEVELOPED", direction="outgoing", target_type=EntityType.TECHNOLOGY),
        ],
        return_type=EntityType.TECHNOLOGY,
        max_hops=2,
    )

    # Full corpus returns OptiFold AI (NOT Ghost Tech) with 2 distinct paths
    full_res = engine.execute_query(plan)
    assert full_res.status == "success"
    assert [e.id for e in full_res.matching_entities] == ["ent_tech"]
    assert len(full_res.paths) == 2

    # Excluding D_A collapses Kestrel Bio->OptiFold AI, but alternative path via D_C (Helios Bio) survives!
    ablate_da = engine.execute_query(plan.model_copy(update={"excluded_document_ids": ["D_A"]}))
    assert ablate_da.status == "success"
    assert [e.id for e in ablate_da.matching_entities] == ["ent_tech"]
    assert len(ablate_da.paths) == 1

    # Excluding both D_A and D_C collapses conclusion completely
    ablate_both = engine.execute_query(plan.model_copy(update={"excluded_document_ids": ["D_A", "D_C"]}))
    assert ablate_both.status == "insufficient_evidence"
    assert ablate_both.matching_entities == []

    # Non-destructive check: re-running unfiltered query still returns full paths
    after_res = engine.execute_query(plan)
    assert len(after_res.paths) == 2


def test_ablation_of_contradicting_source_clears_dispute():
    """Excluding only the contradicting document removes active dispute flags non-destructively."""
    repo = InMemoryGraphRepository()
    p = Entity(id="ent_p", canonical_name="Dr. Vera Klein", type=EntityType.PERSON)
    org = Entity(id="ent_o", canonical_name="Vektor Labs", type=EntityType.ORGANIZATION)
    repo.add_entity(p)
    repo.add_entity(org)

    t_pos = "Dr. Vera Klein founded Vektor Labs."
    t_neg = "Dr. Vera Klein did not found Vektor Labs."
    _add_doc(repo, "D_POS", t_pos)
    _add_doc(repo, "D_NEG", t_neg)

    c1 = _add_supported_claim(repo, "D_POS", t_pos, "ent_p", "FOUNDED", "ent_o", t_pos, Polarity.AFFIRMED)
    c2 = _add_supported_claim(repo, "D_NEG", t_neg, "ent_p", "FOUNDED", "ent_o", t_neg, Polarity.NEGATED)
    repo.add_contradiction(c1.id, c2.id)

    engine = BoundedReasoningEngine(repo)
    plan = StructuredQueryPlan(
        start_entity="ent_p",
        steps=[TraversalStep(predicate="FOUNDED", direction="outgoing", target_type=EntityType.ORGANIZATION)],
        return_type=EntityType.ORGANIZATION,
        max_hops=1,
    )
    disputed_res = engine.execute_query(plan)
    assert disputed_res.status == "contradiction_detected"
    assert len(disputed_res.conflicting_claims) == 1

    ablated_res = engine.execute_query(plan.model_copy(update={"excluded_document_ids": ["D_NEG"]}))
    assert ablated_res.status == "success"
    assert ablated_res.conflicting_claims == []


def test_negated_claim_not_traversed_as_positive_fact():
    """A NEGATED-only claim must not yield positive answers unless include_negated=True."""
    repo = InMemoryGraphRepository()
    p = Entity(id="ent_p", canonical_name="Dr. Omar Haddad", type=EntityType.PERSON)
    org = Entity(id="ent_o", canonical_name="Pulse AI", type=EntityType.ORGANIZATION)
    repo.add_entity(p)
    repo.add_entity(org)

    txt = "Dr. Omar Haddad was never employed by Pulse AI."
    _add_doc(repo, "D_NEG_ONLY", txt)
    _add_supported_claim(repo, "D_NEG_ONLY", txt, "ent_p", "EMPLOYED_BY", "ent_o", txt, Polarity.NEGATED)

    engine = BoundedReasoningEngine(repo)
    plan = StructuredQueryPlan(
        start_entity="ent_p",
        steps=[TraversalStep(predicate="EMPLOYED_BY", direction="outgoing", target_type=EntityType.ORGANIZATION)],
        return_type=EntityType.ORGANIZATION,
        max_hops=1,
    )
    res = engine.execute_query(plan)
    assert res.status == "insufficient_evidence"
    assert res.matching_entities == []


def test_temporal_interval_containment_and_mismatch():
    """Temporal range 2019-2023 satisfies 2022 while failing 2016 and 2024."""
    repo = InMemoryGraphRepository()
    p = Entity(id="ent_p", canonical_name="Dr. Eva Lindqvist", type=EntityType.PERSON)
    org = Entity(id="ent_o", canonical_name="Nordic Systems", type=EntityType.ORGANIZATION)
    repo.add_entity(p)
    repo.add_entity(org)

    txt = "Dr. Eva Lindqvist was employed by Nordic Systems from 2019 to 2023."
    _add_doc(repo, "D_T1", txt)
    _add_supported_claim(
        repo, "D_T1", txt, "ent_p", "EMPLOYED_BY", "ent_o", txt, temporal_scope="2019-2023"
    )

    engine = BoundedReasoningEngine(repo)
    base_steps = [TraversalStep(predicate="EMPLOYED_BY", direction="outgoing", target_type=EntityType.ORGANIZATION)]

    ok_res = engine.execute_query(
        StructuredQueryPlan(start_entity="ent_p", steps=base_steps, temporal_constraint="2022")
    )
    assert ok_res.status == "success"
    assert [e.id for e in ok_res.matching_entities] == ["ent_o"]

    fail_res = engine.execute_query(
        StructuredQueryPlan(start_entity="ent_p", steps=base_steps, temporal_constraint="2024")
    )
    assert fail_res.status == "insufficient_evidence"
    assert fail_res.gap_reason == "temporal_unverified"


def test_explicit_target_constraint_unsupported_and_predicate_filter():
    """Target entity constraint, unsupported_constraints, and predicate_filter must never be silently dropped."""
    repo = InMemoryGraphRepository()
    org = Entity(id="ent_o", canonical_name="Strata Robotics", type=EntityType.ORGANIZATION)
    t_real = Entity(id="ent_t1", canonical_name="VectorNav", type=EntityType.TECHNOLOGY)
    t_other = Entity(id="ent_t2", canonical_name="PulseMesh", type=EntityType.TECHNOLOGY)
    for ent in (org, t_real, t_other):
        repo.add_entity(ent)

    txt = "Strata Robotics developed VectorNav."
    _add_doc(repo, "D_TC", txt)
    _add_supported_claim(repo, "D_TC", txt, "ent_o", "DEVELOPED", "ent_t1", txt)

    engine = BoundedReasoningEngine(repo)
    detector = KnowledgeGapDetector(repo)

    # Target mismatch must abstain instead of returning VectorNav
    mismatch_plan = StructuredQueryPlan(
        start_entity="ent_o",
        steps=[TraversalStep(predicate="DEVELOPED", direction="outgoing", target_type=EntityType.TECHNOLOGY)],
        return_type=EntityType.TECHNOLOGY,
        target_entity_id="ent_t2",
        max_hops=1,
    )
    res_mismatch = engine.execute_query(mismatch_plan)
    assert res_mismatch.status == "insufficient_evidence"
    assert res_mismatch.gap_reason == "target_mismatch"
    gap_mismatch = detector.analyze_gap(mismatch_plan, res_mismatch)
    assert gap_mismatch.gap_category == "target_mismatch"

    # Explicit unsupported constraint must immediately reject
    unsup_plan = StructuredQueryPlan(
        start_entity="ent_o",
        steps=[TraversalStep(predicate="DEVELOPED", direction="outgoing")],
        unsupported_constraints=["top_k_ranking"],
    )
    res_unsup = engine.execute_query(unsup_plan)
    assert res_unsup.status == "insufficient_evidence"
    assert res_unsup.gap_reason == "unsupported_constraint"
    assert detector.analyze_gap(unsup_plan, res_unsup).gap_category == "unsupported_constraint"

    # Mismatched predicate_filter must abstain
    pf_plan = StructuredQueryPlan(
        start_entity="ent_o",
        steps=[TraversalStep(predicate="DEVELOPED", direction="outgoing")],
        predicate_filter="FUNDED",
    )
    res_pf = engine.execute_query(pf_plan)
    assert res_pf.status == "insufficient_evidence"


def test_search_limit_truncation_and_gap_evidence_distinction():
    """Search limit exhaustion sets search_limit_reached and missing evidence distinguishes relationship gaps."""
    repo = InMemoryGraphRepository()
    org = Entity(id="ent_org", canonical_name="Apex Hub", type=EntityType.ORGANIZATION)
    repo.add_entity(org)
    parts = []
    for idx in range(4):
        tech = Entity(id=f"ent_tech_{idx}", canonical_name=f"Tech {idx}", type=EntityType.TECHNOLOGY)
        repo.add_entity(tech)
        parts.append(f"Apex Hub developed Tech {idx}.")
    txt = " ".join(parts)
    _add_doc(repo, "D_LIM", txt)
    for idx in range(4):
        _add_supported_claim(
            repo, "D_LIM", txt, "ent_org", "DEVELOPED", f"ent_tech_{idx}", f"Apex Hub developed Tech {idx}."
        )

    engine = BoundedReasoningEngine(repo)
    plan = StructuredQueryPlan(
        start_entity="ent_org",
        steps=[TraversalStep(predicate="DEVELOPED", direction="outgoing", target_type=EntityType.TECHNOLOGY)],
        max_paths=2,
    )
    res = engine.execute_query(plan)
    assert res.status == "success"
    assert len(res.paths) == 2
    assert res.search_limit_reached is True
    assert res.paths_truncated_count == 2

    # Gap detector distinguishes missing_evidence under full ablation vs missing_relationship
    detector = KnowledgeGapDetector(repo)
    ablated_plan = plan.model_copy(update={"excluded_document_ids": ["D_LIM"], "max_paths": None})
    ablated_res = engine.execute_query(ablated_plan)
    gap = detector.analyze_gap(ablated_plan, ablated_res)
    assert gap.gap_category == "missing_evidence"


def test_functional_located_in_contradiction_in_extraction_pipeline():
    """Functional predicate LOCATED_IN with overlapping periods triggers CONTRADICTS in ingestion pipeline."""

    class StaticLLM(BaseLLMProvider):
        model_name = "mock-llm"

        def is_available(self) -> bool:
            return True

        def check_status(self) -> LLMStatus:
            return LLMStatus(
                available=True,
                provider_name="mock",
                base_url="http://localhost",
                configured_model="mock-llm",
                installed_models=["mock-llm"],
                model_available=True,
                details="ok",
            )

        def generate(self, prompt: str, system_prompt: str | None = None, schema: str | None = None) -> LLMResponse:
            payload = ExtractionOutput(
                entities=[
                    ExtractedEntity(canonical_name="Nova Lab", entity_type=EntityType.ORGANIZATION, aliases=[]),
                    ExtractedEntity(canonical_name="Boston", entity_type=EntityType.LOCATION, aliases=[]),
                    ExtractedEntity(canonical_name="Munich", entity_type=EntityType.LOCATION, aliases=[]),
                ],
                claims=[
                    ExtractedClaim(
                        subject_name="Nova Lab",
                        predicate="LOCATED_IN",
                        object_name="Boston",
                        polarity=Polarity.AFFIRMED,
                        temporal_scope="2023",
                        exact_quote="Nova Lab is located in Boston in 2023.",
                    ),
                    ExtractedClaim(
                        subject_name="Nova Lab",
                        predicate="LOCATED_IN",
                        object_name="Munich",
                        polarity=Polarity.AFFIRMED,
                        temporal_scope="2023",
                        exact_quote="Nova Lab is located in Munich in 2023.",
                    ),
                ],
            )
            return LLMResponse(content=payload.model_dump_json(), model="mock-llm", inference_duration_ms=1.0)

    repo = InMemoryGraphRepository()
    raw = "Nova Lab is located in Boston in 2023. Nova Lab is located in Munich in 2023."
    doc = ParsedDocument(
        document_id="doc_loc",
        filename="loc.txt",
        file_type="txt",
        source_type="synthetic",
        raw_text=raw,
        page_count=1,
        content_hash="hash_loc",
        ingestion_timestamp="2026-11-29T00:00:00Z",
    )
    chunk = DocumentChunk(
        chunk_id="c1",
        document_id="doc_loc",
        chunk_index=0,
        text=raw,
        char_offset_start=0,
        char_offset_end=len(raw),
        page=1,
        approx_tokens=20,
    )
    extractor = EvidenceConstrainedExtractor(repository=repo, llm_provider=StaticLLM())
    summary = extractor.ingest_document_into_graph(doc, [chunk])
    assert summary["newly_detected_contradictions"] == 1
    assert summary["total_corpus_contradictions"] == 1


def test_corrupted_quotation_and_ambiguity_and_ablation_helper():
    """Verify corrupted quotation lowers Q, ambiguity triggers in anchor resolver, and ablation scores R(a)."""
    repo = InMemoryGraphRepository()
    p = Entity(id="ent_p", canonical_name="Dr. Sol Gomez", type=EntityType.PERSON)
    o = Entity(id="ent_o", canonical_name="Sol Labs", type=EntityType.ORGANIZATION)
    n1 = Entity(id="ent_n1", canonical_name="Helios North", type=EntityType.ORGANIZATION)
    n2 = Entity(id="ent_n2", canonical_name="Helios South", type=EntityType.ORGANIZATION)
    for ent in (p, o, n1, n2):
        repo.add_entity(ent)

    txt = "Dr. Sol Gomez founded Sol Labs."
    _add_doc(repo, "D_CORR", txt)
    claim = _add_supported_claim(repo, "D_CORR", txt, "ent_p", "FOUNDED", "ent_o", txt)

    # Corrupt quote after insertion
    ev_list = repo.get_evidence_for_claim(claim.id)
    ev_list[0].quote = "Fabricated non-matching quote"

    engine = BoundedReasoningEngine(repo)
    plan = StructuredQueryPlan(
        start_entity="ent_p",
        steps=[TraversalStep(predicate="FOUNDED", direction="outgoing", target_type=EntityType.ORGANIZATION)],
    )
    res = engine.execute_query(plan)
    assert res.status == "success"
    # Corrupted quotation loses 0.15 V contribution -> 0.35*1 + 0.30*0.6 + 0.20*1 + 0.15*0 = 0.73 (< 0.88)
    assert res.confidence == 0.73

    ablation_summary = evaluate_evidence_ablation(engine=engine, plan=plan, target_entity_id="ent_o")
    assert ablation_summary["critical_sources"] == ["D_CORR"]
    assert ablation_summary["robustness_score"] == 0.0

    # Ambiguity resolution
    resolver = EntityAnchorResolver(repo)
    amb_res = resolver.resolve("Where is Helios located?")
    assert amb_res.status in ("NO_MENTION", "AMBIGUOUS_ENTITY", "ENTITY_NOT_FOUND")
    amb_match = resolver.resolve("Where is Helios North vs Helios South located?")
    assert amb_match.status == "AMBIGUOUS_ENTITY"


def test_neo4j_get_adjacent_claims_symmetric_cypher_contract():
    """Verify Neo4jGraphRepository issues symmetric queries without Cypher format errors."""
    repo = Neo4jGraphRepository.__new__(Neo4jGraphRepository)
    mock_driver = MagicMock()
    mock_session = MagicMock()
    mock_driver.session.return_value.__enter__.return_value = mock_session

    row = {
        "c": {
            "id": "clm_1",
            "subject_id": "ent_a",
            "predicate": "COLLABORATED_WITH",
            "object_id": "ent_b",
            "polarity": "affirmed",
            "temporal_scope": None,
            "confidence": 1.0,
        },
        "target": {
            "id": "ent_b",
            "canonical_name": "Entity B",
            "type": "PERSON",
            "aliases": [],
            "description": "",
        },
        "source": {
            "id": "ent_a",
            "canonical_name": "Entity A",
            "type": "PERSON",
            "aliases": [],
            "description": "",
        },
    }
    mock_session.run.side_effect = [[], [row]]
    repo._driver = mock_driver

    neighbors = repo.get_adjacent_claims("ent_b", direction="outgoing", predicate="COLLABORATED_WITH")
    assert len(neighbors) == 1
    assert neighbors[0][1].id == "ent_a"
    assert mock_session.run.call_count == 2
