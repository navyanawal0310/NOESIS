"""Comprehensive Verification Suite for NOESIS Q-03 Adaptive Semantic Query Compiler (ASQC)."""

import hashlib
import json
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from backend.app.graph.in_memory import InMemoryGraphRepository
from backend.app.llm.base import BaseLLMProvider, LLMResponse, LLMStatus
from backend.app.main import app
from backend.app.ontology.models import Claim, Document, Entity, EntityType, Evidence, Polarity
from backend.app.reasoning.answer_generator import GroundedAnswerGenerator
from backend.app.reasoning.constraint_extractor import extract_query_constraints
from backend.app.reasoning.engine import BoundedReasoningEngine
from backend.app.reasoning.entity_anchor import EntityAnchorResolver
from backend.app.reasoning.models import (
    CompoundOperation,
    CompoundPlanSpec,
    QueryIntent,
    StructuredQueryPlan,
    TraversalStep,
)
from backend.app.reasoning.nl_planner import (
    AmbiguousEntityError,
    EntityNotFoundError,
    NLQueryPlanner,
    QueryPlanningError,
)
from backend.app.reasoning.plan_validator import SemanticPlanValidator
from backend.app.reasoning.semantic_lexicon import (
    classify_query_intent,
    map_synonym_to_predicate,
    normalize_question,
)


class ScriptedLLM(BaseLLMProvider):
    """Deterministic scripted LLM stub supporting queued multi-turn responses (compile -> repair)."""

    def __init__(self, responses):
        self.responses = list(responses) if isinstance(responses, list) else [responses]
        self.prompts = []
        self.call_count = 0

    @property
    def model_name(self) -> str:
        return "scripted-qwen3:4b"

    def check_status(self) -> LLMStatus:
        return LLMStatus(
            available=True,
            provider_name="scripted_mock",
            base_url="http://mock",
            configured_model=self.model_name,
            installed_models=[self.model_name],
            model_available=True,
        )

    def generate(self, prompt: str, system_prompt=None, schema=None, temperature=None, max_tokens=None) -> LLMResponse:
        self.prompts.append(prompt)
        idx = min(self.call_count, len(self.responses) - 1)
        self.call_count += 1
        return LLMResponse(content=self.responses[idx], model=self.model_name, inference_duration_ms=12.5)


