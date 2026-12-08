"""Adaptive Semantic Query Compiler (ASQC) Evaluation Suite for NQC-50 and Matched Live Pilots."""

from __future__ import annotations

import argparse
import hashlib
import json
import statistics
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.app.graph.in_memory import InMemoryGraphRepository
from backend.app.llm.base import BaseLLMProvider, LLMResponse, LLMStatus
from backend.app.llm.ollama import OllamaProvider
from backend.app.ontology.models import Entity, EntityType
from backend.app.reasoning.answer_generator import GroundedAnswerGenerator
from backend.app.reasoning.engine import BoundedReasoningEngine
from backend.app.reasoning.models import CompilationRoute, StructuredQueryPlan
from backend.app.reasoning.nl_planner import (
    AmbiguousEntityError,
    EntityNotFoundError,
    LLMUnavailableError,
    NLQueryPlanner,
    QueryPlanningError,
)
from datasets.synthetic.builder import populate_repository
from datasets.synthetic.challenge_corpus import populate_challenge_repository

NQC50_PATH = ROOT_DIR / "datasets" / "benchmarks" / "nqc50.json"
RESULTS_DIR = ROOT_DIR / "evaluation" / "results"


class OfflineSentinelProvider(BaseLLMProvider):
    """Fail-closed offline mock that verifies whether a condition avoids unnecessary LLM calls."""

    def __init__(self, model_name: str = "offline-sentinel"):
        self._model_name = model_name

    @property
    def model_name(self) -> str:
        return self._model_name

    def check_status(self) -> LLMStatus:
        return LLMStatus(
            available=False,
            provider_name="offline_sentinel",
            base_url="http://offline",
            configured_model=self._model_name,
            installed_models=[],
            model_available=False,
            error="Offline sentinel provider active; LLM calls disabled.",
        )

    def generate(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        schema: Optional[Any] = None,
        temperature: Optional[float] = None,
        max_tokens: Optional[int] = None,
    ) -> LLMResponse:
        raise LLMUnavailableError("Offline sentinel invoked for non-deterministic case.")


def compute_file_sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def build_repo_for_case(case: Dict[str, Any]) -> InMemoryGraphRepository:
    repo = InMemoryGraphRepository()
    cid = str(case.get("corpus_id", "SYNTHETIC-CORPUS-V2")).strip().upper()
    if cid == "CHALLENGE-Q01":
        populate_challenge_repository(repo)
    else:
        populate_repository(repo)
    for ex in case.get("extra_entities", []):
        repo.add_entity(
            Entity(
                id=ex["id"],
                canonical_name=ex["canonical_name"],
                type=EntityType(ex["type"]),
                aliases=ex.get("aliases", []),
            )
        )
    return repo


def _steps_signature(steps: List[Dict[str, Any]]) -> List[Tuple[str, str]]:
    return [(str(s["predicate"]).upper(), str(s["direction"]).lower()) for s in steps]


def _constraints_preserved(plan: StructuredQueryPlan, expected: Dict[str, Any]) -> bool:
    if (plan.temporal_constraint or None) != expected.get("temporal_constraint"):
        return False
    if set(plan.excluded_document_ids) != set(expected.get("excluded_document_ids", [])):
        return False
    if set(plan.source_document_ids) != set(expected.get("source_document_ids", [])):
        return False
    if (plan.target_entity_id or None) != expected.get("target_entity_id"):
        return False
    exp_pol = expected.get("polarity_constraint")
    got_pol = plan.polarity_constraint.value if plan.polarity_constraint else None
    if got_pol != exp_pol:
        return False
    if bool(plan.include_negated) != bool(expected.get("include_negated", False)):
        return False
    exp_comp = expected.get("compound_operation")
    got_comp = plan.compound.operation.value if plan.compound else None
    if got_comp != exp_comp:
        return False
    exp_unsup = set(expected.get("unsupported_constraints", []))
    if exp_unsup and not exp_unsup.issubset(set(plan.unsupported_constraints)):
        return False
    return True


