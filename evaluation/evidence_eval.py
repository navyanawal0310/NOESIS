"""Evidence Intelligence Evaluator for NEI-40 Across Q-03 Baseline and Q-04 Ablated Configurations."""

from __future__ import annotations

import argparse
import hashlib
import json
import statistics
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Set, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.app.evidence.classification import classify_claim_evidence
from backend.app.evidence.contradictions import evaluate_claim_pair_conflict
from backend.app.evidence.dependency import SourceDependencyAnalyzer
from backend.app.extraction.validator import validate_evidence_quotation
from backend.app.graph.in_memory import InMemoryGraphRepository
from backend.app.ontology.models import (
    Claim,
    Document,
    Entity,
    EntityType,
    Evidence,
    EvidenceClassification,
    Polarity,
)
from backend.app.ontology.predicates import is_functional_predicate, is_symmetric_predicate
from backend.app.ontology.temporal import evaluate_temporal_compatibility, temporal_scopes_overlap
from backend.app.reasoning.ablation import evaluate_evidence_ablation
from backend.app.reasoning.engine import BoundedReasoningEngine
from backend.app.reasoning.models import StructuredQueryPlan, TraversalStep

NEI40_PATH = ROOT_DIR / "datasets" / "benchmarks" / "nei40.json"
RESULTS_DIR = ROOT_DIR / "evaluation" / "results"


def _compute_sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _naive_q03_link_contradictions(repo: InMemoryGraphRepository) -> None:
    """Reproduces naive pre-Q-04 ingestion contradiction linking (unaware of exclusivity/unknown uncertainty)."""
    claims = repo.list_claims()
    for i, c1 in enumerate(claims):
        for c2 in claims[i + 1 :]:
            if c1.predicate != c2.predicate:
                continue
            same_end = (
                (c1.subject_id == c2.subject_id and c1.object_id == c2.object_id)
                or (
                    is_symmetric_predicate(c1.predicate)
                    and {c1.subject_id, c1.object_id} == {c2.subject_id, c2.object_id}
                )
            )
            opp = same_end and c1.polarity != c2.polarity
            func = (
                is_functional_predicate(c1.predicate)
                and c1.subject_id == c2.subject_id
                and c1.object_id != c2.object_id
                and c1.polarity == Polarity.AFFIRMED
                and c2.polarity == Polarity.AFFIRMED
            )
            if (opp or func) and temporal_scopes_overlap(c1.temporal_scope, c2.temporal_scope, treat_missing_as_overlap=True):
                repo.add_contradiction(c1.id, c2.id)


def _wire_q04_contradictions(repo: InMemoryGraphRepository) -> None:
    """Wires active predicate-aware temporal contradictions on the repository."""
    docs_by_id = {d.id: d for d in repo.list_documents()}
    ent_map = {e.id: [e.canonical_name, *e.aliases] for e in repo.list_entities()}
    claims = repo.list_claims()
    for i, c1 in enumerate(claims):
        ev1 = repo.get_evidence_for_claim(c1.id)
        for c2 in claims[i + 1 :]:
            if c1.predicate != c2.predicate:
                continue
            ev2 = repo.get_evidence_for_claim(c2.id)
            verdict = evaluate_claim_pair_conflict(c1, c2, ev1, ev2, docs_by_id, ent_map)
            if verdict.is_active_conflict:
                repo.add_contradiction(c1.id, c2.id)


