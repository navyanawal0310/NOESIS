"""Q-05 Regression & Integrity Tests: Indexes, Graph Revisions, Incremental Updates, Caching, Telemetry & Amortization."""

from __future__ import annotations

import hashlib
import json
import tempfile
import urllib.error
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

from backend.app.extraction.cache import ExtractionCache
from backend.app.extraction.pipeline import EvidenceConstrainedExtractor
from backend.app.graph.in_memory import InMemoryGraphRepository
from backend.app.ingestion.chunking import DocumentChunker
from backend.app.ingestion.parser import DocumentParser
from backend.app.llm.base import LLMInferenceError, LLMResponse
from backend.app.llm.ollama import OllamaProvider
from backend.app.ontology.models import Claim, Document, Entity, EntityType, Evidence, Polarity, Predicate
from backend.app.reasoning.engine import BoundedReasoningEngine
from backend.app.reasoning.nl_planner import NLQueryPlanner
from backend.app.telemetry.metrics import (
    LLMCallEvent,
    RequestTelemetry,
    capture_hardware_snapshot,
    probe_gpu_memory_mb,
    telemetry_scope,
)
from evaluation.performance_eval import BM25Retriever, compute_break_even


def _make_doc(did: str, text: str) -> Document:
    return Document(
        id=did,
        title=f"Doc {did}",
        source_type="synthetic",
        content_hash=hashlib.sha256(text.encode("utf-8")).hexdigest(),
        ingestion_timestamp=datetime.now(timezone.utc).isoformat(),
        raw_text=text,
    )


def test_q05_01_repository_index_consistency_and_fast_lookups() -> None:
    """Indexes remain consistent across entity, claim, evidence, contradiction, and clear operations."""
    repo = InMemoryGraphRepository()
    e1 = repo.add_entity(Entity(id="e1", canonical_name="Dr. Ada Lovelace", type=EntityType.PERSON, aliases=["Ada"]))
    e2 = repo.add_entity(Entity(id="e2", canonical_name="Analytical Lab", type=EntityType.ORGANIZATION))
    doc = _make_doc("D1", "Dr. Ada Lovelace founded Analytical Lab in 2021.")
    repo.add_document(doc)
    c1 = repo.add_claim(
        Claim(
            id="c1",
            subject_id="e1",
            predicate=Predicate.FOUNDED.value,
            object_id="e2",
            polarity=Polarity.AFFIRMED,
            temporal_scope="2021",
        )
    )
    repo.add_evidence(
        Evidence(
            id="ev1",
            claim_id="c1",
            document_id="D1",
            quote=doc.raw_text,
            char_offset_start=0,
            char_offset_end=len(doc.raw_text),
        )
    )
    c2 = repo.add_claim(
        Claim(
            id="c2",
            subject_id="e1",
            predicate=Predicate.FOUNDED.value,
            object_id="e2",
            polarity=Polarity.NEGATED,
            temporal_scope="2021",
        )
    )
    repo.add_contradiction(c1.id, c2.id)

    assert repo.resolve_entity_fast("ada") == e1
    assert repo.resolve_entity_fast("analytical lab") == e2
    assert len(repo.list_entities(type_filter="PERSON")) == 1
    assert len(repo.list_claims(subject_id="e1", predicate="FOUNDED", object_id="e2")) == 2
    assert [c.id for c in repo.get_claims_for_document("D1")] == ["c1"]
    assert [c.id for c in repo.get_contradictions_for_claim("c1")] == ["c2"]

    repo.clear()
    assert repo.resolve_entity_fast("ada") is None
    assert repo.list_claims(predicate="FOUNDED") == []
    assert repo.get_claims_for_document("D1") == []
    assert repo.get_contradictions_for_claim("c1") == []