def _plan_matches_expected(plan: StructuredQueryPlan, case: Dict[str, Any]) -> Tuple[bool, bool, bool]:
    """Returns (predicate_seq_ok, direction_seq_ok, complete_plan_ok)."""
    got_steps = [{"predicate": s.predicate, "direction": s.direction} for s in plan.steps]
    got_preds = [s["predicate"].upper() for s in got_steps]
    got_dirs = [s["direction"].lower() for s in got_steps]

    candidates = [case["expected_steps"]] + list(case.get("accepted_alternative_plans", []))
    pred_ok = False
    dir_ok = False
    steps_ok = False

    for cand in candidates:
        cand_preds = [str(s["predicate"]).upper() for s in cand]
        cand_dirs = [str(s["direction"]).lower() for s in cand]
        if got_preds == cand_preds:
            pred_ok = True
        if got_dirs == cand_dirs:
            dir_ok = True
        if _steps_signature(got_steps) == _steps_signature(cand):
            steps_ok = True

    start_ok = plan.start_entity == case.get("expected_start_entity")
    cons_ok = _constraints_preserved(plan, case.get("expected_constraints", {}))
    complete_ok = start_ok and steps_ok and cons_ok
    return pred_ok, dir_ok, complete_ok


def evaluate_nqc50_cases(
    cases: List[Dict[str, Any]],
    llm_provider: BaseLLMProvider,
    condition_name: str,
    enable_repair: bool = True,
    enable_deterministic_repair: bool = True,
    legacy_eaqc_mode: bool = False,
) -> Dict[str, Any]:
    """Evaluates a single compiler configuration over NQC-50 cases with zero metric fabrication."""
    n = len(cases)
    anchor_eligible = 0
    anchor_hits = 0

    intent_hits = 0
    pred_eligible = 0
    pred_hits = 0
    dir_hits = 0
    cons_hits = 0
    complete_hits = 0

    exec_em_hits = 0
    abstain_expected = 0
    abstain_hits = 0
    answerable_expected = 0
    false_gaps = 0
    unsupported_expected = 0
    unsupported_hits = 0

    repair_attempts = 0
    repair_successes = 0
    incorrect_repairs = 0

    det_routed = 0
    total_llm_calls = 0
    latencies_ms: List[float] = []
    case_records: List[Dict[str, Any]] = []

    repo_cache: Dict[str, InMemoryGraphRepository] = {}

    for case in cases:
        cid = case["case_id"]
        extra_key = json.dumps(case.get("extra_entities", []), sort_keys=True)
        cache_key = f"{case.get('corpus_id', 'SYNTHETIC-CORPUS-V2')}::{extra_key}"
        if cache_key not in repo_cache:
            repo_cache[cache_key] = build_repo_for_case(case)
        repo = repo_cache[cache_key]

        planner = NLQueryPlanner(
            repository=repo,
            llm_provider=llm_provider,
            enable_repair=enable_repair,
            enable_deterministic_repair=enable_deterministic_repair,
            legacy_eaqc_mode=legacy_eaqc_mode,
        )
        engine = BoundedReasoningEngine(repo)
        generator = GroundedAnswerGenerator()

        exp_status = case["expected_status"]
        exp_answers = sorted(case.get("expected_answer_entities", []))
        exp_cons = case.get("expected_constraints", {})
        is_abstain_exp = exp_status in ("insufficient_evidence", "entity_not_found", "ambiguous_entity", "unsupported")
        if is_abstain_exp:
            abstain_expected += 1
        else:
            answerable_expected += 1
        if exp_status == "unsupported":
            unsupported_expected += 1
        if case.get("expected_start_entity"):
            anchor_eligible += 1
        if case.get("expected_steps"):
            pred_eligible += 1

        t0 = time.perf_counter()
        got_status = "error"
        got_answers: List[str] = []
        plan: Optional[StructuredQueryPlan] = None
        telemetry: Dict[str, Any] = {}
        err_msg: Optional[str] = None

        try:
            plan, status_code, telemetry = planner.plan_query_with_telemetry(
                case["question"], cache_policy="disabled"
            )
            if status_code == "UNSUPPORTED" or (plan and plan.unsupported_constraints):
                got_status = "unsupported"
                if exp_status == "unsupported":
                    unsupported_hits += 1
                    abstain_hits += 1
                    exec_em_hits += 1
            else:
                res = engine.execute_query(plan)
                ans = generator.generate_answer(
                    result=res,
                    plan=plan,
                    question=case["question"],
                    telemetry_extra=telemetry,
                )
                got_status = res.status
                got_answers = sorted(ans.terminal_entities)

                status_ok = (
                    got_status == exp_status
                    or (exp_status == "success" and got_status == "contradiction_detected")
                )
                if status_ok and got_answers == exp_answers:
                    exec_em_hits += 1
                if is_abstain_exp and got_status == "insufficient_evidence":
                    abstain_hits += 1
                if not is_abstain_exp and got_status == "insufficient_evidence":
                    false_gaps += 1

        except EntityNotFoundError as enf:
            got_status = "entity_not_found"
            err_msg = str(enf)
            if exp_status == "entity_not_found":
                abstain_hits += 1
                exec_em_hits += 1
                if not case.get("expected_steps"):
                    cons_hits += 1
                    complete_hits += 1
        except AmbiguousEntityError as amb:
            got_status = "ambiguous_entity"
            err_msg = str(amb)
            if exp_status == "ambiguous_entity":
                abstain_hits += 1
                exec_em_hits += 1
                if not case.get("expected_steps"):
                    cons_hits += 1
                    complete_hits += 1
        except (LLMUnavailableError, QueryPlanningError) as qpe:
            got_status = "planning_error"
            err_msg = str(qpe)
            if isinstance(qpe, QueryPlanningError) and getattr(qpe, "telemetry", None):
                telemetry = dict(qpe.telemetry)
        except Exception as exc:
            got_status = "unexpected_error"
            err_msg = str(exc)

        lat_ms = round((time.perf_counter() - t0) * 1000, 2)
        latencies_ms.append(lat_ms)

        llm_calls_case = int(telemetry.get("llm_calls", 0))
        total_llm_calls += llm_calls_case
        route_str = telemetry.get("compilation_route", "")
        if route_str in (
            CompilationRoute.DETERMINISTIC.value,
            CompilationRoute.UNSUPPORTED.value,
            "deterministic_pattern",
        ):
            det_routed += 1

        if telemetry.get("repair_attempted"):
            repair_attempts += 1
            if telemetry.get("repair_successful"):
                repair_successes += 1

        # Intent & anchor checks when telemetry / plan available
        got_intent = telemetry.get("intent")
        if got_intent == case.get("expected_intent") or (
            got_status in ("entity_not_found", "ambiguous_entity") and case.get("expected_intent") == "RELATIONSHIP_LOOKUP"
        ):
            intent_hits += 1

        if plan is not None:
            if case.get("expected_start_entity") and plan.start_entity == case["expected_start_entity"]:
                anchor_hits += 1
            if exp_status == "unsupported":
                if _constraints_preserved(plan, exp_cons):
                    cons_hits += 1
                    complete_hits += 1
            elif case.get("expected_steps"):
                p_ok, d_ok, c_ok = _plan_matches_expected(plan, case)
                if p_ok:
                    pred_hits += 1
                if d_ok:
                    dir_hits += 1
                if _constraints_preserved(plan, exp_cons):
                    cons_hits += 1
                if c_ok:
                    complete_hits += 1
                if telemetry.get("repair_attempted") and telemetry.get("repair_successful") and not c_ok:
                    incorrect_repairs += 1

        case_records.append(
            {
                "case_id": cid,
                "category": case["category"],
                "split": case["split"],
                "question": case["question"],
                "expected_status": exp_status,
                "predicted_status": got_status,
                "expected_answers": exp_answers,
                "predicted_answers": got_answers,
                "compilation_route": route_str or got_status,
                "llm_calls": llm_calls_case,
                "repair_attempted": bool(telemetry.get("repair_attempted", False)),
                "repair_successful": bool(telemetry.get("repair_successful", False)),
                "latency_ms": lat_ms,
                "error": err_msg,
            }
        )

    def _pct(num: int, den: int) -> float:
        return round(num / den, 4) if den else 0.0

    summary = {
        "condition": condition_name,
        "cases_evaluated": n,
        "entity_anchoring_accuracy": _pct(anchor_hits, anchor_eligible),
        "intent_classification_accuracy": _pct(intent_hits, n),
        "predicate_sequence_accuracy": _pct(pred_hits, pred_eligible),
        "traversal_direction_accuracy": _pct(dir_hits, pred_eligible),
        "constraint_preservation_accuracy": _pct(cons_hits, n),
        "complete_query_plan_accuracy": _pct(complete_hits, n),
        "answer_exact_match": _pct(exec_em_hits, n),
        "abstention_accuracy": _pct(abstain_hits, abstain_expected),
        "false_knowledge_gap_rate": _pct(false_gaps, answerable_expected),
        "unsupported_constraint_handling": _pct(unsupported_hits, unsupported_expected),
        "repair_success_rate": _pct(repair_successes, repair_attempts),
        "incorrect_repair_rate": _pct(incorrect_repairs, repair_attempts),
        "deterministic_routing_coverage": _pct(det_routed, n),
        "llm_calls_per_question": round(total_llm_calls / n, 4) if n else 0.0,
        "latency_median_ms": round(statistics.median(latencies_ms), 2) if latencies_ms else 0.0,
        "latency_mean_ms": round(statistics.mean(latencies_ms), 2) if latencies_ms else 0.0,
    }
    return {"summary": summary, "cases": case_records}