def _build_repo(case: Dict[str, Any], naive_links: bool) -> InMemoryGraphRepository:
    repo = InMemoryGraphRepository()
    for d in case["source_documents"]:
        repo.add_document(
            Document(
                id=d["id"],
                title=d.get("title", d["id"]),
                source_type=d.get("source_type", "synthetic"),
                source_uri=d.get("source_uri"),
                content_hash=d["content_hash"],
                ingestion_timestamp="2026-12-01T00:00:00Z",
                raw_text=d["raw_text"],
                metadata=d.get("metadata", {}),
            )
        )
    for e in case["entities"]:
        repo.add_entity(
            Entity(
                id=e["id"],
                canonical_name=e["canonical_name"],
                type=EntityType(e["type"]),
                aliases=e.get("aliases", []),
            )
        )
    for ca in case["claim_annotations"]:
        ev_ids = [ev["id"] for ev in ca.get("evidence", [])]
        repo.add_claim(
            Claim(
                id=ca["id"],
                subject_id=ca["subject_id"],
                predicate=ca["predicate"],
                object_id=ca["object_id"],
                polarity=Polarity(ca.get("polarity", "affirmed")),
                temporal_scope=ca.get("temporal_scope"),
                modality=ca.get("modality"),
                attribution=ca.get("attribution"),
                qualifiers=ca.get("qualifiers", {}),
                evidence_ids=ev_ids,
            )
        )
        for ev in ca.get("evidence", []):
            cls_val = EvidenceClassification(ev["classification"]) if ev.get("classification") else None
            repo.add_evidence(
                Evidence(
                    id=ev["id"],
                    claim_id=ca["id"],
                    document_id=ev["document_id"],
                    quote=ev["quote"],
                    char_offset_start=ev.get("char_offset_start", 0),
                    char_offset_end=ev.get("char_offset_end", len(ev["quote"])),
                    classification=cls_val,
                    modality=ev.get("modality") or ca.get("modality"),
                    attribution=ev.get("attribution") or ca.get("attribution"),
                )
            )
    for pair in case.get("extra_contradictions", []):
        repo.add_contradiction(pair[0], pair[1])

    if naive_links:
        _naive_q03_link_contradictions(repo)
    else:
        _wire_q04_contradictions(repo)
    return repo


def _cluster_pairs(groups: List[List[str]]) -> Set[Tuple[str, str]]:
    """Returns canonical unordered co-membership pairs from dependency clusters for precision/recall."""
    pairs: Set[Tuple[str, str]] = set()
    for g in groups:
        s_g = sorted(g)
        for i in range(len(s_g)):
            for j in range(i + 1, len(s_g)):
                pairs.add((s_g[i], s_g[j]))
    return pairs