def _build_rich_repo() -> InMemoryGraphRepository:
    repo = InMemoryGraphRepository()
    entities = [
        Entity(id="ent_mercer_e", canonical_name="Dr. Elena Mercer", type=EntityType.PERSON, aliases=["Elena Mercer"]),
        Entity(id="ent_mercer_j", canonical_name="Dr. Julian Mercer", type=EntityType.PERSON, aliases=["Julian Mercer"]),
        Entity(id="ent_vance", canonical_name="Dr. Alyssa Vance", type=EntityType.PERSON),
        Entity(id="ent_chen", canonical_name="Dr. Marcus Chen", type=EntityType.PERSON),
        Entity(id="ent_qb", canonical_name="QuantumBridge Labs", type=EntityType.ORGANIZATION, aliases=["QBL"]),
        Entity(id="ent_syn", canonical_name="Synapse Bio", type=EntityType.ORGANIZATION),
        Entity(id="ent_horizon", canonical_name="Project Horizon", type=EntityType.PROJECT),
        Entity(id="ent_prom", canonical_name="Project Prometheus", type=EntityType.PROJECT),
        Entity(id="ent_atlas", canonical_name="Atlas Reasoning Engine", type=EntityType.TECHNOLOGY),
        Entity(id="ent_nova", canonical_name="Nova Core Protocol", type=EntityType.TECHNOLOGY),
        Entity(id="ent_zurich", canonical_name="Zurich Innovation Center", type=EntityType.LOCATION),
    ]
    for e in entities:
        repo.add_entity(e)

    docs = [
        Document(
            id="DOC_001",
            title="Founding & Collaboration Record",
            source_type="txt",
            content_hash="h1",
            ingestion_timestamp="2026-11-29T00:00:00Z",
            raw_text=(
                "Dr. Elena Mercer worked on Project Horizon in 2021. "
                "Dr. Elena Mercer worked on Project Prometheus in 2022. "
                "Dr. Elena Mercer founded QuantumBridge Labs in 2020. "
                "QuantumBridge Labs developed Atlas Reasoning Engine in 2023. "
                "QuantumBridge Labs is located in Zurich Innovation Center. "
                "Dr. Elena Mercer collaborated with Dr. Alyssa Vance in 2023."
            ),
        ),
        Document(
            id="DOC_002",
            title="Secondary Audit Record",
            source_type="txt",
            content_hash="h2",
            ingestion_timestamp="2026-11-29T00:00:00Z",
            raw_text=(
                "Dr. Marcus Chen worked on Project Prometheus in 2022. "
                "Dr. Marcus Chen did not found Synapse Bio."
            ),
        ),
    ]
    for d in docs:
        repo.add_document(d)

    raw_claims = [
        ("c1", "ent_mercer_e", "WORKED_ON", "ent_horizon", "affirmed", "2021", "DOC_001", "Dr. Elena Mercer worked on Project Horizon in 2021."),
        ("c2", "ent_mercer_e", "WORKED_ON", "ent_prom", "affirmed", "2022", "DOC_001", "Dr. Elena Mercer worked on Project Prometheus in 2022."),
        ("c3", "ent_mercer_e", "FOUNDED", "ent_qb", "affirmed", "2020", "DOC_001", "Dr. Elena Mercer founded QuantumBridge Labs in 2020."),
        ("c4", "ent_qb", "DEVELOPED", "ent_atlas", "affirmed", "2023", "DOC_001", "QuantumBridge Labs developed Atlas Reasoning Engine in 2023."),
        ("c5", "ent_qb", "LOCATED_IN", "ent_zurich", "affirmed", None, "DOC_001", "QuantumBridge Labs is located in Zurich Innovation Center."),
        ("c6", "ent_mercer_e", "COLLABORATED_WITH", "ent_vance", "affirmed", "2023", "DOC_001", "Dr. Elena Mercer collaborated with Dr. Alyssa Vance in 2023."),
        ("c7", "ent_chen", "WORKED_ON", "ent_prom", "affirmed", "2022", "DOC_002", "Dr. Marcus Chen worked on Project Prometheus in 2022."),
        ("c8", "ent_chen", "FOUNDED", "ent_syn", "negated", None, "DOC_002", "Dr. Marcus Chen did not found Synapse Bio."),
    ]
    doc_map = {d.id: d.raw_text for d in docs}
    for cid, s, p, o, pol, temp, did, q in raw_claims:
        repo.add_claim(
            Claim(
                id=cid,
                subject_id=s,
                predicate=p,
                object_id=o,
                polarity=Polarity(pol),
                temporal_scope=temp,
                confidence=1.0,
                evidence_ids=[f"ev_{cid}"],
            )
        )
        s_off = doc_map[did].find(q)
        repo.add_evidence(
            Evidence(
                id=f"ev_{cid}",
                claim_id=cid,
                document_id=did,
                quote=q,
                char_offset_start=s_off,
                char_offset_end=s_off + len(q),
                confidence=1.0,
            )
        )
    return repo


def test_q03_01_lexical_normalization_and_synonym_disambiguation():
    norm = normalize_question("By whom was QuantumBridge Laboratories established?!")
    assert norm.is_passive_whom is True
    assert norm.is_boolean_question is False
    assert map_synonym_to_predicate("established").value == "FOUNDED"
    assert map_synonym_to_predicate("created", expected_range=EntityType.TECHNOLOGY).value == "DEVELOPED"
    assert map_synonym_to_predicate("created", expected_range=EntityType.ORGANIZATION).value == "FOUNDED"


