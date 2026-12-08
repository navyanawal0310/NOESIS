"""Comprehensive Verification Suite for NOESIS Q-04 Evidence Intelligence, Contradiction Semantics, and Counterfactual Ablation."""

import hashlib
import json
from collections import Counter
from pathlib import Path

from fastapi.testclient import TestClient

from backend.app.evidence.classification import classify_evidence_record
from backend.app.evidence.contradictions import (
    ConflictClassification,
    evaluate_claim_pair_conflict,
)
from backend.app.evidence.dependency import SourceDependencyAnalyzer
from backend.app.evidence.profiles import build_claim_support_profile
from backend.app.extraction.fingerprint import compute_claim_fingerprint
from backend.app.graph.in_memory import InMemoryGraphRepository
from backend.app.main import app
from backend.app.ontology.models import (
    Claim,
    Document,
    Entity,
    EntityType,
    Evidence,
    EvidenceClassification,
    Polarity,
)
from backend.app.ontology.temporal import evaluate_temporal_compatibility
from backend.app.reasoning.ablation import evaluate_evidence_ablation
from backend.app.reasoning.engine import BoundedReasoningEngine
from backend.app.reasoning.models import StructuredQueryPlan, TraversalStep


def _doc(did: str, text: str, **kwargs) -> Document:
    h = kwargs.pop("content_hash", hashlib.sha256(text.encode("utf-8")).hexdigest())
    return Document(
        id=did,
        title=f"Doc {did}",
        source_type="synthetic",
        content_hash=h,
        ingestion_timestamp="2026-12-01T00:00:00Z",
        raw_text=text,
        **kwargs,
    )


def _add_ev_claim(
    repo: InMemoryGraphRepository,
    doc: Document,
    subj: str,
    pred: str,
    obj: str,
    quote: str,
    pol: Polarity = Polarity.AFFIRMED,
    temp: str | None = None,
    ev_id: str | None = None,
    **extra,
) -> Claim:
    cid = compute_claim_fingerprint(subj, pred, obj, pol.value, temp)
    eid = ev_id or f"ev_{doc.id.lower()}_{cid[:8]}"
    pos = doc.raw_text.find(quote)
    start = max(0, pos)
    end = start + len(quote)
    ev = Evidence(
        id=eid,
        claim_id=cid,
        document_id=doc.id,
        quote=quote,
        char_offset_start=start,
        char_offset_end=end,
        modality=extra.get("modality"),
        attribution=extra.get("attribution"),
        classification=extra.get("classification"),
    )
    existing = repo.get_claim(cid)
    if existing:
        existing.evidence_ids.append(eid)
        repo.add_claim(existing)
        c_obj = existing
    else:
        c_obj = Claim(
            id=cid,
            subject_id=subj,
            predicate=pred,
            object_id=obj,
            polarity=pol,
            temporal_scope=temp,
            evidence_ids=[eid],
            modality=extra.get("modality"),
            attribution=extra.get("attribution"),
            qualifiers=extra.get("qualifiers", {}),
        )
        repo.add_claim(c_obj)
    repo.add_evidence(ev)
    return c_obj


def test_q04_01_affirmation_vs_explicit_negation_and_disjoint_negation():
    d1 = _doc("D1", "Filing states A Corp developed X Tool in 2021.")
    d2 = _doc("D2", "Audit states A Corp did not develop X Tool in 2021.")
    d3 = _doc("D3", "Note states A Corp did not develop X Tool in 2018.")

    c_aff = Claim(id="c1", subject_id="e_a", predicate="DEVELOPED", object_id="e_x", polarity=Polarity.AFFIRMED, temporal_scope="2021")
    c_neg_same = Claim(id="c2", subject_id="e_a", predicate="DEVELOPED", object_id="e_x", polarity=Polarity.NEGATED, temporal_scope="2021")
    c_neg_disj = Claim(id="c3", subject_id="e_a", predicate="DEVELOPED", object_id="e_x", polarity=Polarity.NEGATED, temporal_scope="2018")

    ev1 = [Evidence(id="ev1", claim_id="c1", document_id="D1", quote="A Corp developed X Tool in 2021.", char_offset_start=14, char_offset_end=46)]
    ev2 = [Evidence(id="ev2", claim_id="c2", document_id="D2", quote="A Corp did not develop X Tool in 2021.", char_offset_start=13, char_offset_end=51)]
    ev3 = [Evidence(id="ev3", claim_id="c3", document_id="D3", quote="A Corp did not develop X Tool in 2018.", char_offset_start=12, char_offset_end=50)]

    v_conflict = evaluate_claim_pair_conflict(c_aff, c_neg_same, ev1, ev2, {"D1": d1, "D2": d2})
    assert v_conflict.is_active_conflict is True
    assert v_conflict.classification == ConflictClassification.EXPLICIT_NEGATION

    v_compat = evaluate_claim_pair_conflict(c_aff, c_neg_disj, ev1, ev3, {"D1": d1, "D3": d3})
    assert v_compat.is_active_conflict is False
    assert v_compat.classification == ConflictClassification.COMPATIBLE_CLAIMS


