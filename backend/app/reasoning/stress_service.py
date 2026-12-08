"""Stress Lab 2.0 & Conflict Radar 2.0 Analytics Service.

Reuses BoundedReasoningEngine, evaluate_evidence_ablation,
SourceDependencyAnalyzer, classify_claim_evidence, and
evaluate_claim_pair_conflict without duplicating core reasoning logic.
"""

from __future__ import annotations

import re
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from pydantic import BaseModel, Field

from backend.app.evidence.classification import classify_claim_evidence
from backend.app.evidence.contradictions import evaluate_claim_pair_conflict
from backend.app.evidence.dependency import SourceDependencyAnalyzer, SourceDependencyGroup
from backend.app.ontology.models import Claim, Document, Entity, Evidence
from backend.app.ontology.temporal import evaluate_temporal_compatibility
from backend.app.reasoning.ablation import evaluate_evidence_ablation
from backend.app.reasoning.engine import BoundedReasoningEngine
from backend.app.reasoning.models import ReasoningResult, StructuredQueryPlan, TraversalStep

_WORD_TOKEN_RE = re.compile(r"\b[A-Za-z][A-Za-z0-9_-]{2,}\b")
_YEAR_RE = re.compile(r"\b((?:19|20)\d{2})\b")
_STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "were", "was", "are", "been",
    "have", "has", "had", "into", "over", "between", "under", "during", "prior", "after",
    "before", "states", "state", "indicated", "indicates", "according", "report", "reports",
}


class StressExperimentRequest(BaseModel):
    """Request payload for running an interactive counterfactual experiment."""

    query_plan: StructuredQueryPlan
    investigation_id: Optional[str] = None
    target_entity_id: Optional[str] = None
    excluded_document_ids: List[str] = Field(default_factory=list)
    excluded_evidence_ids: List[str] = Field(default_factory=list)
    excluded_source_groups: List[str] = Field(default_factory=list)
    included_only_document_ids: Optional[List[str]] = None
    exclude_opposing_evidence: bool = False
    temporal_override: Optional[str] = None
    include_ablation_matrix: bool = True
    max_single_tests: int = Field(default=30, ge=1, le=100)
    max_group_tests: int = Field(default=30, ge=1, le=100)


class ConflictCounterfactualRequest(BaseModel):
    """Request payload for testing counterfactual source removals on a conflict pair."""

    claim_1_id: str
    claim_2_id: str
    excluded_document_ids: List[str] = Field(default_factory=list)
    excluded_evidence_ids: List[str] = Field(default_factory=list)
    excluded_source_groups: List[str] = Field(default_factory=list)
    temporal_constraint: Optional[str] = None


def _extract_meaningful_tokens(text: str) -> Set[str]:
    return {
        tok.lower()
        for tok in _WORD_TOKEN_RE.findall(text or "")
        if tok.lower() not in _STOPWORDS
    }


def _parse_temporal_span(raw_scope: Optional[str]) -> Tuple[Optional[int], Optional[int], str]:
    if not raw_scope or not raw_scope.strip():
        return (None, None, "undated")
    years = [int(y) for y in _YEAR_RE.findall(raw_scope)]
    if not years:
        return (None, None, "undated")
    if "-" in raw_scope or "to" in raw_scope.lower():
        return (min(years), max(years), "validity_period")
    return (years[0], years[0], "event_date")