def test_q03_02_multi_entity_anchoring_and_appearance_order():
    repo = _build_rich_repo()
    resolver = EntityAnchorResolver(repo)
    res = resolver.resolve_all("Did QuantumBridge Labs develop Atlas Reasoning Engine?")
    assert res.status == "MATCHED"
    assert len(res.all_matched_entities) == 2
    assert res.all_matched_entities[0].entity.id == "ent_qb"
    assert res.all_matched_entities[1].entity.id == "ent_atlas"


def test_q03_03_suffix_acronym_and_partial_surname_ambiguity():
    repo = _build_rich_repo()
    resolver = EntityAnchorResolver(repo)

    res_suf = resolver.resolve_all("Who founded QuantumBridge Laboratories?")
    assert res_suf.status == "MATCHED"
    assert res_suf.matched_entity.id == "ent_qb"

    res_acr = resolver.resolve_all("Where is QBL located?")
    assert res_acr.status == "MATCHED"
    assert res_acr.matched_entity.id == "ent_qb"

    res_amb = resolver.resolve_all("Who did Dr. Mercer collaborate with?")
    assert res_amb.status == "AMBIGUOUS_ENTITY"
    assert len(res_amb.candidate_entities) == 2

    planner = NLQueryPlanner(repo, ScriptedLLM("{}"))
    with pytest.raises(AmbiguousEntityError):
        planner.plan_query("Who did Dr. Mercer collaborate with?")


def test_q03_04_nested_multihop_and_passive_voice_deterministic():
    repo = _build_rich_repo()
    llm = ScriptedLLM("{}")
    planner = NLQueryPlanner(repo, llm)
    engine = BoundedReasoningEngine(repo)

    q_3hop = "Where is the organization founded by the researcher who worked on Project Horizon located?"
    plan3, status3, tel3 = planner.plan_query_with_telemetry(q_3hop)
    assert status3 == "SUCCESS"
    assert llm.call_count == 0
    assert tel3["compilation_route"] == "DETERMINISTIC"
    assert len(plan3.steps) == 3
    assert [s.predicate for s in plan3.steps] == ["WORKED_ON", "FOUNDED", "LOCATED_IN"]
    res3 = engine.execute_query(plan3)
    assert res3.status == "success"
    assert [e.canonical_name for e in res3.matching_entities] == ["Zurich Innovation Center"]

    plan_pas, status_pas, _ = planner.plan_query_with_telemetry("By whom was Atlas Reasoning Engine developed?")
    assert status_pas == "SUCCESS"
    assert llm.call_count == 0
    assert plan_pas.steps[0].predicate == "DEVELOPED"
    assert plan_pas.steps[0].direction == "incoming"
    res_pas = engine.execute_query(plan_pas)
    assert [e.canonical_name for e in res_pas.matching_entities] == ["QuantumBridge Labs"]


def test_q03_05_explicit_target_verification_positive_and_negative():
    repo = _build_rich_repo()
    planner = NLQueryPlanner(repo, ScriptedLLM("{}"))
    engine = BoundedReasoningEngine(repo)

    p_pos, _, tel_pos = planner.plan_query_with_telemetry("Did QuantumBridge Labs develop Atlas Reasoning Engine?")
    assert p_pos.target_entity_id == "ent_atlas"
    assert tel_pos["intent"] == QueryIntent.CLAIM_VERIFICATION.value
    assert engine.execute_query(p_pos).status == "success"

    p_neg = planner.plan_query("Did QuantumBridge Labs develop Nova Core Protocol?")
    assert p_neg.target_entity_id == "ent_nova"
    res_neg = engine.execute_query(p_neg)
    assert res_neg.status == "insufficient_evidence"