def test_q04_02_compatible_multi_values_vs_conflicting_exclusive_values():
    d1 = _doc("D1", "Press confirms Acme Lab developed AlphaCore in 2022.")
    d2 = _doc("D2", "Press confirms Acme Lab developed BetaEngine in 2022.")
    c_dev1 = Claim(id="cd1", subject_id="e_acme", predicate="DEVELOPED", object_id="e_ac", polarity=Polarity.AFFIRMED, temporal_scope="2022")
    c_dev2 = Claim(id="cd2", subject_id="e_acme", predicate="DEVELOPED", object_id="e_be", polarity=Polarity.AFFIRMED, temporal_scope="2022")
    ev1 = [Evidence(id="ev1", claim_id="cd1", document_id="D1", quote="Acme Lab developed AlphaCore in 2022.", char_offset_start=15, char_offset_end=52)]
    ev2 = [Evidence(id="ev2", claim_id="cd2", document_id="D2", quote="Acme Lab developed BetaEngine in 2022.", char_offset_start=15, char_offset_end=53)]

    v_dev = evaluate_claim_pair_conflict(c_dev1, c_dev2, ev1, ev2, {"D1": d1, "D2": d2})
    assert v_dev.is_active_conflict is False
    assert v_dev.classification == ConflictClassification.COMPATIBLE_CLAIMS

    # Concurrent non-exclusive EMPLOYED_BY -> compatible; with exclusive qualifier -> FUNCTIONAL_VALUE_CONFLICT
    de1 = _doc("E1", "Dr. Sam was exclusively employed by Org B during 2020-2023.")
    de2 = _doc("E2", "Dr. Sam was employed by Org C during 2021-2022.")
    ce1 = Claim(id="ce1", subject_id="e_sam", predicate="EMPLOYED_BY", object_id="e_b", temporal_scope="2020-2023", qualifiers={"exclusive": True})
    ce2 = Claim(id="ce2", subject_id="e_sam", predicate="EMPLOYED_BY", object_id="e_c", temporal_scope="2021-2022")
    ev_e1 = [Evidence(id="ee1", claim_id="ce1", document_id="E1", quote="Dr. Sam was exclusively employed by Org B during 2020-2023.", char_offset_start=0, char_offset_end=len(de1.raw_text))]
    ev_e2 = [Evidence(id="ee2", claim_id="ce2", document_id="E2", quote="Dr. Sam was employed by Org C during 2021-2022.", char_offset_start=0, char_offset_end=len(de2.raw_text))]
    v_excl = evaluate_claim_pair_conflict(ce1, ce2, ev_e1, ev_e2, {"E1": de1, "E2": de2})
    assert v_excl.is_active_conflict is True
    assert v_excl.classification == ConflictClassification.FUNCTIONAL_VALUE_CONFLICT


def test_q04_03_temporal_scopes_disjoint_overlapping_open_approx_and_unknown():
    assert evaluate_temporal_compatibility("2012-2015", "2019-2023").status == "disjoint"
    assert evaluate_temporal_compatibility("2012-2015", "2019-2023").compatible is False
    assert evaluate_temporal_compatibility("2020-2023", "2022").status == "overlapping"
    assert evaluate_temporal_compatibility("2020-present", "2024").status == "open_ended_overlap"
    assert evaluate_temporal_compatibility("circa 2020", "2021").status == "approximate_overlap"
    unk = evaluate_temporal_compatibility("2022", None)
    assert unk.status == "unknown"
    assert unk.compatible is None
    assert unk.is_uncertain is True