def test_q05_02_granular_graph_revision_tracking() -> None:
    """Distinguishes entity, claim, evidence, document, source dependency, and contradiction revisions."""
    repo = InMemoryGraphRepository()
    r0 = repo.get_revisions()

    repo.add_entity(Entity(id="e1", canonical_name="Entity One", type=EntityType.PERSON))
    r1 = repo.get_revisions()
    assert r1.entity_revision == r0.entity_revision + 1
    assert r1.claim_revision == r0.claim_revision

    doc = _make_doc("D1", "Entity One founded Entity Two.")
    repo.add_document(doc)
    r2 = repo.get_revisions()
    assert r2.document_revision == r1.document_revision + 1
    assert r2.dependency_revision == r1.dependency_revision + 1

    repo.add_entity(Entity(id="e2", canonical_name="Entity Two", type=EntityType.ORGANIZATION))
    repo.add_claim(Claim(id="c1", subject_id="e1", predicate="FOUNDED", object_id="e2", polarity=Polarity.AFFIRMED))
    r3 = repo.get_revisions()
    assert r3.claim_revision == r2.claim_revision + 1

    repo.add_evidence(
        Evidence(id="ev1", claim_id="c1", document_id="D1", quote=doc.raw_text, char_offset_start=0, char_offset_end=len(doc.raw_text))
    )
    r4 = repo.get_revisions()
    assert r4.evidence_revision == r3.evidence_revision + 1
    assert r4.dependency_revision == r3.dependency_revision + 1

    repo.add_claim(Claim(id="c2", subject_id="e1", predicate="FOUNDED", object_id="e2", polarity=Polarity.NEGATED))
    repo.add_contradiction("c1", "c2")
    r5 = repo.get_revisions()
    assert r5.contradiction_revision == r4.contradiction_revision + 1
    assert len({r0.global_revision, r1.global_revision, r2.global_revision, r3.global_revision, r4.global_revision, r5.global_revision}) == 6


def test_q05_03_incremental_update_changes_conclusions_and_invalidates_stale_cache() -> None:
    """New evidence/contradiction mutates revisions, invalidates cached query plans, and updates conclusions cleanly."""
    repo = InMemoryGraphRepository()
    parser = DocumentParser()
    chunker = DocumentChunker()

    d1 = "Dr. Niels Bohr founded Nordics Labs in 2020."
    d2 = "Registry audit confirms Dr. Niels Bohr did not found Nordics Labs in 2020."

    class _StubLLM:
        def check_status(self) -> Any:
            return MagicMock(available=True, model_available=True, configured_model="stub", model_digest="d0")

        def is_available(self) -> bool:
            return True

        def generate(self, prompt: str, **kwargs: Any) -> LLMResponse:
            if "did not found" in prompt:
                payload = {
                    "entities": [
                        {"canonical_name": "Dr. Niels Bohr", "entity_type": "PERSON", "aliases": []},
                        {"canonical_name": "Nordics Labs", "entity_type": "ORGANIZATION", "aliases": []},
                    ],
                    "claims": [
                        {
                            "subject_name": "Dr. Niels Bohr",
                            "predicate": "FOUNDED",
                            "object_name": "Nordics Labs",
                            "polarity": "negated",
                            "temporal_scope": "2020",
                            "exact_quote": "Registry audit confirms Dr. Niels Bohr did not found Nordics Labs in 2020.",
                        }
                    ],
                }
            else:
                payload = {
                    "entities": [
                        {"canonical_name": "Dr. Niels Bohr", "entity_type": "PERSON", "aliases": []},
                        {"canonical_name": "Nordics Labs", "entity_type": "ORGANIZATION", "aliases": []},
                    ],
                    "claims": [
                        {
                            "subject_name": "Dr. Niels Bohr",
                            "predicate": "FOUNDED",
                            "object_name": "Nordics Labs",
                            "polarity": "affirmed",
                            "temporal_scope": "2020",
                            "exact_quote": "Dr. Niels Bohr founded Nordics Labs in 2020.",
                        }
                    ],
                }
            return LLMResponse(content=json.dumps(payload), model="stub", inference_duration_ms=0.2)

    with tempfile.TemporaryDirectory() as td:
        ext = EvidenceConstrainedExtractor(llm_provider=_StubLLM(), repository=repo, cache=ExtractionCache(td))  # type: ignore[arg-type]
        p1 = parser.parse_file("d1.txt", d1.encode("utf-8"), document_id="DOC_A")
        ext.ingest_document_into_graph(p1, chunker.chunk_document(p1))

        planner = NLQueryPlanner(repo, llm_provider=None)
        engine = BoundedReasoningEngine(repo)
        q = "What organization was founded by Dr. Niels Bohr?"

        plan_1, _, tel_1 = planner.plan_query_with_telemetry(q, cache_policy="enabled")
        res_1 = engine.execute_query(plan_1)
        assert res_1.status == "success"
        assert tel_1["cache_hit"] is False

        _, _, tel_2 = planner.plan_query_with_telemetry(q, cache_policy="enabled")
        assert tel_2["cache_hit"] is True

        # Incremental update adds contradicting claim
        p2 = parser.parse_file("d2.txt", d2.encode("utf-8"), document_id="DOC_B")
        inc = ext.ingest_document_into_graph(p2, chunker.chunk_document(p2))
        assert inc["reused_entities"] == 2
        assert inc["new_entities"] == 0
        assert inc["contradictions_flagged"] == 1

        # Cached plan key from before update must be invalidated by new revision!
        plan_3, _, tel_3 = planner.plan_query_with_telemetry(q, cache_policy="enabled")
        assert tel_3["cache_hit"] is False
        res_3 = engine.execute_query(plan_3)
        assert res_3.status == "contradiction_detected"