def test_q03_06_temporal_source_ablation_and_negation_constraints():
    repo = _build_rich_repo()
    planner = NLQueryPlanner(repo, ScriptedLLM("{}"))
    engine = BoundedReasoningEngine(repo)

    p_tmp = planner.plan_query("Who worked on Project Prometheus between 2021 and 2023?")
    assert p_tmp.temporal_constraint == "2021-2023"
    assert len(engine.execute_query(p_tmp).matching_entities) == 2

    p_src = planner.plan_query("Who worked on Project Prometheus according to DOC_002?")
    assert p_src.source_document_ids == ["DOC_002"]
    res_src = engine.execute_query(p_src)
    assert [e.canonical_name for e in res_src.matching_entities] == ["Dr. Marcus Chen"]

    p_exc = planner.plan_query("Who worked on Project Prometheus without DOC_002?")
    assert p_exc.excluded_document_ids == ["DOC_002"]
    res_exc = engine.execute_query(p_exc)
    assert [e.canonical_name for e in res_exc.matching_entities] == ["Dr. Elena Mercer"]

    p_pol = planner.plan_query("Did Dr. Marcus Chen not found Synapse Bio?")
    assert p_pol.polarity_constraint == Polarity.NEGATED
    assert p_pol.include_negated is True
    res_pol = engine.execute_query(p_pol)
    assert res_pol.status == "success"
    assert [e.canonical_name for e in res_pol.matching_entities] == ["Synapse Bio"]


def test_q03_07_bounded_compound_operations_execution():
    repo = _build_rich_repo()
    planner = NLQueryPlanner(repo, ScriptedLLM("{}"))
    engine = BoundedReasoningEngine(repo)

    # INTERSECTION
    p_int = planner.plan_query("Who worked on Project Prometheus and collaborated with Dr. Alyssa Vance?")
    assert p_int.compound is not None
    assert p_int.compound.operation == CompoundOperation.INTERSECTION
    r_int = engine.execute_query(p_int)
    assert [e.canonical_name for e in r_int.matching_entities] == ["Dr. Elena Mercer"]

    # UNION
    p_uni = planner.plan_query("Who worked on Project Horizon or worked on Project Prometheus?")
    assert p_uni.compound is not None
    assert p_uni.compound.operation == CompoundOperation.UNION
    r_uni = engine.execute_query(p_uni)
    assert {e.canonical_name for e in r_uni.matching_entities} == {"Dr. Elena Mercer", "Dr. Marcus Chen"}

    # COUNT
    p_cnt = planner.plan_query("How many researchers worked on Project Prometheus?")
    assert p_cnt.compound is not None
    assert p_cnt.compound.operation == CompoundOperation.COUNT
    r_cnt = engine.execute_query(p_cnt)
    assert r_cnt.metadata["count"] == 2

    # EXISTS & FILTER direct engine execution
    b1 = StructuredQueryPlan(
        start_entity="ent_horizon",
        steps=[TraversalStep(predicate="WORKED_ON", direction="incoming", target_type=EntityType.PERSON)],
    )
    p_exists = StructuredQueryPlan(
        start_entity="ent_horizon",
        steps=b1.steps,
        compound=CompoundPlanSpec(operation=CompoundOperation.EXISTS, branches=[b1]),
    )
    assert engine.execute_query(p_exists).metadata["exists"] is True

    b2 = StructuredQueryPlan(
        start_entity="ent_prom",
        steps=[TraversalStep(predicate="WORKED_ON", direction="incoming", target_type=EntityType.PERSON)],
    )
    p_filter = StructuredQueryPlan(
        start_entity="ent_prom",
        steps=b2.steps,
        compound=CompoundPlanSpec(
            operation=CompoundOperation.FILTER,
            branches=[b2],
            filter_entity_ids=["ent_mercer_e"],
        ),
    )
    f_res = engine.execute_query(p_filter)
    assert [e.canonical_name for e in f_res.matching_entities] == ["Dr. Elena Mercer"]


def test_q03_08_unsupported_constraints_fail_closed_zero_llm_calls():
    repo = _build_rich_repo()
    llm = ScriptedLLM("{}")
    planner = NLQueryPlanner(repo, llm)

    plan, status, tel = planner.plan_query_with_telemetry("Which organization had the largest total funding amount?")
    assert status == "UNSUPPORTED"
    assert tel["compilation_route"] == "UNSUPPORTED"
    assert llm.call_count == 0
    assert "superlative_ranking" in plan.unsupported_constraints


