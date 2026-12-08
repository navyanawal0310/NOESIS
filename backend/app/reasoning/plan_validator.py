"""Semantic Query-Plan Validator and Bounded Constraint-Guided Repair Engine."""

import logging
from typing import Any, Callable, Dict, List, Optional, Tuple

from pydantic import BaseModel, Field

from backend.app.graph.base import BaseGraphRepository
from backend.app.ontology.models import Entity, EntityType, Predicate
from backend.app.ontology.predicates import PREDICATE_REGISTRY, is_symmetric_predicate
from backend.app.reasoning.constraint_extractor import ExtractedConstraints
from backend.app.reasoning.entity_anchor import EntityAnchorResult
from backend.app.reasoning.models import StructuredQueryPlan, TraversalStep
from backend.app.reasoning.semantic_lexicon import map_synonym_to_predicate

logger = logging.getLogger("noesis.reasoning.plan_validator")

ALLOWED_PREDICATES = {p.value for p in Predicate}


class PlanViolation(BaseModel):
    """Typed defect identified in a candidate StructuredQueryPlan."""

    code: str
    step_index: Optional[int] = None
    message: str
    can_repair_deterministically: bool = False


class PlanValidationReport(BaseModel):
    """Outcome of semantic plan validation against graph, ontology, and explicit constraints."""

    is_valid: bool
    violations: List[PlanViolation] = Field(default_factory=list)
    limitation_note: str = (
        "Semantic validation confirms structural, type, anchor, and constraint fidelity "
        "under the active ontology, not guaranteed pragmatic equivalence to every phrasing."
    )


class RepairAuditRecord(BaseModel):
    """Audit trail capturing validation failures and bounded repair decisions."""

    repair_attempted: bool = False
    repair_successful: bool = False
    repair_route: str = "none"  # 'none', 'deterministic', 'llm_bounded', 'rejected'
    original_plan: Optional[Dict[str, Any]] = None
    validation_failures: List[str] = Field(default_factory=list)
    corrected_plan: Optional[Dict[str, Any]] = None
    final_validation_outcome: str = "valid"
    repair_llm_calls: int = 0