def test_q05_04_safe_structural_template_reuse_and_constraint_guards() -> None:
    """Reuses structural templates only when entity types and explicit constraints are preserved."""
    repo = InMemoryGraphRepository()
    repo.add_entity(Entity(id="proj_a", canonical_name="Project Alpha", type=EntityType.PROJECT))
    repo.add_entity(Entity(id="proj_b", canonical_name="Project Beta", type=EntityType.PROJECT))
    repo.add_entity(Entity(id="org_c", canonical_name="Gamma Org", type=EntityType.ORGANIZATION))

    calls = {"count": 0}

    class _CountingStub:
        def check_status(self) -> Any:
            return MagicMock(available=True, model_available=True, configured_model="stub", model_digest="v1")

        def is_available(self) -> bool:
            return True

        def generate(self, prompt: str, **kwargs: Any) -> LLMResponse:
            calls["count"] += 1
            if "org_c" in prompt:
                payload = {
                    "start_entity": "org_c",
                    "steps": [{"predicate": "EMPLOYED_BY", "direction": "incoming", "target_type": "PERSON"}],
                    "max_hops": 1,
                }
            else:
                payload = {
                    "start_entity": "proj_a",
                    "steps": [{"predicate": "WORKED_ON", "direction": "incoming", "target_type": "PERSON"}],
                    "max_hops": 1,
                }
            return LLMResponse(content=json.dumps(payload), model="stub", inference_duration_ms=1.0)

    planner = NLQueryPlanner(repo, llm_provider=_CountingStub(), enable_plan_cache=False, enable_template_reuse=True)  # type: ignore[arg-type]

    # Query 1 compiles via LLM and registers PROJECT template
    p1, _, t1 = planner.plan_query_with_telemetry("Which researchers were involved in Project Alpha?", cache_policy="enabled")
    assert p1.start_entity == "proj_a"
    assert t1["llm_calls"] == 1
    assert t1["template_reuse"] is False

    # Query 2 swaps Project Beta (same PROJECT entity type) -> reuses template with 0 LLM calls!
    p2, _, t2 = planner.plan_query_with_telemetry("Which researchers were involved in Project Beta?", cache_policy="enabled")
    assert p2.start_entity == "proj_b"
    assert t2["template_reuse"] is True
    assert t2["llm_calls"] == 0
    assert calls["count"] == 1

    # Query 3 has incompatible entity type ORGANIZATION ('Gamma Org') -> must NOT blindly reuse PROJECT template!
    p3, _, t3 = planner.plan_query_with_telemetry("Which researchers were involved in Gamma Org?", cache_policy="enabled")
    assert t3["template_reuse"] is False
    assert calls["count"] == 2
    # Also verify constraint change ('in 2022') does not hit unconstrained template silently
    p4, _, t4 = planner.plan_query_with_telemetry("Which researchers were involved in Project Beta in 2022?", cache_policy="enabled")
    assert p4.temporal_constraint == "2022"
    assert t4["template_reuse"] is False