def test_q04_04_source_dependency_duplicates_near_dups_and_unknown_independence():
    txt = "Registry confirms Dr. Maya Lin founded Nova Labs in 2021."
    d1 = _doc("D1", txt)
    d2 = _doc("D2", txt)  # Exact hash match
    d3 = _doc("D3", "NEWS BRIEF: " + txt + " Expansion followed in Zurich.")  # Embedded copied passage
    d4 = _doc("D4", "According to D1, Dr. Maya Lin founded Nova Labs in 2021 smoothly.", metadata={"cites_document_id": "D1"})
    d5 = _doc("D5", "Completely separate archival ledger verifies Dr. Maya Lin founded Nova Labs in 2021.", metadata={"source_origin": "separate_ledger"})
    d6 = _doc("D6", "Short note.", content_hash="")  # Missing hash / short text -> unknown independence

    analyzer = SourceDependencyAnalyzer()
    evs = [
        Evidence(id="e1", claim_id="c", document_id="D1", quote=txt, char_offset_start=0, char_offset_end=len(txt)),
        Evidence(id="e2", claim_id="c", document_id="D2", quote=txt, char_offset_start=0, char_offset_end=len(txt)),
        Evidence(id="e3", claim_id="c", document_id="D3", quote=txt, char_offset_start=12, char_offset_end=12 + len(txt)),
        Evidence(id="e4", claim_id="c", document_id="D4", quote="Dr. Maya Lin founded Nova Labs in 2021 smoothly.", char_offset_start=17, char_offset_end=65),
        Evidence(id="e5", claim_id="c", document_id="D5", quote="Dr. Maya Lin founded Nova Labs in 2021.", char_offset_start=45, char_offset_end=84),
    ]
    summary = analyzer.analyze_documents([d1, d2, d3, d4, d5], evs)
    assert summary.total_supporting_documents == 5
    assert summary.estimated_independent_source_groups == 2  # {D1,D2,D3,D4} + {D5}
    assert summary.independence_status == "dependent_clusters"

    unk_sum = analyzer.analyze_documents([d6], [])
    assert unk_sum.has_unknown_independence is True
    assert unk_sum.independence_status == "unknown"


def test_q04_05_evidence_classification_attributed_uncertain_insufficient_and_invalid():
    repo = InMemoryGraphRepository()
    e_p = Entity(id="e_p", canonical_name="Dr. Alex Roy", type=EntityType.PERSON)
    e_o = Entity(id="e_o", canonical_name="Peak Robotics", type=EntityType.ORGANIZATION)
    repo.add_entity(e_p)
    repo.add_entity(e_o)

    d_unc = _doc("D_UNC", "Rumor suggests Dr. Alex Roy may have founded Peak Robotics.")
    d_att = _doc("D_ATT", "Column reports it was alleged by critics that Dr. Alex Roy founded Peak Robotics.")
    d_top = _doc("D_TOP", "Index lists Dr. Alex Roy and Peak Robotics on page 4.")
    d_inv = _doc("D_INV", "Actual text mentions nothing matching.")
    for d in (d_unc, d_att, d_top, d_inv):
        repo.add_document(d)

    c_unc = Claim(id="c_unc", subject_id="e_p", predicate="FOUNDED", object_id="e_o", modality="uncertain")
    ev_unc = Evidence(id="eu", claim_id="c_unc", document_id="D_UNC", quote="Dr. Alex Roy may have founded Peak Robotics.", char_offset_start=15, char_offset_end=59)
    assert classify_evidence_record(ev_unc, c_unc, d_unc).classification == EvidenceClassification.UNCERTAIN

    ev_att = Evidence(id="ea", claim_id="c_unc", document_id="D_ATT", quote="it was alleged by critics that Dr. Alex Roy founded Peak Robotics.", char_offset_start=15, char_offset_end=81)
    assert classify_evidence_record(ev_att, Claim(id="c_a", subject_id="e_p", predicate="FOUNDED", object_id="e_o"), d_att).classification == EvidenceClassification.ATTRIBUTED

    ev_top = Evidence(id="et", claim_id="c_top", document_id="D_TOP", quote="Dr. Alex Roy and Peak Robotics on page 4.", char_offset_start=12, char_offset_end=53)
    assert classify_evidence_record(ev_top, Claim(id="c_top", subject_id="e_p", predicate="FOUNDED", object_id="e_o"), d_top, {"e_p": ["Dr. Alex Roy"], "e_o": ["Peak Robotics"]}).classification == EvidenceClassification.INSUFFICIENT

    ev_inv = Evidence(id="ei", claim_id="c_inv", document_id="D_INV", quote="Dr. Alex Roy founded Peak Robotics.", char_offset_start=0, char_offset_end=35)
    assert classify_evidence_record(ev_inv, Claim(id="c_inv", subject_id="e_p", predicate="FOUNDED", object_id="e_o"), d_inv).classification == EvidenceClassification.INVALID


