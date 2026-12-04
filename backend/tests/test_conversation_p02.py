"""Tests for P-02 conversational resolution, constraint preservation, and detailed path serialization."""

from fastapi import HTTPException

from backend.app.api.v1.router import NaturalQueryRequest, execute_natural_query
from backend.app.llm.base import BaseLLMProvider, LLMResponse, LLMStatus
from backend.app.reasoning.answer_generator import GroundedAnswerGenerator
from backend.app.reasoning.conversation import (
    ConversationContextInput,
    apply_conversation_constraints_to_plan,
    resolve_conversational_question,
)
from backend.app.reasoning.gap_detector import KnowledgeGapDetector
from backend.app.reasoning.nl_planner import NLQueryPlanner


class _OfflineMockLLM(BaseLLMProvider):
    def check_status(self) -> LLMStatus:
        return LLMStatus(
            available=False,
            provider_name="mock-ollama",
            base_url="http://127.0.0.1:11434",
            configured_model="qwen3:4b",
            installed_models=[],
            model_available=False,
        )

    def generate(self, prompt: str, system_prompt=None, schema=None, temperature=None, max_tokens=None) -> LLMResponse:
        raise HTTPException(status_code=503, detail="Offline")


def test_conversational_pronoun_and_org_resolution(seeded_repository):
    """Unambiguous person & organization references resolve deterministically to exact entity names."""
    ctx_person = ConversationContextInput(
        focused_entity_id="ent_marcus_chen",
        focused_entity_name="Dr. Marcus Chen",
        previous_answer_entity_ids=["ent_marcus_chen"],
        previous_question="Who worked on Project Prometheus?",
    )
    res_org = resolve_conversational_question(
        "What organization did he found?",
        ctx_person,
        seeded_repository,
    )
    assert res_org.needs_clarification is False
    assert res_org.used_context is True
    assert "Dr. Marcus Chen" in res_org.resolved_question

    ctx_org = ConversationContextInput(
        focused_entity_id="ent_synapse_bio",
        focused_entity_name="Synapse Bio",
        previous_answer_entity_ids=["ent_synapse_bio"],
        previous_question="What organization did Dr. Marcus Chen found?",
    )
    res_tech = resolve_conversational_question(
        "What technology did that organization develop?",
        ctx_org,
        seeded_repository,
    )
    assert res_tech.needs_clarification is False
    assert "Synapse Bio" in res_tech.resolved_question


def test_conversational_ambiguity_triggers_clarification(seeded_repository):
    """When multiple candidate entities share context without a single focused entity, clarification is requested."""
    ctx_ambig = ConversationContextInput(
        focused_entity_id=None,
        previous_answer_entity_ids=["ent_marcus_chen", "ent_elena_rostova"],
        previous_question="Who collaborated in AI research?",
    )
    res = resolve_conversational_question(
        "What organization did she found?",
        ctx_ambig,
        seeded_repository,
    )
    assert res.needs_clarification is True
    assert len(res.clarification_candidates) == 2
    assert "Dr. Marcus Chen" in res.clarification_candidates
    assert "Dr. Elena Rostova" in res.clarification_candidates


def test_conversational_constraint_preservation_and_source_isolation(seeded_repository):
    """Explicit source exclusions, allowed documents, and temporal scopes persist across turns."""
    query_planner = NLQueryPlanner(repository=seeded_repository, llm_provider=_OfflineMockLLM())
    ctx = ConversationContextInput(
        focused_entity_id="ent_synapse_bio",
        previous_answer_entity_ids=["ent_synapse_bio"],
        source_document_ids=["DOC_001", "DOC_002"],
        excluded_document_ids=["DOC_002"],
        temporal_constraint="2021-2023",
    )
    res = resolve_conversational_question(
        "What technology did that organization develop?",
        ctx,
        seeded_repository,
    )
    assert res.applied_excluded_document_ids == ["DOC_002"]
    assert res.applied_temporal_constraint == "2021-2023"

    base_plan = query_planner.plan_query(res.resolved_question)
    merged_plan = apply_conversation_constraints_to_plan(base_plan, res)
    assert "DOC_002" in merged_plan.excluded_document_ids
    assert "DOC_002" not in merged_plan.source_document_ids
    assert "DOC_001" in merged_plan.source_document_ids
    assert merged_plan.temporal_constraint == "2021-2023"


def test_conversational_thread_isolation_and_temporal_shift(seeded_repository):
    """Thread B context never leaks Thread A's focused entity, and shorthand temporal follow-ups rewrite cleanly."""
    ctx_a = ConversationContextInput(
        focused_entity_id="ent_marcus_chen",
        previous_question="Who did Dr. Marcus Chen work with in 2021?",
    )
    res_a = resolve_conversational_question("What about 2023?", ctx_a, seeded_repository)
    assert res_a.used_context is True
    assert res_a.applied_temporal_constraint == "2023"
    assert "2023" in res_a.resolved_question

    ctx_b = ConversationContextInput(
        focused_entity_id="ent_synapse_bio",
        previous_answer_entity_ids=["ent_synapse_bio"],
        previous_question="Who founded Synapse Bio?",
    )
    res_b = resolve_conversational_question(
        "What technology did that organization develop?",
        ctx_b,
        seeded_repository,
    )
    assert "Synapse Bio" in res_b.resolved_question
    assert "Marcus Chen" not in res_b.resolved_question


def test_natural_query_endpoint_with_context_and_offline_deterministic_fallback(
    seeded_repository, reasoning_engine
):
    """Deterministic follow-ups execute cleanly even when Ollama is offline when flag enabled, and serialize paths_detail."""
    offline_llm = _OfflineMockLLM()
    planner = NLQueryPlanner(repository=seeded_repository, llm_provider=offline_llm)
    answer_gen = GroundedAnswerGenerator(llm_provider=offline_llm)
    gap_detector = KnowledgeGapDetector(repository=seeded_repository)

    # First question via deterministic compilation
    req1 = NaturalQueryRequest(
        question="What technology was developed by the organization founded by the researcher who worked on Project Prometheus?",
        allow_deterministic_when_offline=True,
    )
    ans1 = execute_natural_query(
        request=req1,
        planner=planner,
        engine=reasoning_engine,
        answer_gen=answer_gen,
        gap_detector=gap_detector,
    )
    assert ans1.status_code in ("SUCCESS", "CONTRADICTION_DETECTED")
    assert len(ans1.paths_detail) >= 1
    assert len(ans1.evidence_records) >= 1
    assert ans1.paths_detail[0]["segments"][0]["from_entity_id"]

    # Follow-up question with conversational context ("Which sources support that?")
    req2 = NaturalQueryRequest(
        question="Which sources support that?",
        context=ConversationContextInput(
            focused_entity_id="ent_tech_synaptic_core",
            focused_entity_name="Synaptic Core Engine",
            previous_answer_entity_ids=["ent_tech_synaptic_core"],
            previous_question=req1.question,
        ),
        allow_deterministic_when_offline=True,
    )
    ans2 = execute_natural_query(
        request=req2,
        planner=planner,
        engine=reasoning_engine,
        answer_gen=answer_gen,
        gap_detector=gap_detector,
    )
    assert ans2.context_resolution is not None
    assert ans2.context_resolution["used_context"] is True
    assert ans2.context_resolution["is_source_verification_followup"] is True
    assert len(ans2.supporting_document_ids) >= 1
    assert len(ans2.paths_detail) >= 1