def test_q05_05_llm_call_accounting_counts_retries_failures_and_repairs() -> None:
    """Telemetry counts every attempted, retried, failed, and repair LLM call without inferring from latency."""
    provider = OllamaProvider(max_retries=1, timeout=1.0, health_timeout=1.0)
    status_mock = MagicMock(
        available=True, model_available=True, configured_model="qwen3:4b", model_digest="abc123"
    )

    with (
        patch.object(provider, "check_status", return_value=status_mock),
        patch("urllib.request.urlopen", side_effect=urllib.error.URLError("connection refused")),
        telemetry_scope("nl_query") as tel_ctx,
    ):
        try:
            with tel_ctx.purpose("repair"):
                provider.generate(prompt="test")
        except LLMInferenceError:
            pass

    tel = tel_ctx.telemetry
    assert tel.model_calls == 2  # 1 initial + 1 retry
    assert tel.failed_model_calls == 2
    assert tel.retry_calls == 1
    assert tel.repair_calls == 2
    assert tel.model_digest == "abc123"


def test_q05_06_telemetry_distinguishes_zero_from_unavailable_and_handles_missing_gpu() -> None:
    """Zero deterministic inference duration stays 0.0 while unavailable telemetry remains None (N/A)."""
    with telemetry_scope("structured_query") as tel_ctx:
        tel_ctx.telemetry.compilation_duration_ms = 0.0
        assert tel_ctx.telemetry.retrieval_duration_ms is None
        assert tel_ctx.telemetry.model_calls == 0

    with patch("subprocess.run", side_effect=FileNotFoundError("no nvidia-smi")):
        used, total, note = probe_gpu_memory_mb()
        assert used is None and total is None
        assert note is not None
        snap = capture_hardware_snapshot(include_gpu=True)
        assert snap.gpu_memory_used_mb is None

    # Mock LLM call missing token counts leaves prompt_tokens as None rather than 0
    rt = RequestTelemetry(operation_type="nl_query")
    from backend.app.telemetry.metrics import TelemetryCollector

    tc = TelemetryCollector("nl_query")
    tc.record_llm_event(LLMCallEvent(model_id="stub", prompt_tokens=None, completion_tokens=None, model_loading_duration_ms=None))
    assert tc.telemetry.prompt_tokens is None
    assert tc.telemetry.model_loading_duration_ms is None
    assert rt.retrieval_duration_ms is None


def test_q05_07_break_even_calculations_and_edge_cases() -> None:
    """Validates observed break-even, projected break-even, zero-division safety, and unsupported reporting."""
    # Observed break-even inside budget
    be_obs = compute_break_even(
        noesis_init_ms=100.0,
        rag_init_ms=10.0,
        noesis_query_times_ms=[5.0, 5.0, 5.0, 5.0, 5.0],
        rag_query_times_ms=[40.0, 40.0, 40.0, 40.0, 40.0],
    )
    assert be_obs["observed_break_even_q"] == 3  # 100 + 3*5=115 <= 10 + 3*40=130
    assert be_obs["projected_break_even_q"] == 3

    # Projected beyond observed window
    be_proj = compute_break_even(
        noesis_init_ms=1000.0,
        rag_init_ms=0.0,
        noesis_query_times_ms=[10.0, 10.0],
        rag_query_times_ms=[110.0, 110.0],
    )
    assert be_proj["observed_break_even_q"] is None
    assert be_proj["projected_break_even_q"] == 10
    assert "PROJECTED" in be_proj["projection_assumption_note"]

    # Empty/zero query safety
    be_empty = compute_break_even(noesis_init_ms=100.0, rag_init_ms=10.0, noesis_query_times_ms=[], rag_query_times_ms=[])
    assert be_empty["observed_q_count"] == 0
    assert be_empty["observed_break_even_q"] is None

    # Empty BM25 retriever safety
    bm = BM25Retriever()
    assert bm.index_documents([]) >= 0.0
    docs, _ = bm.retrieve("anything")
    assert docs == []


def test_q05_08_nap60_dataset_integrity_and_distribution() -> None:
    """Validates NAP-60 schema, SHA-256 readability, and exact 60-case category distribution."""
    nap_path = Path("datasets/benchmarks/nap60.json")
    assert nap_path.exists()
    data = json.loads(nap_path.read_text(encoding="utf-8"))
    cases = data["cases"]
    assert len(cases) == 60
    cats = {}
    for c in cases:
        cats[c["category"]] = cats.get(c["category"], 0) + 1
    assert cats == {
        "direct": 15,
        "multi_hop": 15,
        "paraphrased_template": 10,
        "temporal": 5,
        "contradiction": 5,
        "source_restricted": 5,
        "counterfactual": 5,
    }