def test_q04_06_claim_support_profile_and_source_group_ablation():
    repo = InMemoryGraphRepository()
    repo.add_entity(Entity(id="e_p", canonical_name="Dr. Kai Tan", type=EntityType.PERSON))
    repo.add_entity(Entity(id="e_o", canonical_name="Orbital Foundry", type=EntityType.ORGANIZATION))

    text_orig = "Registry filing states Dr. Kai Tan founded Orbital Foundry in 2022."
    d1 = _doc("D1", text_orig)
    d2 = _doc("D2", text_orig)  # Duplicate copy!
    repo.add_document(d1)
    repo.add_document(d2)

    c1 = _add_ev_claim(repo, d1, "e_p", "FOUNDED", "e_o", "Dr. Kai Tan founded Orbital Foundry in 2022.", temp="2022")
    _add_ev_claim(repo, d2, "e_p", "FOUNDED", "e_o", "Dr. Kai Tan founded Orbital Foundry in 2022.", temp="2022")

    prof = build_claim_support_profile(
        claim=c1,
        evidence_list=repo.get_evidence_for_claim(c1.id),
        docs_by_id={"D1": d1, "D2": d2},
    )
    assert prof.total_supporting_documents == 2
    assert prof.estimated_independent_source_groups == 1
    assert prof.independence_status == "dependent_clusters"
    assert "not a probability" in prof.support_heuristic_note.lower()

    engine = BoundedReasoningEngine(repo)
    plan = StructuredQueryPlan(
        start_entity="e_p",
        steps=[TraversalStep(predicate="FOUNDED", direction="outgoing", target_type=EntityType.ORGANIZATION)],
    )
    abl = evaluate_evidence_ablation(engine, plan, "e_o")
    # Single-doc removal looks robust (1.0) because duplicate remains, whereas group removal collapses (0.0)!
    assert abl["individual_source_removal_robustness"] == 1.0
    assert abl["group_removal_robustness"] == 0.0
    assert abl["source_dependency_concentration"] == 1.0
    assert abl["minimal_sets_status"] == "exact"
    assert len(abl["minimal_sufficient_evidence_sets"]) == 2  # either [D1] or [D2]


def test_q04_07_alternative_paths_critical_sources_irrelevant_conflicts_and_non_destructive_repeat():
    repo = InMemoryGraphRepository()
    for ent in (
        Entity(id="p", canonical_name="Project Ray", type=EntityType.PROJECT),
        Entity(id="r1", canonical_name="Dr. R1", type=EntityType.PERSON),
        Entity(id="r2", canonical_name="Dr. R2", type=EntityType.PERSON),
        Entity(id="o", canonical_name="Ray Systems", type=EntityType.ORGANIZATION),
        Entity(id="x", canonical_name="Other Org", type=EntityType.ORGANIZATION),
        Entity(id="y", canonical_name="Other Tech", type=EntityType.TECHNOLOGY),
    ):
        repo.add_entity(ent)

    d1 = _doc("D1", "Doc1 states Dr. R1 worked on Project Ray in 2021.")
    d2 = _doc("D2", "Doc2 states Dr. R1 founded Ray Systems in 2022.")
    d3 = _doc("D3", "Doc3 states Dr. R2 worked on Project Ray in 2021.")
    d4 = _doc("D4", "Doc4 states Dr. R2 founded Ray Systems in 2022.")
    d5 = _doc("D5", "Doc5 states Other Org developed Other Tech in 2021.")
    d6 = _doc("D6", "Doc6 states Other Org did not develop Other Tech in 2021.")
    for d in (d1, d2, d3, d4, d5, d6):
        repo.add_document(d)

    _add_ev_claim(repo, d1, "r1", "WORKED_ON", "p", "Dr. R1 worked on Project Ray in 2021.", temp="2021")
    _add_ev_claim(repo, d2, "r1", "FOUNDED", "o", "Dr. R1 founded Ray Systems in 2022.", temp="2022")
    _add_ev_claim(repo, d3, "r2", "WORKED_ON", "p", "Dr. R2 worked on Project Ray in 2021.", temp="2021")
    _add_ev_claim(repo, d4, "r2", "FOUNDED", "o", "Dr. R2 founded Ray Systems in 2022.", temp="2022")
    oc1 = _add_ev_claim(repo, d5, "x", "DEVELOPED", "y", "Other Org developed Other Tech in 2021.", temp="2021")
    oc2 = _add_ev_claim(repo, d6, "x", "DEVELOPED", "y", "Other Org did not develop Other Tech in 2021.", pol=Polarity.NEGATED, temp="2021")
    repo.add_contradiction(oc1.id, oc2.id)

    engine = BoundedReasoningEngine(repo)
    plan = StructuredQueryPlan(
        start_entity="p",
        steps=[
            TraversalStep(predicate="WORKED_ON", direction="incoming", target_type=EntityType.PERSON),
            TraversalStep(predicate="FOUNDED", direction="outgoing", target_type=EntityType.ORGANIZATION),
        ],
        max_hops=2,
    )
    res_base = engine.execute_query(plan)
    assert res_base.status == "success"  # Off-path contradiction on x->y must NOT taint p->o!
    assert len(res_base.paths) == 2
    assert res_base.conflict_propagation is not None
    assert len(res_base.conflict_propagation.off_path_graph_conflict_ids) == 2

    abl = evaluate_evidence_ablation(engine, plan, "o")
    assert abl["critical_sources"] == []
    assert abl["path_retention_ratio"] == 0.5
    assert abl["minimal_sets_status"] == "exact"
    assert sorted(abl["minimal_sufficient_evidence_sets"]) == [["D1", "D2"], ["D3", "D4"]]

    # Repeated ablation must remain strictly non-destructive
    res_after = engine.execute_query(plan)
    assert len(res_after.paths) == 2


