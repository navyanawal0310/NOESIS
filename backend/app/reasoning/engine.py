"""Bounded Multi-Hop Graph Reasoning Engine."""

import time
import uuid
from typing import Any, Dict, FrozenSet, List, Optional, Set, Tuple

from backend.app.evidence.classification import classify_evidence_record
from backend.app.evidence.contradictions import evaluate_claim_pair_conflict
from backend.app.evidence.dependency import SourceDependencyAnalyzer
from backend.app.evidence.profiles import build_claim_support_profile
from backend.app.extraction.validator import validate_evidence_quotation
from backend.app.graph.base import BaseGraphRepository
from backend.app.ontology.models import Claim, Entity, Evidence, EvidenceClassification, Polarity
from backend.app.ontology.predicates import is_symmetric_predicate
from backend.app.ontology.temporal import temporal_scope_satisfies
from backend.app.reasoning.confidence import compute_claim_confidence, compute_path_confidence
from backend.app.reasoning.models import (
    CompoundOperation,
    ConflictPropagationSummary,
    HopEvidenceProfile,
    PathEvidenceProfile,
    PathSegment,
    ReasoningPath,
    ReasoningResult,
    StructuredQueryPlan,
)
from backend.app.telemetry.metrics import get_active_telemetry


class BoundedReasoningEngine:
    """Engine executing deterministic, bounded graph traversals with cycle prevention

    and provenance preservation.
    """

    DEFAULT_MAX_PATHS = 200

    def __init__(self, repository: BaseGraphRepository, max_paths: int = DEFAULT_MAX_PATHS):
        self.repo = repository
        self.max_paths = max_paths
        self._dep_analyzer = SourceDependencyAnalyzer()
        self._subset_dep_cache_rev: Optional[str] = None
        self._subset_dep_cache: Dict[Tuple[str, ...], Any] = {}
        self._conflict_eval_cache_rev: Optional[str] = None
        self._conflict_eval_cache: Dict[Tuple[Any, ...], Any] = {}
        self._profile_build_cache_rev: Optional[str] = None
        self._profile_build_cache: Dict[Tuple[Any, ...], Dict[str, Any]] = {}

    def _current_rev_token(self) -> str:
        rev_fn = getattr(self.repo, "get_revisions", None)
        if rev_fn is not None:
            return rev_fn().global_revision
        docs_n = len(getattr(self.repo, "documents", {}) or {})
        ev_n = len(getattr(self.repo, "evidence", {}) or {})
        return f"d{docs_n}_ev{ev_n}"

    def _analyze_subset_dependencies(self, sup_docs: List[Any], ev_list: List[Evidence]) -> Any:
        rev = self._current_rev_token()
        if self._subset_dep_cache_rev != rev:
            self._subset_dep_cache.clear()
            self._subset_dep_cache_rev = rev
        key = tuple(sorted(d.id for d in sup_docs)) + ("|",) + tuple(sorted(e.id for e in ev_list))
        cached = self._subset_dep_cache.get(key)
        if cached is not None:
            return cached
        res = self._dep_analyzer.analyze_documents(sup_docs, ev_list)
        self._subset_dep_cache[key] = res
        return res

    def _resolve_entity(self, identifier: str) -> Optional[Entity]:
        """Resolves an entity by ID, canonical name, or aliases using indexed O(1) lookup when available."""
        fast_fn = getattr(self.repo, "resolve_entity_fast", None)
        if fast_fn is not None:
            return fast_fn(identifier)

        entity = self.repo.get_entity(identifier)
        if entity:
            return entity

        # Search by canonical name or alias
        all_entities = self.repo.list_entities()
        target_norm = identifier.strip().lower()
        for e in all_entities:
            if e.canonical_name.strip().lower() == target_norm:
                return e
            for alias in e.aliases:
                if alias.strip().lower() == target_norm:
                    return e
        return None

    def _resolve_start_entity(self, identifier: str) -> Optional[Entity]:
        """Backward-compatible wrapper for start entity resolution."""
        return self._resolve_entity(identifier)

    def execute_query(self, plan: StructuredQueryPlan) -> ReasoningResult:
        """Executes a structured query plan and returns comprehensive reasoning results."""
        start_time = time.perf_counter()
        query_id = f"qry_{uuid.uuid4().hex[:12]}"

        # 0. Reject unsupported constraints explicitly (never silently drop)
        if plan.unsupported_constraints:
            elapsed = (time.perf_counter() - start_time) * 1000
            joined = ", ".join(plan.unsupported_constraints)
            return ReasoningResult(
                query_id=query_id,
                status="insufficient_evidence",
                start_entity=None,
                matching_entities=[],
                paths=[],
                hop_count=0,
                conflicting_claims=[],
                evidence_records=[],
                execution_time_ms=round(elapsed, 2),
                confidence=0.0,
                gap_reason="unsupported_constraint",
                explanation=(
                    f"Query contains unsupported constraints that cannot be faithfully represented "
                    f"in bounded symbolic traversal: [{joined}]."
                ),
            )

        # 0b. Execute bounded compound query plans (INTERSECTION, UNION, EXISTS, FILTER, COUNT)
        if plan.compound is not None:
            return self._execute_compound_plan(plan=plan, query_id=query_id, start_time=start_time)

        # 1. Resolve start entity (and optional explicit target entity)
        start_entity = self._resolve_entity(plan.start_entity)
        if not start_entity:
            elapsed = (time.perf_counter() - start_time) * 1000
            return ReasoningResult(
                query_id=query_id,
                status="insufficient_evidence",
                start_entity=None,
                matching_entities=[],
                paths=[],
                hop_count=0,
                conflicting_claims=[],
                evidence_records=[],
                execution_time_ms=round(elapsed, 2),
                confidence=0.0,
                gap_reason="unknown_entity",
                explanation=f"Start entity '{plan.start_entity}' could not be resolved in the knowledge graph.",
            )

        resolved_target: Optional[Entity] = None
        if plan.target_entity_id:
            resolved_target = self._resolve_entity(plan.target_entity_id)
            if not resolved_target:
                elapsed = (time.perf_counter() - start_time) * 1000
                return ReasoningResult(
                    query_id=query_id,
                    status="insufficient_evidence",
                    start_entity=start_entity,
                    matching_entities=[],
                    paths=[],
                    hop_count=0,
                    conflicting_claims=[],
                    evidence_records=[],
                    execution_time_ms=round(elapsed, 2),
                    confidence=0.0,
                    gap_reason="target_mismatch",
                    explanation=(
                        f"Requested target entity '{plan.target_entity_id}' does not exist in the knowledge graph."
                    ),
                )

        # 2. Check hop bounds
        num_steps = len(plan.steps)
        if num_steps > plan.max_hops:
            elapsed = (time.perf_counter() - start_time) * 1000
            return ReasoningResult(
                query_id=query_id,
                status="insufficient_evidence",
                start_entity=start_entity,
                matching_entities=[],
                paths=[],
                hop_count=0,
                conflicting_claims=[],
                evidence_records=[],
                execution_time_ms=round(elapsed, 2),
                confidence=0.0,
                gap_reason="max_hops_exceeded",
                explanation=f"Query specifies {num_steps} steps which exceeds max_hops={plan.max_hops}.",
            )

        # 3. Reuse revision-indexed corpus documents, entity map, and dependency summary
        t_ev_total_ms = 0.0
        t_dep_0 = time.perf_counter()
        docs_attr = getattr(self.repo, "documents", None)
        corpus_docs_by_id = docs_attr if isinstance(docs_attr, dict) else {d.id: d for d in self.repo.list_documents()}

        names_map_fn = getattr(self.repo, "get_entity_names_map", None)
        entity_names_map = (
            names_map_fn()
            if names_map_fn is not None
            else {e.id: [e.canonical_name, *e.aliases] for e in self.repo.list_entities()}
        )
        dep_analyzer = self._dep_analyzer
        corpus_dep = None
        if plan.excluded_source_groups:
            dep_cache_fn = getattr(self.repo, "get_cached_corpus_dependency", None)
            if dep_cache_fn is not None:
                corpus_dep = dep_cache_fn()
            else:
                all_corpus_ev = [
                    ev
                    for cl in self.repo.list_claims()
                    for ev in self.repo.get_evidence_for_claim(cl.id)
                ]
                corpus_dep = (
                    dep_analyzer.analyze_documents(list(corpus_docs_by_id.values()), all_corpus_ev)
                    if corpus_docs_by_id
                    else None
                )
        t_ev_total_ms += (time.perf_counter() - t_dep_0) * 1000.0
        cached_assess_fn = getattr(self.repo, "get_cached_evidence_assessment", None)

        excluded_docs = set(plan.excluded_document_ids)
        excluded_evs = set(plan.excluded_evidence_ids)
        if plan.excluded_source_groups and corpus_dep:
            grp_set = set(plan.excluded_source_groups)
            for grp in corpus_dep.dependency_groups:
                if grp.group_id in grp_set or grp.canonical_representative_id in grp_set:
                    excluded_docs.update(grp.document_ids)

        source_docs = set(plan.source_document_ids)
        allow_negated = plan.include_negated or plan.polarity_constraint == Polarity.NEGATED

        completed_paths: List[ReasoningPath] = []
        seen_claim_sigs: Set[Tuple[str, ...]] = set()
        path_limit = plan.max_paths if plan.max_paths is not None else self.max_paths
        search_limit_reached = False
        paths_truncated_count = 0

        excluded_conflict_ids: Set[str] = set()
        out_of_scope_conflict_ids: Set[str] = set()
        irrelevant_conflict_ids: Set[str] = set()
        active_conflict_assessments_by_pair: Dict[Tuple[str, str], Dict[str, Any]] = {}
        opposing_ev_by_claim: Dict[str, List[Evidence]] = {}

        def _canonical_rel_key(claim: Claim) -> Tuple[Any, ...]:
            pred_u = claim.predicate.strip().upper()
            if is_symmetric_predicate(pred_u):
                a, b = sorted((claim.subject_id, claim.object_id))
                return ("SYM", pred_u, a, b)
            return ("DIR", pred_u, claim.subject_id, claim.object_id)

        def search_step(
            current_entity: Entity,
            step_idx: int,
            current_segments: List[PathSegment],
            visited_rel_keys: FrozenSet[Tuple[Any, ...]],
            visited_by_pred: Dict[str, FrozenSet[str]],
        ) -> None:
            nonlocal search_limit_reached, paths_truncated_count, t_ev_total_ms

            if step_idx >= num_steps:
                # Terminal step reached
                if plan.return_type and current_entity.type != plan.return_type:
                    return
                if resolved_target and current_entity.id != resolved_target.id:
                    return
                if plan.predicate_filter:
                    p_req = plan.predicate_filter.strip().upper()
                    if not any(seg.claim.predicate.strip().upper() == p_req for seg in current_segments):
                        return

                claim_sig = tuple(seg.claim.id for seg in current_segments)
                if claim_sig in seen_claim_sigs:
                    return

                if len(completed_paths) >= path_limit:
                    search_limit_reached = True
                    paths_truncated_count += 1
                    return

                seen_claim_sigs.add(claim_sig)

                # Calculate path confidence and aggregate documents
                segment_confs = [seg.segment_confidence for seg in current_segments]
                p_conf = compute_path_confidence(segment_confs)
                all_docs: List[str] = []
                for seg in current_segments:
                    for ev in seg.evidence:
                        if ev.document_id not in all_docs:
                            all_docs.append(ev.document_id)

                completed_paths.append(
                    ReasoningPath(
                        segments=current_segments,
                        terminal_entity=current_entity,
                        hop_count=len(current_segments),
                        path_confidence=p_conf,
                        supporting_document_ids=all_docs,
                    )
                )
                return

            step = plan.steps[step_idx]
            step_pred_upper = step.predicate.strip().upper()

            # Query adjacent claims in specified direction (ordered deterministically)
            adjacent = sorted(
                self.repo.get_adjacent_claims(
                    entity_id=current_entity.id,
                    direction=step.direction,
                    predicate=step.predicate,
                ),
                key=lambda pair: (pair[0].id, pair[1].id),
            )

            pred_visited = visited_by_pred.get(step_pred_upper, frozenset())

            for claim, next_entity in adjacent:
                if plan.polarity_constraint and claim.polarity != plan.polarity_constraint:
                    continue
                if not allow_negated and claim.polarity == Polarity.NEGATED:
                    continue

                # Relationship-level cycle guard + homogeneous-predicate entity revisit guard
                rel_key = _canonical_rel_key(claim)
                if rel_key in visited_rel_keys:
                    continue
                if next_entity.id in pred_visited:
                    continue

                # Target type check if specified in step
                if step.target_type and next_entity.type != step.target_type:
                    continue

                # Evidence retrieval, strict ablation/source filtering & epistemic eligibility gate
                evidence = self.repo.get_evidence_for_claim(claim.id)
                filtered_evidence = [
                    ev
                    for ev in evidence
                    if ev.document_id not in excluded_docs
                    and ev.id not in excluded_evs
                    and (not source_docs or ev.document_id in source_docs)
                ]
                if not filtered_evidence:
                    continue

                active_evidence: List[Evidence] = []
                t_step_ev_0 = time.perf_counter()
                for ev in filtered_evidence:
                    doc_obj = corpus_docs_by_id.get(ev.document_id)
                    if cached_assess_fn is not None:
                        ev_assess = cached_assess_fn(ev, claim, doc_obj)
                    else:
                        ev_assess = classify_evidence_record(
                            evidence=ev,
                            claim=claim,
                            document=doc_obj,
                            entity_names_map=entity_names_map,
                        )
                    if allow_negated and claim.polarity == Polarity.NEGATED:
                        if ev_assess.eligible_for_negated_reasoning:
                            active_evidence.append(ev)
                    else:
                        if ev_assess.eligible_for_positive_reasoning:
                            active_evidence.append(ev)
                        elif (
                            not plan.enforce_evidence_eligibility
                            and ev.classification is None
                            and not ev.modality
                            and ev_assess.classification == EvidenceClassification.INVALID
                        ):
                            # Legacy compatibility for corrupted-quotation confidence test when strict gate is off
                            active_evidence.append(ev)

                if not active_evidence:
                    continue

                # Contradiction check respecting excluded_docs, source_docs, temporal scope & predicate semantics
                contra_claims: List[Claim] = []
                candidate_opponents: Dict[str, Claim] = {}
                for cid in claim.contradiction_ids:
                    c_obj = self.repo.get_claim(cid)
                    if c_obj and c_obj.id != claim.id:
                        candidate_opponents[c_obj.id] = c_obj

                if plan.use_predicate_temporal_contradiction:
                    for neighbor_c, _ in self.repo.get_adjacent_claims(
                        entity_id=claim.subject_id,
                        direction="outgoing",
                        predicate=claim.predicate,
                    ):
                        if neighbor_c.id != claim.id:
                            candidate_opponents[neighbor_c.id] = neighbor_c
                    if is_symmetric_predicate(claim.predicate):
                        for neighbor_c, _ in self.repo.get_adjacent_claims(
                            entity_id=claim.object_id,
                            direction="both",
                            predicate=claim.predicate,
                        ):
                            if neighbor_c.id != claim.id:
                                candidate_opponents[neighbor_c.id] = neighbor_c

                for c in candidate_opponents.values():
                    c_evidence = self.repo.get_evidence_for_claim(c.id)
                    active_c_ev = [
                        ev
                        for ev in c_evidence
                        if ev.document_id not in excluded_docs
                        and ev.id not in excluded_evs
                        and (not source_docs or ev.document_id in source_docs)
                    ]
                    if not active_c_ev:
                        excluded_conflict_ids.add(c.id)
                        continue
                    if plan.temporal_constraint and not temporal_scope_satisfies(
                        c.temporal_scope, plan.temporal_constraint
                    ):
                        out_of_scope_conflict_ids.add(c.id)
                        continue

                    if plan.use_predicate_temporal_contradiction:
                        rev_tok = self._current_rev_token()
                        if self._conflict_eval_cache_rev != rev_tok:
                            self._conflict_eval_cache.clear()
                            self._conflict_eval_cache_rev = rev_tok
                        c_key = (
                            claim.id,
                            c.id,
                            tuple(ev.id for ev in active_evidence),
                            tuple(ev.id for ev in active_c_ev),
                        )
                        conflict_verdict = self._conflict_eval_cache.get(c_key)
                        if conflict_verdict is None:
                            conflict_verdict = evaluate_claim_pair_conflict(
                                c1=claim,
                                c2=c,
                                ev1_list=active_evidence,
                                ev2_list=active_c_ev,
                                docs_by_id=corpus_docs_by_id,
                                entity_names_map=entity_names_map,
                            )
                            self._conflict_eval_cache[c_key] = conflict_verdict
                        if conflict_verdict.is_active_conflict:
                            contra_claims.append(c)
                            opposing_ev_by_claim[c.id] = active_c_ev
                            pair_k = tuple(sorted((claim.id, c.id)))
                            active_conflict_assessments_by_pair[pair_k] = conflict_verdict.model_dump()
                        else:
                            irrelevant_conflict_ids.add(c.id)
                    else:
                        if c.id in claim.contradiction_ids:
                            contra_claims.append(c)
                            opposing_ev_by_claim[c.id] = active_c_ev

                # Validate evidence quotations against source document text
                all_quotes_valid = True
                for ev in active_evidence:
                    doc = corpus_docs_by_id.get(ev.document_id)
                    if doc:
                        v_res = validate_evidence_quotation(
                            doc.raw_text, ev.quote, ev.char_offset_start, ev.char_offset_end
                        )
                        if not v_res.is_valid:
                            all_quotes_valid = False

                indep_count: Optional[int] = None
                if plan.use_source_dependency:
                    sup_docs_for_claim = [
                        corpus_docs_by_id[ev.document_id]
                        for ev in active_evidence
                        if ev.document_id in corpus_docs_by_id
                    ]
                    if len(sup_docs_for_claim) == 1:
                        indep_count = 1
                    elif sup_docs_for_claim:
                        indep_count = self._analyze_subset_dependencies(
                            sup_docs_for_claim, active_evidence
                        ).estimated_independent_source_groups

                seg_conf = compute_claim_confidence(
                    claim=claim,
                    evidence_list=active_evidence,
                    has_contradiction=len(contra_claims) > 0,
                    all_quotes_valid=all_quotes_valid,
                    independent_source_count=indep_count,
                )
                t_ev_total_ms += (time.perf_counter() - t_step_ev_0) * 1000.0

                segment = PathSegment(
                    from_entity=current_entity,
                    claim=claim,
                    to_entity=next_entity,
                    direction=step.direction,
                    evidence=active_evidence,
                    segment_confidence=seg_conf,
                    is_disputed=len(contra_claims) > 0,
                    contradictions=contra_claims,
                )

                next_by_pred = dict(visited_by_pred)
                next_by_pred[step_pred_upper] = pred_visited | {current_entity.id, next_entity.id}

                search_step(
                    current_entity=next_entity,
                    step_idx=step_idx + 1,
                    current_segments=current_segments + [segment],
                    visited_rel_keys=visited_rel_keys | {rel_key},
                    visited_by_pred=next_by_pred,
                )

        search_step(
            current_entity=start_entity,
            step_idx=0,
            current_segments=[],
            visited_rel_keys=frozenset(),
            visited_by_pred={},
        )

        elapsed = (time.perf_counter() - start_time) * 1000

        # 4. Formulate response
        if not completed_paths:
            gap_reason = "target_mismatch" if resolved_target else "missing_relationship"
            explanation = (
                f"No valid reasoning paths connect '{start_entity.canonical_name}' to requested target "
                f"'{resolved_target.canonical_name}' within the evidentiary bounds of the knowledge graph."
                if resolved_target
                else "No valid reasoning paths found within the evidentiary bounds of the knowledge graph."
            )
            return ReasoningResult(
                query_id=query_id,
                status="insufficient_evidence",
                start_entity=start_entity,
                matching_entities=[],
                paths=[],
                hop_count=num_steps,
                conflicting_claims=[],
                evidence_records=[],
                execution_time_ms=round(elapsed, 2),
                confidence=0.0,
                gap_reason=gap_reason,
                explanation=explanation,
            )

        # Enforce explicit temporal constraints if requested (using interval parsing & overlap)
        if plan.temporal_constraint:
            matching_temporal_paths = []
            for path in completed_paths:
                has_temporal_match = any(
                    temporal_scope_satisfies(seg.claim.temporal_scope, plan.temporal_constraint)
                    for seg in path.segments
                )
                if has_temporal_match:
                    matching_temporal_paths.append(path)

            if not matching_temporal_paths:
                elapsed = (time.perf_counter() - start_time) * 1000
                cand_names = ", ".join(p.terminal_entity.canonical_name for p in completed_paths)
                diag = (
                    f"Requested temporal constraint '{plan.temporal_constraint}' cannot be verified from the evidentiary corpus. "
                    f"While structural path exists leading to [{cand_names}], source evidence contains no temporal scope confirming this assertion in {plan.temporal_constraint}."
                )
                return ReasoningResult(
                    query_id=query_id,
                    status="insufficient_evidence",
                    start_entity=start_entity,
                    matching_entities=[],
                    paths=[],
                    hop_count=num_steps,
                    conflicting_claims=[],
                    evidence_records=[],
                    execution_time_ms=round(elapsed, 2),
                    confidence=0.0,
                    gap_reason="temporal_unverified",
                    explanation=diag,
                )
            completed_paths = matching_temporal_paths

        # Order completed paths deterministically by confidence desc, entity IDs, claim IDs
        completed_paths.sort(
            key=lambda p: (
                -p.path_confidence,
                tuple(seg.to_entity.id for seg in p.segments),
                tuple(seg.claim.id for seg in p.segments),
            )
        )

        # Collect unique matching entities, evidence profiles, path profiles & conflict propagation
        matching_map: Dict[str, Entity] = {}
        all_evidence: Dict[str, Evidence] = {}
        all_conflicts: Dict[str, Claim] = {}
        all_opposing_ev: Dict[str, Evidence] = {}
        claim_profiles: Dict[str, Any] = {}
        path_profiles: List[PathEvidenceProfile] = []
        selected_claim_ids: Set[str] = set()
        has_disputes = False
        on_path_conflict_ids: Set[str] = set()

        for p_idx, path in enumerate(completed_paths):
            if path.terminal_entity.id not in matching_map:
                matching_map[path.terminal_entity.id] = path.terminal_entity

            hop_profiles: List[HopEvidenceProfile] = []
            sup_per_hop: List[List[str]] = []
            opp_per_hop: List[List[str]] = []
            path_groups: List[str] = []
            path_unresolved: List[str] = []
            critical_claims_in_path: List[str] = []
            path_temp_status = "compatible"

            for seg in path.segments:
                selected_claim_ids.add(seg.claim.id)
                if seg.is_disputed:
                    has_disputes = True
                for ev in seg.evidence:
                    all_evidence[ev.id] = ev
                    if corpus_dep and ev.document_id in corpus_dep.document_to_group:
                        grp_id = corpus_dep.document_to_group[ev.document_id]
                        if grp_id not in path_groups:
                            path_groups.append(grp_id)

                hop_opp_ids: List[str] = []
                hop_conflict_classes: List[str] = []
                hop_unresolved_ids: List[str] = []
                for cc in seg.contradictions:
                    all_conflicts[cc.id] = cc
                    on_path_conflict_ids.add(cc.id)
                    hop_unresolved_ids.append(cc.id)
                    if cc.id not in path_unresolved:
                        path_unresolved.append(cc.id)
                    for oev in opposing_ev_by_claim.get(cc.id, []):
                        all_opposing_ev[oev.id] = oev
                        if oev.id not in hop_opp_ids:
                            hop_opp_ids.append(oev.id)
                    pair_k = tuple(sorted((seg.claim.id, cc.id)))
                    if pair_k in active_conflict_assessments_by_pair:
                        cls_lbl = active_conflict_assessments_by_pair[pair_k]["classification"]
                        if cls_lbl not in hop_conflict_classes:
                            hop_conflict_classes.append(cls_lbl)

                if seg.claim.id not in claim_profiles:
                    claim_temp_status = (
                        "verified"
                        if (plan.temporal_constraint and temporal_scope_satisfies(seg.claim.temporal_scope, plan.temporal_constraint))
                        else ("conflicting" if seg.is_disputed and seg.claim.temporal_scope else ("compatible" if seg.claim.temporal_scope else "unknown"))
                    )
                    combined_prof_ev = seg.evidence + [
                        oev for cc in seg.contradictions for oev in opposing_ev_by_claim.get(cc.id, [])
                    ]
                    rev_tok = self._current_rev_token()
                    if self._profile_build_cache_rev != rev_tok:
                        self._profile_build_cache.clear()
                        self._profile_build_cache_rev = rev_tok
                    prof_key = (
                        seg.claim.id,
                        tuple(ev.id for ev in combined_prof_ev),
                        seg.is_disputed,
                        claim_temp_status,
                        len(seg.contradictions),
                    )
                    prof_dump = self._profile_build_cache.get(prof_key)
                    if prof_dump is None:
                        prof = build_claim_support_profile(
                            claim=seg.claim,
                            evidence_list=combined_prof_ev,
                            docs_by_id=corpus_docs_by_id,
                            entity_names_map=entity_names_map,
                            has_active_conflict=seg.is_disputed,
                            temporal_compatibility=claim_temp_status,
                            opposing_claims_count=len(seg.contradictions),
                            analyzer=dep_analyzer,
                        )
                        prof_dump = prof.model_dump()
                        self._profile_build_cache[prof_key] = prof_dump
                    claim_profiles[seg.claim.id] = prof_dump

                c_prof = claim_profiles[seg.claim.id]
                if c_prof["estimated_independent_source_groups"] <= 1:
                    critical_claims_in_path.append(seg.claim.id)
                if c_prof["temporal_compatibility"] == "unknown" and path_temp_status == "compatible":
                    path_temp_status = "unknown"
                if seg.is_disputed:
                    path_temp_status = "conflicting"

                sup_ids = [ev.id for ev in seg.evidence]
                sup_per_hop.append(sup_ids)
                opp_per_hop.append(hop_opp_ids)
                hop_groups = [
                    corpus_dep.document_to_group[ev.document_id]
                    for ev in seg.evidence
                    if corpus_dep and ev.document_id in corpus_dep.document_to_group
                ]
                hop_profiles.append(
                    HopEvidenceProfile(
                        claim_id=seg.claim.id,
                        predicate=seg.claim.predicate,
                        supporting_evidence_ids=sup_ids,
                        opposing_evidence_ids=hop_opp_ids,
                        supporting_source_groups=list(dict.fromkeys(hop_groups)),
                        temporal_compatibility=c_prof["temporal_compatibility"],
                        conflict_classifications=hop_conflict_classes,
                        unresolved_conflict_ids=hop_unresolved_ids,
                    )
                )

            p_prof = PathEvidenceProfile(
                path_index=p_idx,
                claim_sequence=[seg.claim.id for seg in path.segments],
                path_status="disputed" if any(seg.is_disputed for seg in path.segments) else "supported",
                supporting_evidence_per_hop=sup_per_hop,
                opposing_evidence_per_hop=opp_per_hop,
                supporting_source_groups=path_groups,
                critical_claims=critical_claims_in_path,
                temporal_compatibility=path_temp_status,
                unresolved_conflicts=path_unresolved,
                hop_profiles=hop_profiles,
            )
            path.path_profile = p_prof
            path_profiles.append(p_prof)

        # Isolate off-path graph conflicts (never falsely blame query result for unrelated corpus disputes)
        off_path_conflict_ids: Set[str] = set()
        for gc1, gc2 in self.repo.get_contradictions():
            if gc1.id in selected_claim_ids or gc2.id in selected_claim_ids:
                continue
            for gid in (gc1.id, gc2.id):
                if gid not in excluded_conflict_ids and gid not in out_of_scope_conflict_ids:
                    off_path_conflict_ids.add(gid)

        conflict_prop = ConflictPropagationSummary(
            on_path_conflict_ids=sorted(on_path_conflict_ids),
            off_path_graph_conflict_ids=sorted(off_path_conflict_ids),
            excluded_conflict_ids=sorted(excluded_conflict_ids - on_path_conflict_ids),
            out_of_scope_conflict_ids=sorted(out_of_scope_conflict_ids - on_path_conflict_ids),
            irrelevant_conflict_ids=sorted(irrelevant_conflict_ids - on_path_conflict_ids),
            active_conflict_assessments=list(active_conflict_assessments_by_pair.values()),
        )

        # Aggregate dependency summary ONLY over supporting evidence on returned paths
        result_sup_ev = list(all_evidence.values())
        result_sup_docs_map = {
            ev.document_id: corpus_docs_by_id[ev.document_id]
            for ev in result_sup_ev
            if ev.document_id in corpus_docs_by_id
        }
        result_dep_obj = (
            self._analyze_subset_dependencies(list(result_sup_docs_map.values()), result_sup_ev)
            if result_sup_ev
            else None
        )
        result_dep_summary = result_dep_obj.model_dump() if result_dep_obj else None
        if result_dep_obj:
            for p_prof in path_profiles:
                p_doc_ids = {
                    ev.document_id
                    for seg_idx, _ in enumerate(p_prof.claim_sequence)
                    for ev in completed_paths[p_prof.path_index].segments[seg_idx].evidence
                }
                p_prof.supporting_source_groups = list(
                    dict.fromkeys(
                        result_dep_obj.document_to_group[did]
                        for did in sorted(p_doc_ids)
                        if did in result_dep_obj.document_to_group
                    )
                )
                for h_idx, hop_prof in enumerate(p_prof.hop_profiles):
                    hop_evs = completed_paths[p_prof.path_index].segments[h_idx].evidence
                    hop_prof.supporting_source_groups = list(
                        dict.fromkeys(
                            result_dep_obj.document_to_group[ev.document_id]
                            for ev in hop_evs
                            if ev.document_id in result_dep_obj.document_to_group
                        )
                    )

        overall_confidence = max((p.path_confidence for p in completed_paths), default=0.0)
        status = "contradiction_detected" if has_disputes else "success"

        total_exec_ms = (time.perf_counter() - start_time) * 1000.0
        tel = get_active_telemetry()
        if tel is not None:
            tel.telemetry.graph_traversal_duration_ms = round(max(0.0, total_exec_ms - t_ev_total_ms), 3)
            tel.telemetry.evidence_analysis_duration_ms = round(t_ev_total_ms, 3)
            rev_fn = getattr(self.repo, "get_revisions", None)
            if rev_fn is not None:
                tel.telemetry.graph_revision = rev_fn().global_revision

        summary_entities = ", ".join(e.canonical_name for e in matching_map.values())
        explanation = (
            f"Successfully established {len(completed_paths)} reasoning path(s) spanning {num_steps} hops. "
            f"Matching entities: {summary_entities}."
        )
        if result_dep_summary:
            grp_cnt = result_dep_summary["estimated_independent_source_groups"]
            explanation += f" Supported across {grp_cnt} estimated source group(s)."
        if has_disputes:
            explanation += " Disputed by opposing claim(s) on selected reasoning path(s)."
        if search_limit_reached:
            explanation += (
                f" Search limit ({path_limit} paths) reached; {paths_truncated_count} additional path(s) were truncated."
            )

        return ReasoningResult(
            query_id=query_id,
            status=status,
            start_entity=start_entity,
            matching_entities=list(matching_map.values()),
            paths=completed_paths,
            hop_count=num_steps,
            conflicting_claims=list(all_conflicts.values()),
            evidence_records=result_sup_ev,
            opposing_evidence_records=list(all_opposing_ev.values()),
            execution_time_ms=round(elapsed, 2),
            confidence=round(overall_confidence, 4),
            search_limit_reached=search_limit_reached,
            paths_truncated_count=paths_truncated_count,
            path_profiles=path_profiles,
            claim_support_profiles=claim_profiles,
            conflict_propagation=conflict_prop,
            source_dependency_summary=result_dep_summary,
            explanation=explanation,
        )

    def _execute_compound_plan(
        self,
        plan: StructuredQueryPlan,
        query_id: str,
        start_time: float,
    ) -> ReasoningResult:
        """Executes bounded INTERSECTION, UNION, EXISTS, FILTER, and COUNT compound operations."""
        comp = plan.compound
        if not comp or not comp.branches:
            elapsed = (time.perf_counter() - start_time) * 1000
            return ReasoningResult(
                query_id=query_id,
                status="insufficient_evidence",
                execution_time_ms=round(elapsed, 2),
                gap_reason="compound_empty",
                explanation="Compound query plan contained no executable branches.",
            )

        branch_results: List[ReasoningResult] = []
        for branch in comp.branches:
            b_copy = branch.model_copy(
                update={
                    "excluded_document_ids": list(dict.fromkeys([*branch.excluded_document_ids, *plan.excluded_document_ids])),
                    "excluded_evidence_ids": list(dict.fromkeys([*branch.excluded_evidence_ids, *plan.excluded_evidence_ids])),
                    "source_document_ids": list(dict.fromkeys([*branch.source_document_ids, *plan.source_document_ids])),
                    "temporal_constraint": branch.temporal_constraint or plan.temporal_constraint,
                }
            )
            branch_results.append(self.execute_query(b_copy))

        op = comp.operation
        if op == CompoundOperation.INTERSECTION:
            id_sets = [{e.id for e in r.matching_entities} for r in branch_results]
            keep_ids = set.intersection(*id_sets) if id_sets else set()
        elif op == CompoundOperation.UNION:
            id_sets = [{e.id for e in r.matching_entities} for r in branch_results]
            keep_ids = set.union(*id_sets) if id_sets else set()
        elif op == CompoundOperation.FILTER:
            base_ids = {e.id for e in branch_results[0].matching_entities}
            filter_set = set(comp.filter_entity_ids)
            keep_ids = (base_ids & filter_set) if filter_set else base_ids
        else:  # EXISTS or COUNT
            keep_ids = {e.id for e in branch_results[0].matching_entities}

        if plan.return_type:
            keep_ids = {
                eid
                for eid in keep_ids
                for ent in [self.repo.get_entity(eid)]
                if ent and ent.type == plan.return_type
            }
        if plan.target_entity_id:
            t_ent = self._resolve_entity(plan.target_entity_id)
            keep_ids = {eid for eid in keep_ids if t_ent and eid == t_ent.id}

        elapsed = (time.perf_counter() - start_time) * 1000
        if not keep_ids:
            return ReasoningResult(
                query_id=query_id,
                status="insufficient_evidence",
                start_entity=branch_results[0].start_entity,
                matching_entities=[],
                paths=[],
                hop_count=max((r.hop_count for r in branch_results), default=0),
                execution_time_ms=round(elapsed, 2),
                confidence=0.0,
                gap_reason="compound_empty",
                explanation=f"Bounded compound {op.value} operation yielded zero matching entities.",
            )

        matching_map: Dict[str, Entity] = {}
        filtered_paths: List[ReasoningPath] = []
        all_ev: Dict[str, Evidence] = {}
        all_conf: Dict[str, Claim] = {}
        has_disputes = False
        max_hops = 0

        for r in branch_results:
            max_hops = max(max_hops, r.hop_count)
            for p in r.paths:
                if p.terminal_entity.id in keep_ids:
                    filtered_paths.append(p)
                    matching_map[p.terminal_entity.id] = p.terminal_entity
                    for seg in p.segments:
                        if seg.is_disputed:
                            has_disputes = True
                        for ev in seg.evidence:
                            all_ev[ev.id] = ev
                        for cc in seg.contradictions:
                            all_conf[cc.id] = cc

        # For INTERSECTION, combine branch confidences conservatively via minimum across branches
        if op == CompoundOperation.INTERSECTION:
            branch_confs = [
                max((p.path_confidence for p in r.paths if p.terminal_entity.id in keep_ids), default=0.0)
                for r in branch_results
            ]
            overall_conf = min(branch_confs) if branch_confs else 0.0
        else:
            overall_conf = max((p.path_confidence for p in filtered_paths), default=0.0)

        status = "contradiction_detected" if has_disputes else "success"
        matching_list = list(matching_map.values())
        extra_meta: Dict[str, Any] = {"compound_operation": op.value}
        if op == CompoundOperation.COUNT:
            extra_meta["count"] = len(matching_list)
        elif op == CompoundOperation.EXISTS:
            extra_meta["exists"] = len(matching_list) > 0

        names_str = ", ".join(e.canonical_name for e in matching_list)
        if op == CompoundOperation.COUNT:
            expl = f"Compound {op.value} verified count = {len(matching_list)} ({names_str})."
        elif op == CompoundOperation.EXISTS:
            expl = f"Compound {op.value} confirmed evidentiary support for: {names_str}."
        else:
            expl = f"Compound {op.value} resolved {len(matching_list)} entity match(es): {names_str}."

        return ReasoningResult(
            query_id=query_id,
            status=status,
            start_entity=branch_results[0].start_entity,
            matching_entities=matching_list,
            paths=filtered_paths,
            hop_count=max_hops,
            conflicting_claims=list(all_conf.values()),
            evidence_records=list(all_ev.values()),
            execution_time_ms=round(elapsed, 2),
            confidence=round(overall_conf, 4),
            metadata=extra_meta,
            explanation=expl,
        )