def test_q03_09_semantic_plan_validator_violation_detection():
    repo = _build_rich_repo()
    validator = SemanticPlanValidator(repo)
    resolver = EntityAnchorResolver(repo)

    anchor = resolver.resolve_all("Who founded QuantumBridge Labs in 2020 without DOC_002?")
    cons = extract_query_constraints("Who founded QuantumBridge Labs in 2020 without DOC_002?")
    bad_plan = StructuredQueryPlan(
        start_entity="ent_unknown",
        steps=[TraversalStep(predicate="ESTABLISHED", direction="outgoing", target_type=EntityType.PERSON)],
        max_hops=1,
    )
    rep = validator.validate(bad_plan, anchor, cons, require_target_if_second_entity=False)
    codes = {v.code for v in rep.violations}
    assert "UNKNOWN_START_ENTITY" in codes
    assert "INVALID_PREDICATE" in codes
    assert "MISSING_TEMPORAL_CONSTRAINT" in codes
    assert "MISSING_EXCLUDED_DOC" in codes


def test_q03_10_bounded_deterministic_and_llm_repair_success_and_rejection():
    repo = _build_rich_repo()

    # Deterministic repair: inverted direction (ORGANIZATION + FOUNDED outgoing) + missing temporal constraint (0 repair LLM calls)
    llm_initial_bad_dir = ScriptedLLM([
        json.dumps({
            "start_entity": "ent_qb",
            "steps": [{"predicate": "FOUNDED", "direction": "outgoing", "target_type": "PERSON"}],
            "max_hops": 1,
        })
    ])
    planner_det_rep = NLQueryPlanner(repo, llm_initial_bad_dir, enable_repair=True)
    planner_det_rep._match_relational_patterns = MagicMock(return_value=None)
    fixed_plan, status_det, tel_det = planner_det_rep.plan_query_with_telemetry("Who founded QuantumBridge Labs in 2020?")
    assert status_det == "SUCCESS"
    assert fixed_plan.steps[0].direction == "incoming"
    assert fixed_plan.temporal_constraint == "2020"
    assert tel_det["repair_attempted"] is True
    assert tel_det["repair_successful"] is True
    assert llm_initial_bad_dir.call_count == 1  # No extra LLM repair call needed!

    # Bounded 1-call LLM repair success (unknown predicate requiring semantic LLM rewrite)
    llm_repaired = ScriptedLLM([
        json.dumps({
            "start_entity": "ent_horizon",
            "steps": [{"predicate": "NON_EXISTENT_REL", "direction": "outgoing", "target_type": "PERSON"}],
            "max_hops": 1,
        }),
        json.dumps({
            "start_entity": "ent_horizon",
            "steps": [{"predicate": "WORKED_ON", "direction": "incoming", "target_type": "PERSON"}],
            "return_type": "PERSON",
            "max_hops": 1,
        }),
    ])
    planner_llm_rep = NLQueryPlanner(repo, llm_repaired, enable_repair=True)
    planner_llm_rep._match_relational_patterns = MagicMock(return_value=None)
    p2, st2, tel2 = planner_llm_rep.plan_query_with_telemetry("Who worked on Project Horizon?")
    assert st2 == "SUCCESS"
    assert p2.steps[0].predicate == "WORKED_ON"
    assert tel2["repair_attempted"] is True
    assert tel2["repair_successful"] is True
    assert llm_repaired.call_count == 2  # Exactly 1 compile + 1 bounded repair

    # Incorrect LLM repair must be REJECTED (not executed blindly)
    llm_still_broken = ScriptedLLM([
        json.dumps({
            "start_entity": "ent_horizon",
            "steps": [{"predicate": "BAD_PRED", "direction": "outgoing", "target_type": "LOCATION"}],
            "max_hops": 1,
        }),
        json.dumps({
            "start_entity": "ent_horizon",
            "steps": [{"predicate": "DEVELOPED", "direction": "incoming", "target_type": "LOCATION"}],
            "max_hops": 1,
        }),
    ])
    planner_reject = NLQueryPlanner(repo, llm_still_broken, enable_repair=True)
    planner_reject._match_relational_patterns = MagicMock(return_value=None)
    with pytest.raises(QueryPlanningError):
        planner_reject.plan_query_with_telemetry("Who worked on Project Horizon?")
    assert llm_still_broken.call_count == 2


