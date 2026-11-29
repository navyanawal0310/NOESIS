"""Knowledge Gap Detector for Unanswerable or Incomplete Queries."""

from typing import List, Optional, Set

from pydantic import BaseModel

from backend.app.graph.base import BaseGraphRepository
from backend.app.ontology.models import Entity, EntityType, Polarity
from backend.app.reasoning.models import ReasoningResult, StructuredQueryPlan


class KnowledgeGap(BaseModel):
    """Structured diagnostic representation of a missing evidentiary link in the graph."""

    query_id: str
    completed_hops: int
    terminal_entity: Optional[Entity] = None
    missing_predicate: Optional[str] = None
    expected_target_type: Optional[EntityType] = None
    gap_category: Optional[str] = None
    diagnostic_message: str


class KnowledgeGapDetector:
    """Detects missing evidentiary links when reasoning paths fail to connect."""

    def __init__(self, repository: BaseGraphRepository):
        self.repo = repository

    def _resolve_entity(self, identifier: str) -> Optional[Entity]:
        entity = self.repo.get_entity(identifier)
        if entity:
            return entity
        all_entities = self.repo.list_entities()
        target_norm = identifier.strip().lower()
        for e in all_entities:
            if e.canonical_name.strip().lower() == target_norm:
                return e
            for alias in e.aliases:
                if alias.strip().lower() == target_norm:
                    return e
        return None

    def analyze_gap(
        self,
        plan: StructuredQueryPlan,
        result: Optional[ReasoningResult] = None,
        query_id: Optional[str] = None,
    ) -> KnowledgeGap:
        """Traces a query plan step-by-step to identify the exact point of evidentiary discontinuity."""
        qid = query_id or (result.query_id if result else "gap_query")

        # 0. Check explicit unsupported constraints
        if plan.unsupported_constraints:
            return KnowledgeGap(
                query_id=qid,
                completed_hops=0,
                terminal_entity=None,
                missing_predicate=plan.steps[0].predicate if plan.steps else None,
                expected_target_type=plan.return_type,
                gap_category="unsupported_constraint",
                diagnostic_message=(
                    f"Query rejected due to unsupported constraints: {', '.join(plan.unsupported_constraints)}."
                ),
            )

        # 1. Check if start entity can be resolved
        start_entity = self._resolve_entity(plan.start_entity)
        if not start_entity:
            first_pred = plan.steps[0].predicate if plan.steps else None
            first_target = plan.steps[0].target_type if plan.steps else None
            return KnowledgeGap(
                query_id=qid,
                completed_hops=0,
                terminal_entity=None,
                missing_predicate=first_pred,
                expected_target_type=first_target,
                gap_category="unknown_entity",
                diagnostic_message=(
                    f"Start entity '{plan.start_entity}' does not exist in the knowledge graph. "
                    "Cannot initiate multi-hop traversal."
                ),
            )

        # 2. Trace step-by-step to find where traversal breaks
        current_entities = [start_entity]
        last_entity = start_entity
        completed_hops = 0
        excluded_docs = set(plan.excluded_document_ids)

        for step_idx, step in enumerate(plan.steps):
            next_entities: List[Entity] = []
            visited_ids: Set[str] = set()
            blocked_by_evidence = False

            for ent in current_entities:
                adjacent = self.repo.get_adjacent_claims(
                    entity_id=ent.id,
                    direction=step.direction,
                    predicate=step.predicate,
                )
                for claim, next_ent in adjacent:
                    if not plan.include_negated and claim.polarity == Polarity.NEGATED:
                        continue
                    if next_ent.id in visited_ids:
                        continue
                    if step.target_type and next_ent.type != step.target_type:
                        continue

                    # Evidence check with ablation & non-empty evidence guarantee
                    evidence = self.repo.get_evidence_for_claim(claim.id)
                    active_evidence = [ev for ev in evidence if ev.document_id not in excluded_docs]
                    if not active_evidence:
                        blocked_by_evidence = True
                        continue

                    visited_ids.add(next_ent.id)
                    next_entities.append(next_ent)

            if not next_entities:
                # Traversal broke at step_idx
                expected_target = step.target_type or (plan.return_type if step_idx == len(plan.steps) - 1 else None)
                gap_cat = "missing_evidence" if blocked_by_evidence else "missing_relationship"
                return KnowledgeGap(
                    query_id=qid,
                    completed_hops=step_idx,
                    terminal_entity=last_entity,
                    missing_predicate=step.predicate,
                    expected_target_type=expected_target,
                    gap_category=gap_cat,
                    diagnostic_message=(
                        f"Reasoning path halted at '{last_entity.canonical_name}' after {step_idx} hop(s). "
                        f"{'Candidate claims lack active non-excluded evidence' if blocked_by_evidence else 'Missing ' + step.direction + ' relationship'} "
                        f"with predicate '{step.predicate}' targeting '{expected_target or 'any entity'}'."
                    ),
                )

            current_entities = next_entities
            last_entity = next_entities[0]
            completed_hops = step_idx + 1

        # Check explicit destination entity if provided
        if plan.target_entity_id:
            target_ent = self._resolve_entity(plan.target_entity_id)
            if not target_ent or all(e.id != target_ent.id for e in current_entities):
                return KnowledgeGap(
                    query_id=qid,
                    completed_hops=len(plan.steps),
                    terminal_entity=last_entity,
                    missing_predicate=None,
                    expected_target_type=plan.return_type,
                    gap_category="target_mismatch",
                    diagnostic_message=(
                        f"Traversal reached candidates [{', '.join(e.canonical_name for e in current_entities)}], "
                        f"none matching requested target entity '{plan.target_entity_id}'."
                    ),
                )

        # Check return_type filter on final step if specified
        if plan.return_type:
            matching_final = [e for e in current_entities if e.type == plan.return_type]
            if not matching_final:
                return KnowledgeGap(
                    query_id=qid,
                    completed_hops=len(plan.steps),
                    terminal_entity=last_entity,
                    missing_predicate=None,
                    expected_target_type=plan.return_type,
                    gap_category="target_type_mismatch",
                    diagnostic_message=(
                        f"All {len(plan.steps)} hops completed to '{last_entity.canonical_name}', "
                        f"but its entity type ({last_entity.type}) does not match expected return type '{plan.return_type}'."
                    ),
                )

        if result and result.gap_reason == "temporal_unverified":
            return KnowledgeGap(
                query_id=qid,
                completed_hops=completed_hops,
                terminal_entity=last_entity,
                missing_predicate=None,
                expected_target_type=plan.return_type,
                gap_category="temporal_unverified",
                diagnostic_message=result.explanation,
            )

        return KnowledgeGap(
            query_id=qid,
            completed_hops=completed_hops,
            terminal_entity=last_entity,
            missing_predicate=None,
            expected_target_type=plan.return_type,
            gap_category="none",
            diagnostic_message="All planned traversal steps succeeded in the graph.",
        )