def run_matched_experiment(
    mode: str = "offline",
    output_name: str = "q03-nqc50-eval",
    model: str = "qwen3:4b",
    case_ids: Optional[List[str]] = None,
) -> Dict[str, Any]:
    cases: List[Dict[str, Any]] = json.loads(NQC50_PATH.read_text(encoding="utf-8"))
    dataset_sha = compute_file_sha256(NQC50_PATH)

    if case_ids:
        wanted = {cid.strip().upper() for cid in case_ids if cid.strip()}
        selected = [c for c in cases if c["case_id"].upper() in wanted]
    elif mode == "pilot":
        selected = [c for c in cases if c.get("pilot")]
    else:
        selected = cases

    if mode == "pilot":
        provider: BaseLLMProvider = OllamaProvider(model=model, timeout=90.0)
        if not provider.is_available():
            raise RuntimeError(f"Ollama with model '{model}' is not online for live pilot.")
    else:
        provider = OfflineSentinelProvider(model_name="offline-sentinel")

    cond_a = evaluate_nqc50_cases(
        selected, provider, "A_legacy_eaqc", enable_repair=False, enable_deterministic_repair=False, legacy_eaqc_mode=True
    )
    cond_b = evaluate_nqc50_cases(
        selected, provider, "B_asqc_det_and_llm_repair", enable_repair=True, enable_deterministic_repair=True, legacy_eaqc_mode=False
    )
    cond_c = evaluate_nqc50_cases(
        selected, provider, "C_asqc_det_repair_only", enable_repair=False, enable_deterministic_repair=True, legacy_eaqc_mode=False
    )
    cond_d = evaluate_nqc50_cases(
        selected, provider, "D_asqc_no_repair", enable_repair=False, enable_deterministic_repair=False, legacy_eaqc_mode=False
    )

    payload = {
        "experiment_id": output_name,
        "mode": mode,
        "model": model if mode == "pilot" else "offline-sentinel",
        "nqc50_sha256": dataset_sha,
        "total_cases": len(selected),
        "conditions": {
            "A_legacy_eaqc": cond_a,
            "B_asqc_det_and_llm_repair": cond_b,
            "C_asqc_det_repair_only": cond_c,
            "D_asqc_no_repair": cond_d,
        },
    }

    out_dir = RESULTS_DIR / output_name
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "query_eval_results.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return payload


def main() -> None:
    parser = argparse.ArgumentParser(description="NOESIS Q-03 ASQC Evaluation Runner")
    parser.add_argument("--mode", choices=["offline", "pilot"], default="offline")
    parser.add_argument("--output", default="q03-nqc50-offline")
    parser.add_argument("--model", default="qwen3:4b")
    parser.add_argument("--case-ids", default="", help="Optional comma-separated list of NQC case IDs.")
    args = parser.parse_args()

    ids_list = [x.strip() for x in args.case_ids.split(",") if x.strip()] if args.case_ids else None
    result = run_matched_experiment(mode=args.mode, output_name=args.output, model=args.model, case_ids=ids_list)
    print(f"NQC-50 SHA256: {result['nqc50_sha256']}")
    for cname, cdata in result["conditions"].items():
        print(f"=== {cname} ===")
        print(json.dumps(cdata["summary"], indent=2))


if __name__ == "__main__":
    main()