def test_q03_11_cypher_injection_rejection():
    repo = _build_rich_repo()
    llm_cypher = ScriptedLLM([json.dumps({"cypher": "MATCH (n) RETURN n"})])
    planner = NLQueryPlanner(repo, llm_cypher)
    planner._match_relational_patterns = MagicMock(return_value=None)
    with pytest.raises(QueryPlanningError):
        planner.plan_query("Who worked on Project Horizon?")


def test_q03_12_versioned_cache_reuse_and_invalidation():
    repo = _build_rich_repo()
    planner = NLQueryPlanner(repo, ScriptedLLM("{}"))

    p1, _, tel1 = planner.plan_query_with_telemetry("Who founded QuantumBridge Labs?")
    assert tel1["cache_hit"] is False

    p2, _, tel2 = planner.plan_query_with_telemetry("Who founded QuantumBridge Labs?")
    assert tel2["cache_hit"] is True
    assert tel2["cache_status"] == "cache_hit"
    assert p1.steps == p2.steps

    # Graph mutation changes graph_revision -> must invalidate cached lookup!
    repo.add_entity(Entity(id="ent_extra", canonical_name="Extra Org", type=EntityType.ORGANIZATION))
    _, _, tel3 = planner.plan_query_with_telemetry("Who founded QuantumBridge Labs?")
    assert tel3["cache_hit"] is False


def test_q03_13_grounded_answer_provenance_and_api_contract():
    repo = _build_rich_repo()
    planner = NLQueryPlanner(repo, ScriptedLLM("{}"))
    engine = BoundedReasoningEngine(repo)
    gen = GroundedAnswerGenerator()

    plan, status_code, tel = planner.plan_query_with_telemetry("Who founded QuantumBridge Labs?")
    res = engine.execute_query(plan)
    ans = gen.generate_answer(
        result=res,
        plan=plan,
        question="Who founded QuantumBridge Labs?",
        status_code=status_code,
        telemetry_extra=tel,
    )
    assert ans.claim_ids == ["c3"]
    assert len(ans.reasoning_paths) == 1
    assert ans.inference_mode == "direct"
    assert ans.search_limit_reached is False
    assert ans.intent == QueryIntent.RELATIONSHIP_LOOKUP.value
    assert ans.planning_route == "DETERMINISTIC"
    assert ans.cache_hit is False

    client = TestClient(app)
    resp = client.get("/api/v1/health")
    assert resp.status_code == 200


def test_q03_14_intent_classifier_all_categories():
    cons_unsup = extract_query_constraints("Which organization had the largest total funding amount?")
    assert classify_query_intent(
        normalize_question("Which organization had the largest total funding amount?"),
        cons_unsup.unsupported_constraints,
        [],
        [],
        None,
        False,
        1,
        False,
    ) == QueryIntent.UNSUPPORTED_QUERY

    cons_comp = extract_query_constraints("Compare the funding of A vs B")
    assert classify_query_intent(
        normalize_question("Compare the funding of A vs B"),
        cons_comp.unsupported_constraints,
        [],
        [],
        None,
        True,
        1,
        False,
    ) in (QueryIntent.COMPARATIVE_QUERY, QueryIntent.UNSUPPORTED_QUERY)

    assert classify_query_intent(
        normalize_question("How many researchers worked on X?"), [], [], [], None, False, 1, False
    ) == QueryIntent.AGGREGATION_QUERY

    assert classify_query_intent(
        normalize_question("Who worked on X excluding DOC_001?"), [], ["DOC_001"], [], None, False, 1, False
    ) == QueryIntent.EVIDENCE_ABLATION


