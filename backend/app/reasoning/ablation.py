"""Counterfactual Evidence Ablation, Group Ablation, Critical Sources & Minimal Evidence Sets."""

from __future__ import annotations

from itertools import combinations
from typing import Any, Dict, List, Set

from backend.app.evidence.dependency import SourceDependencyAnalyzer
from backend.app.reasoning.engine import BoundedReasoningEngine
from backend.app.reasoning.models import StructuredQueryPlan


def evaluate_evidence_ablation(
    engine: BoundedReasoningEngine,
    plan: StructuredQueryPlan,
    target_entity_id: str,
    max_single_tests: int = 100,
    max_group_tests: int = 100,
    compute_minimal_sets: bool = True,
    max_minimal_set_docs: int = 10,
    max_minimal_combos: int = 256,
) -> Dict[str, Any]:
    """Tests non-destructive single-document, dependency-group, critical-source, and bounded minimal evidence sets.

    Metrics returned:
      - individual_source_removal_robustness (alias: robustness_score):
          Fraction of tested single-document exclusions preserving `target_entity_id`.
          Zero if baseline unsupported; 0.0 if `0` tested documents when baseline failed.
      - group_removal_robustness:
          Fraction of tested independent SourceDependencyGroup exclusions preserving `target_entity_id`.
      - path_retention_ratio:
          Mean fraction of baseline target reasoning paths retained across single-document exclusions.
      - source_dependency_concentration:
          Herfindahl concentration index sum_g (|docs_g| / |docs_total|)^2 across dependency groups in [0, 1].
    """
    baseline_plan = plan.model_copy(
        update={"excluded_document_ids": [], "excluded_source_groups": []}
    )
    baseline_res = engine.execute_query(baseline_plan)

    baseline_targets = {e.id for e in baseline_res.matching_entities}
    if target_entity_id not in baseline_targets:
        return {
            "target_entity_id": target_entity_id,
            "baseline_supported": False,
            "baseline_status": baseline_res.status,
            "robustness_score": 0.0,
            "individual_source_removal_robustness": 0.0,
            "group_removal_robustness": 0.0,
            "path_retention_ratio": 0.0,
            "source_dependency_concentration": 0.0,
            "critical_sources": [],
            "redundant_sources": [],
            "contradiction_altering_sources": [],
            "shared_across_paths_sources": [],
            "source_dependency_groups": [],
            "critical_source_groups": [],
            "redundant_source_groups": [],
            "ablation_results": [],
            "group_ablation_results": [],
            "minimal_sufficient_evidence_sets": [],
            "minimal_sets_status": "baseline_unsupported",
            "analysis_completeness": "complete" if not baseline_res.search_limit_reached else "truncated_paths",
            "summary": "Target entity was not supported even under baseline full-corpus conditions.",
        }

    target_paths = [p for p in baseline_res.paths if p.terminal_entity.id == target_entity_id]
    baseline_paths_count = len(target_paths)
    baseline_conflict_ids = {c.id for c in baseline_res.conflicting_claims}

    # Gather supporting documents and track cross-path document sharing
    relevant_doc_ids: Set[str] = set()
    doc_path_hits: Dict[str, int] = {}
    relevant_ev = []
    for path in target_paths:
        seen_in_path: Set[str] = set()
        for did in path.supporting_document_ids:
            relevant_doc_ids.add(did)
            if did not in seen_in_path:
                doc_path_hits[did] = doc_path_hits.get(did, 0) + 1
                seen_in_path.add(did)
        for seg in path.segments:
            relevant_ev.extend(seg.evidence)

    # Include active opposing/disputing documents linked to conflicts on target paths so we detect
    # contradiction-altering sources as well!
    disputing_doc_ids: Set[str] = set()
    for cc in baseline_res.conflicting_claims:
        for ev in engine.repo.get_evidence_for_claim(cc.id):
            disputing_doc_ids.add(ev.document_id)

    doc_list = sorted(relevant_doc_ids)
    shared_across_paths = sorted(did for did, cnt in doc_path_hits.items() if cnt >= 2)

    # Dependency clustering over supporting documents (reusing cached subset analyzer when available)
    docs_attr = getattr(engine.repo, "documents", None)
    docs_by_id = docs_attr if isinstance(docs_attr, dict) else {d.id: d for d in engine.repo.list_documents()}
    sup_docs = [docs_by_id[did] for did in doc_list if did in docs_by_id]
    subset_fn = getattr(engine, "_analyze_subset_dependencies", None)
    if subset_fn is not None:
        dep_summary = subset_fn(sup_docs, relevant_ev)
    else:
        dep_analyzer = SourceDependencyAnalyzer()
        dep_summary = dep_analyzer.analyze_documents(sup_docs, relevant_ev)

    # 1. Single-document counterfactual ablation
    critical_sources: List[str] = []
    redundant_sources: List[str] = []
    contradiction_altering_sources: List[str] = []
    ablation_details: List[Dict[str, Any]] = []
    path_retention_samples: List[float] = []

    tested_single_docs = doc_list[:max_single_tests]
    single_truncated = len(doc_list) > max_single_tests or baseline_res.search_limit_reached

    for doc_id in tested_single_docs:
        ablated_plan = baseline_plan.model_copy(update={"excluded_document_ids": [doc_id]})
        ablated_res = engine.execute_query(ablated_plan)

        survived = target_entity_id in {e.id for e in ablated_res.matching_entities}
        surviving_paths = [p for p in ablated_res.paths if p.terminal_entity.id == target_entity_id]
        retention = (len(surviving_paths) / baseline_paths_count) if baseline_paths_count > 0 else 0.0
        path_retention_samples.append(retention)

        abl_conflict_ids = {c.id for c in ablated_res.conflicting_claims}
        contra_changed = (ablated_res.status != baseline_res.status) or (abl_conflict_ids != baseline_conflict_ids)
        if contra_changed:
            contradiction_altering_sources.append(doc_id)

        ablation_details.append(
            {
                "excluded_document_id": doc_id,
                "conclusion_survived": survived,
                "active_paths_count": len(surviving_paths),
                "path_retention_ratio": round(retention, 4),
                "contradiction_status_changed": contra_changed,
                "resulting_status": ablated_res.status,
            }
        )
        if survived:
            redundant_sources.append(doc_id)
        else:
            critical_sources.append(doc_id)

    # Check disputing-only docs for contradiction-altering effects (non-supporting dossiers like CH_DOC_04)
    for disp_did in sorted(disputing_doc_ids - relevant_doc_ids)[:max_single_tests]:
        abl_disp_res = engine.execute_query(baseline_plan.model_copy(update={"excluded_document_ids": [disp_did]}))
        abl_c_ids = {c.id for c in abl_disp_res.conflicting_claims}
        if (abl_disp_res.status != baseline_res.status) or (abl_c_ids != baseline_conflict_ids):
            contradiction_altering_sources.append(disp_did)

    # 2. Independent source-dependency-group ablation
    group_ablation_results: List[Dict[str, Any]] = []
    critical_source_groups: List[str] = []
    redundant_source_groups: List[str] = []

    tested_groups = dep_summary.dependency_groups[:max_group_tests]
    group_truncated = len(dep_summary.dependency_groups) > max_group_tests

    for grp in tested_groups:
        grp_abl_plan = baseline_plan.model_copy(update={"excluded_document_ids": list(grp.document_ids)})
        grp_res = engine.execute_query(grp_abl_plan)
        g_survived = target_entity_id in {e.id for e in grp_res.matching_entities}
        g_paths = [p for p in grp_res.paths if p.terminal_entity.id == target_entity_id]
        g_ret = (len(g_paths) / baseline_paths_count) if baseline_paths_count > 0 else 0.0
        g_contra_changed = (grp_res.status != baseline_res.status) or (
            {c.id for c in grp_res.conflicting_claims} != baseline_conflict_ids
        )

        group_ablation_results.append(
            {
                "group_id": grp.group_id,
                "dependency_type": grp.dependency_type,
                "excluded_document_ids": grp.document_ids,
                "conclusion_survived": g_survived,
                "active_paths_count": len(g_paths),
                "path_retention_ratio": round(g_ret, 4),
                "contradiction_status_changed": g_contra_changed,
                "resulting_status": grp_res.status,
            }
        )
        if g_survived:
            redundant_source_groups.append(grp.group_id)
        else:
            critical_source_groups.append(grp.group_id)

    # 3. Three distinct robustness metrics
    n_single = len(tested_single_docs)
    indiv_robustness = round(len(redundant_sources) / n_single, 4) if n_single > 0 else 1.0

    n_groups = len(tested_groups)
    grp_robustness = round(len(redundant_source_groups) / n_groups, 4) if n_groups > 0 else 1.0

    mean_path_retention = round(
        sum(path_retention_samples) / len(path_retention_samples), 4
    ) if path_retention_samples else 0.0

    if n_single > 0 and dep_summary.dependency_groups:
        dep_conc = round(
            sum((len(g.document_ids) / n_single) ** 2 for g in dep_summary.dependency_groups),
            4,
        )
    else:
        dep_conc = 0.0

    # 4. Bounded Minimal Sufficient Evidence Sets (by increasing subset size)
    minimal_sets: List[List[str]] = []
    minimal_status = "disabled"
    if compute_minimal_sets:
        if n_single == 0:
            minimal_status = "empty"
        elif n_single > max_minimal_set_docs:
            minimal_status = "skipped_budget"
        else:
            combos_evaluated = 0
            truncated_min = False
            for k in range(1, n_single + 1):
                if combos_evaluated >= max_minimal_combos:
                    truncated_min = True
                    break
                for subset in combinations(doc_list, k):
                    if combos_evaluated >= max_minimal_combos:
                        truncated_min = True
                        break
                    s_set = set(subset)
                    # Skip supersets of already discovered minimal sufficient sets
                    if any(set(ms).issubset(s_set) for ms in minimal_sets):
                        continue
                    combos_evaluated += 1
                    excl = [d for d in doc_list if d not in s_set]
                    sub_res = engine.execute_query(
                        baseline_plan.model_copy(update={"excluded_document_ids": excl})
                    )
                    if target_entity_id in {e.id for e in sub_res.matching_entities}:
                        minimal_sets.append(list(subset))
            minimal_status = "truncated" if truncated_min else "exact"

    completeness = (
        "truncated"
        if (single_truncated or group_truncated or minimal_status in ("truncated", "skipped_budget"))
        else "complete"
    )

    return {
        "target_entity_id": target_entity_id,
        "baseline_supported": True,
        "baseline_status": baseline_res.status,
        "total_supporting_documents": len(doc_list),
        "estimated_independent_source_groups": dep_summary.estimated_independent_source_groups,
        "robustness_score": indiv_robustness,
        "individual_source_removal_robustness": indiv_robustness,
        "group_removal_robustness": grp_robustness,
        "path_retention_ratio": mean_path_retention,
        "source_dependency_concentration": dep_conc,
        "critical_sources": critical_sources,
        "redundant_sources": redundant_sources,
        "contradiction_altering_sources": sorted(dict.fromkeys(contradiction_altering_sources)),
        "shared_across_paths_sources": shared_across_paths,
        "source_dependency_groups": [g.model_dump() for g in dep_summary.dependency_groups],
        "critical_source_groups": critical_source_groups,
        "redundant_source_groups": redundant_source_groups,
        "ablation_results": ablation_details,
        "group_ablation_results": group_ablation_results,
        "minimal_sufficient_evidence_sets": minimal_sets,
        "minimal_sets_status": minimal_status,
        "computational_limits": {
            "max_single_tests": max_single_tests,
            "max_group_tests": max_group_tests,
            "max_minimal_set_docs": max_minimal_set_docs,
            "max_minimal_combos": max_minimal_combos,
            "single_truncated": single_truncated,
            "group_truncated": group_truncated,
        },
        "analysis_completeness": completeness,
        "summary": (
            f"Conclusion survives {len(redundant_sources)}/{n_single} single-source removals "
            f"(Robustness R(a) = {indiv_robustness}, Group R = {grp_robustness}, "
            f"Path Retention = {mean_path_retention}, Concentration HHI = {dep_conc}). "
            f"Critical docs: {critical_sources}; Critical groups: {critical_source_groups}."
        ),
    }