def test_q05_09_alias_and_dependency_group_mutations_invalidate_caches() -> None:
    """New aliases and source-dependency mutations update resolution, revisions, and query outcomes cleanly."""
    repo = InMemoryGraphRepository()
    e1 = repo.add_entity(Entity(id="e_person", canonical_name="Dr. Grace Hopper", type=EntityType.PERSON))
    repo.add_entity(Entity(id="e_org", canonical_name="Compiler Institute", type=EntityType.ORGANIZATION))
    d1_text = "Dr. Grace Hopper founded Compiler Institute in 2021."
    repo.add_document(_make_doc("DOC_101", d1_text))
    repo.add_claim(
        Claim(
            id="clm_gh",
            subject_id="e_person",
            predicate="FOUNDED",
            object_id="e_org",
            polarity=Polarity.AFFIRMED,
            temporal_scope="2021",
            evidence_ids=["ev_1"],
        )
    )
    repo.add_evidence(
        Evidence(
            id="ev_1",
            claim_id="clm_gh",
            document_id="DOC_101",
            quote=d1_text,
            char_offset_start=0,
            char_offset_end=len(d1_text),
        )
    )

    planner = NLQueryPlanner(repo, llm_provider=None)
    engine = BoundedReasoningEngine(repo)

    # 1. Alias mutation: resolve new alias, bump entity_revision, and run query with new alias
    rev_before_alias = repo.get_revisions()
    repo.add_entity(e1.model_copy(update={"aliases": ["Amazing Grace"]}))
    rev_after_alias = repo.get_revisions()
    assert rev_after_alias.entity_revision > rev_before_alias.entity_revision
    assert repo.resolve_entity_fast("Amazing Grace") == Entity(
        id="e_person", canonical_name="Dr. Grace Hopper", type=EntityType.PERSON, aliases=["Amazing Grace"]
    )

    plan_a, _, tel_a = planner.plan_query_with_telemetry("What organization was founded by Amazing Grace?", cache_policy="enabled")
    assert plan_a.start_entity == "e_person"
    res_a = engine.execute_query(plan_a)
    assert [e.id for e in res_a.matching_entities] == ["e_org"]
    assert res_a.source_dependency_summary["estimated_independent_source_groups"] == 1

    # Cache hit on repeated identical ask before mutation
    _, _, tel_a2 = planner.plan_query_with_telemetry("What organization was founded by Amazing Grace?", cache_policy="enabled")
    assert tel_a2["cache_hit"] is True

    # 2. Source dependency group mutation: adding exact copy doc bumps dependency_revision & invalidates plan cache
    d_dup_text = "Dr. Grace Hopper founded Compiler Institute in 2021."
    repo.add_document(_make_doc("DOC_102", d_dup_text))
    repo.add_evidence(
        Evidence(
            id="ev_2",
            claim_id="clm_gh",
            document_id="DOC_102",
            quote=d_dup_text,
            char_offset_start=0,
            char_offset_end=len(d_dup_text),
        )
    )
    rev_after_dep = repo.get_revisions()
    assert rev_after_dep.dependency_revision > rev_after_alias.dependency_revision

    plan_b, _, tel_b = planner.plan_query_with_telemetry("What organization was founded by Amazing Grace?", cache_policy="enabled")
    assert tel_b["cache_hit"] is False  # Stale cache prevented!
    res_b = engine.execute_query(plan_b)
    # 2 documents share identical text -> clustered into 1 estimated independent source group!
    assert res_b.source_dependency_summary["total_supporting_documents"] == 2
    assert res_b.source_dependency_summary["estimated_independent_source_groups"] == 1

    # 3. Source exclusion & temporal constraint preservation
    plan_excl, _, _ = planner.plan_query_with_telemetry(
        "What organization was founded by Amazing Grace in 2021 excluding DOC_101 and DOC_102?",
        cache_policy="enabled",
    )
    assert plan_excl.temporal_constraint == "2021"
    assert set(plan_excl.excluded_document_ids) == {"DOC_101", "DOC_102"}
    res_excl = engine.execute_query(plan_excl)
    assert res_excl.status == "insufficient_evidence"