def evaluate_nei40_condition(
    cases: List[Dict[str, Any]],
    condition_name: str,
    use_source_dependency: bool = True,
    use_predicate_temporal_contradiction: bool = True,
    enforce_evidence_eligibility: bool = True,
) -> Dict[str, Any]:
    """Evaluates one system configuration over NEI-40 returning exact numerators & denominators."""
    c_tp = c_fp = c_fn = 0
    neg_conflict_cases = 0
    false_conflict_cases = 0

    temp_hits = temp_total = 0
    dep_tp = dep_fp = dep_fn = 0
    elig_hits = elig_total = 0
    crit_hits = crit_total = 0
    s_abl_hits = s_abl_total = 0
    g_abl_hits = g_abl_total = 0
    alt_hits = alt_total = 0

    unsup_accepted = unsup_opportunities = 0
    prov_complete_hits = prov_total = 0
    latencies_ms: List[float] = []
    case_records: List[Dict[str, Any]] = []

    naive_mode = not use_predicate_temporal_contradiction

    for case in cases:
        t0 = time.perf_counter()
        repo = _build_repo(case, naive_links=naive_mode)
        engine = BoundedReasoningEngine(repo)

        qp = case["query_plan"]
        steps = [
            TraversalStep(
                predicate=st["predicate"],
                direction=st.get("direction", "outgoing"),
                target_type=EntityType(st["target_type"]) if st.get("target_type") else None,
            )
            for st in qp["steps"]
        ]
        plan = StructuredQueryPlan(
            start_entity=qp["start_entity"],
            steps=steps,
            max_hops=qp.get("max_hops", len(steps)),
            excluded_document_ids=qp.get("excluded_document_ids", []),
            excluded_source_groups=qp.get("excluded_source_groups", []) if use_source_dependency else [],
            temporal_constraint=qp.get("temporal_constraint"),
            enforce_evidence_eligibility=enforce_evidence_eligibility,
            use_source_dependency=use_source_dependency,
            use_predicate_temporal_contradiction=use_predicate_temporal_contradiction,
        )

        # In Condition C (no source dependency), excluding a group ID cannot resolve dependency members -> 0 docs excluded!
        res = engine.execute_query(plan)
        surviving = sorted(e.id for e in res.matching_entities)

        # Contradiction verdict check
        exp_conflict = bool(case["expected_conflict_status"])
        got_conflict = res.status == "contradiction_detected"
        if exp_conflict and got_conflict:
            c_tp += 1
        elif not exp_conflict and got_conflict:
            c_fp += 1
            false_conflict_cases += 1
        elif exp_conflict and not got_conflict:
            c_fn += 1
        if not exp_conflict:
            neg_conflict_cases += 1

        # Temporal compatibility check on pairs or temporal-filtered queries
        exp_temp = case.get("expected_temporal_compatibility", "not_applicable")
        c_list = repo.list_claims()
        has_temp_eval = (plan.temporal_constraint is not None) or (
            len(c_list) >= 2 and c_list[0].predicate == c_list[1].predicate and case["category"] == "temporal_compatibility"
        )
        if exp_temp != "not_applicable" and has_temp_eval:
            temp_total += 1
            if use_predicate_temporal_contradiction:
                if plan.temporal_constraint and len(c_list) == 1:
                    ver = evaluate_temporal_compatibility(c_list[0].temporal_scope, plan.temporal_constraint)
                    got_temp = ver.status
                else:
                    ver = evaluate_temporal_compatibility(c_list[0].temporal_scope, c_list[1].temporal_scope)
                    got_temp = ver.status
                temp_ok = (got_temp == exp_temp) or (
                    exp_temp in ("overlapping", "compatible")
                    and got_temp in ("identical", "overlapping", "open_ended_overlap", "compatible")
                )
            else:
                # Legacy baseline coerced None -> overlap=True and only checked binary boolean overlap
                s1 = c_list[0].temporal_scope if c_list else None
                s2 = plan.temporal_constraint if (plan.temporal_constraint and len(c_list) == 1) else (c_list[1].temporal_scope if len(c_list) >= 2 else None)
                legacy_ov = temporal_scopes_overlap(s1, s2, treat_missing_as_overlap=True)
                if exp_temp == "unknown":
                    temp_ok = False  # legacy treats unknown as True overlap instead of unknown
                elif exp_temp == "disjoint":
                    temp_ok = (legacy_ov is False)
                else:
                    temp_ok = (legacy_ov is True)
            if temp_ok:
                temp_hits += 1

        # Source dependency clustering metrics
        docs_by_id = {d.id: d for d in repo.list_documents()}
        exp_groups = case.get("expected_dependency_groups", [])
        if use_source_dependency:
            dep_analyzer = SourceDependencyAnalyzer()
            sup_doc_objs = [docs_by_id[did] for did in case.get("expected_supporting_sources", []) if did in docs_by_id]
            sup_evs = [
                ev
                for cl in repo.list_claims()
                for ev in repo.get_evidence_for_claim(cl.id)
                if ev.document_id in case.get("expected_supporting_sources", [])
            ]
            dep_sum = dep_analyzer.analyze_documents(sup_doc_objs, sup_evs)
            got_groups = [g.document_ids for g in dep_sum.dependency_groups]
        else:
            # Without source dependency analysis: each doc sits in its own singleton cluster
            got_groups = [[did] for did in sorted(case.get("expected_supporting_sources", []))]

        exp_pairs = _cluster_pairs(exp_groups)
        got_pairs = _cluster_pairs(got_groups)
        dep_tp += len(exp_pairs & got_pairs)
        dep_fp += len(got_pairs - exp_pairs)
        dep_fn += len(exp_pairs - got_pairs)

        # Evidence eligibility & unsupported acceptance
        exp_elig = case.get("expected_evidence_eligibility", "eligible")
        elig_total += 1
        if exp_elig == "eligible":
            if surviving == sorted(case.get("expected_surviving_answers", [])):
                elig_hits += 1
        else:
            # Expected ineligible (uncertain, attributed, invalid, opposing, no_eligible) -> must abstain!
            unsup_opportunities += 1
            if surviving == []:
                elig_hits += 1
            else:
                unsup_accepted += 1

        # Single-source ablation & critical sources
        baseline_plan_no_excl = plan.model_copy(update={"excluded_document_ids": [], "excluded_source_groups": []})
        if case["category"] in ("single_source_ablation", "explicit_negation", "alternative_reasoning_paths") or case.get("expected_critical_sources"):
            abl = evaluate_evidence_ablation(engine, baseline_plan_no_excl, case["target_entity_id"])
            if case["category"] == "single_source_ablation":
                s_abl_total += 1
                if surviving == sorted(case["expected_surviving_answers"]):
                    s_abl_hits += 1
            crit_total += 1
            if sorted(abl["critical_sources"]) == sorted(case.get("expected_critical_sources", [])):
                crit_hits += 1

        # Group ablation correctness
        if case["category"] == "multi_source_group_ablation":
            g_abl_total += 1
            if surviving == sorted(case["expected_surviving_answers"]):
                g_abl_hits += 1

        # Alternative path correctness
        if case["category"] == "alternative_reasoning_paths":
            alt_total += 1
            if surviving == sorted(case["expected_surviving_answers"]):
                alt_hits += 1

        # Evidence provenance completeness check
        prov_total += 1
        all_prov_ok = True
        for cl in repo.list_claims():
            evs = repo.get_evidence_for_claim(cl.id)
            if use_predicate_temporal_contradiction:
                assess = classify_claim_evidence(cl, evs, docs_by_id)
                prov_ok = all(a.quotation_valid for a in assess)
            else:
                prov_ok = all(
                    validate_evidence_quotation(docs_by_id[ev.document_id].raw_text, ev.quote, ev.char_offset_start, ev.char_offset_end).is_valid
                    for ev in evs
                    if ev.document_id in docs_by_id
                )
            if not prov_ok:
                all_prov_ok = False
        # Expect True unless case specifically tests INVALID provenance (NEI-030)
        if all_prov_ok == bool(case.get("expected_provenance_complete", True)):
            prov_complete_hits += 1

        lat_ms = round((time.perf_counter() - t0) * 1000, 3)
        latencies_ms.append(lat_ms)

        case_records.append(
            {
                "case_id": case["case_id"],
                "category": case["category"],
                "split": case["split"],
                "expected_conflict": exp_conflict,
                "predicted_conflict": got_conflict,
                "expected_answers": sorted(case.get("expected_surviving_answers", [])),
                "predicted_answers": surviving,
                "latency_ms": lat_ms,
            }
        )

    def _ratio(num: int, den: int) -> float:
        return round(num / den, 4) if den > 0 else 0.0

    c_prec = _ratio(c_tp, c_tp + c_fp)
    c_rec = _ratio(c_tp, c_tp + c_fn)
    c_f1 = round((2 * c_prec * c_rec) / (c_prec + c_rec), 4) if (c_prec + c_rec) > 0 else 0.0
    d_prec = _ratio(dep_tp, dep_tp + dep_fp)
    d_rec = _ratio(dep_tp, dep_tp + dep_fn)

    summary = {
        "condition": condition_name,
        "cases_evaluated": len(cases),
        "contradiction_precision": c_prec,
        "contradiction_recall": c_rec,
        "contradiction_f1": c_f1,
        "contradiction_counts": {"tp": c_tp, "fp": c_fp, "fn": c_fn},
        "false_contradiction_rate": _ratio(false_conflict_cases, neg_conflict_cases),
        "false_contradiction_counts": {"fp": false_conflict_cases, "negative_cases": neg_conflict_cases},
        "temporal_compatibility_accuracy": _ratio(temp_hits, temp_total),
        "temporal_compatibility_counts": {"hits": temp_hits, "total": temp_total},
        "source_dependency_precision": d_prec,
        "source_dependency_recall": d_rec,
        "source_dependency_pair_counts": {"tp": dep_tp, "fp": dep_fp, "fn": dep_fn},
        "evidence_eligibility_accuracy": _ratio(elig_hits, elig_total),
        "evidence_eligibility_counts": {"hits": elig_hits, "total": elig_total},
        "critical_source_accuracy": _ratio(crit_hits, crit_total),
        "critical_source_counts": {"hits": crit_hits, "total": crit_total},
        "single_source_ablation_correctness": _ratio(s_abl_hits, s_abl_total),
        "single_source_ablation_counts": {"hits": s_abl_hits, "total": s_abl_total},
        "group_ablation_correctness": _ratio(g_abl_hits, g_abl_total),
        "group_ablation_counts": {"hits": g_abl_hits, "total": g_abl_total},
        "alternative_path_correctness": _ratio(alt_hits, alt_total),
        "alternative_path_counts": {"hits": alt_hits, "total": alt_total},
        "unsupported_conclusion_rate": _ratio(unsup_accepted, unsup_opportunities),
        "unsupported_conclusion_counts": {"accepted": unsup_accepted, "opportunities": unsup_opportunities},
        "evidence_provenance_completeness": _ratio(prov_complete_hits, prov_total),
        "evidence_provenance_counts": {"hits": prov_complete_hits, "total": prov_total},
        "latency_median_ms": round(statistics.median(latencies_ms), 3) if latencies_ms else 0.0,
        "latency_mean_ms": round(statistics.mean(latencies_ms), 3) if latencies_ms else 0.0,
    }
    return {"summary": summary, "cases": case_records}


