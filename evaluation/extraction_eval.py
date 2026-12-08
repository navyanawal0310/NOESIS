"""Extraction Quality Evaluator and Controlled A/B Runner for NEX-30."""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.app.extraction.cache import ExtractionCache
from backend.app.extraction.pipeline import EvidenceConstrainedExtractor
from backend.app.extraction.resolution import normalize_variant_key
from backend.app.extraction.validator import validate_evidence_quotation
from backend.app.graph.in_memory import InMemoryGraphRepository
from backend.app.ingestion.chunking import DocumentChunker
from backend.app.ingestion.parser import DocumentParser, ParsedDocument
from backend.app.llm.base import BaseLLMProvider
from backend.app.llm.ollama import OllamaProvider
from backend.app.ontology.models import Entity, EntityType
from backend.app.ontology.temporal import normalize_temporal_expression

NEX30_PATH = ROOT_DIR / "datasets" / "benchmarks" / "nex30.json"
RESULTS_DIR = ROOT_DIR / "evaluation" / "results"


def _norm_label(name: str) -> str:
    return normalize_variant_key(name)


def _match_claim_tuple(pred_subj: str, pred_pred: str, pred_obj: str, exp: Dict[str, Any]) -> bool:
    if pred_pred.upper() != exp["predicate"].upper():
        return False
    return _norm_label(pred_subj) == _norm_label(exp["subject"]) and _norm_label(pred_obj) == _norm_label(exp["object"])