def test_q03_15_nqc50_benchmark_integrity_and_schema():
    nqc_path = Path("datasets/benchmarks/nqc50.json")
    assert nqc_path.exists()
    digest = hashlib.sha256(nqc_path.read_bytes()).hexdigest()
    assert len(digest) == 64

    cases = json.loads(nqc_path.read_text(encoding="utf-8"))
    assert len(cases) == 50

    from collections import Counter

    cats = Counter(c["category"] for c in cases)
    assert cats == {
        "direct_single_hop": 8,
        "nested_multi_hop": 8,
        "paraphrased_inverse": 8,
        "target_verification": 6,
        "temporal_constrained": 5,
        "negation_contradiction": 5,
        "source_restriction_ablation": 4,
        "compound": 3,
        "ambiguous_unindexed_unsupported": 3,
    }
    splits = Counter(c["split"] for c in cases)
    assert splits["dev"] == 24 and splits["test"] == 26

    for c in cases:
        assert QueryIntent(c["expected_intent"])


def test_q03_16_entity_not_found_error_preserves_mention():
    repo = _build_rich_repo()
    planner = NLQueryPlanner(repo, ScriptedLLM("{}"))
    with pytest.raises(EntityNotFoundError) as exc:
        planner.plan_query("Who founded Orbital Quantum Labs?")
    assert "Orbital Quantum Labs" in str(exc.value)


def test_q03_17_api_natural_query_asqc_telemetry_and_unsupported():
    from backend.app.api.v1.router import NaturalQueryRequest, execute_natural_query
    from backend.app.reasoning.gap_detector import KnowledgeGapDetector

    repo = _build_rich_repo()
    planner = NLQueryPlanner(repository=repo, llm_provider=ScriptedLLM("{}"))
    engine = BoundedReasoningEngine(repository=repo)
    answer_gen = GroundedAnswerGenerator()
    gap_detector = KnowledgeGapDetector(repository=repo)

    ans_ok = execute_natural_query(
        request=NaturalQueryRequest(question="Who worked on Project Prometheus without DOC_002?"),
        planner=planner,
        engine=engine,
        answer_gen=answer_gen,
        gap_detector=gap_detector,
    )
    assert ans_ok.status == "success"
    assert ans_ok.terminal_entities == ["Dr. Elena Mercer"]
    assert ans_ok.intent == QueryIntent.EVIDENCE_ABLATION.value
    assert ans_ok.planning_route == "DETERMINISTIC"
    assert ans_ok.claim_ids == ["c2"]

    ans_unsup = execute_natural_query(
        request=NaturalQueryRequest(question="Which organization had the largest total funding amount?"),
        planner=planner,
        engine=engine,
        answer_gen=answer_gen,
        gap_detector=gap_detector,
    )
    assert ans_unsup.status == "insufficient_evidence"
    assert ans_unsup.status_code == "UNSUPPORTED_CONSTRAINT"
    assert ans_unsup.planning_route == "UNSUPPORTED"


def test_q03_18_offline_nqc50_evaluation_sanity():
    from evaluation.query_eval import OfflineSentinelProvider, evaluate_nqc50_cases

    cases = json.loads(Path("datasets/benchmarks/nqc50.json").read_text(encoding="utf-8"))
    subset = [c for c in cases if c["case_id"] in ("NQC-001", "NQC-012", "NQC-026", "NQC-031", "NQC-045", "NQC-050")]
    res = evaluate_nqc50_cases(
        subset,
        llm_provider=OfflineSentinelProvider(),
        condition_name="sanity_check",
        enable_repair=True,
        legacy_eaqc_mode=False,
    )
    s = res["summary"]
    assert s["cases_evaluated"] == 6
    assert s["answer_exact_match"] == 1.0
    assert s["llm_calls_per_question"] == 0.0
    assert s["deterministic_routing_coverage"] == 1.0