class StressConflictAnalyticsService:
    """Orchestrates deterministic counterfactual diffs, robustness summaries, and conflict briefings."""

    def __init__(self, engine: BoundedReasoningEngine) -> None:
        self.engine = engine
        self.dep_analyzer = SourceDependencyAnalyzer()

    def _build_graph_payload(
        self,
        res: ReasoningResult,
        claim_diffs: Dict[str, str],
        entities_by_id: Dict[str, Entity],
        ev_by_claim: Dict[str, List[Evidence]],
    ) -> Dict[str, Any]:
        """Extracts consistent graph nodes & edges from a ReasoningResult preserving exact entity/claim IDs."""
        nodes_map: Dict[str, Dict[str, Any]] = {}
        edges_map: Dict[str, Dict[str, Any]] = {}

        if res.start_entity:
            nodes_map[res.start_entity.id] = {
                "id": res.start_entity.id,
                "label": res.start_entity.canonical_name,
                "entity_type": res.start_entity.type.value,
                "role": "start",
            }

        target_ids = {e.id for e in res.matching_entities}
        for ent in res.matching_entities:
            nodes_map[ent.id] = {
                "id": ent.id,
                "label": ent.canonical_name,
                "entity_type": ent.type.value,
                "role": "target",
            }

        for p_idx, path in enumerate(res.paths):
            for seg in path.segments:
                for ent in (seg.from_entity, seg.to_entity):
                    if ent.id not in nodes_map:
                        role = "target" if ent.id in target_ids else "intermediate"
                        nodes_map[ent.id] = {
                            "id": ent.id,
                            "label": ent.canonical_name,
                            "entity_type": ent.type.value,
                            "role": role,
                        }
                c = seg.claim
                if c.id not in edges_map:
                    edges_map[c.id] = {
                        "id": c.id,
                        "source": c.subject_id,
                        "target": c.object_id,
                        "predicate": c.predicate,
                        "polarity": c.polarity.value,
                        "temporal_scope": c.temporal_scope,
                        "is_disputed": seg.is_disputed or bool(c.contradiction_ids),
                        "evidence_count": len(seg.evidence),
                        "document_ids": sorted({ev.document_id for ev in seg.evidence}),
                        "path_indices": [p_idx],
                        "diff_status": claim_diffs.get(c.id, "unchanged"),
                    }
                else:
                    if p_idx not in edges_map[c.id]["path_indices"]:
                        edges_map[c.id]["path_indices"].append(p_idx)

        # Include opposing conflicting claims attached to any visible node so conflicts are inspectable
        for cc in res.conflicting_claims:
            if cc.id not in edges_map and (cc.subject_id in nodes_map or cc.object_id in nodes_map):
                for nid in (cc.subject_id, cc.object_id):
                    if nid not in nodes_map and nid in entities_by_id:
                        e = entities_by_id[nid]
                        nodes_map[nid] = {
                            "id": e.id,
                            "label": e.canonical_name,
                            "entity_type": e.type.value,
                            "role": "conflict_context",
                        }
                evs = ev_by_claim.get(cc.id, [])
                edges_map[cc.id] = {
                    "id": cc.id,
                    "source": cc.subject_id,
                    "target": cc.object_id,
                    "predicate": cc.predicate,
                    "polarity": cc.polarity.value,
                    "temporal_scope": cc.temporal_scope,
                    "is_disputed": True,
                    "evidence_count": len(evs),
                    "document_ids": sorted({ev.document_id for ev in evs}),
                    "path_indices": [],
                    "diff_status": "conflicting",
                }

        return {
            "nodes": list(nodes_map.values()),
            "edges": list(edges_map.values()),
        }

    def evaluate_experiment(self, req: StressExperimentRequest) -> Dict[str, Any]:
        """Executes baseline and counterfactual reasoning plans and builds rich before/after analysis."""
        t0 = time.perf_counter()
        repo = self.engine.repo
        entities_by_id = {e.id: e for e in repo.list_entities()}
        docs_by_id = {d.id: d for d in repo.list_documents()}
        warnings: List[str] = []

        missing_excl_docs = [d for d in req.excluded_document_ids if d not in docs_by_id]
        if missing_excl_docs:
            warnings.append(
                f"Selected excluded document ID(s) {missing_excl_docs} are not present in the active repository."
            )

        # 1. Execute baseline preserving original constraints (before interactive Stress Lab overrides)
        baseline_plan = req.query_plan.model_copy(
            update={
                "excluded_document_ids": list(req.query_plan.excluded_document_ids or []),
                "excluded_evidence_ids": list(req.query_plan.excluded_evidence_ids or []),
            }
        )
        baseline_res = self.engine.execute_query(baseline_plan)

        target_id = req.target_entity_id or baseline_plan.target_entity_id
        if not target_id and baseline_res.matching_entities:
            target_id = baseline_res.matching_entities[0].id

        # Identify baseline claims, evidence & opposing claims
        orig_claims_by_id: Dict[str, Claim] = {}
        orig_ev_per_claim: Dict[str, List[Evidence]] = {}
        orig_doc_to_claims: Dict[str, Set[str]] = {}
        orig_doc_to_quotes: Dict[str, List[Dict[str, Any]]] = {}
        opposing_doc_to_quotes: Dict[str, List[Dict[str, Any]]] = {}

        for path in baseline_res.paths:
            for seg in path.segments:
                c = seg.claim
                orig_claims_by_id[c.id] = c
                orig_ev_per_claim[c.id] = seg.evidence
                for ev in seg.evidence:
                    orig_doc_to_claims.setdefault(ev.document_id, set()).add(c.id)
                    orig_doc_to_quotes.setdefault(ev.document_id, []).append(
                        {
                            "evidence_id": ev.id,
                            "claim_id": c.id,
                            "predicate": c.predicate,
                            "quote": ev.quote,
                            "char_offset_start": ev.char_offset_start,
                            "char_offset_end": ev.char_offset_end,
                        }
                    )

        opposing_only_docs: Set[str] = set()
        for cc in baseline_res.conflicting_claims:
            cc_evs = repo.get_evidence_for_claim(cc.id)
            for ev in cc_evs:
                opposing_doc_to_quotes.setdefault(ev.document_id, []).append(
                    {
                        "evidence_id": ev.id,
                        "claim_id": cc.id,
                        "predicate": cc.predicate,
                        "quote": ev.quote,
                        "char_offset_start": ev.char_offset_start,
                        "char_offset_end": ev.char_offset_end,
                    }
                )
                if ev.document_id not in orig_doc_to_claims:
                    opposing_only_docs.add(ev.document_id)

        all_relevant_doc_ids = sorted(
            set(orig_doc_to_claims.keys())
            | set(opposing_doc_to_quotes.keys())
            | set(baseline_res.critical_documents)
            | set(req.excluded_document_ids)
        )

        # Dependency clustering on relevant documents
        relevant_docs = [docs_by_id[d] for d in all_relevant_doc_ids if d in docs_by_id]
        relevant_ev_list = [
            ev
            for evs in orig_ev_per_claim.values()
            for ev in evs
        ]
        dep_summary = self.dep_analyzer.analyze_documents(relevant_docs, relevant_ev_list)

        # Resolve group exclusions into effective document exclusions
        effective_excluded: Set[str] = set(baseline_plan.excluded_document_ids or []) | set(
            req.excluded_document_ids or []
        )
        group_map: Dict[str, SourceDependencyGroup] = {
            g.group_id: g for g in dep_summary.dependency_groups
        }
        for gid in req.excluded_source_groups:
            if gid in group_map:
                effective_excluded.update(group_map[gid].document_ids)

        if req.exclude_opposing_evidence:
            effective_excluded.update(opposing_only_docs)

        # Build modified plan respecting whitelists ("Use only Doc C"), evidence exclusions, and temporal override
        effective_excluded_evs = sorted(
            set(baseline_plan.excluded_evidence_ids or []) | set(req.excluded_evidence_ids or [])
        )
        if req.included_only_document_ids is not None and len(req.included_only_document_ids) == 0:
            warnings.append("No sources selected in active source-only restriction.")
            effective_whitelist = ["__EMPTY_SOURCE_SELECTION__"]
        elif req.included_only_document_ids is not None:
            effective_whitelist = list(req.included_only_document_ids)
        else:
            effective_whitelist = list(baseline_plan.source_document_ids or [])

        modified_plan = baseline_plan.model_copy(
            update={
                "excluded_document_ids": sorted(effective_excluded),
                "excluded_evidence_ids": effective_excluded_evs,
                "excluded_source_groups": list(req.excluded_source_groups or []),
                "source_document_ids": effective_whitelist,
                "temporal_constraint": req.temporal_override
                if req.temporal_override is not None
                else baseline_plan.temporal_constraint,
            }
        )
        modified_res = self.engine.execute_query(modified_plan)

        # Run bounded counterfactual ablation on original plan for robustness & critical-source discovery
        ablation_report: Optional[Dict[str, Any]] = None
        if req.include_ablation_matrix and target_id:
            ablation_report = evaluate_evidence_ablation(
                engine=self.engine,
                plan=baseline_plan,
                target_entity_id=target_id,
                max_single_tests=req.max_single_tests,
                max_group_tests=req.max_group_tests,
                compute_minimal_sets=True,
                max_minimal_set_docs=8,
                max_minimal_combos=64,
            )

        # Compute before-vs-after claim diffs
        mod_claims_by_id: Dict[str, Claim] = {}
        mod_ev_per_claim: Dict[str, List[Evidence]] = {}
        for path in modified_res.paths:
            for seg in path.segments:
                mod_claims_by_id[seg.claim.id] = seg.claim
                mod_ev_per_claim[seg.claim.id] = seg.evidence

        claim_diffs_orig: Dict[str, str] = {}
        claim_diffs_mod: Dict[str, str] = {}
        affected_claims: List[Dict[str, Any]] = []

        all_claim_ids = sorted(set(orig_claims_by_id.keys()) | set(mod_claims_by_id.keys()))
        for cid in all_claim_ids:
            in_orig = cid in orig_claims_by_id
            in_mod = cid in mod_claims_by_id
            c = mod_claims_by_id.get(cid) or orig_claims_by_id[cid]
            orig_ev_cnt = len(orig_ev_per_claim.get(cid, []))
            mod_ev_cnt = len(mod_ev_per_claim.get(cid, []))

            if in_orig and not in_mod:
                status = "removed"
                claim_diffs_orig[cid] = "removed"
            elif in_mod and not in_orig:
                status = "alternative_revealed"
                claim_diffs_mod[cid] = "alternative_revealed"
            elif mod_ev_cnt < orig_ev_cnt:
                status = "reduced_evidence"
                claim_diffs_orig[cid] = "reduced_evidence"
                claim_diffs_mod[cid] = "reduced_evidence"
            else:
                status = "unchanged"
                claim_diffs_orig[cid] = "unchanged"
                claim_diffs_mod[cid] = "unchanged"

            if status != "unchanged":
                subj_name = entities_by_id.get(c.subject_id).canonical_name if c.subject_id in entities_by_id else c.subject_id
                obj_name = entities_by_id.get(c.object_id).canonical_name if c.object_id in entities_by_id else c.object_id
                affected_claims.append(
                    {
                        "claim_id": cid,
                        "subject_name": subj_name,
                        "predicate": c.predicate,
                        "object_name": obj_name,
                        "diff_status": status,
                        "original_evidence_count": orig_ev_cnt,
                        "remaining_evidence_count": mod_ev_cnt,
                    }
                )

        # Build evidence map for extra context claims
        extra_ev_map: Dict[str, List[Evidence]] = {**orig_ev_per_claim, **mod_ev_per_claim}
        for cc in [*baseline_res.conflicting_claims, *modified_res.conflicting_claims]:
            if cc.id not in extra_ev_map:
                extra_ev_map[cc.id] = repo.get_evidence_for_claim(cc.id)

        original_graph = self._build_graph_payload(
            baseline_res, claim_diffs_orig, entities_by_id, extra_ev_map
        )
        modified_graph = self._build_graph_payload(
            modified_res, claim_diffs_mod, entities_by_id, extra_ev_map
        )

        # Append ghosted "removed" edges into modified_graph so Before/After overlay or modified focus shows what broke!
        existing_mod_nodes = {n["id"] for n in modified_graph["nodes"]}
        for n in original_graph["nodes"]:
            if n["id"] not in existing_mod_nodes:
                modified_graph["nodes"].append({**n, "ghost": True})
                existing_mod_nodes.add(n["id"])
        existing_mod_edges = {e["id"] for e in modified_graph["edges"]}
        for e in original_graph["edges"]:
            if e["id"] not in existing_mod_edges and e["diff_status"] == "removed":
                modified_graph["edges"].append({**e, "diff_status": "removed", "ghost": True})

        # Conclusion comparison outcome classification
        orig_targets = [e.canonical_name for e in baseline_res.matching_entities]
        mod_targets = [e.canonical_name for e in modified_res.matching_entities]
        orig_target_ids = {e.id for e in baseline_res.matching_entities}
        mod_target_ids = {e.id for e in modified_res.matching_entities}
        orig_conflict_ids = {c.id for c in baseline_res.conflicting_claims}
        mod_conflict_ids = {c.id for c in modified_res.conflicting_claims}

        target_survived = bool(target_id and target_id in mod_target_ids)
        if baseline_res.search_limit_reached or modified_res.search_limit_reached:
            outcome_category = "Analysis incomplete"
        elif not baseline_res.matching_entities:
            outcome_category = "Analysis incomplete"
        elif not modified_res.matching_entities or (target_id and not target_survived):
            outcome_category = "Conclusion no longer supported"
        elif orig_target_ids != mod_target_ids:
            outcome_category = "Conclusion changed"
        elif orig_conflict_ids != mod_conflict_ids:
            outcome_category = "Conflict status changed"
        elif mod_conflict_ids:
            outcome_category = "Conflicting evidence remains"
        else:
            outcome_category = "Conclusion remains supported"

        # Source inventory cards
        critical_set = set(ablation_report.get("critical_sources", [])) if ablation_report else set(baseline_res.critical_documents)
        critical_details: List[Dict[str, Any]] = []
        ablation_rows = (
            {row["excluded_document_id"]: row for row in ablation_report.get("ablation_results", [])}
            if ablation_report
            else {}
        )

        sources_inventory: List[Dict[str, Any]] = []
        for did in all_relevant_doc_ids:
            doc = docs_by_id.get(did)
            gid = dep_summary.document_to_group.get(did)
            grp = group_map.get(gid) if gid else None
            sup_quotes = orig_doc_to_quotes.get(did, [])
            opp_quotes = opposing_doc_to_quotes.get(did, [])
            sup_claims = sorted(orig_doc_to_claims.get(did, set()))
            is_crit = did in critical_set
            sources_inventory.append(
                {
                    "document_id": did,
                    "title": doc.title if doc else did,
                    "publication_date": doc.publication_date if doc else None,
                    "source_type": doc.source_type if doc else "unknown",
                    "eligible_supporting_claims": len(sup_claims),
                    "supporting_evidence_count": len(sup_quotes),
                    "opposing_evidence_count": len(opp_quotes),
                    "dependency_group_id": gid,
                    "dependency_type": grp.dependency_type if grp else "unknown",
                    "dependency_notes": grp.notes if grp else "",
                    "is_critical": is_crit,
                    "is_excluded": did in effective_excluded or (
                        bool(effective_whitelist) and did not in effective_whitelist
                    ),
                    "affected_claim_ids": sup_claims,
                    "supporting_quotes": sup_quotes,
                    "opposing_quotes": opp_quotes,
                }
            )
            if is_crit:
                abl_row = ablation_rows.get(did, {})
                affected_path_indices = [
                    idx
                    for idx, path in enumerate(baseline_res.paths)
                    if did in path.supporting_document_ids
                ]
                critical_details.append(
                    {
                        "document_id": did,
                        "title": doc.title if doc else did,
                        "affected_path_indices": affected_path_indices,
                        "affected_claim_ids": sup_claims,
                        "surviving_alternatives_count": abl_row.get("active_paths_count", 0),
                        "dependency_group_id": gid,
                        "associated_evidence": sup_quotes,
                        "explanation": (
                            f"Excluding '{doc.title if doc else did}' severs {len(affected_path_indices)} supporting path(s) "
                            f"and reduces surviving alternative paths to {abl_row.get('active_paths_count', 0)}."
                        ),
                    }
                )

        # Structured robustness metrics derived strictly from actual counterfactual runs
        ablation_rows_list = ablation_report.get("ablation_results", []) if ablation_report else []
        tested_single = len(ablation_rows_list)
        invalidating_single = sum(1 for r in ablation_rows_list if not r.get("conclusion_survived", False))
        surviving_single = tested_single - invalidating_single
        group_rows_list = ablation_report.get("group_ablation_results", []) if ablation_report else []
        tested_groups = len(group_rows_list)
        surviving_groups = sum(1 for r in group_rows_list if r.get("conclusion_survived", False))

        total_experiments = tested_single + tested_groups
        total_preserving = surviving_single + surviving_groups
        completeness = ablation_report.get("analysis_completeness", "complete") if ablation_report else "partial"

        if completeness != "complete":
            readability_label = "Insufficient analysis"
        elif len(baseline_res.paths) <= 1 or len(critical_set) == len(all_relevant_doc_ids) and tested_single > 0:
            readability_label = "Single-source dependent"
        elif invalidating_single > 0:
            readability_label = "Sensitive to selected source removal"
        elif total_experiments > 0 and invalidating_single == 0 and len(baseline_res.paths) >= 2:
            readability_label = "Supported under all tested exclusions"
        elif len(baseline_res.paths) >= 2:
            readability_label = "Multiple supporting paths"
        else:
            readability_label = "Insufficient analysis"

        # Impact map structure linking Document -> Evidence -> Claim -> Path -> Conclusion
        # Impact map structure linking Document -> Evidence -> Claim -> Path -> Conclusion
        surviving_paths_payload: List[Dict[str, Any]] = []
        invalidated_paths_payload: List[Dict[str, Any]] = []
        mod_path_sigs = {
            tuple(seg.claim.id for seg in mp.segments) for mp in modified_res.paths
        }
        for idx, p in enumerate(baseline_res.paths):
            sig = tuple(seg.claim.id for seg in p.segments)
            item = {
                "path_index": idx,
                "claim_ids": list(sig),
                "entity_names": [
                    p.segments[0].from_entity.canonical_name,
                    *[seg.to_entity.canonical_name for seg in p.segments],
                ]
                if p.segments
                else [],
                "supporting_document_ids": p.supporting_document_ids,
            }
            if sig in mod_path_sigs:
                surviving_paths_payload.append(item)
            else:
                invalidated_paths_payload.append(
                    {
                        **item,
                        "reason": "Supporting document or evidence on one or more hops was excluded.",
                    }
                )

        # Opposing-source removal test & structured robustness outcome labels
        opposing_removal_outcome: Optional[str] = None
        if opposing_only_docs:
            opp_res = self.engine.execute_query(
                baseline_plan.model_copy(
                    update={"excluded_document_ids": sorted(set(baseline_plan.excluded_document_ids or []) | opposing_only_docs)}
                )
            )
            opp_cids = {c.id for c in opp_res.conflicting_claims}
            if len(opp_cids) < len(orig_conflict_ids):
                opposing_removal_outcome = "Loses a conflict"
            elif len(opp_cids) > len(orig_conflict_ids):
                opposing_removal_outcome = "Develops a conflict"
            elif not opp_res.matching_entities:
                opposing_removal_outcome = "Becomes unsupported"
            else:
                opposing_removal_outcome = "Remains unchanged"

        experiment_outcome_counts: Dict[str, int] = {
            "Remains unchanged": 0,
            "Changes": 0,
            "Becomes unsupported": 0,
            "Develops a conflict": 0,
            "Loses a conflict": 0,
            "Cannot be evaluated completely": 0,
        }
        for r in [*ablation_rows_list, *group_rows_list]:
            if r.get("resulting_status") == "search_limit_reached":
                experiment_outcome_counts["Cannot be evaluated completely"] += 1
            elif not r.get("conclusion_survived", False):
                experiment_outcome_counts["Becomes unsupported"] += 1
            elif r.get("contradiction_status_changed"):
                if r.get("resulting_status") == "contradiction_detected":
                    experiment_outcome_counts["Develops a conflict"] += 1
                else:
                    experiment_outcome_counts["Loses a conflict"] += 1
            else:
                experiment_outcome_counts["Remains unchanged"] += 1

        if completeness != "complete":
            experiment_outcome_counts["Cannot be evaluated completely"] += 1

        impact_map = {
            "documents": [
                {
                    "id": s["document_id"],
                    "title": s["title"],
                    "is_critical": s["is_critical"],
                    "is_excluded": s["is_excluded"],
                    "dependency_group_id": s["dependency_group_id"],
                    "claim_ids": s["affected_claim_ids"],
                    "opposing_claim_ids": sorted({q["claim_id"] for q in s["opposing_quotes"]}),
                }
                for s in sources_inventory
            ],
            "paths": [
                {
                    "path_index": idx,
                    "claim_ids": [seg.claim.id for seg in p.segments],
                    "supporting_document_ids": p.supporting_document_ids,
                    "survives_modified": tuple(seg.claim.id for seg in p.segments) in mod_path_sigs,
                }
                for idx, p in enumerate(baseline_res.paths)
            ],
            "conclusion_target": entities_by_id[target_id].canonical_name if target_id in entities_by_id else (orig_targets[0] if orig_targets else "No supported answer"),
        }

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        return {
            "investigation_id": req.investigation_id or baseline_res.query_id,
            "executed_at": datetime.now(timezone.utc).isoformat(),
            "execution_duration_ms": elapsed_ms,
            "graph_revision": repo.get_revisions().global_revision,
            "warnings": warnings,
            "original_plan": baseline_plan.model_dump(),
            "modified_plan": modified_plan.model_dump(),
            "target_entity_id": target_id,
            "conclusion_comparison": {
                "outcome_category": outcome_category,
                "original_status": baseline_res.status,
                "modified_status": modified_res.status,
                "original_answers": orig_targets,
                "modified_answers": mod_targets,
                "original_paths_count": len(baseline_res.paths),
                "remaining_paths_count": len(modified_res.paths),
                "invalidated_paths_count": len(invalidated_paths_payload),
                "original_eligible_evidence_count": len(baseline_res.evidence_records),
                "remaining_eligible_evidence_count": len(modified_res.evidence_records),
                "excluded_document_ids": sorted(effective_excluded),
                "excluded_evidence_ids": effective_excluded_evs,
                "excluded_source_groups": list(req.excluded_source_groups or []),
                "original_conflicts_count": len(orig_conflict_ids),
                "remaining_conflicts_count": len(mod_conflict_ids),
                "epistemic_note": (
                    "Result reflects only the selected evidence scope. Removing supporting sources never proves an assertion false in reality."
                ),
            },
            "original_result": baseline_res.model_dump(),
            "modified_result": modified_res.model_dump(),
            "original_graph": original_graph,
            "modified_graph": modified_graph,
            "surviving_paths": surviving_paths_payload,
            "invalidated_paths": invalidated_paths_payload,
            "affected_claims": affected_claims,
            "sources": sources_inventory,
            "critical_sources_detail": critical_details,
            "source_dependency_summary": {
                **dep_summary.model_dump(),
                "heuristic_disclaimer": (
                    "Heuristic dependency grouping estimates shared text, citations, or hashes; "
                    "it does not establish verified legal ownership or independent provenance."
                ),
            },
            "robustness_assessment": {
                "readability_label": readability_label,
                "eligible_supporting_paths": len(baseline_res.paths),
                "surviving_alternative_paths": len(modified_res.paths),
                "tested_single_source_removals": tested_single,
                "invalidating_single_removals": invalidating_single,
                "tested_group_removals": tested_groups,
                "opposing_removal_outcome": opposing_removal_outcome,
                "experiment_outcomes": experiment_outcome_counts,
                "evidence_survival_numerator": total_preserving,
                "evidence_survival_denominator": total_experiments,
                "evidence_survival_ratio": round(total_preserving / total_experiments, 4) if total_experiments > 0 else None,
                "evidence_survival_definition": (
                    "Successful conclusion-preserving experiments divided by completed applicable experiments. "
                    "This measures corpus redundancy under tested exclusions — not a probability that a conclusion is true."
                ),
                "path_retention_ratio": ablation_report.get("path_retention_ratio", 0.0) if ablation_report else 0.0,
                "analysis_completeness": completeness,
                "computational_limits": ablation_report.get("computational_limits", {}) if ablation_report else {},
            },
            "impact_map": impact_map,
        }

    def get_verified_presets(self) -> Dict[str, Any]:
        """Discovers and verifies real demonstration presets directly from the loaded corpus."""
        repo = self.engine.repo
        entities_by_id = {e.id: e for e in repo.list_entities()}
        candidates: List[Dict[str, Any]] = [
            {
                "id": "PRESET-CRITICAL-COLLAPSE",
                "category": "Critical source failure",
                "title": "Conclusion fails when primary founder record is removed",
                "question": "What technology was developed by the organization founded by the researcher on Project Prometheus?",
                "plan": StructuredQueryPlan(
                    start_entity="ent_proj_prometheus",
                    steps=[
                        TraversalStep(predicate="WORKED_ON", direction="incoming"),
                        TraversalStep(predicate="FOUNDED", direction="outgoing"),
                        TraversalStep(predicate="DEVELOPED", direction="outgoing"),
                    ],
                    max_hops=3,
                ),
                "target_entity_id": "ent_tech_synaptic_core",
            },
            {
                "id": "PRESET-ALTERNATIVE-SURVIVAL",
                "category": "Alternative path survival",
                "title": "Conclusion supported via corroborating multi-source paths",
                "question": "Where is Cognitive Dynamics located?",
                "plan": StructuredQueryPlan(
                    start_entity="ent_cognitive_dynamics",
                    steps=[
                        TraversalStep(predicate="LOCATED_IN", direction="outgoing"),
                    ],
                    max_hops=1,
                ),
                "target_entity_id": "ent_loc_zurich",
            },
            {
                "id": "PRESET-CONFLICT-CHANGE",
                "category": "Conflict status change",
                "title": "Employment status changes conflict state when opposing report excluded",
                "question": "By which organization was Dr. Marcus Chen employed?",
                "plan": StructuredQueryPlan(
                    start_entity="ent_marcus_chen",
                    steps=[
                        TraversalStep(predicate="EMPLOYED_BY", direction="outgoing"),
                    ],
                    max_hops=1,
                ),
                "target_entity_id": "ent_nexus_institute",
            },
            {
                "id": "PRESET-COLLAB-CHAIN",
                "category": "Dependency & multi-hop resilience",
                "title": "Location of employer linked through DeepLogic Labs collaboration",
                "question": "Where is the employer of the collaborator of Dr. Sarah Jenkins located?",
                "plan": StructuredQueryPlan(
                    start_entity="ent_tariq_al_mansoor",
                    steps=[
                        TraversalStep(predicate="EMPLOYED_BY", direction="outgoing"),
                        TraversalStep(predicate="LOCATED_IN", direction="outgoing"),
                    ],
                    max_hops=2,
                ),
                "target_entity_id": "ent_loc_zurich",
            },
        ]

        verified: List[Dict[str, Any]] = []
        for item in candidates:
            plan: StructuredQueryPlan = item["plan"]
            if plan.start_entity not in entities_by_id:
                continue
            res = self.engine.execute_query(plan)
            if not res.matching_entities:
                continue
            target_id = item["target_entity_id"]
            if target_id not in {e.id for e in res.matching_entities}:
                target_id = res.matching_entities[0].id
            ablation = evaluate_evidence_ablation(
                engine=self.engine,
                plan=plan,
                target_entity_id=target_id,
                max_single_tests=15,
                max_group_tests=15,
                compute_minimal_sets=False,
            )
            target_ent = entities_by_id.get(target_id)
            verified.append(
                {
                    "id": item["id"],
                    "category": item["category"],
                    "title": item["title"],
                    "question": item["question"],
                    "plan": plan.model_dump(),
                    "target_entity_id": target_id,
                    "target_name": target_ent.canonical_name if target_ent else target_id,
                    "is_synthetic_corpus": any(d.metadata.get("synthetic") or d.id.startswith("DOC_") for d in repo.list_documents()),
                    "verified_baseline_paths": len(res.paths),
                    "critical_sources": ablation.get("critical_sources", []),
                    "redundant_sources": ablation.get("redundant_sources", []),
                    "contradiction_altering_sources": ablation.get("contradiction_altering_sources", []),
                    "summary": ablation.get("summary", ""),
                }
            )

        return {
            "presets": verified,
            "is_synthetic_corpus": any(d.id.startswith("DOC_") for d in repo.list_documents()),
            "graph_revision": repo.get_revisions().global_revision,
        }

    def get_conflict_intelligence(self) -> Dict[str, Any]:
        """Builds comprehensive Conflict Radar 2.0 briefings across all detected contradictions."""
        repo = self.engine.repo
        pairs = repo.get_contradictions()
        docs_by_id = {d.id: d for d in repo.list_documents()}
        entities_by_id = {e.id: e for e in repo.list_entities()}
        entity_names_map = {e.id: [e.canonical_name, *e.aliases] for e in entities_by_id.values()}

        all_conflict_docs: List[Document] = []
        all_conflict_evs: List[Evidence] = []
        briefings: List[Dict[str, Any]] = []

        for c1, c2 in pairs:
            ev1 = repo.get_evidence_for_claim(c1.id)
            ev2 = repo.get_evidence_for_claim(c2.id)
            assessment = evaluate_claim_pair_conflict(
                c1=c1,
                c2=c2,
                ev1_list=ev1,
                ev2_list=ev2,
                docs_by_id=docs_by_id,
                entity_names_map=entity_names_map,
            )

            sub_ent = entities_by_id.get(c1.subject_id)
            obj1_ent = entities_by_id.get(c1.object_id)
            obj2_ent = entities_by_id.get(c2.object_id)

            doc_ids = sorted({ev.document_id for ev in [*ev1, *ev2]})
            involved_docs = [docs_by_id[did] for did in doc_ids if did in docs_by_id]
            all_conflict_docs.extend(involved_docs)
            all_conflict_evs.extend([*ev1, *ev2])

            pair_dep = self.dep_analyzer.analyze_documents(involved_docs, [*ev1, *ev2])

            def _fmt_ev_list(evs: List[Evidence], claim: Claim) -> List[Dict[str, Any]]:
                assesses = {
                    a.evidence_id: a
                    for a in classify_claim_evidence(claim, evs, docs_by_id, entity_names_map)
                }
                rows: List[Dict[str, Any]] = []
                for ev in evs:
                    doc = docs_by_id.get(ev.document_id)
                    a = assesses.get(ev.id)
                    rows.append(
                        {
                            "evidence_id": ev.id,
                            "document_id": ev.document_id,
                            "document_title": doc.title if doc else ev.document_id,
                            "publication_date": doc.publication_date if doc else None,
                            "ingested_at": doc.ingestion_timestamp if doc else None,
                            "quote": ev.quote,
                            "char_offset_start": ev.char_offset_start,
                            "char_offset_end": ev.char_offset_end,
                            "classification": a.classification.value if a else "SUPPORTING",
                            "eligible_for_positive_reasoning": a.eligible_for_positive_reasoning if a else True,
                            "dependency_group_id": pair_dep.document_to_group.get(ev.document_id),
                        }
                    )
                return rows

            ev1_rows = _fmt_ev_list(ev1, c1)
            ev2_rows = _fmt_ev_list(ev2, c2)

            toks1 = set().union(*[_extract_meaningful_tokens(ev.quote) for ev in ev1]) if ev1 else set()
            toks2 = set().union(*[_extract_meaningful_tokens(ev.quote) for ev in ev2]) if ev2 else set()

            # Build strictly separated chronological timeline items
            timeline_items: List[Dict[str, Any]] = []
            for label, claim_obj, evs in [("Supporting Claim A", c1, ev1), ("Opposing Claim B", c2, ev2)]:
                s_yr, e_yr, kind = _parse_temporal_span(claim_obj.temporal_scope)
                if s_yr is not None:
                    timeline_items.append(
                        {
                            "item_id": f"tl_claim_{claim_obj.id}",
                            "date_category": kind,
                            "display_date": claim_obj.temporal_scope,
                            "sort_year": s_yr,
                            "end_year": e_yr,
                            "label": f"{label}: {claim_obj.predicate}",
                            "detail": entities_by_id.get(claim_obj.object_id).canonical_name
                            if claim_obj.object_id in entities_by_id
                            else claim_obj.object_id,
                            "claim_id": claim_obj.id,
                        }
                    )
                else:
                    timeline_items.append(
                        {
                            "item_id": f"tl_claim_{claim_obj.id}",
                            "date_category": "unknown",
                            "display_date": "Unknown date",
                            "sort_year": 9999,
                            "end_year": None,
                            "label": f"{label}: {claim_obj.predicate} (no explicit date)",
                            "detail": entities_by_id.get(claim_obj.object_id).canonical_name
                            if claim_obj.object_id in entities_by_id
                            else claim_obj.object_id,
                            "claim_id": claim_obj.id,
                        }
                    )
                for ev in evs:
                    doc = docs_by_id.get(ev.document_id)
                    if doc and doc.publication_date:
                        p_yr, _, _ = _parse_temporal_span(doc.publication_date)
                        timeline_items.append(
                            {
                                "item_id": f"tl_pub_{ev.id}",
                                "date_category": "document_published",
                                "display_date": doc.publication_date,
                                "sort_year": p_yr or 9999,
                                "label": f"Published: {doc.title}",
                                "detail": f"Contains evidence for {label}",
                                "document_id": doc.id,
                            }
                        )
                    if doc and doc.ingestion_timestamp:
                        i_yr, _, _ = _parse_temporal_span(doc.ingestion_timestamp)
                        timeline_items.append(
                            {
                                "item_id": f"tl_ing_{ev.id}",
                                "date_category": "source_ingested",
                                "display_date": doc.ingestion_timestamp[:10],
                                "sort_year": i_yr or 9999,
                                "label": f"Ingested into NOESIS: {doc.title}",
                                "detail": f"Document ID {doc.id}",
                                "document_id": doc.id,
                            }
                        )
            timeline_items.sort(key=lambda x: (x["sort_year"], x["date_category"], x["label"]))

            # Local conflict relationship graph payload
            g_nodes: List[Dict[str, Any]] = []
            seen_gnodes: Set[str] = set()
            for ent_opt in (sub_ent, obj1_ent, obj2_ent):
                if ent_opt and ent_opt.id not in seen_gnodes:
                    seen_gnodes.add(ent_opt.id)
                    g_nodes.append(
                        {
                            "id": ent_opt.id,
                            "label": ent_opt.canonical_name,
                            "entity_type": ent_opt.type.value,
                            "kind": "entity",
                        }
                    )
            for doc in involved_docs:
                dn_id = f"doc_{doc.id}"
                if dn_id not in seen_gnodes:
                    seen_gnodes.add(dn_id)
                    g_nodes.append(
                        {
                            "id": dn_id,
                            "label": doc.title,
                            "entity_type": "PUBLICATION",
                            "kind": "document",
                            "document_id": doc.id,
                        }
                    )

            g_edges: List[Dict[str, Any]] = [
                {
                    "id": c1.id,
                    "source": c1.subject_id,
                    "target": c1.object_id,
                    "label": f"{c1.predicate} ({c1.polarity.value})",
                    "side": "claim_1",
                    "modality": assessment.claim_1_modality,
                    "is_disputed": assessment.is_active_conflict,
                },
                {
                    "id": c2.id,
                    "source": c2.subject_id,
                    "target": c2.object_id,
                    "label": f"{c2.predicate} ({c2.polarity.value})",
                    "side": "claim_2",
                    "modality": assessment.claim_2_modality,
                    "is_disputed": assessment.is_active_conflict,
                },
            ]
            for ev in ev1:
                g_edges.append(
                    {
                        "id": f"ev_link_{ev.id}",
                        "source": f"doc_{ev.document_id}",
                        "target": c1.subject_id,
                        "label": "supports A",
                        "side": "evidence_1",
                    }
                )
            for ev in ev2:
                g_edges.append(
                    {
                        "id": f"ev_link_{ev.id}",
                        "source": f"doc_{ev.document_id}",
                        "target": c2.subject_id,
                        "label": "opposes / B",
                        "side": "evidence_2",
                    }
                )

            sub_label = sub_ent.canonical_name if sub_ent else c1.subject_id
            obj1_label = obj1_ent.canonical_name if obj1_ent else c1.object_id
            obj2_label = obj2_ent.canonical_name if obj2_ent else c2.object_id
            summary_text = (
                f"Disagreement regarding {sub_label} ({c1.predicate}): "
                f"one source asserts '{obj1_label}' ({c1.polarity.value}) while another asserts '{obj2_label}' ({c2.polarity.value})."
                if c1.object_id != c2.object_id
                else f"Disagreement regarding whether {sub_label} {c1.predicate} {obj1_label} "
                f"({c1.polarity.value} vs {c2.polarity.value})."
            )

            briefings.append(
                {
                    "conflict_id": f"{c1.id}::{c2.id}",
                    "summary": summary_text,
                    "subject_id": c1.subject_id,
                    "subject_name": sub_label,
                    "predicate": c1.predicate,
                    "conflict_type": "polarity_inversion" if c1.object_id == c2.object_id else "attribute_dispute",
                    "conflict_classification": assessment.classification.value,
                    "is_active_conflict": assessment.is_active_conflict,
                    "temporal_compatibility": assessment.temporal_verdict.status,
                    "temporal_explanation": assessment.temporal_verdict.explanation,
                    "reason": assessment.reason,
                    "claim_1": c1.model_dump(),
                    "claim_2": c2.model_dump(),
                    "claim_1_target_name": obj1_label,
                    "claim_2_target_name": obj2_label,
                    "claim_1_modality": assessment.claim_1_modality,
                    "claim_2_modality": assessment.claim_2_modality,
                    "claim_1_evidence": ev1_rows,
                    "claim_2_evidence": ev2_rows,
                    "source_document_ids": doc_ids,
                    "textual_diff": {
                        "shared_keywords": sorted(toks1 & toks2),
                        "unique_to_claim_1": sorted(toks1 - toks2),
                        "unique_to_claim_2": sorted(toks2 - toks1),
                    },
                    "timeline_items": timeline_items,
                    "conflict_graph": {"nodes": g_nodes, "edges": g_edges},
                    "dependency_summary": pair_dep.model_dump(),
                    "limitations": [
                        "Majority document frequency does not determine ground truth.",
                        "Sequential non-overlapping temporal scopes may represent historical state changes rather than factual error.",
                    ],
                    "stress_lab_handoff": {
                        "id": f"conflict_stress_{c1.id[:8]}",
                        "title": f"Test conflict: {sub_label} {c1.predicate}",
                        "question": f"What happens to {sub_label} {c1.predicate} when disputed evidence sources are removed?",
                        "plan": StructuredQueryPlan(
                            start_entity=c1.subject_id,
                            steps=[TraversalStep(predicate=c1.predicate, direction="outgoing")],
                            max_hops=1,
                            target_entity_id=c1.object_id,
                        ).model_dump(),
                        "target_entity_id": c1.object_id,
                        "target_name": obj1_label,
                        "supporting_doc_ids": sorted({ev.document_id for ev in ev1}),
                        "opposing_doc_ids": sorted({ev.document_id for ev in ev2}),
                    },
                }
            )

        return {
            "total_conflicts": len(briefings),
            "conflicts": briefings,
            "graph_revision": repo.get_revisions().global_revision,
            "limitations": [
                "Conflict classifications derive from predicate semantics, polarity, modality, and explicit temporal bounds.",
                "Absence of opposing evidence does not prove an unchallenged assertion true.",
            ],
        }

    def run_conflict_counterfactual(self, req: ConflictCounterfactualRequest) -> Dict[str, Any]:
        """Tests removing selected sources, dependency groups, or temporal bounds on a conflict pair."""
        repo = self.engine.repo
        c1 = repo.get_claim(req.claim_1_id)
        c2 = repo.get_claim(req.claim_2_id)
        if not c1 or not c2:
            raise ValueError("One or both conflict claim IDs do not exist in active repository.")

        docs_by_id = {d.id: d for d in repo.list_documents()}
        entities_by_id = {e.id: e for e in repo.list_entities()}
        entity_names_map = {e.id: [e.canonical_name, *e.aliases] for e in entities_by_id.values()}

        ev1 = repo.get_evidence_for_claim(c1.id)
        ev2 = repo.get_evidence_for_claim(c2.id)

        baseline_assess = evaluate_claim_pair_conflict(c1, c2, ev1, ev2, docs_by_id, entity_names_map)

        pair_docs = [
            docs_by_id[did]
            for did in {ev.document_id for ev in [*ev1, *ev2]}
            if did in docs_by_id
        ]
        pair_dep = self.dep_analyzer.analyze_documents(pair_docs, [*ev1, *ev2])

        effective_excluded: Set[str] = set(req.excluded_document_ids)
        for gid in req.excluded_source_groups:
            grp = next((g for g in pair_dep.dependency_groups if g.group_id == gid), None)
            if grp:
                effective_excluded.update(grp.document_ids)

        excluded_evs = set(req.excluded_evidence_ids)
        surv_ev1 = [
            ev
            for ev in ev1
            if ev.document_id not in effective_excluded and ev.id not in excluded_evs
        ]
        surv_ev2 = [
            ev
            for ev in ev2
            if ev.document_id not in effective_excluded and ev.id not in excluded_evs
        ]

        if req.temporal_constraint:
            tc_a = evaluate_temporal_compatibility(c1.temporal_scope, req.temporal_constraint)
            tc_b = evaluate_temporal_compatibility(c2.temporal_scope, req.temporal_constraint)
            if tc_a.compatible is False:
                surv_ev1 = []
            if tc_b.compatible is False:
                surv_ev2 = []

        if not surv_ev1 and not surv_ev2:
            mod_status = "Both sides excluded"
            explanation = "Excluding all selected evidence removed supporting quotations for both sides of this dispute in the experiment scope."
            mod_class = "COMPATIBLE_CLAIMS"
        elif not surv_ev1 or not surv_ev2:
            remaining_side = "Claim A" if surv_ev1 else "Claim B"
            mod_status = "Uncontested under excluded evidence"
            explanation = (
                f"{remaining_side} retains surviving evidence while the opposing side's evidence was excluded. "
                "Absence of opposing evidence under this filter does not prove the remaining claim true."
            )
            mod_class = "COMPATIBLE_CLAIMS"
        else:
            mod_assess = evaluate_claim_pair_conflict(c1, c2, surv_ev1, surv_ev2, docs_by_id, entity_names_map)
            mod_class = mod_assess.classification.value
            mod_status = "Conflict remains active" if mod_assess.is_active_conflict else "Compatible under surviving evidence"
            explanation = mod_assess.reason

        return {
            "conflict_id": f"{c1.id}::{c2.id}",
            "graph_revision": repo.get_revisions().global_revision,
            "original_classification": baseline_assess.classification.value,
            "original_active_conflict": baseline_assess.is_active_conflict,
            "modified_classification": mod_class,
            "modified_status": mod_status,
            "excluded_document_ids": sorted(effective_excluded),
            "excluded_source_groups": req.excluded_source_groups,
            "temporal_constraint": req.temporal_constraint,
            "surviving_claim_1_evidence_count": len(surv_ev1),
            "surviving_claim_2_evidence_count": len(surv_ev2),
            "surviving_claim_1_evidence": [ev.model_dump() for ev in surv_ev1],
            "surviving_claim_2_evidence": [ev.model_dump() for ev in surv_ev2],
            "explanation": explanation,
            "epistemic_note": "Removing an opposing document only tests what survives inside this filtered experiment subset — never proves a claim factually true.",
        }