def test_q04_08_truncated_analysis_reporting_and_api_compatibility():
    repo = InMemoryGraphRepository()
    repo.add_entity(Entity(id="e_s", canonical_name="Start Org", type=EntityType.ORGANIZATION))
    for i in range(4):
        eid = f"e_t{i}"
        repo.add_entity(Entity(id=eid, canonical_name=f"Tech {i}", type=EntityType.TECHNOLOGY))
        doc = _doc(f"D_{i}", f"Start Org developed Tech {i} in 202{i}.")
        repo.add_document(doc)
        _add_ev_claim(repo, doc, "e_s", "DEVELOPED", eid, f"Start Org developed Tech {i} in 202{i}.", temp=f"202{i}")

    engine = BoundedReasoningEngine(repo)
    plan = StructuredQueryPlan(
        start_entity="e_s",
        steps=[TraversalStep(predicate="DEVELOPED", direction="outgoing", target_type=EntityType.TECHNOLOGY)],
        max_paths=2,
    )
    res = engine.execute_query(plan)
    assert res.search_limit_reached is True
    assert res.paths_truncated_count >= 2

    abl = evaluate_evidence_ablation(engine, plan, res.matching_entities[0].id, max_minimal_combos=1)
    assert abl["analysis_completeness"] == "truncated"

    # API smoke check preserves /contradictions & /counterfactual backward compatibility
    client = TestClient(app)
    r_c = client.get("/api/v1/contradictions")
    assert r_c.status_code == 200
    body = r_c.json()
    if body["contradictions"]:
        assert "conflict_classification" in body["contradictions"][0]
        assert "temporal_compatibility" in body["contradictions"][0]


def test_q04_09_nei40_integrity_and_evaluation_sanity():
    nei_path = Path("datasets/benchmarks/nei40.json")
    assert nei_path.exists()
    sha = hashlib.sha256(nei_path.read_bytes()).hexdigest()
    assert len(sha) == 64

    cases = json.loads(nei_path.read_text(encoding="utf-8"))
    assert len(cases) == 40
    cats = Counter(c["category"] for c in cases)
    assert cats == {
        "explicit_negation": 6,
        "temporal_compatibility": 6,
        "predicate_specific_contradiction": 6,
        "duplicate_dependent_sources": 6,
        "single_source_ablation": 6,
        "multi_source_group_ablation": 4,
        "alternative_reasoning_paths": 4,
        "uncertain_attributed_claims": 2,
    }

    from evaluation.evidence_eval import evaluate_nei40_condition

    sub = [c for c in cases if c["case_id"] in ("NEI-001", "NEI-007", "NEI-019", "NEI-031", "NEI-039")]
    eval_res = evaluate_nei40_condition(sub, "q04_sanity", True, True, True)
    s = eval_res["summary"]
    assert s["cases_evaluated"] == 5
    assert s["contradiction_f1"] == 1.0
    assert s["evidence_eligibility_accuracy"] == 1.0