def evaluate_nex30_cases(
    cases: List[Dict[str, Any]],
    llm_provider: BaseLLMProvider,
    adaptive_mode: bool = True,
    cache_dir: Optional[str] = None,
) -> Dict[str, Any]:
    """Evaluates an extractor configuration across a list of NEX-30 cases."""
    ent_tp = ent_fp = ent_fn = 0
    rel_tp = rel_fp = rel_fn = 0

    entity_res_hits = entity_res_total = 0
    pred_hits = pred_total = 0
    pol_hits = pol_total = 0
    temp_hits = temp_total = 0
    attr_hits = attr_total = 0
    quote_valid = quote_total = 0
    offset_valid = offset_total = 0
    unsupported_accepted = unsupported_opportunities = 0
    valid_rejected = valid_expected_total = 0
    total_llm_calls = 0
    total_cache_hits = 0
    total_cache_checks = 0
    latencies_ms: List[float] = []

    case_records: List[Dict[str, Any]] = []

    for case in cases:
        cid = case["case_id"]
        passage = case["passage"]
        repo = InMemoryGraphRepository()

        for ent_dict in case.get("existing_entities", []):
            repo.add_entity(
                Entity(
                    id=ent_dict["id"],
                    canonical_name=ent_dict["canonical_name"],
                    type=EntityType(ent_dict["type"]),
                    aliases=ent_dict.get("aliases", []),
                )
            )

        doc_id = f"doc_{cid.lower()}"
        doc_bytes = passage.encode("utf-8")
        content_hash = DocumentParser.compute_sha256(doc_bytes)
        normalized_text, norm_offsets = DocumentParser.build_normalized_mapping(passage)
        parsed = ParsedDocument(
            document_id=doc_id,
            filename=f"{cid.lower()}.txt",
            source_type="txt",
            content_hash=content_hash,
            raw_text=passage,
            normalized_text=normalized_text,
            normalized_to_raw_offsets=norm_offsets,
            total_pages=1,
            total_chars=len(passage),
            ingestion_timestamp="2026-11-29T00:00:00Z",
            metadata={"publication_date": case.get("publication_date")},
        )
        chunker = DocumentChunker()
        chunks = chunker.chunk_document(parsed)

        cache = ExtractionCache(cache_dir=cache_dir) if cache_dir else ExtractionCache()
        extractor = EvidenceConstrainedExtractor(
            llm_provider=llm_provider,
            repository=repo,
            cache=cache,
            adaptive_mode=adaptive_mode,
        )

        t0 = time.perf_counter()
        summary = extractor.ingest_document_into_graph(parsed, chunks)
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        latencies_ms.append(elapsed_ms)

        total_llm_calls += summary.get("llm_calls", 0)
        c_hits = summary.get("cache_hits", 0)
        f_inf = summary.get("fresh_inferences", 0)
        total_cache_hits += c_hits
        total_cache_checks += c_hits + f_inf

        # Evaluate Entities
        pred_entities = repo.list_entities()
        # Exclude unreferenced seeded entities that were not extracted in claims/new entities if existing
        pred_ent_names = {_norm_label(e.canonical_name) for e in pred_entities}
        exp_entities = case.get("expected_entities", [])
        exp_ent_names = {_norm_label(e["canonical_name"]) for e in exp_entities}

        c_ent_tp = len(pred_ent_names & exp_ent_names)
        c_ent_fp = len(pred_ent_names - exp_ent_names)
        c_ent_fn = len(exp_ent_names - pred_ent_names)
        ent_tp += c_ent_tp
        ent_fp += c_ent_fp
        ent_fn += c_ent_fn

        for exp_e in exp_entities:
            entity_res_total += 1
            if _norm_label(exp_e["canonical_name"]) in pred_ent_names:
                entity_res_hits += 1

        # Evaluate Claims inserted into active graph
        ent_by_id = {e.id: e for e in pred_entities}
        pred_claims = repo.list_claims()
        exp_claims = case.get("expected_claims", [])
        exp_uncertain = case.get("expected_uncertain_claims", [])

        valid_expected_total += len(exp_claims)
        if not exp_claims:
            unsupported_opportunities += 1
            if len(pred_claims) > 0:
                unsupported_accepted += len(pred_claims)

        matched_exp_indices = set()
        for pc in pred_claims:
            s_name = ent_by_id[pc.subject_id].canonical_name if pc.subject_id in ent_by_id else pc.subject_id
            o_name = ent_by_id[pc.object_id].canonical_name if pc.object_id in ent_by_id else pc.object_id

            evs = repo.get_evidence_for_claim(pc.id)
            for ev in evs:
                quote_total += 1
                offset_total += 1
                vq = validate_evidence_quotation(passage, ev.quote, ev.char_offset_start, ev.char_offset_end)
                if vq.is_valid:
                    quote_valid += 1
                if passage[ev.char_offset_start : ev.char_offset_end] == ev.quote:
                    offset_valid += 1

            hit_idx = None
            for idx, exp_c in enumerate(exp_claims):
                if idx in matched_exp_indices:
                    continue
                if _match_claim_tuple(s_name, pc.predicate, o_name, exp_c):
                    hit_idx = idx
                    break
            if hit_idx is not None:
                matched_exp_indices.add(hit_idx)
                rel_tp += 1
                exp_c = exp_claims[hit_idx]

                pred_total += 1
                if pc.predicate.upper() == exp_c["predicate"].upper():
                    pred_hits += 1

                pol_total += 1
                if pc.polarity.value == exp_c["polarity"]:
                    pol_hits += 1

                if exp_c.get("temporal_scope") is not None:
                    temp_total += 1
                    exp_norm_t = normalize_temporal_expression(exp_c["temporal_scope"])
                    pred_norm_t = normalize_temporal_expression(pc.temporal_scope)
                    if exp_norm_t and pred_norm_t and exp_norm_t.normalized == pred_norm_t.normalized:
                        temp_hits += 1
                    elif pc.temporal_scope == exp_c["temporal_scope"]:
                        temp_hits += 1
            else:
                rel_fp += 1

        missed = len(exp_claims) - len(matched_exp_indices)
        rel_fn += missed
        valid_rejected += missed

        # Attribution & modality isolation check on uncertain claims
        unc_details = summary.get("uncertain_details", [])
        for exp_u in exp_uncertain:
            if exp_u.get("attribution"):
                attr_total += 1
                for ud in unc_details:
                    u_att = (ud.get("attribution") or "").lower()
                    if exp_u["attribution"].lower() in u_att:
                        attr_hits += 1
                        break

        case_records.append(
            {
                "case_id": cid,
                "category": case["category"],
                "entities_predicted": [e.canonical_name for e in pred_entities],
                "claims_accepted_count": len(pred_claims),
                "claims_expected_count": len(exp_claims),
                "claims_uncertain_count": summary.get("claims_uncertain", 0),
                "claims_rejected_count": summary.get("claims_rejected", 0),
                "unsupported_claims_count": summary.get("unsupported_claims", 0),
                "llm_calls": summary.get("llm_calls", 0),
                "cache_status": summary.get("cache_status"),
                "latency_ms": elapsed_ms,
            }
        )

    def _prf(tp: int, fp: int, fn: int) -> Tuple[float, float, float]:
        p = tp / (tp + fp) if (tp + fp) > 0 else (1.0 if fn == 0 else 0.0)
        r = tp / (tp + fn) if (tp + fn) > 0 else 1.0
        f1 = (2 * p * r / (p + r)) if (p + r) > 0 else 0.0
        return round(p, 4), round(r, 4), round(f1, 4)

    e_p, e_r, e_f1 = _prf(ent_tp, ent_fp, ent_fn)
    r_p, r_r, r_f1 = _prf(rel_tp, rel_fp, rel_fn)

    n_cases = len(cases)
    metrics = {
        "entity_precision": {"value": e_p, "num": ent_tp, "den": ent_tp + ent_fp},
        "entity_recall": {"value": e_r, "num": ent_tp, "den": ent_tp + ent_fn},
        "entity_f1": {"value": e_f1, "num": 2 * ent_tp, "den": 2 * ent_tp + ent_fp + ent_fn},
        "relationship_precision": {"value": r_p, "num": rel_tp, "den": rel_tp + rel_fp},
        "relationship_recall": {"value": r_r, "num": rel_tp, "den": rel_tp + rel_fn},
        "relationship_f1": {"value": r_f1, "num": 2 * rel_tp, "den": 2 * rel_tp + rel_fp + rel_fn},
        "entity_resolution_accuracy": {
            "value": round(entity_res_hits / entity_res_total, 4) if entity_res_total else 1.0,
            "num": entity_res_hits,
            "den": entity_res_total,
        },
        "predicate_accuracy": {
            "value": round(pred_hits / pred_total, 4) if pred_total else 1.0,
            "num": pred_hits,
            "den": pred_total,
        },
        "polarity_accuracy": {
            "value": round(pol_hits / pol_total, 4) if pol_total else 1.0,
            "num": pol_hits,
            "den": pol_total,
        },
        "temporal_extraction_accuracy": {
            "value": round(temp_hits / temp_total, 4) if temp_total else 1.0,
            "num": temp_hits,
            "den": temp_total,
        },
        "attribution_accuracy": {
            "value": round(attr_hits / attr_total, 4) if attr_total else 1.0,
            "num": attr_hits,
            "den": attr_total,
        },
        "exact_quotation_validity": {
            "value": round(quote_valid / quote_total, 4) if quote_total else 1.0,
            "num": quote_valid,
            "den": quote_total,
        },
        "character_offset_validity": {
            "value": round(offset_valid / offset_total, 4) if offset_total else 1.0,
            "num": offset_valid,
            "den": offset_total,
        },
        "unsupported_claim_acceptance_rate": {
            "value": round(unsupported_accepted / unsupported_opportunities, 4) if unsupported_opportunities else 0.0,
            "num": unsupported_accepted,
            "den": unsupported_opportunities,
        },
        "valid_claim_rejection_rate": {
            "value": round(valid_rejected / valid_expected_total, 4) if valid_expected_total else 0.0,
            "num": valid_rejected,
            "den": valid_expected_total,
        },
        "llm_calls_per_document": {
            "value": round(total_llm_calls / n_cases, 4) if n_cases else 0.0,
            "num": total_llm_calls,
            "den": n_cases,
        },
        "extraction_latency_ms": {
            "value": round(sum(latencies_ms) / n_cases, 2) if n_cases else 0.0,
            "num": round(sum(latencies_ms), 2),
            "den": n_cases,
        },
        "cache_hit_rate": {
            "value": round(total_cache_hits / total_cache_checks, 4) if total_cache_checks else 0.0,
            "num": total_cache_hits,
            "den": total_cache_checks,
        },
    }

    return {
        "adaptive_mode": adaptive_mode,
        "cases_evaluated": n_cases,
        "metrics": metrics,
        "case_records": case_records,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Run NOESIS Q-02 Extraction A/B Live Pilot on NEX-30")
    parser.add_argument("--pilot-only", action="store_true", help="Evaluate only the 5 pilot cases")
    parser.add_argument("--experiment-id", default="q02-extraction-pilot-live", help="Output experiment directory")
    parser.add_argument("--clear-cache", action="store_true", help="Use isolated fresh temporary cache")
    args = parser.parse_args()

    provider = OllamaProvider()
    status = provider.check_status()
    if not status.available or not status.model_available:
        print(f"INCOMPLETE: Ollama/qwen3:4b unavailable ({status.details}). Cannot execute live pilot.")
        sys.exit(2)

    with open(NEX30_PATH, "r", encoding="utf-8") as f:
        nex_cases = json.load(f)

    if args.pilot_only:
        nex_cases = [c for c in nex_cases if c.get("pilot")]

    out_dir = RESULTS_DIR / args.experiment_id
    out_dir.mkdir(parents=True, exist_ok=True)
    cache_A = str(out_dir / "cache_legacy")
    cache_B = str(out_dir / "cache_adaptive")
    if args.clear_cache:
        ExtractionCache(cache_A).clear()
        ExtractionCache(cache_B).clear()

    res_legacy = evaluate_nex30_cases(nex_cases, provider, adaptive_mode=False, cache_dir=cache_A)
    res_adaptive = evaluate_nex30_cases(nex_cases, provider, adaptive_mode=True, cache_dir=cache_B)

    payload = {
        "experiment_id": args.experiment_id,
        "model": status.configured_model,
        "nex30_sha256": hashlib.sha256(NEX30_PATH.read_bytes()).hexdigest(),
        "cases_count": len(nex_cases),
        "legacy_pipeline": res_legacy,
        "adaptive_pipeline": res_adaptive,
    }
    with open(out_dir / "extraction_pilot_results.json", "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)

    print("=== LIVE PILOT SUMMARY ===")
    for label, res in [("Legacy (A)", res_legacy), ("Adaptive v2 (B)", res_adaptive)]:
        m = res["metrics"]
        print(
            f"{label}: RelF1={m['relationship_f1']['value']:.4f} "
            f"EntF1={m['entity_f1']['value']:.4f} "
            f"UnsupAcc={m['unsupported_claim_acceptance_rate']['value']:.4f} "
            f"QuoteVal={m['exact_quotation_validity']['value']:.4f} "
            f"Calls/Doc={m['llm_calls_per_document']['value']:.2f} "
            f"Lat={m['extraction_latency_ms']['value']:.1f}ms"
        )


if __name__ == "__main__":
    main()