def run_nei40_experiment(output_name: str = "q04-nei40-eval") -> Dict[str, Any]:
    cases: List[Dict[str, Any]] = json.loads(NEI40_PATH.read_text(encoding="utf-8"))
    nei_sha = _compute_sha256(NEI40_PATH)

    cond_a = evaluate_nei40_condition(
        cases,
        "A_q03_baseline",
        use_source_dependency=False,
        use_predicate_temporal_contradiction=False,
        enforce_evidence_eligibility=False,
    )
    cond_b = evaluate_nei40_condition(
        cases,
        "B_q04_improved",
        use_source_dependency=True,
        use_predicate_temporal_contradiction=True,
        enforce_evidence_eligibility=True,
    )
    cond_c = evaluate_nei40_condition(
        cases,
        "C_q04_no_dependency",
        use_source_dependency=False,
        use_predicate_temporal_contradiction=True,
        enforce_evidence_eligibility=True,
    )
    cond_d = evaluate_nei40_condition(
        cases,
        "D_q04_no_pred_temporal",
        use_source_dependency=True,
        use_predicate_temporal_contradiction=False,
        enforce_evidence_eligibility=True,
    )

    payload = {
        "experiment_id": output_name,
        "dataset": "NEI-40",
        "nei40_sha256": nei_sha,
        "total_cases": len(cases),
        "conditions": {
            "A_q03_baseline": cond_a,
            "B_q04_improved": cond_b,
            "C_q04_no_dependency": cond_c,
            "D_q04_no_pred_temporal": cond_d,
        },
    }
    out_dir = RESULTS_DIR / output_name
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "evidence_eval_results.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return payload


def main() -> None:
    parser = argparse.ArgumentParser(description="NOESIS Q-04 Evidence Intelligence Evaluation")
    parser.add_argument("--output", default="q04-nei40-eval")
    args = parser.parse_args()

    res = run_nei40_experiment(output_name=args.output)
    print(f"NEI-40 SHA256: {res['nei40_sha256']}")
    for cname, cdata in res["conditions"].items():
        print(f"=== {cname} ===")
        print(json.dumps(cdata["summary"], indent=2))


if __name__ == "__main__":
    main()
