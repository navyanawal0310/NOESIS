"""End-to-End Real-World Research Validation Runner (Condition A Oracle + Condition B Extracted).

Evaluates the frozen NOESIS neuro-symbolic architecture (Q-01 through Q-05.1) over unseen
real-world corpora and the frozen NRW-60 benchmark, supporting resumable per-document and
per-question checkpointing, dev smoke testing, Wilson 95% score intervals, earliest-contributor
error attribution, and R-02 baseline interoperability.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import statistics
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.app.config import settings
from backend.app.extraction.cache import ExtractionCache
from backend.app.extraction.pipeline import EvidenceConstrainedExtractor
from backend.app.extraction.resolution import normalize_variant_key
from backend.app.extraction.validator import validate_evidence_quotation
from backend.app.graph.in_memory import InMemoryGraphRepository
from backend.app.ingestion.chunking import DocumentChunker
from backend.app.ingestion.parser import DocumentParser
from backend.app.llm.base import BaseLLMProvider
from backend.app.llm.ollama import OllamaProvider
from backend.app.ontology.models import Claim, Document, Entity, EntityType, Evidence, Polarity
from backend.app.ontology.temporal import normalize_temporal_expression, temporal_scope_satisfies
from backend.app.reasoning.ablation import evaluate_evidence_ablation
from backend.app.reasoning.answer_generator import GroundedAnswerGenerator
from backend.app.reasoning.engine import BoundedReasoningEngine
from backend.app.reasoning.models import CompilationRoute, ReasoningResult, StructuredQueryPlan
from backend.app.reasoning.nl_planner import (
    AmbiguousEntityError,
    EntityNotFoundError,
    LLMInferenceError,
    LLMUnavailableError,
    NLQueryPlanner,
    QueryPlanningError,
)
from backend.app.telemetry.metrics import telemetry_scope

DEFAULT_MANIFEST = ROOT_DIR / "datasets" / "real_world" / "source_manifest.json"
DEFAULT_ANNOTATIONS = ROOT_DIR / "datasets" / "real_world" / "reference_annotations.json"
DEFAULT_BENCHMARK = ROOT_DIR / "datasets" / "benchmarks" / "nrw60.json"
SMOKE_MANIFEST = ROOT_DIR / "datasets" / "real" / "manifest.json"
RESULTS_ROOT = ROOT_DIR / "evaluation" / "results"

ERROR_CATEGORIES = [
    "DOCUMENT_PARSING",
    "ENTITY_EXTRACTION",
    "ENTITY_RESOLUTION",
    "RELATIONSHIP_EXTRACTION",
    "EVIDENCE_VALIDATION",
    "TEMPORAL_EXTRACTION",
    "QUERY_ANCHORING",
    "QUERY_COMPILATION",
    "CONSTRAINT_LOSS",
    "GRAPH_REASONING",
    "CONTRADICTION_CLASSIFICATION",
    "SOURCE_ABLATION",
    "ANSWER_RENDERING",
    "INFRASTRUCTURE_FAILURE",
    "UNSUPPORTED_ONTOLOGY",
]


def _sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _git_head() -> str:
    try:
        res = subprocess.run(
            ["git", "rev-parse", "HEAD"],
            cwd=str(ROOT_DIR),
            capture_output=True,
            text=True,
            check=True,
        )
        return res.stdout.strip()
    except Exception:
        return "unknown"


def wilson_ci(hits: int, n: int, z: float = 1.959963984540054) -> Tuple[float, float, float]:
    """Computes proportion and Wilson 95% score interval [low, high]."""
    if n <= 0:
        return 0.0, 0.0, 0.0
    p = hits / n
    denom = 1.0 + (z * z) / n
    center = (p + (z * z) / (2.0 * n)) / denom
    half = (z * math.sqrt((p * (1.0 - p) + (z * z) / (4.0 * n)) / n)) / denom
    return round(p, 4), round(max(0.0, center - half), 4), round(min(1.0, center + half), 4)


def _norm(text: str) -> str:
    return normalize_variant_key(text or "")


def _build_alias_lookup(ref_annotations: Optional[Dict[str, Any]]) -> Dict[str, str]:
    """Maps normalized surface/alias names to normalized canonical entity names."""
    lookup: Dict[str, str] = {}
    if not ref_annotations:
        return lookup
    for ent in ref_annotations.get("entities", []):
        canon = _norm(ent["canonical_name"])
        lookup[canon] = canon
        for alias in ent.get("aliases", []):
            ak = _norm(alias)
            if ak:
                lookup[ak] = canon
    return lookup


def _canonicalize_answer(name: str, alias_lookup: Dict[str, str]) -> str:
    n = _norm(name)
    return alias_lookup.get(n, n)


def build_oracle_repository(
    manifest: Dict[str, Any],
    ref_annotations: Dict[str, Any],
) -> InMemoryGraphRepository:
    """Populates InMemoryGraphRepository directly from reference annotations and authentic corpus texts."""
    repo = InMemoryGraphRepository()

    # 1. Load exact authentic raw documents through DocumentParser
    for doc_meta in manifest["documents"]:
        did = doc_meta["document_id"]
        local_path = ROOT_DIR / doc_meta["local_path"]
        raw_bytes = local_path.read_bytes()
        parsed = DocumentParser.parse_file(
            filename=local_path.name,
            content_bytes=raw_bytes,
            document_id=did,
            corpus=manifest.get("corpus_id", "real_world"),
        )
        repo.add_document(
            Document(
                id=did,
                title=doc_meta["title"],
                source_type=parsed.source_type,
                publication_date=doc_meta.get("publication_date"),
                source_uri=doc_meta.get("source_url"),
                content_hash=parsed.content_hash,
                ingestion_timestamp=parsed.ingestion_timestamp,
                raw_text=parsed.raw_text,
                metadata={"domain": doc_meta.get("domain"), "oracle_condition": True},
            )
        )

    # 2. Load canonical entities
    for ent in ref_annotations["entities"]:
        repo.add_entity(
            Entity(
                id=ent["id"],
                canonical_name=ent["canonical_name"],
                type=EntityType(ent["type"]),
                aliases=list(ent.get("aliases", [])),
            )
        )

    # 3. Load claims first, then verified verbatim evidence spans
    for cl in ref_annotations["claims"]:
        repo.add_claim(
            Claim(
                id=cl["id"],
                subject_id=cl["subject_id"],
                predicate=cl["predicate"],
                object_id=cl["object_id"],
                polarity=Polarity(cl.get("polarity", "affirmed")),
                temporal_scope=cl.get("temporal_scope"),
                confidence=float(cl.get("confidence", 1.0)),
                evidence_ids=[],
                modality=cl.get("modality", "certain"),
            )
        )

    for ev in ref_annotations["evidence_records"]:
        doc = repo.get_document(ev["document_id"])
        assert doc is not None, f"Missing document {ev['document_id']} for oracle evidence {ev['id']}"
        start = int(ev["char_offset_start"])
        end = int(ev["char_offset_end"])
        assert doc.raw_text[start:end] == ev["quote"], (
            f"Oracle quote offset mismatch on {ev['id']} in {ev['document_id']}"
        )
        repo.add_evidence(
            Evidence(
                id=ev["id"],
                claim_id=ev["claim_id"],
                document_id=ev["document_id"],
                quote=ev["quote"],
                char_offset_start=start,
                char_offset_end=end,
                confidence=float(ev.get("confidence", 1.0)),
                modality=ev.get("modality", "certain"),
            )
        )

    return repo


def _serialize_doc_graph_delta(
    doc: Document,
    entities: List[Entity],
    claims: List[Claim],
    evidence_list: List[Evidence],
    ingestion_summary: Dict[str, Any],
    elapsed_ms: float,
) -> Dict[str, Any]:
    return {
        "document": doc.model_dump(mode="json"),
        "entities": [e.model_dump(mode="json") for e in entities],
        "claims": [c.model_dump(mode="json") for c in claims],
        "evidence": [ev.model_dump(mode="json") for ev in evidence_list],
        "ingestion_summary": ingestion_summary,
        "elapsed_ms": elapsed_ms,
    }


def _replay_doc_delta_into_repo(repo: InMemoryGraphRepository, delta: Dict[str, Any]) -> None:
    repo.add_document(Document.model_validate(delta["document"]))
    for ent in delta["entities"]:
        repo.add_entity(Entity.model_validate(ent))
    for cl in delta["claims"]:
        c_obj = Claim.model_validate(cl)
        c_copy = c_obj.model_copy(update={"evidence_ids": []})
        repo.add_claim(c_copy)
    for ev in delta["evidence"]:
        repo.add_evidence(Evidence.model_validate(ev))


def build_or_resume_extracted_repository(
    manifest: Dict[str, Any],
    llm_provider: BaseLLMProvider,
    output_dir: Path,
    resume: bool = False,
) -> Tuple[InMemoryGraphRepository, List[Dict[str, Any]], Dict[str, Any]]:
    """Ingests corpus documents chronologically using live NOESIS pipeline with per-doc checkpointing."""
    repo = InMemoryGraphRepository()
    cache_dir = output_dir / "extraction_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    doc_ckpt_dir = output_dir / "checkpoints" / "docs"
    doc_ckpt_dir.mkdir(parents=True, exist_ok=True)

    cache = ExtractionCache(cache_dir=str(cache_dir))
    extractor = EvidenceConstrainedExtractor(
        llm_provider=llm_provider,
        repository=repo,
        cache=cache,
        adaptive_mode=True,
    )
    chunker = DocumentChunker()

    doc_reports: List[Dict[str, Any]] = []
    total_llm_calls = 0
    total_prompt_tokens = 0
    total_completion_tokens = 0
    total_latency_ms = 0.0
    total_rejected = 0
    docs_resumed = 0
    docs_ingested_fresh = 0

    for doc_meta in manifest["documents"]:
        did = doc_meta["document_id"]
        ckpt_path = doc_ckpt_dir / f"{did}.json"
        if resume and ckpt_path.exists():
            delta = json.loads(ckpt_path.read_text(encoding="utf-8"))
            _replay_doc_delta_into_repo(repo, delta)
            summary = delta.get("ingestion_summary", {})
            elapsed_ms = float(delta.get("elapsed_ms", 0.0))
            docs_resumed += 1
        else:
            local_path = ROOT_DIR / doc_meta["local_path"]
            raw_bytes = local_path.read_bytes()
            parsed = DocumentParser.parse_file(
                filename=local_path.name,
                content_bytes=raw_bytes,
                document_id=did,
                corpus=manifest.get("corpus_id", "real_world"),
            )
            doc_obj = Document(
                id=did,
                title=doc_meta["title"],
                source_type=parsed.source_type,
                publication_date=doc_meta.get("publication_date"),
                source_uri=doc_meta.get("source_url"),
                content_hash=parsed.content_hash,
                ingestion_timestamp=parsed.ingestion_timestamp,
                raw_text=parsed.raw_text,
                metadata={"domain": doc_meta.get("domain")},
            )
            repo.add_document(doc_obj)
            chunks = chunker.chunk_document(parsed)

            before_ev_ids = set(repo.evidence.keys())
            before_ent_ids = set(repo.entities.keys())
            ingestion_error: Optional[str] = None
            ingestion_error_type: Optional[str] = None
            with telemetry_scope("extraction", include_gpu=True, repo=repo) as tel_ctx:
                t0 = time.perf_counter()
                try:
                    summary = extractor.ingest_document_into_graph(parsed, chunks)
                except Exception as exc:
                    ingestion_error_type = type(exc).__name__
                    ingestion_error = str(exc)
                    summary = {
                        "document_id": did,
                        "status": "failed",
                        "error_type": ingestion_error_type,
                        "error": ingestion_error,
                        "entities_created": 0,
                        "claims_created": 0,
                        "claims_rejected": 0,
                        "llm_calls": 0,
                        "cache_hits": 0,
                    }
                elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            tel = tel_ctx.telemetry
            summary["telemetry_model_calls"] = int(tel.model_calls or 0)
            summary["telemetry_failed_model_calls"] = int(tel.failed_model_calls or 0)
            summary["telemetry_retry_calls"] = int(tel.retry_calls or 0)
            summary["telemetry_prompt_tokens"] = int(tel.prompt_tokens or 0)
            summary["telemetry_completion_tokens"] = int(tel.completion_tokens or 0)

            new_evs = [repo.evidence[eid] for eid in sorted(set(repo.evidence.keys()) - before_ev_ids)]
            touched_claim_ids = {ev.claim_id for ev in new_evs}
            touched_claims = [repo.claims[cid] for cid in sorted(touched_claim_ids) if cid in repo.claims]
            touched_ent_ids: Set[str] = set(repo.entities.keys()) - before_ent_ids
            for cl in touched_claims:
                touched_ent_ids.add(cl.subject_id)
                touched_ent_ids.add(cl.object_id)
            touched_entities = [repo.entities[eid] for eid in sorted(touched_ent_ids) if eid in repo.entities]

            delta = _serialize_doc_graph_delta(
                doc=doc_obj,
                entities=touched_entities,
                claims=touched_claims,
                evidence_list=new_evs,
                ingestion_summary=summary,
                elapsed_ms=elapsed_ms,
            )
            delta["ingestion_status"] = "failed" if ingestion_error else "ok"
            delta["error_type"] = ingestion_error_type
            delta["error"] = ingestion_error
            ckpt_path.write_text(json.dumps(delta, indent=2, ensure_ascii=False), encoding="utf-8")
            docs_ingested_fresh += 1

        llm_calls = int(summary.get("telemetry_model_calls", summary.get("llm_calls", 0)))
        rejected = int(summary.get("claims_rejected", 0) or summary.get("rejected_claims", 0) or 0)
        p_tok = int(summary.get("telemetry_prompt_tokens", 0))
        c_tok = int(summary.get("telemetry_completion_tokens", 0))

        total_llm_calls += llm_calls
        total_prompt_tokens += p_tok
        total_completion_tokens += c_tok
        total_latency_ms += elapsed_ms
        total_rejected += rejected

        doc_reports.append({
            "document_id": did,
            "domain": doc_meta.get("domain"),
            "title": doc_meta.get("title"),
            "ingestion_status": "failed" if summary.get("error") else "ok",
            "error_type": summary.get("error_type"),
            "error": summary.get("error"),
            "elapsed_ms": elapsed_ms,
            "llm_calls": llm_calls,
            "prompt_tokens": p_tok,
            "completion_tokens": c_tok,
            "claims_created": summary.get("claims_created", 0),
            "entities_created": summary.get("entities_created", 0),
            "claims_rejected": rejected,
            "cache_hits": summary.get("cache_hits", 0),
            "summary": summary,
        })

    failed_docs = [r["document_id"] for r in doc_reports if r["ingestion_status"] == "failed"]
    agg = {
        "total_documents": len(doc_reports),
        "failed_documents": failed_docs,
        "failed_document_count": len(failed_docs),
        "docs_resumed_from_checkpoint": docs_resumed,
        "docs_ingested_fresh": docs_ingested_fresh,
        "total_entities": len(repo.list_entities()),
        "total_claims": len(repo.list_claims()),
        "total_evidence": len(repo.evidence),
        "total_llm_calls": total_llm_calls,
        "total_prompt_tokens": total_prompt_tokens,
        "total_completion_tokens": total_completion_tokens,
        "total_ingestion_time_ms": round(total_latency_ms, 2),
        "mean_doc_latency_ms": round(total_latency_ms / max(1, len(doc_reports)), 2),
        "total_claims_rejected": total_rejected,
    }
    return repo, doc_reports, agg


def evaluate_extracted_graph_quality(
    repo: InMemoryGraphRepository,
    ref_annotations: Dict[str, Any],
) -> Dict[str, Any]:
    """Evaluates extracted repository against independent reference annotations (RQ1 / RQ3)."""
    alias_lookup = _build_alias_lookup(ref_annotations)
    ent_by_id = {e.id: e for e in repo.list_entities()}

    # Corpus-level entity evaluation (canonicalized via reference alias lookup)
    pred_ent_norms = {_canonicalize_answer(e.canonical_name, alias_lookup) for e in ent_by_id.values()}
    # Also include aliases extracted directly on entities for fair resolution credit
    pred_resolved_keys: Set[str] = set()
    for e in ent_by_id.values():
        pred_resolved_keys.add(_canonicalize_answer(e.canonical_name, alias_lookup))
        for al in e.aliases:
            pred_resolved_keys.add(_canonicalize_answer(al, alias_lookup))

    exp_entities = ref_annotations.get("entities", [])
    exp_ent_norms = {_norm(e["canonical_name"]) for e in exp_entities}

    ent_tp = len(pred_ent_norms & exp_ent_norms)
    ent_fp = len(pred_ent_norms - exp_ent_norms)
    ent_fn = len(exp_ent_norms - pred_ent_norms)
    ent_p = ent_tp / max(1, ent_tp + ent_fp)
    ent_r = ent_tp / max(1, ent_tp + ent_fn)
    ent_f1 = (2 * ent_p * ent_r / (ent_p + ent_r)) if (ent_p + ent_r) > 0 else 0.0
    res_hits = sum(1 for en in exp_ent_norms if en in pred_resolved_keys)

    # Quote & offset validity across ALL extracted evidence
    quote_total = 0
    quote_valid = 0
    offset_valid = 0
    for ev in repo.evidence.values():
        doc = repo.get_document(ev.document_id)
        if not doc:
            continue
        quote_total += 1
        vq = validate_evidence_quotation(doc.raw_text, ev.quote, ev.char_offset_start, ev.char_offset_end)
        if vq.is_valid:
            quote_valid += 1
        if doc.raw_text[ev.char_offset_start : ev.char_offset_end] == ev.quote:
            offset_valid += 1

    # Corpus-level relationship/claim matching
    pred_claims = repo.list_claims()
    exp_claims = ref_annotations.get("claims", [])
    ref_ent_by_id = {e["id"]: e for e in exp_entities}

    def _claim_key(subj: str, pred: str, obj: str) -> Tuple[str, str, str]:
        return (_canonicalize_answer(subj, alias_lookup), pred.strip().upper(), _canonicalize_answer(obj, alias_lookup))

    matched_exp: Set[int] = set()
    rel_tp = 0
    pol_hits = 0
    temp_total = 0
    temp_hits = 0
    mod_hits = 0

    for pc in pred_claims:
        s_name = ent_by_id[pc.subject_id].canonical_name if pc.subject_id in ent_by_id else pc.subject_id
        o_name = ent_by_id[pc.object_id].canonical_name if pc.object_id in ent_by_id else pc.object_id
        pk = _claim_key(s_name, pc.predicate, o_name)

        hit_idx = None
        for idx, ec in enumerate(exp_claims):
            if idx in matched_exp:
                continue
            es_name = ref_ent_by_id[ec["subject_id"]]["canonical_name"]
            eo_name = ref_ent_by_id[ec["object_id"]]["canonical_name"]
            if pk == _claim_key(es_name, ec["predicate"], eo_name):
                hit_idx = idx
                break
        if hit_idx is not None:
            matched_exp.add(hit_idx)
            ec = exp_claims[hit_idx]
            rel_tp += 1
            if pc.polarity.value.lower() == str(ec.get("polarity", "affirmed")).lower():
                pol_hits += 1
            if str(pc.modality or "certain").lower() == str(ec.get("modality", "certain")).lower():
                mod_hits += 1
            if ec.get("temporal_scope"):
                temp_total += 1
                exp_t = normalize_temporal_expression(ec["temporal_scope"]) or ec["temporal_scope"]
                got_t = normalize_temporal_expression(pc.temporal_scope) if pc.temporal_scope else None
                if got_t == exp_t or (pc.temporal_scope and temporal_scope_satisfies(pc.temporal_scope, ec["temporal_scope"])):
                    temp_hits += 1

    # Also compute overall temporal recall denominator across ALL reference claims that have a temporal_scope
    all_dated_exp = sum(1 for ec in exp_claims if ec.get("temporal_scope"))

    rel_fp = max(0, len(pred_claims) - rel_tp)
    rel_fn = max(0, len(exp_claims) - rel_tp)
    rel_p = rel_tp / max(1, len(pred_claims))
    rel_r = rel_tp / max(1, len(exp_claims))
    rel_f1 = (2 * rel_p * rel_r / (rel_p + rel_r)) if (rel_p + rel_r) > 0 else 0.0

    # Per-domain recall breakdown
    domain_stats: Dict[str, Dict[str, Any]] = {}
    for did, doc_ref in ref_annotations.get("per_document_reference", {}).items():
        dom = doc_ref["domain"]
        d_bucket = domain_stats.setdefault(dom, {"expected_claims": 0, "matched_claims": 0, "extracted_doc_claims": 0})
        doc_pred_claims = repo.get_claims_for_document(did)
        d_bucket["extracted_doc_claims"] += len(doc_pred_claims)
        doc_pred_keys = {
            _claim_key(
                ent_by_id[pc.subject_id].canonical_name if pc.subject_id in ent_by_id else pc.subject_id,
                pc.predicate,
                ent_by_id[pc.object_id].canonical_name if pc.object_id in ent_by_id else pc.object_id,
            )
            for pc in doc_pred_claims
        }
        for ec in doc_ref["expected_claims"]:
            d_bucket["expected_claims"] += 1
            if _claim_key(ec["subject"], ec["predicate"], ec["object"]) in doc_pred_keys:
                d_bucket["matched_claims"] += 1

    for dom, b in domain_stats.items():
        b["claim_recall"] = round(b["matched_claims"] / max(1, b["expected_claims"]), 4)

    return {
        "entity_tp": ent_tp,
        "entity_fp": ent_fp,
        "entity_fn": ent_fn,
        "entity_precision": round(ent_p, 4),
        "entity_recall": round(ent_r, 4),
        "entity_f1": round(ent_f1, 4),
        "entity_resolution_rate": round(res_hits / max(1, len(exp_ent_norms)), 4),
        "relationship_tp": rel_tp,
        "relationship_fp": rel_fp,
        "relationship_fn": rel_fn,
        "extracted_claims_total": len(pred_claims),
        "reference_claims_total": len(exp_claims),
        "relationship_precision": round(rel_p, 4),
        "relationship_recall": round(rel_r, 4),
        "relationship_f1": round(rel_f1, 4),
        "polarity_accuracy_on_matched": round(pol_hits / max(1, rel_tp), 4),
        "modality_accuracy_on_matched": round(mod_hits / max(1, rel_tp), 4),
        "temporal_accuracy_on_matched": round(temp_hits / max(1, temp_total), 4),
        "temporal_recall_overall": round(temp_hits / max(1, all_dated_exp), 4),
        "dated_reference_claims": all_dated_exp,
        "quotation_valid_count": quote_valid,
        "quotation_total_count": quote_total,
        "quotation_validity_rate": round(quote_valid / max(1, quote_total), 4),
        "exact_offset_valid_count": offset_valid,
        "exact_offset_validity_rate": round(offset_valid / max(1, quote_total), 4),
        "domain_breakdown": domain_stats,
    }


def _check_path_provenance(repo: InMemoryGraphRepository, result: ReasoningResult) -> Dict[str, Any]:
    """Verifies whether all hops in returned reasoning paths map to valid verbatim spans & source docs."""
    if not result.paths:
        return {
            "hop_count": 0,
            "evidence_count": 0,
            "valid_quote_hops": 0,
            "valid_offset_hops": 0,
            "all_hops_valid_quotes": result.status == "insufficient_evidence",
            "supporting_document_ids": [],
        }

    total_ev = 0
    valid_quotes = 0
    valid_offsets = 0
    doc_ids: List[str] = []
    for path in result.paths:
        for seg in path.segments:
            for ev in seg.evidence:
                total_ev += 1
                doc = repo.get_document(ev.document_id)
                if ev.document_id not in doc_ids:
                    doc_ids.append(ev.document_id)
                if doc:
                    vq = validate_evidence_quotation(
                        doc.raw_text, ev.quote, ev.char_offset_start, ev.char_offset_end
                    )
                    if vq.is_valid:
                        valid_quotes += 1
                    if doc.raw_text[ev.char_offset_start : ev.char_offset_end] == ev.quote:
                        valid_offsets += 1

    return {
        "hop_count": len(result.paths[0].segments),
        "evidence_count": total_ev,
        "valid_quote_hops": valid_quotes,
        "valid_offset_hops": valid_offsets,
        "all_hops_valid_quotes": total_ev > 0 and valid_quotes == total_ev and valid_offsets == total_ev,
        "supporting_document_ids": doc_ids,
    }


def _attribute_failure(
    q: Dict[str, Any],
    cond_b_row: Dict[str, Any],
    cond_a_row: Optional[Dict[str, Any]],
    repo_b: InMemoryGraphRepository,
    ref_annotations: Dict[str, Any],
    failed_doc_ids: Optional[Set[str]] = None,
) -> str:
    """Deterministic earliest-contributor classification for failing Condition B queries."""
    err_type = cond_b_row.get("planning_error_type")
    if err_type in ("LLMUnavailableError", "LLMInferenceError"):
        return "INFRASTRUCTURE_FAILURE"

    source_docs = q.get("source_docs", [])
    if failed_doc_ids and source_docs and any(did in failed_doc_ids for did in source_docs) and q["category"] != "abstain_unanswerable":
        return "INFRASTRUCTURE_FAILURE"

    # Check if expected entities exist in extracted graph
    alias_lookup = _build_alias_lookup(ref_annotations)
    extracted_ents = {
        _canonicalize_answer(name, alias_lookup)
        for e in repo_b.list_entities()
        for name in [e.canonical_name, *e.aliases]
    }
    expected_ans = {_canonicalize_answer(a, alias_lookup) for a in q.get("expected_answers", [])}

    # Verify if Condition B extracted claims from source_docs
    doc_claims_count = sum(len(repo_b.get_claims_for_document(did)) for did in source_docs)
    if source_docs and doc_claims_count == 0 and q["category"] != "abstain_unanswerable":
        return "RELATIONSHIP_EXTRACTION"

    if expected_ans and not (expected_ans & extracted_ents) and q["category"] not in ("verification", "abstain_unanswerable"):
        return "ENTITY_EXTRACTION"

    # Check if Condition A succeeded on the same question -> suggests extraction or resolution loss
    cond_a_passed = bool(cond_a_row and cond_a_row.get("passed"))

    if err_type == "EntityNotFoundError":
        # If Condition A anchored cleanly, missing entity or alias in B came earlier than query anchoring
        if cond_a_passed:
            return "ENTITY_EXTRACTION"
        return "QUERY_ANCHORING"

    if err_type == "AmbiguousEntityError":
        return "ENTITY_RESOLUTION"

    if err_type == "QueryPlanningError":
        return "QUERY_COMPILATION"

    # Check temporal extraction gap
    if q["category"] == "temporal":
        tc = q.get("temporal_constraint")
        dated_claims = [
            c for did in source_docs for c in repo_b.get_claims_for_document(did)
            if c.temporal_scope and tc and temporal_scope_satisfies(c.temporal_scope, tc)
        ]
        if not dated_claims:
            return "TEMPORAL_EXTRACTION"

    # Check source ablation specifics
    if q["category"] == "source_ablation":
        return "SOURCE_ABLATION"

    # If Condition A succeeded, compare if missing relationship edge in B caused failure
    ent_by_id = {e.id: e for e in repo_b.list_entities()}
    if cond_a_passed:
        per_doc_ref = ref_annotations.get("per_document_reference", {})
        missing_ref_rels = 0
        for did in source_docs:
            ref_claims = per_doc_ref.get(did, {}).get("expected_claims", [])
            pred_tuples = {
                (
                    _canonicalize_answer(ent_by_id[c.subject_id].canonical_name if c.subject_id in ent_by_id else c.subject_id, alias_lookup),
                    c.predicate.strip().upper(),
                    _canonicalize_answer(ent_by_id[c.object_id].canonical_name if c.object_id in ent_by_id else c.object_id, alias_lookup),
                )
                for c in repo_b.get_claims_for_document(did)
            }
            for rc in ref_claims:
                rk = (_norm(rc["subject"]), rc["predicate"].upper(), _norm(rc["object"]))
                if rk not in pred_tuples:
                    missing_ref_rels += 1
        if missing_ref_rels > 0:
            return "RELATIONSHIP_EXTRACTION"

    # Check if Condition A also failed on the exact same question -> planner/reasoning flaw
    if cond_a_row and not cond_a_row.get("passed"):
        if cond_a_row.get("planning_error_type") == "EntityNotFoundError":
            return "QUERY_ANCHORING"
        if cond_a_row.get("planning_error_type") == "QueryPlanningError":
            return "QUERY_COMPILATION"
        if q["category"] == "temporal":
            return "CONSTRAINT_LOSS"
        return "QUERY_COMPILATION"

    return "GRAPH_REASONING"


def run_benchmark_condition(
    condition_name: str,
    repo: InMemoryGraphRepository,
    benchmark: Dict[str, Any],
    ref_annotations: Optional[Dict[str, Any]],
    llm_provider: BaseLLMProvider,
    output_dir: Path,
    resume: bool = False,
) -> Dict[str, Any]:
    """Executes NRW-60 (or smoke subset) over a populated repository with per-question checkpointing."""
    alias_lookup = _build_alias_lookup(ref_annotations)
    planner = NLQueryPlanner(repository=repo, llm_provider=llm_provider)
    engine = BoundedReasoningEngine(repository=repo)
    ans_gen = GroundedAnswerGenerator(llm_provider=None)

    ckpt_file = output_dir / "checkpoints" / f"queries_{condition_name}.json"
    ckpt_file.parent.mkdir(parents=True, exist_ok=True)
    completed_by_id: Dict[str, Dict[str, Any]] = {}
    if resume and ckpt_file.exists():
        saved = json.loads(ckpt_file.read_text(encoding="utf-8"))
        for row in saved:
            completed_by_id[row["id"]] = row

    rows: List[Dict[str, Any]] = []
    for q in benchmark["cases"]:
        qid = q["id"]
        if resume and qid in completed_by_id:
            rows.append(completed_by_id[qid])
            continue

        cat = q["category"]
        t0 = time.perf_counter()
        plan: Optional[StructuredQueryPlan] = None
        route_str = "ERROR"
        planning_telemetry: Dict[str, Any] = {}
        planning_error: Optional[str] = None
        planning_error_type: Optional[str] = None
        result: Optional[ReasoningResult] = None

        with telemetry_scope("query", include_gpu=True, repo=repo) as tel_ctx:
            try:
                plan, route_str, planning_telemetry = planner.plan_query_with_telemetry(
                    q["question"], cache_policy="enabled"
                )
            except (EntityNotFoundError, AmbiguousEntityError, QueryPlanningError, LLMUnavailableError, LLMInferenceError) as exc:
                planning_error_type = type(exc).__name__
                planning_error = str(exc)
            except Exception as exc:
                planning_error_type = type(exc).__name__
                planning_error = str(exc)

            passed = False
            pred_answers: List[str] = []
            canonical_pred_answers: List[str] = []
            status = "planning_error"
            provenance_info: Dict[str, Any] = {
                "hop_count": 0,
                "evidence_count": 0,
                "valid_quote_hops": 0,
                "valid_offset_hops": 0,
                "all_hops_valid_quotes": False,
                "supporting_document_ids": [],
            }
            ablation_diag: Optional[Dict[str, Any]] = None
            answer_text = ""

            if plan is not None:
                if cat == "source_ablation":
                    # Step 1: baseline without exclusions
                    base_plan = plan.model_copy(update={"excluded_document_ids": []})
                    base_res = engine.execute_query(base_plan)
                    base_canonical = sorted({_canonicalize_answer(e.canonical_name, alias_lookup) for e in base_res.matching_entities})
                    exp_base = {_canonicalize_answer(a, alias_lookup) for a in q["expected_baseline_answers"]}
                    base_ok = base_res.status == "success" and (exp_base <= set(base_canonical) or bool(exp_base & set(base_canonical)))

                    # Step 2: counterfactual excluding specified document IDs
                    abl_plan = plan.model_copy(update={"excluded_document_ids": list(q["excluded_document_ids"])})
                    result = engine.execute_query(abl_plan)
                    status = result.status
                    pred_answers = [e.canonical_name for e in result.matching_entities]
                    canonical_pred_answers = sorted({_canonicalize_answer(e.canonical_name, alias_lookup) for e in result.matching_entities})
                    provenance_info = _check_path_provenance(repo, result)

                    exp_post_status = q["expected_status_after_ablation"]
                    exp_post_ans = {_canonicalize_answer(a, alias_lookup) for a in q["expected_answers_after_ablation"]}
                    if exp_post_status == "insufficient_evidence":
                        post_ok = result.status == "insufficient_evidence" and len(canonical_pred_answers) == 0
                    else:
                        post_ok = result.status == "success" and exp_post_ans <= set(canonical_pred_answers)
                    passed = bool(base_ok and post_ok)

                    # Run formal ablation audit when baseline succeeds
                    if base_res.matching_entities:
                        target_eid = base_res.matching_entities[0].id
                        ablation_diag = evaluate_evidence_ablation(engine, base_plan, target_eid)
                        ablation_diag = {
                            "robustness_score": ablation_diag.get("robustness_score"),
                            "critical_sources": ablation_diag.get("critical_sources", []),
                            "redundant_sources": ablation_diag.get("redundant_sources", []),
                        }
                else:
                    result = engine.execute_query(plan)
                    status = result.status
                    pred_answers = [e.canonical_name for e in result.matching_entities]
                    canonical_pred_answers = sorted({_canonicalize_answer(e.canonical_name, alias_lookup) for e in result.matching_entities})
                    provenance_info = _check_path_provenance(repo, result)
                    grounded = ans_gen.generate_answer(result=result, plan=plan, question=q["question"], use_llm=False)
                    answer_text = grounded.answer

                    if cat == "abstain_unanswerable":
                        passed = (result.status == "insufficient_evidence") and (len(result.matching_entities) == 0)
                    elif cat == "verification":
                        if q.get("expected_verified"):
                            exp_ans = {_canonicalize_answer(a, alias_lookup) for a in q.get("expected_answers", [])}
                            passed = (result.status == "success") and bool(exp_ans & set(canonical_pred_answers) if exp_ans else result.matching_entities)
                        else:
                            passed = (result.status == "insufficient_evidence")
                    else:
                        exp_ans = {_canonicalize_answer(a, alias_lookup) for a in q.get("expected_answers", [])}
                        passed = (result.status == "success") and (exp_ans == set(canonical_pred_answers))
            else:
                # Planning error on unanswerable question (EntityNotFoundError) = clean abstention
                if cat == "abstain_unanswerable" and planning_error_type == "EntityNotFoundError":
                    status = "abstained_entity_not_found"
                    passed = True
                    provenance_info["all_hops_valid_quotes"] = True
                elif cat == "verification" and not q.get("expected_verified") and planning_error_type == "EntityNotFoundError":
                    status = "insufficient_evidence_entity_not_found"
                    passed = True
                    provenance_info["all_hops_valid_quotes"] = True

            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        tel = tel_ctx.telemetry

        # Compute set F1 for non-abstain/non-negative queries
        exp_set = {_canonicalize_answer(a, alias_lookup) for a in q.get("expected_answers", q.get("expected_answers_after_ablation", []))}
        pred_set = set(canonical_pred_answers)
        if exp_set or pred_set:
            tp = len(exp_set & pred_set)
            p_ans = tp / len(pred_set) if pred_set else 0.0
            r_ans = tp / len(exp_set) if exp_set else 0.0
            f1_ans = (2 * p_ans * r_ans / (p_ans + r_ans)) if (p_ans + r_ans) > 0 else 0.0
        else:
            f1_ans = 1.0 if passed else 0.0

        row = {
            "id": qid,
            "condition": condition_name,
            "category": cat,
            "domain": q["domain"],
            "question": q["question"],
            "expected_answers": q.get("expected_answers", q.get("expected_answers_after_ablation", [])),
            "predicted_answers": pred_answers,
            "status": status,
            "passed": passed,
            "answer_f1": round(f1_ans, 4),
            "planning_route": route_str,
            "cache_hit": bool(planning_telemetry.get("cache_hit", False)),
            "template_reuse": bool(planning_telemetry.get("template_reuse", False)),
            "llm_calls": int(tel.model_calls or 0),
            "prompt_tokens": int(tel.prompt_tokens or 0),
            "completion_tokens": int(tel.completion_tokens or 0),
            "latency_ms": elapsed_ms,
            "planning_error_type": planning_error_type,
            "planning_error": planning_error,
            "compiled_plan": plan.model_dump(mode="json") if plan else None,
            "provenance": provenance_info,
            "ablation_diagnostics": ablation_diag,
            "answer_text": answer_text,
        }
        rows.append(row)
        completed_by_id[qid] = row
        ckpt_file.write_text(json.dumps(rows, indent=2, ensure_ascii=False), encoding="utf-8")

    # Aggregate statistics
    total = len(rows)
    hits = sum(1 for r in rows if r["passed"])
    acc, ci_low, ci_high = wilson_ci(hits, total)

    by_category: Dict[str, Any] = {}
    for cat_name in sorted({r["category"] for r in rows}):
        sub = [r for r in rows if r["category"] == cat_name]
        ch = sum(1 for r in sub if r["passed"])
        cp, cl, cu = wilson_ci(ch, len(sub))
        by_category[cat_name] = {
            "hits": ch,
            "total": len(sub),
            "accuracy": cp,
            "wilson_95_ci": [cl, cu],
            "mean_f1": round(statistics.mean(r["answer_f1"] for r in sub), 4),
            "mean_latency_ms": round(statistics.mean(r["latency_ms"] for r in sub), 2),
        }

    by_domain: Dict[str, Any] = {}
    for dom_name in sorted({r["domain"] for r in rows}):
        sub = [r for r in rows if r["domain"] == dom_name]
        dh = sum(1 for r in sub if r["passed"])
        dp, dl, du = wilson_ci(dh, len(sub))
        by_domain[dom_name] = {
            "hits": dh,
            "total": len(sub),
            "accuracy": dp,
            "wilson_95_ci": [dl, du],
            "mean_f1": round(statistics.mean(r["answer_f1"] for r in sub), 4),
        }

    # Amortization & provenance rates
    zero_llm_queries = sum(1 for r in rows if r["llm_calls"] == 0)
    det_routes = sum(1 for r in rows if r["planning_route"] in (CompilationRoute.DETERMINISTIC.value, "DETERMINISTIC", "HYBRID"))
    answered_rows = [r for r in rows if r["status"] == "success"]
    valid_prov_rows = sum(1 for r in answered_rows if r["provenance"]["all_hops_valid_quotes"])
    abstain_rows = [r for r in rows if r["category"] == "abstain_unanswerable"]
    abstain_hits = sum(1 for r in abstain_rows if r["passed"])

    latencies = [r["latency_ms"] for r in rows]
    summary = {
        "condition": condition_name,
        "total_questions": total,
        "exact_match_hits": hits,
        "exact_match_accuracy": acc,
        "wilson_95_ci": [ci_low, ci_high],
        "mean_answer_f1": round(statistics.mean(r["answer_f1"] for r in rows), 4) if rows else 0.0,
        "abstention_hits": abstain_hits,
        "abstention_total": len(abstain_rows),
        "abstention_accuracy": round(abstain_hits / max(1, len(abstain_rows)), 4),
        "answered_with_valid_quotes": valid_prov_rows,
        "answered_total": len(answered_rows),
        "provenance_quote_integrity_rate": round(valid_prov_rows / max(1, len(answered_rows)), 4),
        "zero_llm_call_queries": zero_llm_queries,
        "zero_llm_call_rate": round(zero_llm_queries / max(1, total), 4),
        "deterministic_or_hybrid_routes": det_routes,
        "total_query_llm_calls": sum(r["llm_calls"] for r in rows),
        "total_query_prompt_tokens": sum(r["prompt_tokens"] for r in rows),
        "total_query_completion_tokens": sum(r["completion_tokens"] for r in rows),
        "median_latency_ms": round(statistics.median(latencies), 2) if latencies else 0.0,
        "mean_latency_ms": round(statistics.mean(latencies), 2) if latencies else 0.0,
        "by_category": by_category,
        "by_domain": by_domain,
    }

    return {"summary": summary, "results": rows}


def run_smoke_test(ollama: OllamaProvider, output_dir: Path) -> Dict[str, Any]:
    """Verifies extraction, graph traversal, and query compilation on isolated dev PAPER_001-002 only."""
    dev_manifest_full = json.loads(SMOKE_MANIFEST.read_text(encoding="utf-8"))
    dev_docs = dev_manifest_full["papers"][:2]
    smoke_manifest = {
        "corpus_id": "NOESIS-DEV-SMOKE",
        "documents": [
            {
                "document_id": d["paper_id"],
                "domain": "dev_smoke",
                "title": d["title"],
                "local_path": d["file_path"],
            }
            for d in dev_docs
        ],
    }
    smoke_bench = {
        "cases": [
            {
                "id": "SMOKE-001",
                "category": "direct",
                "domain": "dev_smoke",
                "question": "Who developed Transformer?",
                "expected_answers": ["Google Brain"],
                "source_docs": [d["paper_id"] for d in dev_docs[:1]],
            },
            {
                "id": "SMOKE-002",
                "category": "abstain_unanswerable",
                "domain": "dev_smoke",
                "question": "Who founded Isomorphic Labs?",
                "expected_answers": [],
                "expected_abstain": True,
                "source_docs": [],
            },
        ]
    }
    smoke_dir = output_dir / "smoke_test"
    smoke_dir.mkdir(parents=True, exist_ok=True)
    repo, doc_reports, agg = build_or_resume_extracted_repository(
        manifest=smoke_manifest,
        llm_provider=ollama,
        output_dir=smoke_dir,
        resume=False,
    )
    q_res = run_benchmark_condition(
        condition_name="smoke",
        repo=repo,
        benchmark=smoke_bench,
        ref_annotations=None,
        llm_provider=ollama,
        output_dir=smoke_dir,
        resume=False,
    )
    smoke_summary = {
        "status": "ok",
        "dev_docs_tested": [d["paper_id"] for d in dev_docs],
        "ingestion_summary": agg,
        "query_summary": q_res["summary"],
    }
    (smoke_dir / "smoke_summary.json").write_text(json.dumps(smoke_summary, indent=2), encoding="utf-8")
    return smoke_summary


def write_results_csv(
    csv_path: Path,
    cond_a_rows: Optional[List[Dict[str, Any]]],
    cond_b_rows: Optional[List[Dict[str, Any]]],
    error_by_qid: Dict[str, str],
) -> None:
    a_map = {r["id"]: r for r in (cond_a_rows or [])}
    b_map = {r["id"]: r for r in (cond_b_rows or [])}
    all_qids = list(dict.fromkeys([*a_map.keys(), *b_map.keys()]))

    with csv_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=[
                "id",
                "category",
                "domain",
                "question",
                "expected_answers",
                "cond_a_passed",
                "cond_a_status",
                "cond_a_predicted",
                "cond_a_route",
                "cond_a_llm_calls",
                "cond_a_latency_ms",
                "cond_b_passed",
                "cond_b_status",
                "cond_b_predicted",
                "cond_b_route",
                "cond_b_llm_calls",
                "cond_b_latency_ms",
                "cond_b_valid_quotes",
                "earliest_error_category",
            ],
        )
        writer.writeheader()
        for qid in all_qids:
            ra = a_map.get(qid, {})
            rb = b_map.get(qid, {})
            base = rb or ra
            writer.writerow({
                "id": qid,
                "category": base.get("category", ""),
                "domain": base.get("domain", ""),
                "question": base.get("question", ""),
                "expected_answers": "; ".join(base.get("expected_answers", [])),
                "cond_a_passed": ra.get("passed", ""),
                "cond_a_status": ra.get("status", ""),
                "cond_a_predicted": "; ".join(ra.get("predicted_answers", [])),
                "cond_a_route": ra.get("planning_route", ""),
                "cond_a_llm_calls": ra.get("llm_calls", ""),
                "cond_a_latency_ms": ra.get("latency_ms", ""),
                "cond_b_passed": rb.get("passed", ""),
                "cond_b_status": rb.get("status", ""),
                "cond_b_predicted": "; ".join(rb.get("predicted_answers", [])),
                "cond_b_route": rb.get("planning_route", ""),
                "cond_b_llm_calls": rb.get("llm_calls", ""),
                "cond_b_latency_ms": rb.get("latency_ms", ""),
                "cond_b_valid_quotes": rb.get("provenance", {}).get("all_hops_valid_quotes", ""),
                "earliest_error_category": error_by_qid.get(qid, ""),
            })


def main() -> int:
    parser = argparse.ArgumentParser(description="NOESIS R-01 Real-World End-to-End Evaluation Runner")
    parser.add_argument("--mode", choices=["smoke", "oracle", "extracted", "all"], default="all")
    parser.add_argument("--output", default="r01-real-world-eval", help="Output folder name under evaluation/results/")
    parser.add_argument("--resume", action="store_true", help="Resume from saved per-doc and per-query checkpoints")
    parser.add_argument("--corpus-manifest", type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument("--annotations", type=Path, default=DEFAULT_ANNOTATIONS)
    parser.add_argument("--benchmark", type=Path, default=DEFAULT_BENCHMARK)
    args = parser.parse_args()

    output_dir = RESULTS_ROOT / args.output
    output_dir.mkdir(parents=True, exist_ok=True)

    ollama = OllamaProvider()
    llm_status = ollama.check_status()
    if not llm_status.available or not llm_status.model_available:
        print(f"ERROR: Ollama or model {settings.OLLAMA_MODEL} unavailable: {llm_status.error}")
        return 2

    if args.mode == "smoke":
        smoke_res = run_smoke_test(ollama=ollama, output_dir=output_dir)
        print(json.dumps(smoke_res, indent=2))
        return 0

    manifest = json.loads(args.corpus_manifest.read_text(encoding="utf-8"))
    ref_annotations = json.loads(args.annotations.read_text(encoding="utf-8"))
    benchmark = json.loads(args.benchmark.read_text(encoding="utf-8"))

    metadata = {
        "evaluation_id": args.output,
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "git_commit": _git_head(),
        "mode": args.mode,
        "resume": args.resume,
        "model_config": {
            "provider": "ollama",
            "model_name": settings.OLLAMA_MODEL,
            "model_digest": llm_status.model_digest,
            "num_ctx": settings.OLLAMA_CONTEXT_LENGTH,
            "temperature": settings.OLLAMA_TEMPERATURE,
            "think": settings.OLLAMA_THINK,
            "concurrency": settings.OLLAMA_CONCURRENCY,
            "timeout_seconds": settings.OLLAMA_TIMEOUT_SECONDS,
        },
        "dataset_hashes": {
            "source_manifest_sha256": _sha256_file(args.corpus_manifest),
            "reference_annotations_sha256": _sha256_file(args.annotations),
            "benchmark_sha256": _sha256_file(args.benchmark),
        },
        "annotation_provenance": ref_annotations.get("annotation_provenance"),
        "human_validated": ref_annotations.get("human_validated", False),
        "contradiction_shortfall_disclosure": benchmark.get("contradiction_shortfall_disclosure"),
        "statistical_note": (
            "Wilson 95% score intervals treat NRW-60 items as reference evaluation trials; items share "
            "15 underlying source documents and cross-document hubs, so items are clustered rather than strictly i.i.d."
        ),
    }
    (output_dir / "metadata.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")

    cond_a_out: Optional[Dict[str, Any]] = None
    cond_b_out: Optional[Dict[str, Any]] = None
    cond_b_extraction_quality: Optional[Dict[str, Any]] = None
    cond_b_ingestion: Optional[Dict[str, Any]] = None
    cond_b_doc_reports: Optional[List[Dict[str, Any]]] = None
    repo_b: Optional[InMemoryGraphRepository] = None

    if args.mode in ("oracle", "all"):
        print("[Condition A - Oracle] Populating repository from independent reference annotations...")
        repo_a = build_oracle_repository(manifest=manifest, ref_annotations=ref_annotations)
        print(f"[Condition A - Oracle] Executing {len(benchmark['cases'])} NRW-60 queries...")
        cond_a_out = run_benchmark_condition(
            condition_name="condition_a_oracle",
            repo=repo_a,
            benchmark=benchmark,
            ref_annotations=ref_annotations,
            llm_provider=ollama,
            output_dir=output_dir,
            resume=args.resume,
        )
        print(
            f"[Condition A - Oracle] Exact Match: {cond_a_out['summary']['exact_match_hits']}/{cond_a_out['summary']['total_questions']} "
            f"({cond_a_out['summary']['exact_match_accuracy']:.2%})"
        )

    if args.mode in ("extracted", "all"):
        print("[Condition B - Extracted] Starting from empty repository with isolated ExtractionCache...")
        repo_b, cond_b_doc_reports, cond_b_ingestion = build_or_resume_extracted_repository(
            manifest=manifest,
            llm_provider=ollama,
            output_dir=output_dir,
            resume=args.resume,
        )
        print(
            f"[Condition B - Extracted] Graph ready: {cond_b_ingestion['total_entities']} entities, "
            f"{cond_b_ingestion['total_claims']} claims, {cond_b_ingestion['total_evidence']} evidence"
        )
        cond_b_extraction_quality = evaluate_extracted_graph_quality(repo_b, ref_annotations)
        print(
            f"[Condition B - Extraction] Entity F1={cond_b_extraction_quality['entity_f1']:.4f}, "
            f"Rel F1={cond_b_extraction_quality['relationship_f1']:.4f}, "
            f"Offset Validity={cond_b_extraction_quality['exact_offset_validity_rate']:.4f}"
        )
        print(f"[Condition B - Extracted] Executing {len(benchmark['cases'])} NRW-60 queries...")
        cond_b_out = run_benchmark_condition(
            condition_name="condition_b_extracted",
            repo=repo_b,
            benchmark=benchmark,
            ref_annotations=ref_annotations,
            llm_provider=ollama,
            output_dir=output_dir,
            resume=args.resume,
        )
        print(
            f"[Condition B - Extracted] Exact Match: {cond_b_out['summary']['exact_match_hits']}/{cond_b_out['summary']['total_questions']} "
            f"({cond_b_out['summary']['exact_match_accuracy']:.2%})"
        )

    # Earliest-contributor error analysis over failing items
    error_counts: Dict[str, int] = {cat: 0 for cat in ERROR_CATEGORIES}
    error_items: List[Dict[str, Any]] = []
    error_by_qid: Dict[str, str] = {}

    if cond_b_out is not None and repo_b is not None:
        a_map = {r["id"]: r for r in (cond_a_out["results"] if cond_a_out else [])}
        q_map = {q["id"]: q for q in benchmark["cases"]}
        for rb in cond_b_out["results"]:
            if rb["passed"]:
                continue
            qid = rb["id"]
            err_cat = _attribute_failure(
                q=q_map[qid],
                cond_b_row=rb,
                cond_a_row=a_map.get(qid),
                repo_b=repo_b,
                ref_annotations=ref_annotations,
                failed_doc_ids=set((cond_b_ingestion or {}).get("failed_documents", [])),
            )
            error_counts[err_cat] = error_counts.get(err_cat, 0) + 1
            error_by_qid[qid] = err_cat
            error_items.append({
                "id": qid,
                "category": rb["category"],
                "domain": rb["domain"],
                "question": rb["question"],
                "earliest_error_category": err_cat,
                "cond_a_passed": a_map[qid]["passed"] if qid in a_map else None,
                "cond_b_status": rb["status"],
                "cond_b_error_type": rb["planning_error_type"],
                "expected_answers": rb["expected_answers"],
                "cond_b_predicted": rb["predicted_answers"],
            })
    elif cond_a_out is not None:
        for ra in cond_a_out["results"]:
            if not ra["passed"]:
                qid = ra["id"]
                err_cat = "QUERY_ANCHORING" if ra["planning_error_type"] == "EntityNotFoundError" else "QUERY_COMPILATION"
                error_counts[err_cat] = error_counts.get(err_cat, 0) + 1
                error_by_qid[qid] = err_cat
                error_items.append({
                    "id": qid,
                    "category": ra["category"],
                    "domain": ra["domain"],
                    "question": ra["question"],
                    "earliest_error_category": err_cat,
                    "cond_a_status": ra["status"],
                    "cond_a_error_type": ra["planning_error_type"],
                    "expected_answers": ra["expected_answers"],
                    "cond_a_predicted": ra["predicted_answers"],
                })

    error_analysis = {
        "total_failures": len(error_items),
        "earliest_contributor_counts": {k: v for k, v in error_counts.items() if v > 0},
        "all_taxonomy_counts": error_counts,
        "failing_cases": error_items,
    }
    (output_dir / "error_analysis.json").write_text(json.dumps(error_analysis, indent=2, ensure_ascii=False), encoding="utf-8")

    summary_payload = {
        "evaluation_id": args.output,
        "git_commit": metadata["git_commit"],
        "annotation_provenance": metadata["annotation_provenance"],
        "human_validated": metadata["human_validated"],
        "condition_a_oracle": cond_a_out["summary"] if cond_a_out else None,
        "condition_b_ingestion": cond_b_ingestion,
        "condition_b_extraction_quality": cond_b_extraction_quality,
        "condition_b_extracted": cond_b_out["summary"] if cond_b_out else None,
        "error_summary": error_analysis["earliest_contributor_counts"],
    }
    (output_dir / "summary.json").write_text(json.dumps(summary_payload, indent=2, ensure_ascii=False), encoding="utf-8")

    results_payload = {
        "metadata": metadata,
        "summary": summary_payload,
        "condition_a_results": cond_a_out["results"] if cond_a_out else None,
        "condition_b_doc_reports": cond_b_doc_reports,
        "condition_b_results": cond_b_out["results"] if cond_b_out else None,
    }
    (output_dir / "results.json").write_text(json.dumps(results_payload, indent=2, ensure_ascii=False), encoding="utf-8")

    write_results_csv(
        csv_path=output_dir / "results.csv",
        cond_a_rows=cond_a_out["results"] if cond_a_out else None,
        cond_b_rows=cond_b_out["results"] if cond_b_out else None,
        error_by_qid=error_by_qid,
    )
    print(f"Saved evaluation artifacts to {output_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