class SemanticPlanValidator:
    """Validates compiled StructuredQueryPlans against anchors, ontology semantics, and explicit constraints."""

    def __init__(self, repository: BaseGraphRepository):
        self.repo = repository

    def _resolve_entity(self, identifier: str) -> Optional[Entity]:
        ent = self.repo.get_entity(identifier)
        if ent:
            return ent
        low = identifier.strip().lower()
        for candidate in self.repo.list_entities():
            if candidate.canonical_name.strip().lower() == low:
                return candidate
            if any(a.strip().lower() == low for a in candidate.aliases):
                return candidate
        return None

    def validate(
        self,
        plan: StructuredQueryPlan,
        anchor_res: EntityAnchorResult,
        constraints: ExtractedConstraints,
        require_target_if_second_entity: bool = False,
    ) -> PlanValidationReport:
        """Checks 10 structural, ontological, anchor, and constraint invariants."""
        violations: List[PlanViolation] = []

        # 1. Start entity existence and anchor fidelity
        start_ent = self._resolve_entity(plan.start_entity)
        if not start_ent:
            violations.append(
                PlanViolation(
                    code="UNKNOWN_START_ENTITY",
                    message=f"Start entity '{plan.start_entity}' does not exist in knowledge graph.",
                    can_repair_deterministically=bool(anchor_res.matched_entity),
                )
            )
        elif anchor_res.matched_entity and start_ent.id != anchor_res.matched_entity.id:
            # Allow secondary matched entities only for compound branches where order may vary
            known_anchor_ids = {c.entity.id for c in anchor_res.all_matched_entities}
            if start_ent.id not in known_anchor_ids:
                violations.append(
                    PlanViolation(
                        code="ANCHOR_MISMATCH",
                        message=f"Plan shifted start entity '{start_ent.id}' away from locked anchor '{anchor_res.matched_entity.id}'.",
                        can_repair_deterministically=True,
                    )
                )

        # 2. Hop depth bounds
        if len(plan.steps) > plan.max_hops or plan.max_hops > 5:
            violations.append(
                PlanViolation(
                    code="HOP_LIMIT_MISMATCH",
                    message=f"Plan has {len(plan.steps)} steps exceeding max_hops={plan.max_hops}.",
                    can_repair_deterministically=len(plan.steps) <= 5,
                )
            )

        # 3. Step predicate validity, direction, and domain/range compatibility chain
        current_types: Tuple[EntityType, ...] = (start_ent.type,) if start_ent else tuple(EntityType)
        for idx, step in enumerate(plan.steps):
            pred_u = step.predicate.strip().upper()
            if pred_u not in ALLOWED_PREDICATES:
                syn_pred = map_synonym_to_predicate(step.predicate.replace("_", " "))
                violations.append(
                    PlanViolation(
                        code="INVALID_PREDICATE",
                        step_index=idx,
                        message=f"Step {idx} uses unsupported predicate '{step.predicate}'.",
                        can_repair_deterministically=syn_pred is not None,
                    )
                )
                current_types = tuple(EntityType)
                continue

            sem = PREDICATE_REGISTRY[Predicate(pred_u)]
            if step.direction not in ("outgoing", "incoming", "both"):
                violations.append(
                    PlanViolation(
                        code="INVALID_DIRECTION",
                        step_index=idx,
                        message=f"Step {idx} has invalid direction '{step.direction}'.",
                        can_repair_deterministically=True,
                    )
                )
                continue

            # Check domain/range direction compatibility
            if step.direction == "outgoing" or is_symmetric_predicate(pred_u):
                dir_ok = any(t in sem.domain_types for t in current_types) or (
                    is_symmetric_predicate(pred_u) and any(t in sem.range_types for t in current_types)
                ) or (
                    # Allow explicit single/direct existential probes asking if a PROJECT developed a TECHNOLOGY
                    pred_u == "DEVELOPED"
                    and EntityType.PROJECT in current_types
                    and step.target_type == EntityType.TECHNOLOGY
                )
                next_types = (
                    tuple(dict.fromkeys([*sem.range_types, *sem.domain_types]))
                    if is_symmetric_predicate(pred_u)
                    else sem.range_types
                )
            else:  # incoming
                dir_ok = any(t in sem.range_types for t in current_types)
                next_types = sem.domain_types

            if not dir_ok:
                # Check if flipping direction is valid for BOTH source entity type AND requested target_type
                rev_src_ok = (
                    any(t in sem.range_types for t in current_types)
                    if step.direction == "outgoing"
                    else any(t in sem.domain_types for t in current_types)
                )
                rev_next_types = sem.domain_types if step.direction == "outgoing" else sem.range_types
                rev_tgt_ok = (
                    not step.target_type
                    or step.target_type in rev_next_types
                    or is_symmetric_predicate(pred_u)
                )
                rev_ok = rev_src_ok and rev_tgt_ok
                violations.append(
                    PlanViolation(
                        code="DIRECTION_DOMAIN_MISMATCH",
                        step_index=idx,
                        message=(
                            f"Step {idx} predicate '{pred_u}' ({step.direction}) is incompatible "
                            f"with source entity type(s) {[t.value for t in current_types]}."
                        ),
                        can_repair_deterministically=rev_ok,
                    )
                )

            if step.target_type:
                if step.target_type not in next_types and not is_symmetric_predicate(pred_u):
                    violations.append(
                        PlanViolation(
                            code="TARGET_TYPE_INCOMPATIBLE",
                            step_index=idx,
                            message=(
                                f"Step {idx} target_type '{step.target_type.value}' falls outside expected "
                                f"{[t.value for t in next_types]} for {pred_u} ({step.direction})."
                            ),
                            can_repair_deterministically=False,
                        )
                    )
                current_types = (step.target_type,)
            else:
                current_types = next_types

        # 4. Constraint preservation checks
        if constraints.temporal_constraint and plan.temporal_constraint != constraints.temporal_constraint:
            violations.append(
                PlanViolation(
                    code="MISSING_TEMPORAL_CONSTRAINT",
                    message=f"Expected temporal constraint '{constraints.temporal_constraint}' not preserved in plan.",
                    can_repair_deterministically=True,
                )
            )

        for doc_id in constraints.excluded_document_ids:
            if doc_id not in plan.excluded_document_ids:
                violations.append(
                    PlanViolation(
                        code="MISSING_EXCLUDED_DOC",
                        message=f"Excluded source '{doc_id}' was dropped from query plan.",
                        can_repair_deterministically=True,
                    )
                )

        for doc_id in constraints.source_document_ids:
            if doc_id not in plan.source_document_ids:
                violations.append(
                    PlanViolation(
                        code="MISSING_SOURCE_DOC",
                        message=f"Restricted source '{doc_id}' was dropped from query plan.",
                        can_repair_deterministically=True,
                    )
                )

        for unsup in constraints.unsupported_constraints:
            if unsup not in plan.unsupported_constraints:
                violations.append(
                    PlanViolation(
                        code="DROPPED_UNSUPPORTED_CONSTRAINT",
                        message=f"Unsupported constraint '{unsup}' was silently dropped.",
                        can_repair_deterministically=True,
                    )
                )

        # 5. Explicit second entity verification target preservation
        if require_target_if_second_entity and len(anchor_res.all_matched_entities) >= 2 and not plan.compound:
            expected_targets = {c.entity.id for c in anchor_res.all_matched_entities if c.entity.id != (start_ent.id if start_ent else "")}
            if expected_targets and plan.target_entity_id not in expected_targets and len(expected_targets) == 1:
                violations.append(
                    PlanViolation(
                        code="MISSING_TARGET_ENTITY",
                        message="Boolean verification question specifies a destination entity missing from plan.",
                        can_repair_deterministically=True,
                    )
                )

        if plan.target_entity_id:
            t_ent = self._resolve_entity(plan.target_entity_id)
            if not t_ent:
                violations.append(
                    PlanViolation(
                        code="UNKNOWN_TARGET_ENTITY",
                        message=f"Target entity '{plan.target_entity_id}' does not exist in graph.",
                        can_repair_deterministically=False,
                    )
                )

        return PlanValidationReport(is_valid=len(violations) == 0, violations=violations)

    def attempt_bounded_repair(
        self,
        plan: StructuredQueryPlan,
        report: PlanValidationReport,
        anchor_res: EntityAnchorResult,
        constraints: ExtractedConstraints,
        require_target_if_second_entity: bool = False,
        llm_repair_fn: Optional[Callable[[StructuredQueryPlan, PlanValidationReport], StructuredQueryPlan]] = None,
        enable_deterministic_repair: bool = True,
        enable_llm_repair: bool = True,
    ) -> Tuple[StructuredQueryPlan, PlanValidationReport, RepairAuditRecord]:
        """Executes safe deterministic repairs first (if enabled), then at most ONE bounded LLM repair if needed."""
        if report.is_valid:
            return (
                plan,
                report,
                RepairAuditRecord(
                    repair_attempted=False,
                    repair_successful=True,
                    repair_route="none",
                    final_validation_outcome="valid",
                ),
            )

        orig_dump = plan.model_dump()
        failure_msgs = [f"{v.code}: {v.message}" for v in report.violations]

        if not enable_deterministic_repair and not enable_llm_repair:
            return (
                plan,
                report,
                RepairAuditRecord(
                    repair_attempted=False,
                    repair_successful=False,
                    repair_route="disabled",
                    original_plan=orig_dump,
                    validation_failures=failure_msgs,
                    corrected_plan=None,
                    final_validation_outcome="invalid",
                    repair_llm_calls=0,
                ),
            )

        # Stage 1: Deterministic repairs (preserving valid components)
        repaired = plan.model_copy(deep=True)
        det_applied = False
        det_report = report

        if enable_deterministic_repair:
            if anchor_res.matched_entity:
                start_ok = self._resolve_entity(repaired.start_entity)
                if not start_ok or (
                    start_ok.id != anchor_res.matched_entity.id
                    and start_ok.id not in {c.entity.id for c in anchor_res.all_matched_entities}
                ):
                    repaired.start_entity = anchor_res.matched_entity.id
                    det_applied = True

            new_steps: List[TraversalStep] = []
            cur_ent = self._resolve_entity(repaired.start_entity)
            cur_types: Tuple[EntityType, ...] = (cur_ent.type,) if cur_ent else tuple(EntityType)

            for idx, step in enumerate(repaired.steps):
                s_copy = step.model_copy()
                pred_u = s_copy.predicate.strip().upper()
                if pred_u not in ALLOWED_PREDICATES:
                    mapped = map_synonym_to_predicate(s_copy.predicate.replace("_", " "), expected_range=s_copy.target_type)
                    if mapped:
                        s_copy.predicate = mapped.value
                        pred_u = mapped.value
                        det_applied = True

                if pred_u in ALLOWED_PREDICATES:
                    sem = PREDICATE_REGISTRY[Predicate(pred_u)]
                    is_proj_dev_probe = (
                        pred_u == "DEVELOPED"
                        and s_copy.direction == "outgoing"
                        and EntityType.PROJECT in cur_types
                        and s_copy.target_type == EntityType.TECHNOLOGY
                    )
                    if (
                        not is_proj_dev_probe
                        and s_copy.direction == "outgoing"
                        and (
                            not any(t in sem.domain_types for t in cur_types)
                            or (s_copy.target_type and s_copy.target_type not in sem.range_types and not is_symmetric_predicate(pred_u))
                        )
                    ):
                        if any(t in sem.range_types for t in cur_types) and (
                            not s_copy.target_type
                            or s_copy.target_type in sem.domain_types
                            or is_symmetric_predicate(pred_u)
                        ):
                            s_copy.direction = "incoming"
                            det_applied = True
                    elif s_copy.direction == "incoming" and (
                        not any(t in sem.range_types for t in cur_types)
                        or (s_copy.target_type and s_copy.target_type not in sem.domain_types and not is_symmetric_predicate(pred_u))
                    ):
                        if any(t in sem.domain_types for t in cur_types) and (
                            not s_copy.target_type
                            or s_copy.target_type in sem.range_types
                            or is_symmetric_predicate(pred_u)
                        ):
                            s_copy.direction = "outgoing"
                            det_applied = True

                    next_types = sem.range_types if s_copy.direction == "outgoing" or is_symmetric_predicate(pred_u) else sem.domain_types
                    cur_types = (s_copy.target_type,) if s_copy.target_type else next_types
                new_steps.append(s_copy)

            repaired.steps = new_steps
            if len(repaired.steps) > repaired.max_hops and len(repaired.steps) <= 5:
                repaired.max_hops = len(repaired.steps)
                det_applied = True

            if constraints.temporal_constraint and repaired.temporal_constraint != constraints.temporal_constraint:
                repaired.temporal_constraint = constraints.temporal_constraint
                det_applied = True
            for doc_id in constraints.excluded_document_ids:
                if doc_id not in repaired.excluded_document_ids:
                    repaired.excluded_document_ids.append(doc_id)
                    det_applied = True
            for doc_id in constraints.source_document_ids:
                if doc_id not in repaired.source_document_ids:
                    repaired.source_document_ids.append(doc_id)
                    det_applied = True
            for unsup in constraints.unsupported_constraints:
                if unsup not in repaired.unsupported_constraints:
                    repaired.unsupported_constraints.append(unsup)
                    det_applied = True

            if require_target_if_second_entity and len(anchor_res.all_matched_entities) >= 2 and not repaired.compound:
                others = [c.entity.id for c in anchor_res.all_matched_entities if c.entity.id != repaired.start_entity]
                if len(others) == 1 and not repaired.target_entity_id:
                    repaired.target_entity_id = others[0]
                    det_applied = True

            det_report = self.validate(
                repaired,
                anchor_res=anchor_res,
                constraints=constraints,
                require_target_if_second_entity=require_target_if_second_entity,
            )
            if det_report.is_valid:
                return (
                    repaired,
                    det_report,
                    RepairAuditRecord(
                        repair_attempted=True,
                        repair_successful=True,
                        repair_route="deterministic" if det_applied else "none",
                        original_plan=orig_dump,
                        validation_failures=failure_msgs,
                        corrected_plan=repaired.model_dump(),
                        final_validation_outcome="valid",
                        repair_llm_calls=0,
                    ),
                )

        # Stage 2: At most ONE targeted LLM repair if enabled
        if enable_llm_repair and llm_repair_fn is not None:
            try:
                llm_fixed = llm_repair_fn(repaired, det_report)
                re_report = self.validate(
                    llm_fixed,
                    anchor_res=anchor_res,
                    constraints=constraints,
                    require_target_if_second_entity=require_target_if_second_entity,
                )
                return (
                    llm_fixed,
                    re_report,
                    RepairAuditRecord(
                        repair_attempted=True,
                        repair_successful=re_report.is_valid,
                        repair_route="llm_bounded" if re_report.is_valid else "rejected",
                        original_plan=orig_dump,
                        validation_failures=failure_msgs,
                        corrected_plan=llm_fixed.model_dump() if re_report.is_valid else None,
                        final_validation_outcome="valid" if re_report.is_valid else "invalid",
                        repair_llm_calls=1,
                    ),
                )
            except Exception as e:
                logger.warning("Bounded LLM repair failed: %s", e)

        return (
            repaired,
            det_report,
            RepairAuditRecord(
                repair_attempted=True,
                repair_successful=False,
                repair_route="rejected",
                original_plan=orig_dump,
                validation_failures=failure_msgs,
                corrected_plan=None,
                final_validation_outcome="invalid",
                repair_llm_calls=0,
            ),
        )
