"""Adaptive Semantic Query Compiler (ASQC) extending Entity-Anchored Query Compilation."""

import hashlib
import json
import logging
import re
import time
from typing import Any, Dict, List, Optional, Tuple

from pydantic import ValidationError

from backend.app.config import settings
from backend.app.extraction.cache import ONTOLOGY_VERSION
from backend.app.graph.base import BaseGraphRepository
from backend.app.llm.base import BaseLLMProvider, LLMInferenceError, LLMUnavailableError
from backend.app.ontology.models import EntityType, Predicate
from backend.app.ontology.predicates import list_symmetric_predicates
from backend.app.reasoning.constraint_extractor import ExtractedConstraints, extract_query_constraints
from backend.app.reasoning.entity_anchor import EntityAnchorResolver, EntityAnchorResult
from backend.app.reasoning.models import (
    CompilationRoute,
    CompoundOperation,
    CompoundPlanSpec,
    QueryIntent,
    StructuredQueryPlan,
    TraversalStep,
)
from backend.app.reasoning.plan_validator import (
    PlanValidationReport,
    RepairAuditRecord,
    SemanticPlanValidator,
)
from backend.app.reasoning.semantic_lexicon import (
    NormalizedQuestion,
    classify_query_intent,
    normalize_question,
)
from backend.app.telemetry.metrics import get_active_telemetry

logger = logging.getLogger("noesis.reasoning.nl_planner")

ALLOWED_PREDICATES = {p.value for p in Predicate}
SYMMETRIC_PREDICATES = set(list_symmetric_predicates())
COMPILER_VERSION = "asqc_v2.0"
PLANNER_PROMPT_VERSION = "planner_v2.0"


class EntityNotFoundError(ValueError):
    """Raised when an explicit entity mentioned in the query does not exist in the graph."""

    def __init__(self, mention: str, message: Optional[str] = None):
        self.mention = mention
        super().__init__(
            message or f"Entity '{mention}' referenced in query was not found in the knowledge graph."
        )


class AmbiguousEntityError(ValueError):
    """Raised when a query matches multiple candidate entities without disambiguation."""

    def __init__(self, candidates: list, message: Optional[str] = None):
        self.candidates = candidates
        names = [c.canonical_name for c in candidates]
        super().__init__(
            message or f"Ambiguous entity reference detected. Candidates: {names}"
        )


class QueryPlanningError(ValueError):
    """Raised when NL query planning fails schema or semantic validation."""

    def __init__(self, message: str, telemetry: Optional[Dict[str, Any]] = None):
        self.telemetry: Dict[str, Any] = telemetry or {}
        super().__init__(message)


SYSTEM_PLANNER_PROMPT = """Translate the user question into ONE valid JSON StructuredQueryPlan for the NOESIS graph.
ALLOWED ENTITY TYPES: PERSON, ORGANIZATION, TECHNOLOGY, PROJECT, PUBLICATION, LOCATION, CONCEPT
ALLOWED PREDICATES: FOUNDED, WORKED_ON, DEVELOPED, EMPLOYED_BY, COLLABORATED_WITH, AUTHORED, PUBLISHED, ACQUIRED, FUNDED, LOCATED_IN, USES, DISPUTES

DIRECTION & SEMANTICS:
- COLLABORATED_WITH is symmetric (always works outgoing/both).
- WORKED_ON: PERSON -> PROJECT. ("who worked on [Project]" => incoming)
- FOUNDED: PERSON|ORG -> ORG|PROJECT. ("who founded [Org]" => incoming; "[Person] founded ..." => outgoing)
- EMPLOYED_BY: PERSON -> ORG. ("employer of [Person]" => outgoing; "who worked for [Org]" => incoming)
- DEVELOPED: PERSON|ORG -> TECH|PROJECT. ("who developed [Tech]" => incoming; "[Org] developed ..." => outgoing)
- FUNDED: ORG|PERSON -> PROJECT|ORG. ("who funded [Proj/Org]" => incoming; "[Org] funded ..." => outgoing)
- LOCATED_IN: ENTITY -> LOCATION. ("where is [Entity] located" => outgoing)
- USES: ORG|PROJECT -> TECH.

JSON FORMAT ONLY (no markdown):
{
  "start_entity": "<ANCHOR_ID>",
  "steps": [{"predicate": "<PREDICATE>", "direction": "outgoing"|"incoming", "target_type": "<TYPE>"|null}],
  "return_type": "<TYPE>"|null,
  "target_entity_id": "<DEST_ID_OR_NULL>",
  "temporal_constraint": "<STR_OR_NULL>",
  "max_hops": 3
}
Never emit Cypher/SQL/code. Preserve ALL locked anchors and constraints."""

REPAIR_PROMPT_TEMPLATE = """Fix the defective JSON StructuredQueryPlan below. Preserve valid anchors and constraints.
Question: {question}
Locked Anchors: {anchors_summary}
Explicit Constraints: {constraints_summary}
Defective Plan: {defective_plan}
Validation Violations: {violations}
Return ONLY the corrected raw JSON object."""


_LEGACY_THREE_HOP_RE = re.compile(
    r"(?:technology|tech|software|system|engine|platform)\s+(?:was\s+)?(?:developed|created|built)\s+by\s+(?:the\s+)?(?:organization|org|company|lab|institute|firm)\s+(?:founded|started|established)\s+by\s+(?:the\s+)?(?:researcher|scientist|person|investigator)\s+(?:who\s+)?(?:worked\s+on|involved\s+in|contributed\s+to)",
    re.IGNORECASE,
)


def clear_cache() -> None:
    """Module-level cache reset hook kept compatible with runner."""
    pass


class NLQueryPlanner:
    """Adaptive Semantic Query Compiler (ASQC) translating NL questions into validated query IR."""

    def __init__(
        self,
        repository: BaseGraphRepository,
        llm_provider: Optional[BaseLLMProvider] = None,
        enable_repair: bool = True,
        enable_deterministic_repair: bool = True,
        legacy_eaqc_mode: bool = False,
        enable_plan_cache: bool = True,
        enable_template_reuse: bool = True,
        disable_deterministic_routing: bool = False,
    ):
        self.repo = repository
        self.llm_provider = llm_provider
        self.enable_repair = enable_repair
        self.enable_deterministic_repair = enable_deterministic_repair
        self.legacy_eaqc_mode = legacy_eaqc_mode
        self.enable_plan_cache = enable_plan_cache
        self.enable_template_reuse = enable_template_reuse
        self.disable_deterministic_routing = disable_deterministic_routing
        self.anchor_resolver = EntityAnchorResolver(repository)
        self.validator = SemanticPlanValidator(repository)
        self.plan_cache: Dict[str, Dict[str, Any]] = {}
        self.fast_question_cache: Dict[str, Dict[str, Any]] = {}
        self.template_cache: Dict[str, Dict[str, Any]] = {}
        self._cached_model_sig: Optional[Tuple[str, Optional[str]]] = None

    def clear_cache(self) -> None:
        """Clears cached query plans and structural templates."""
        self.plan_cache.clear()
        self.fast_question_cache.clear()
        self.template_cache.clear()

    def _compute_graph_revision(self) -> str:
        rev_fn = getattr(self.repo, "get_revisions", None)
        if rev_fn is not None:
            return rev_fn().global_revision
        entities = self.repo.list_entities()
        claims = self.repo.list_claims()
        return f"e{len(entities)}_c{len(claims)}"

    def _get_model_signature(self) -> Tuple[str, Optional[str]]:
        if not self.llm_provider:
            return ("none", None)
        if self._cached_model_sig is not None:
            return self._cached_model_sig
        st = self.llm_provider.check_status()
        sig = (st.configured_model, getattr(st, "model_digest", None))
        self._cached_model_sig = sig
        return sig

    def _build_template_signature(
        self,
        question: str,
        anchor_res: EntityAnchorResult,
        constraints: ExtractedConstraints,
        intent: QueryIntent,
        require_target: bool,
    ) -> Optional[Tuple[str, Dict[str, Any]]]:
        """Builds a strict type-, intent-, and constraint-preserving template signature."""
        matched = anchor_res.all_matched_entities
        if (
            not matched
            or constraints.has_conjunction
            or constraints.unsupported_constraints
            or anchor_res.unresolved_mention
        ):
            return None

        # Require clean non-overlapping span anchors covering all matched mentions
        ordered = sorted(matched, key=lambda c: c.span_start)
        skeleton_parts: List[str] = []
        cursor = 0
        q_raw = question.strip()
        for idx, cand in enumerate(ordered):
            if cand.span_end <= cand.span_start or cand.span_start < cursor or cand.span_end > len(q_raw):
                return None
            skeleton_parts.append(q_raw[cursor : cand.span_start].lower())
            skeleton_parts.append(f"__SLOT_{idx}__")
            cursor = cand.span_end
        skeleton_parts.append(q_raw[cursor:].lower())
        skeleton = re.sub(r"\s+", " ", "".join(skeleton_parts)).strip(" ?.!")

        slot_types = tuple(c.entity.type.value for c in ordered)
        sig_payload = {
            "skeleton": skeleton,
            "slot_types": slot_types,
            "intent": intent.value,
            "neg": bool(constraints.negation_requested),
            "exc": sorted(constraints.excluded_document_ids),
            "src": sorted(constraints.source_document_ids),
            "has_temp": bool(constraints.temporal_constraint),
            "req_target": bool(require_target),
            "ret_type": constraints.expected_return_type.value if constraints.expected_return_type else None,
            "ont": ONTOLOGY_VERSION,
            "comp": COMPILER_VERSION,
            "dis_det": self.disable_deterministic_routing,
        }
        sig_key = hashlib.sha256(json.dumps(sig_payload, sort_keys=True).encode("utf-8")).hexdigest()
        return sig_key, {"ordered_slots": ordered, "meta": sig_payload}

    def _compute_cache_key(
        self,
        norm_q: NormalizedQuestion,
        anchor_res: EntityAnchorResult,
        constraints: ExtractedConstraints,
    ) -> str:
        model_id, model_digest = self._get_model_signature()
        anchors_sig = "|".join(f"{c.entity.id}:{c.matched_text}" for c in anchor_res.all_matched_entities)
        const_sig = json.dumps(
            {
                "exc": sorted(constraints.excluded_document_ids),
                "src": sorted(constraints.source_document_ids),
                "tmp": constraints.temporal_constraint,
                "neg": constraints.negation_requested,
                "unsup": sorted(constraints.unsupported_constraints),
            },
            sort_keys=True,
        )
        cfg_sig = (
            f"temp={settings.OLLAMA_TEMPERATURE}|ctx={settings.OLLAMA_CONTEXT_LENGTH}|"
            f"rep={self.enable_repair}|leg={self.legacy_eaqc_mode}|det={not self.disable_deterministic_routing}"
        )
        payload = (
            f"{norm_q.lower_clean}|{COMPILER_VERSION}|{PLANNER_PROMPT_VERSION}|{ONTOLOGY_VERSION}|"
            f"{model_id}|{model_digest or ''}|{self._compute_graph_revision()}|{anchors_sig}|{const_sig}|{cfg_sig}"
        )
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()

    def plan_query(self, question: str) -> StructuredQueryPlan:
        """Translates question into a validated StructuredQueryPlan."""
        plan, _, _ = self.plan_query_with_telemetry(question)
        return plan

    def plan_query_with_telemetry(
        self, question: str, cache_policy: str = "enabled"
    ) -> Tuple[StructuredQueryPlan, str, Dict[str, Any]]:
        """Executes Adaptive Semantic Query Compilation returning (plan, status_code, telemetry)."""
        t_start = time.perf_counter()
        latencies: Dict[str, float] = {
            "entity_resolution_ms": 0.0,
            "constraint_extraction_ms": 0.0,
            "planning_ms": 0.0,
            "validation_ms": 0.0,
            "repair_ms": 0.0,
            "llm_planning_ms": 0.0,
            "total_planning_ms": 0.0,
        }
        tel_collector = get_active_telemetry()
        norm_q = normalize_question(question)
        graph_rev = self._compute_graph_revision()
        model_id_sig, model_digest_sig = self._get_model_signature()
        fast_key = (
            f"{norm_q.lower_clean}|{COMPILER_VERSION}|{PLANNER_PROMPT_VERSION}|{ONTOLOGY_VERSION}|"
            f"{model_id_sig}|{model_digest_sig or ''}|{graph_rev}|"
            f"rep={self.enable_repair}|det={not self.disable_deterministic_routing}"
        )

        # Fast exact-question cache lookup (strictly invalidated by any graph revision change)
        if (
            not self.legacy_eaqc_mode
            and self.enable_plan_cache
            and cache_policy in ("enabled", "warm")
            and fast_key in self.fast_question_cache
        ):
            cached_fast = self.fast_question_cache[fast_key]
            latencies["total_planning_ms"] = round((time.perf_counter() - t_start) * 1000, 2)
            if tel_collector is not None:
                tel_collector.telemetry.cache_hits += 1
                tel_collector.telemetry.plan_cache_hits += 1
                tel_collector.telemetry.graph_revision = graph_rev
                tel_collector.telemetry.compilation_duration_ms = 0.0
                tel_collector.telemetry.validation_duration_ms = 0.0
            return (
                cached_fast["plan"].model_copy(),
                "SUCCESS",
                {
                    **latencies,
                    "intent": cached_fast["intent"],
                    "compilation_route": cached_fast.get("route", CompilationRoute.DETERMINISTIC.value),
                    "cache_hit": True,
                    "template_reuse": False,
                    "cache_status": "cache_hit",
                    "graph_revision": graph_rev,
                    "llm_calls": 0,
                    "model_id": cached_fast.get("model_id"),
                    "repair_attempted": False,
                    "repair_successful": False,
                    "plan_validation_status": "valid",
                },
            )

        # Stage 1: Deterministic Multi-Entity Anchoring
        t_ent_0 = time.perf_counter()
        anchor_res = self.anchor_resolver.resolve_all(question)
        latencies["entity_resolution_ms"] = round((time.perf_counter() - t_ent_0) * 1000, 2)
        if tel_collector is not None:
            tel_collector.telemetry.entity_resolution_duration_ms = latencies["entity_resolution_ms"]

        if anchor_res.status == "ENTITY_NOT_FOUND":
            latencies["total_planning_ms"] = round((time.perf_counter() - t_start) * 1000, 2)
            raise EntityNotFoundError(anchor_res.unresolved_mention or "Unknown")

        if anchor_res.status == "AMBIGUOUS_ENTITY":
            latencies["total_planning_ms"] = round((time.perf_counter() - t_start) * 1000, 2)
            raise AmbiguousEntityError(anchor_res.candidate_entities)

        # Fail fast if boolean verification cites a primary known entity + explicitly named UNKNOWN second entity
        if anchor_res.unresolved_mention and not self.legacy_eaqc_mode:
            latencies["total_planning_ms"] = round((time.perf_counter() - t_start) * 1000, 2)
            raise EntityNotFoundError(anchor_res.unresolved_mention)

        # Stage 2: Explicit Constraint Extraction & Intent Classification
        t_con_0 = time.perf_counter()
        constraints = extract_query_constraints(question)
        latencies["constraint_extraction_ms"] = round((time.perf_counter() - t_con_0) * 1000, 2)

        has_second_ent = len(anchor_res.all_matched_entities) >= 2 and not constraints.has_conjunction
        require_target = norm_q.is_boolean_question and has_second_ent and not self.legacy_eaqc_mode

        # Estimate clause depth for intent tagging
        hop_est = max(1, len(re.findall(r"\b(?:who|that|of\s+the)\b", norm_q.lower_clean)))
        intent = classify_query_intent(
            norm_q=norm_q,
            unsupported_constraints=constraints.unsupported_constraints,
            excluded_docs=constraints.excluded_document_ids,
            source_docs=constraints.source_document_ids,
            temporal_constraint=constraints.temporal_constraint,
            has_target_entity=has_second_ent,
            hop_estimate=hop_est,
            has_conjunction=constraints.has_conjunction,
        )

        # Legacy EAQC mode path (retained for controlled Baseline A evaluation)
        if self.legacy_eaqc_mode:
            return self._execute_legacy_eaqc(question, anchor_res, constraints, cache_policy, t_start, latencies)

        # Versioned Cache Lookup (never reuses stale plan after graph or ontology changes)
        cache_key = self._compute_cache_key(norm_q, anchor_res, constraints)
        if self.enable_plan_cache and cache_policy in ("enabled", "warm") and cache_key in self.plan_cache:
            cached_entry = self.plan_cache[cache_key]
            latencies["total_planning_ms"] = round((time.perf_counter() - t_start) * 1000, 2)
            if tel_collector is not None:
                tel_collector.telemetry.cache_hits += 1
                tel_collector.telemetry.plan_cache_hits += 1
                tel_collector.telemetry.graph_revision = graph_rev
            return (
                cached_entry["plan"].model_copy(),
                "SUCCESS",
                {
                    **latencies,
                    "intent": intent.value,
                    "compilation_route": cached_entry.get("route", CompilationRoute.DETERMINISTIC.value),
                    "cache_hit": True,
                    "template_reuse": False,
                    "cache_status": "cache_hit",
                    "graph_revision": graph_rev,
                    "llm_calls": 0,
                    "model_id": cached_entry.get("model_id"),
                    "repair_attempted": False,
                    "repair_successful": False,
                    "plan_validation_status": "valid",
                },
            )

        # Explicit Unsupported Query / Unsupported Constraint Short-Circuit (0 LLM calls)
        if constraints.unsupported_constraints or intent in (
            QueryIntent.UNSUPPORTED_QUERY,
            QueryIntent.COMPARATIVE_QUERY,
        ):
            anchor_id = anchor_res.matched_entity.id if anchor_res.matched_entity else "unknown"
            unsup_list = list(constraints.unsupported_constraints or ["unsupported_query_semantics"])
            unsup_plan = StructuredQueryPlan(
                intent=intent,
                start_entity=anchor_id,
                steps=[TraversalStep(predicate="WORKED_ON", direction="outgoing")],
                unsupported_constraints=unsup_list,
                excluded_document_ids=constraints.excluded_document_ids,
                source_document_ids=constraints.source_document_ids,
                temporal_constraint=constraints.temporal_constraint,
            )
            latencies["total_planning_ms"] = round((time.perf_counter() - t_start) * 1000, 2)
            return (
                unsup_plan,
                "UNSUPPORTED",
                {
                    **latencies,
                    "intent": intent.value,
                    "compilation_route": CompilationRoute.UNSUPPORTED.value,
                    "cache_hit": False,
                    "template_reuse": False,
                    "cache_status": "cache_miss",
                    "graph_revision": graph_rev,
                    "llm_calls": 0,
                    "model_id": None,
                    "repair_attempted": False,
                    "repair_successful": False,
                    "plan_validation_status": "unsupported_constraint",
                },
            )

        # Safe Structural Template Reuse Lookup (entity-parameterized, constraint-checked, re-validated)
        tmpl_info = self._build_template_signature(question, anchor_res, constraints, intent, require_target)
        if (
            self.enable_template_reuse
            and cache_policy in ("enabled", "warm")
            and tmpl_info is not None
        ):
            tmpl_key, tmpl_ctx = tmpl_info
            tmpl_entry = self.template_cache.get(tmpl_key)
            if tmpl_entry is not None:
                ordered_slots = tmpl_ctx["ordered_slots"]
                start_slot_idx = tmpl_entry["start_slot_idx"]
                target_slot_idx = tmpl_entry["target_slot_idx"]
                if start_slot_idx < len(ordered_slots):
                    new_start_id = ordered_slots[start_slot_idx].entity.id
                    new_target_id = (
                        ordered_slots[target_slot_idx].entity.id
                        if (target_slot_idx is not None and target_slot_idx < len(ordered_slots))
                        else None
                    )
                    rebound_plan = tmpl_entry["plan_template"].model_copy(
                        deep=True,
                        update={
                            "start_entity": new_start_id,
                            "target_entity_id": new_target_id,
                            "temporal_constraint": constraints.temporal_constraint,
                            "excluded_document_ids": list(constraints.excluded_document_ids),
                            "source_document_ids": list(constraints.source_document_ids),
                        },
                    )
                    t_val_tmpl = time.perf_counter()
                    tmpl_report = self.validator.validate(
                        plan=rebound_plan,
                        anchor_res=anchor_res,
                        constraints=constraints,
                        require_target_if_second_entity=require_target,
                    )
                    latencies["validation_ms"] = round((time.perf_counter() - t_val_tmpl) * 1000, 2)
                    if tmpl_report.is_valid:
                        if self.enable_plan_cache:
                            cache_payload = {
                                "plan": rebound_plan.model_copy(),
                                "model_id": None,
                                "route": tmpl_entry.get("route", CompilationRoute.DETERMINISTIC.value),
                                "intent": intent.value,
                            }
                            self.plan_cache[cache_key] = cache_payload
                            self.fast_question_cache[fast_key] = cache_payload
                        latencies["total_planning_ms"] = round((time.perf_counter() - t_start) * 1000, 2)
                        if tel_collector is not None:
                            tel_collector.telemetry.cache_hits += 1
                            tel_collector.telemetry.template_reuse_hits += 1
                            tel_collector.telemetry.validation_duration_ms = latencies["validation_ms"]
                            tel_collector.telemetry.compilation_duration_ms = 0.0
                            tel_collector.telemetry.graph_revision = graph_rev
                        return (
                            rebound_plan,
                            "SUCCESS",
                            {
                                **latencies,
                                "intent": intent.value,
                                "compilation_route": tmpl_entry.get("route", CompilationRoute.DETERMINISTIC.value),
                                "cache_hit": False,
                                "template_reuse": True,
                                "cache_status": "template_reuse",
                                "graph_revision": graph_rev,
                                "llm_calls": 0,
                                "model_id": None,
                                "repair_attempted": False,
                                "repair_successful": False,
                                "plan_validation_status": "valid",
                            },
                        )

        # Stage 3: Deterministic Pattern + Nested Decomposition + Compound Compilation
        t_plan_0 = time.perf_counter()
        pattern_plan = (
            None
            if self.disable_deterministic_routing
            else self._match_relational_patterns(
                question,
                anchor_res,
                constraints.temporal_constraint,
                norm_q=norm_q,
                constraints=constraints,
                intent=intent,
            )
        )

        llm_calls = 0
        model_name: Optional[str] = None
        route = CompilationRoute.DETERMINISTIC

        if pattern_plan is not None:
            plan = pattern_plan
            if len(plan.steps) >= 2 and intent in (QueryIntent.ENTITY_LOOKUP, QueryIntent.RELATIONSHIP_LOOKUP):
                intent = QueryIntent.MULTI_HOP_REASONING
            plan.intent = intent
        else:
            # Stage 4: Compact Hybrid/LLM Plan Compilation
            if not self.llm_provider:
                raise LLMUnavailableError("No LLM provider configured for natural-language query planning.")
            if not self.llm_provider.is_available():
                raise LLMUnavailableError(
                    f"Local LLM provider '{self.llm_provider.model_name}' is offline. "
                    "Natural language query planning requires an active local LLM."
                )

            route = CompilationRoute.HYBRID if anchor_res.matched_entity else CompilationRoute.LLM
            t_llm_0 = time.perf_counter()
            if tel_collector is not None:
                with tel_collector.purpose("compilation"):
                    plan = self._generate_plan_with_llm(question, anchor_res, constraints)
            else:
                plan = self._generate_plan_with_llm(question, anchor_res, constraints)
            plan.intent = intent
            latencies["llm_planning_ms"] = round((time.perf_counter() - t_llm_0) * 1000, 2)
            llm_calls += 1
            model_name = getattr(self.llm_provider, "model_name", settings.OLLAMA_MODEL)

        latencies["planning_ms"] = round((time.perf_counter() - t_plan_0) * 1000, 2)

        # Stage 5: Semantic Plan Validation + Bounded Constraint-Guided Repair
        t_val_0 = time.perf_counter()
        report = self.validator.validate(
            plan=plan,
            anchor_res=anchor_res,
            constraints=constraints,
            require_target_if_second_entity=require_target,
        )
        latencies["validation_ms"] = round((time.perf_counter() - t_val_0) * 1000, 2)

        repair_audit = RepairAuditRecord()
        if not report.is_valid:
            t_rep_0 = time.perf_counter()

            def _targeted_llm_repair(def_plan: StructuredQueryPlan, rep: PlanValidationReport) -> StructuredQueryPlan:
                if tel_collector is not None:
                    with tel_collector.purpose("repair"):
                        return self._repair_plan_with_llm(question, anchor_res, constraints, def_plan, rep)
                return self._repair_plan_with_llm(question, anchor_res, constraints, def_plan, rep)

            plan, report, repair_audit = self.validator.attempt_bounded_repair(
                plan=plan,
                report=report,
                anchor_res=anchor_res,
                constraints=constraints,
                require_target_if_second_entity=require_target,
                llm_repair_fn=_targeted_llm_repair if (self.llm_provider and self.llm_provider.is_available()) else None,
                enable_deterministic_repair=self.enable_deterministic_repair,
                enable_llm_repair=self.enable_repair,
            )
            llm_calls += repair_audit.repair_llm_calls
            latencies["repair_ms"] = round((time.perf_counter() - t_rep_0) * 1000, 2)

            if not report.is_valid:
                latencies["total_planning_ms"] = round((time.perf_counter() - t_start) * 1000, 2)
                if tel_collector is not None:
                    tel_collector.telemetry.cache_misses += 1
                    tel_collector.telemetry.compilation_duration_ms = latencies["planning_ms"]
                    tel_collector.telemetry.validation_duration_ms = latencies["validation_ms"]
                    tel_collector.telemetry.graph_revision = graph_rev
                err_telemetry: Dict[str, Any] = {
                    **latencies,
                    "intent": intent.value,
                    "compilation_route": route.value,
                    "planning_route": route.value,
                    "cache_hit": False,
                    "template_reuse": False,
                    "cache_status": "cache_miss",
                    "graph_revision": graph_rev,
                    "llm_calls": llm_calls,
                    "model_id": model_name,
                    "repair_attempted": repair_audit.repair_attempted,
                    "repair_successful": repair_audit.repair_successful,
                    "repair_route": repair_audit.repair_route,
                    "plan_validation_status": "invalid",
                    "repair_audit": repair_audit.model_dump() if repair_audit.repair_attempted else None,
                }
                raise QueryPlanningError(
                    "Compiled query plan failed semantic validation: "
                    + "; ".join(v.message for v in report.violations),
                    telemetry=err_telemetry,
                )

        if cache_policy != "disabled":
            if self.enable_plan_cache:
                cache_payload = {
                    "plan": plan.model_copy(deep=True),
                    "model_id": model_name,
                    "route": route.value,
                    "intent": intent.value,
                }
                self.plan_cache[cache_key] = cache_payload
                self.fast_question_cache[fast_key] = cache_payload

            if self.enable_template_reuse and tmpl_info is not None and plan.compound is None:
                tmpl_key, tmpl_ctx = tmpl_info
                ordered_slots = tmpl_ctx["ordered_slots"]
                slot_id_to_idx = {cand.entity.id: idx for idx, cand in enumerate(ordered_slots)}
                s_idx = slot_id_to_idx.get(plan.start_entity)
                t_idx = slot_id_to_idx.get(plan.target_entity_id) if plan.target_entity_id else None
                if s_idx is not None and (plan.target_entity_id is None or t_idx is not None):
                    self.template_cache[tmpl_key] = {
                        "plan_template": plan.model_copy(deep=True),
                        "start_slot_idx": s_idx,
                        "target_slot_idx": t_idx,
                        "route": route.value,
                    }

        if tel_collector is not None:
            tel_collector.telemetry.cache_misses += 1
            tel_collector.telemetry.compilation_duration_ms = latencies["planning_ms"]
            tel_collector.telemetry.validation_duration_ms = latencies["validation_ms"]
            tel_collector.telemetry.graph_revision = graph_rev

        latencies["total_planning_ms"] = round((time.perf_counter() - t_start) * 1000, 2)
        telemetry: Dict[str, Any] = {
            **latencies,
            "intent": intent.value,
            "compilation_route": route.value,
            "planning_route": route.value,
            "cache_hit": False,
            "template_reuse": False,
            "cache_status": "cache_miss",
            "graph_revision": graph_rev,
            "llm_calls": llm_calls,
            "model_id": model_name,
            "repair_attempted": repair_audit.repair_attempted,
            "repair_successful": repair_audit.repair_successful,
            "repair_route": repair_audit.repair_route,
            "plan_validation_status": "valid" if report.is_valid else "invalid",
            "repair_audit": repair_audit.model_dump() if repair_audit.repair_attempted else None,
        }
        return plan, "SUCCESS", telemetry

    def _execute_legacy_eaqc(
        self,
        question: str,
        anchor_res: EntityAnchorResult,
        constraints: ExtractedConstraints,
        cache_policy: str,
        t_start: float,
        latencies: Dict[str, float],
    ) -> Tuple[StructuredQueryPlan, str, Dict[str, Any]]:
        """Preserved v1 EAQC compilation path for controlled baseline comparison."""
        normalized_q = question.strip().lower()
        legacy_key = f"legacy|{normalized_q}"
        if cache_policy in ("enabled", "warm") and legacy_key in self.plan_cache:
            cached = self.plan_cache[legacy_key]
            latencies["total_planning_ms"] = round((time.perf_counter() - t_start) * 1000, 2)
            return cached["plan"], "SUCCESS", {
                **latencies,
                "intent": QueryIntent.RELATIONSHIP_LOOKUP.value,
                "compilation_route": "cached_plan",
                "planning_route": "cached_plan",
                "cache_hit": True,
                "cache_status": "cache_hit",
                "llm_calls": 0,
                "model_id": cached.get("model_id"),
                "repair_attempted": False,
                "repair_successful": False,
                "plan_validation_status": "unchecked",
            }

        det = self._match_relational_patterns(question, anchor_res, constraints.temporal_constraint)
        if det:
            latencies["total_planning_ms"] = round((time.perf_counter() - t_start) * 1000, 2)
            if cache_policy != "disabled":
                self.plan_cache[legacy_key] = {"plan": det, "model_id": None}
            return det, "SUCCESS", {
                **latencies,
                "intent": QueryIntent.RELATIONSHIP_LOOKUP.value,
                "compilation_route": "deterministic_pattern",
                "planning_route": "deterministic_pattern",
                "cache_hit": False,
                "cache_status": "cache_miss",
                "llm_calls": 0,
                "model_id": None,
                "repair_attempted": False,
                "repair_successful": False,
                "plan_validation_status": "unchecked",
            }

        if not self.llm_provider or not self.llm_provider.is_available():
            raise LLMUnavailableError(
                f"Local LLM provider '{getattr(self.llm_provider, 'model_name', settings.OLLAMA_MODEL)}' is offline."
            )
        t_llm = time.perf_counter()
        plan = self._generate_plan_with_llm(question, anchor_res, constraints)
        latencies["llm_planning_ms"] = round((time.perf_counter() - t_llm) * 1000, 2)
        latencies["total_planning_ms"] = round((time.perf_counter() - t_start) * 1000, 2)
        m_name = getattr(self.llm_provider, "model_name", settings.OLLAMA_MODEL)
        if cache_policy != "disabled":
            self.plan_cache[legacy_key] = {"plan": plan, "model_id": m_name}
        return plan, "SUCCESS", {
            **latencies,
            "intent": QueryIntent.RELATIONSHIP_LOOKUP.value,
            "compilation_route": "llm_generated",
            "planning_route": "llm_generated",
            "cache_hit": False,
            "cache_status": "cache_miss",
            "llm_calls": 1,
            "model_id": m_name,
            "repair_attempted": False,
            "repair_successful": False,
            "plan_validation_status": "unchecked",
        }

    def _match_relational_patterns(
        self,
        question: str,
        anchor_res: EntityAnchorResult,
        detected_temporal: Optional[str],
        norm_q: Optional[NormalizedQuestion] = None,
        constraints: Optional[ExtractedConstraints] = None,
        intent: Optional[QueryIntent] = None,
    ) -> Optional[StructuredQueryPlan]:
        """Legacy-compatible deterministic single-hop & 3-hop fast patterns, falling back to full ASQC compilation."""
        if not anchor_res.matched_entity:
            return None
        # Do not short-circuit compound or boolean 2-entity verification questions into legacy single-entity patterns
        if len(anchor_res.all_matched_entities) < 2:
            q_clean = question.strip()
            has_nested_clauses = bool(
                re.search(
                    r"\b(?:and\s+(?:who\s+|also\s+)?(?:worked|founded|developed|employed|collaborated)|contradict|dispute|how\s+many)\b|"
                    r"\b(?:organization|org|lab|foundry|company|researcher|scientist|person|project)\s+(?:who|that|which|founded|funded|employed)\b|"
                    r"\b(?:where\s+is\s+the\s+organization|by\s+the\s+organization)\b",
                    q_clean,
                    re.I,
                )
            )
            if not has_nested_clauses:
                ent = anchor_res.matched_entity

                if _LEGACY_THREE_HOP_RE.search(q_clean):
                    return StructuredQueryPlan(
                        start_entity=ent.id,
                        steps=[
                            TraversalStep(predicate="WORKED_ON", direction="incoming", target_type=EntityType.PERSON),
                            TraversalStep(predicate="FOUNDED", direction="outgoing", target_type=EntityType.ORGANIZATION),
                            TraversalStep(predicate="DEVELOPED", direction="outgoing", target_type=EntityType.TECHNOLOGY),
                        ],
                        return_type=EntityType.TECHNOLOGY,
                        max_hops=3,
                        temporal_constraint=detected_temporal,
                    )

                if re.search(r"\bwho\s+(?:worked\s+on|researched|contributed\s+to|was\s+involved\s+in)\b", q_clean, re.I):
                    return StructuredQueryPlan(
                        start_entity=ent.id,
                        steps=[TraversalStep(predicate="WORKED_ON", direction="incoming", target_type=EntityType.PERSON)],
                        return_type=EntityType.PERSON,
                        max_hops=1,
                        temporal_constraint=detected_temporal,
                    )

                if re.search(r"\bwho\s+(?:founded|started|established)\b", q_clean, re.I):
                    return StructuredQueryPlan(
                        start_entity=ent.id,
                        steps=[TraversalStep(predicate="FOUNDED", direction="incoming", target_type=EntityType.PERSON)],
                        return_type=EntityType.PERSON,
                        max_hops=1,
                        temporal_constraint=detected_temporal,
                    )

                if re.search(r"\bwhat\s+(?:technology\s+|tech\s+)?did\s+.*\s+(?:develop|create|build)\b", q_clean, re.I):
                    return StructuredQueryPlan(
                        start_entity=ent.id,
                        steps=[TraversalStep(predicate="DEVELOPED", direction="outgoing", target_type=EntityType.TECHNOLOGY)],
                        return_type=EntityType.TECHNOLOGY,
                        max_hops=1,
                        temporal_constraint=detected_temporal,
                    )

        if not self.legacy_eaqc_mode:
            eff_norm = norm_q or normalize_question(question)
            eff_cons = constraints or extract_query_constraints(question)
            eff_intent = intent or classify_query_intent(
                norm_q=eff_norm,
                unsupported_constraints=eff_cons.unsupported_constraints,
                excluded_docs=eff_cons.excluded_document_ids,
                source_docs=eff_cons.source_document_ids,
                temporal_constraint=eff_cons.temporal_constraint,
                has_target_entity=len(anchor_res.all_matched_entities) >= 2 and not eff_cons.has_conjunction,
                hop_estimate=1,
                has_conjunction=eff_cons.has_conjunction,
            )
            return self._compile_deterministic_asqc(eff_norm, anchor_res, eff_cons, eff_intent)

        return None

    def _step_for_clause(
        self,
        clause: str,
        current_types: Tuple[EntityType, ...],
    ) -> Optional[Tuple[TraversalStep, Tuple[EntityType, ...]]]:
        """Resolves an individual nested NL clause token into a directed TraversalStep from current_types."""
        cl = clause.strip().lower()

        if re.search(r"\b(?:collaborator|collaborated|partner|partnered|worked\s+alongside)\b", cl):
            if (EntityType.ORGANIZATION in current_types) and (
                current_types == (EntityType.ORGANIZATION,)
                or bool(re.search(r"\b(?:organization|org|lab|foundry|institute|company)\b", cl))
            ):
                return (
                    TraversalStep(predicate="COLLABORATED_WITH", direction="outgoing", target_type=EntityType.ORGANIZATION),
                    (EntityType.ORGANIZATION,),
                )
            return TraversalStep(predicate="COLLABORATED_WITH", direction="outgoing", target_type=None), (
                EntityType.PERSON,
                EntityType.ORGANIZATION,
            )

        if re.search(r"\b(?:employer|employ(?:ed|s|ing)?|works?\s+for|worked\s+for|company\s+(?:that\s+)?employ)\b", cl):
            if EntityType.PERSON in current_types:
                return TraversalStep(predicate="EMPLOYED_BY", direction="outgoing", target_type=EntityType.ORGANIZATION), (EntityType.ORGANIZATION,)
            return TraversalStep(predicate="EMPLOYED_BY", direction="incoming", target_type=EntityType.PERSON), (EntityType.PERSON,)

        if re.search(r"\b(?:founded|not\s+found|never\s+found|established|started|set\s+up|launched|founder)\b|\bdid\b.*\bfound\b", cl):
            if EntityType.PERSON in current_types and "who founded" not in cl:
                return TraversalStep(predicate="FOUNDED", direction="outgoing", target_type=EntityType.ORGANIZATION), (EntityType.ORGANIZATION,)
            if EntityType.ORGANIZATION in current_types or EntityType.PROJECT in current_types:
                t = EntityType.ORGANIZATION if "organization" in cl or "org" in cl else EntityType.PERSON
                return TraversalStep(predicate="FOUNDED", direction="incoming", target_type=t), (t,)

        if re.search(r"\b(?:worked\s+on|researched|involved\s+in|contributed\s+to|researcher|scientist|investigator)\b", cl):
            if EntityType.PROJECT in current_types:
                return TraversalStep(predicate="WORKED_ON", direction="incoming", target_type=EntityType.PERSON), (EntityType.PERSON,)
            return TraversalStep(predicate="WORKED_ON", direction="outgoing", target_type=EntityType.PROJECT), (EntityType.PROJECT,)

        if re.search(r"\b(?:fund(?:ed|s|ing)?|financ(?:e|ed|ing)|sponsored|backer|funder|funded\s+by)\b", cl):
            if EntityType.PROJECT in current_types and "what project" not in cl:
                return TraversalStep(predicate="FUNDED", direction="incoming", target_type=EntityType.ORGANIZATION), (EntityType.ORGANIZATION,)
            if ("funded by" in cl or "financed by" in cl) and EntityType.ORGANIZATION in current_types and re.search(r"\b(?:lab|foundry|organization|org|company)\s+(?:funded|financed)\s+by\b", cl):
                return TraversalStep(predicate="FUNDED", direction="outgoing", target_type=EntityType.ORGANIZATION), (EntityType.ORGANIZATION,)
            if re.search(r"^\s*(?:what|which)\s+(?:organization|org|entity|firm|institution|backer|funder)\s+(?:funded|financed|sponsored)\b", cl):
                return TraversalStep(predicate="FUNDED", direction="incoming", target_type=EntityType.ORGANIZATION), (EntityType.ORGANIZATION,)
            if "funded by" in cl or "financed by" in cl or "funder" in cl or "backer" in cl:
                return TraversalStep(predicate="FUNDED", direction="incoming", target_type=EntityType.ORGANIZATION), (EntityType.ORGANIZATION,)
            if "foundry" in cl or "organization" in cl:
                return TraversalStep(predicate="FUNDED", direction="outgoing", target_type=EntityType.ORGANIZATION), (EntityType.ORGANIZATION,)
            return TraversalStep(predicate="FUNDED", direction="outgoing", target_type=EntityType.PROJECT), (EntityType.PROJECT,)

        if re.search(r"\b(?:develop(?:ed|s)?|engineer(?:ed)?|built|build|creat(?:e|ed)|originat(?:e|ed)|technology|software|system|protocol|engine|architecture|runtime)\b", cl):
            if EntityType.TECHNOLOGY in current_types:
                t = EntityType.ORGANIZATION if ("organization" in cl or "lab" in cl or "company" in cl or "foundry" in cl) else None
                return TraversalStep(predicate="DEVELOPED", direction="incoming", target_type=t), (EntityType.ORGANIZATION, EntityType.PERSON)
            return TraversalStep(predicate="DEVELOPED", direction="outgoing", target_type=EntityType.TECHNOLOGY), (EntityType.TECHNOLOGY,)

        if re.search(r"\b(?:uses?|used|utilizes?|adopted|rel(?:y|ies)\s+on)\b", cl):
            if EntityType.TECHNOLOGY in current_types:
                return TraversalStep(predicate="USES", direction="incoming", target_type=EntityType.PROJECT), (EntityType.PROJECT, EntityType.ORGANIZATION)
            return TraversalStep(predicate="USES", direction="outgoing", target_type=EntityType.TECHNOLOGY), (EntityType.TECHNOLOGY,)

        if re.search(r"\b(?:located|based|headquartered|situated|where)\b", cl):
            if EntityType.LOCATION in current_types:
                return TraversalStep(predicate="LOCATED_IN", direction="incoming", target_type=EntityType.ORGANIZATION), (EntityType.ORGANIZATION,)
            return TraversalStep(predicate="LOCATED_IN", direction="outgoing", target_type=EntityType.LOCATION), (EntityType.LOCATION,)

        if re.search(r"\b(?:authored|wrote|written)\b", cl):
            if EntityType.PUBLICATION in current_types:
                return TraversalStep(predicate="AUTHORED", direction="incoming", target_type=EntityType.PERSON), (EntityType.PERSON,)
            return TraversalStep(predicate="AUTHORED", direction="outgoing", target_type=EntityType.PUBLICATION), (EntityType.PUBLICATION,)

        if re.search(r"\b(?:acquired|acquisition|bought|purchased)\b", cl):
            if "acquired by" in cl or "bought by" in cl:
                return TraversalStep(predicate="ACQUIRED", direction="incoming", target_type=EntityType.ORGANIZATION), (EntityType.ORGANIZATION,)
            return TraversalStep(predicate="ACQUIRED", direction="outgoing", target_type=EntityType.ORGANIZATION), (EntityType.ORGANIZATION,)

        return None

    def _compile_compound_binary_query(
        self,
        question: str,
        anchor_res: EntityAnchorResult,
        constraints: ExtractedConstraints,
        intent: QueryIntent,
        operation: CompoundOperation,
        splitter: str,
    ) -> Optional[StructuredQueryPlan]:
        """Compiles bounded 2-branch INTERSECTION or UNION queries."""
        matched = anchor_res.all_matched_entities
        if len(matched) < 2:
            return None

        parts = re.split(splitter, question.strip(), maxsplit=1, flags=re.IGNORECASE)
        if len(parts) != 2:
            return None

        clause1, clause2 = parts[0], parts[1]
        ent1 = matched[0].entity
        ent2 = matched[1].entity
        step1_info = self._step_for_clause(clause1, (ent1.type,))
        step2_info = self._step_for_clause(clause2, (ent2.type,))
        if not step1_info or not step2_info:
            return None

        step1, _ = step1_info
        step2, _ = step2_info
        ret_type = constraints.expected_return_type or step1.target_type or step2.target_type

        b1 = StructuredQueryPlan(
            start_entity=ent1.id,
            steps=[step1],
            return_type=ret_type,
            max_hops=1,
            excluded_document_ids=constraints.excluded_document_ids,
            source_document_ids=constraints.source_document_ids,
            temporal_constraint=constraints.temporal_constraint,
        )
        b2 = StructuredQueryPlan(
            start_entity=ent2.id,
            steps=[step2],
            return_type=ret_type,
            max_hops=1,
            excluded_document_ids=constraints.excluded_document_ids,
            source_document_ids=constraints.source_document_ids,
            temporal_constraint=constraints.temporal_constraint,
        )

        return StructuredQueryPlan(
            intent=intent,
            start_entity=ent1.id,
            steps=[step1],
            return_type=ret_type,
            max_hops=2,
            excluded_document_ids=constraints.excluded_document_ids,
            source_document_ids=constraints.source_document_ids,
            temporal_constraint=constraints.temporal_constraint,
            compound=CompoundPlanSpec(operation=operation, branches=[b1, b2]),
        )

    def _compile_deterministic_asqc(
        self,
        norm_q: NormalizedQuestion,
        anchor_res: EntityAnchorResult,
        constraints: ExtractedConstraints,
        intent: QueryIntent,
    ) -> Optional[StructuredQueryPlan]:
        """Comprehensive deterministic compiler for active/passive 1-hop, nested multi-hop, verification, and COUNT."""
        if not anchor_res.matched_entity:
            return None

        ql = norm_q.lower_clean

        # 1a. Conjunctive INTERSECTION branching ('worked on X and collaborated with Y')
        if constraints.has_conjunction and len(anchor_res.all_matched_entities) >= 2:
            conj = self._compile_compound_binary_query(
                norm_q.original, anchor_res, constraints, intent, CompoundOperation.INTERSECTION, r"\s+\band\b\s+"
            )
            if conj is not None:
                return conj

        # 1b. Disjunctive UNION branching ('worked on X or worked on Y')
        if constraints.has_disjunction and len(anchor_res.all_matched_entities) >= 2:
            disj = self._compile_compound_binary_query(
                norm_q.original, anchor_res, constraints, intent, CompoundOperation.UNION, r"\s+\bor\b\s+"
            )
            if disj is not None:
                return disj

        # 2. Explicit 2-entity boolean claim verification ('Did Apex Robotics Systems develop QubitSync Protocol?')
        if norm_q.is_boolean_question and len(anchor_res.all_matched_entities) == 2:
            ent_subj = anchor_res.all_matched_entities[0].entity
            ent_obj = anchor_res.all_matched_entities[1].entity
            step_info = self._step_for_clause(ql, (ent_subj.type,))
            if step_info:
                step, _ = step_info
                return StructuredQueryPlan(
                    intent=QueryIntent.CLAIM_VERIFICATION,
                    start_entity=ent_subj.id,
                    steps=[step],
                    return_type=ent_obj.type,
                    target_entity_id=ent_obj.id,
                    max_hops=1,
                    include_negated=constraints.negation_requested,
                    polarity_constraint=constraints.polarity_constraint,
                    excluded_document_ids=constraints.excluded_document_ids,
                    source_document_ids=constraints.source_document_ids,
                    temporal_constraint=constraints.temporal_constraint,
                )

        ent = anchor_res.matched_entity
        base_common: Dict[str, Any] = {
            "intent": intent,
            "start_entity": ent.id,
            "excluded_document_ids": constraints.excluded_document_ids,
            "source_document_ids": constraints.source_document_ids,
            "temporal_constraint": constraints.temporal_constraint,
            "polarity_constraint": constraints.polarity_constraint,
            "include_negated": constraints.negation_requested,
        }

        # Compile nested founder-of-developer queries.
        if (
            ent.type == EntityType.TECHNOLOGY
            and len(anchor_res.all_matched_entities) == 1
            and re.fullmatch(
                r"(?:who|which person)\s+(?:founded|established|started)\s+"
                r"(?:the\s+)?(?:company|organization|firm|lab)\s+"
                r"(?:that|which)\s+(?:developed|created|built)\s+"
                + re.escape((anchor_res.matched_text or ent.canonical_name).lower()),
                ql,
            )
        ):
            return StructuredQueryPlan(
                steps=[
                    TraversalStep(predicate="DEVELOPED", direction="incoming", target_type=EntityType.ORGANIZATION),
                    TraversalStep(predicate="FOUNDED", direction="incoming", target_type=EntityType.PERSON),
                ],
                return_type=EntityType.PERSON,
                max_hops=2,
                **base_common,
            )

        # 3. Single-hop active, passive, paraphrased, location, funding, employment, collaboration
        def _single(pred: str, direction: str, rtype: Optional[EntityType]) -> StructuredQueryPlan:
            sub = StructuredQueryPlan(
                steps=[TraversalStep(predicate=pred, direction=direction, target_type=rtype)],
                return_type=rtype,
                max_hops=1,
                **base_common,
            )
            if norm_q.is_count_question:
                return StructuredQueryPlan(
                    intent=QueryIntent.AGGREGATION_QUERY,
                    start_entity=ent.id,
                    steps=sub.steps,
                    return_type=rtype,
                    max_hops=1,
                    aggregation="COUNT",
                    compound=CompoundPlanSpec(operation=CompoundOperation.COUNT, branches=[sub]),
                    excluded_document_ids=constraints.excluded_document_ids,
                    source_document_ids=constraints.source_document_ids,
                    temporal_constraint=constraints.temporal_constraint,
                )
            return sub

        # Passive voice 1-hop ("QuantumBridge Labs was founded by whom?", "By whom was X developed?", "X was engineered by which organization?")
        if (
            (
                re.search(r"\b(?:was|were)\s+.*\b(?:founded|established|started|created|developed|funded|authored|acquired|built|engineered|originated)\s+by\b", ql)
                or re.search(r"^\s*by\s+whom\s+(?:was|were)\b", ql)
            )
            and not re.search(r"\b(?:who\s+|that\s+|which\s+(?:was|funded|founded|developed|worked|employed)|of\s+the)\b", ql)
            and len(re.findall(r"\bby\b", ql)) <= 1
        ):
            step_res = self._step_for_clause(ql, (ent.type,))
            if step_res:
                st, _ = step_res
                rtype = constraints.expected_return_type or st.target_type
                if ent.type == EntityType.TECHNOLOGY and st.predicate == "DEVELOPED" and rtype is None:
                    rtype = EntityType.ORGANIZATION
                return _single(st.predicate, "incoming", rtype)

        # Simple 1-hop templates when no nested 'of the' or relative chain is present
        has_nested = (
            len(re.findall(r"\b(?:of\s+the|who\s+|that\s+|which\s+|by\s+the)\b", ql)) >= 2
            or bool(re.search(r"\b(?:organization|org|lab|laboratory|foundry|company|researcher|scientist|person)\s+(?:who|that|which)\b", ql))
            or bool(re.search(r"\b(?:organization|org|lab|laboratory|foundry|company)\s+(?:founded|funded|financed)\s+by\b", ql))
        )

        if not has_nested:
            # Location queries
            if re.search(r"\b(?:where\s+(?:is|was|are)|located\s+in|based\s+in|headquartered)\b", ql):
                return _single("LOCATED_IN", "outgoing", EntityType.LOCATION)
            # Employer / employment
            if ent.type == EntityType.PERSON and re.search(
                r"\b(?:employ(?:ed|s)?|employer|employed\s+by|work(?:ed|s)?\s+(?:for|at)|organization\s+employed)\b|\bfor\s+which\s+(?:organization|company|firm|lab)\b",
                ql,
            ):
                return _single("EMPLOYED_BY", "outgoing", EntityType.ORGANIZATION)
            if ent.type == EntityType.ORGANIZATION and re.search(r"\b(?:who|which\s+researchers?)\s+(?:was|were)?\s*(?:employed\s+by|worked\s+(?:for|at))\b", ql):
                return _single("EMPLOYED_BY", "incoming", EntityType.PERSON)
            # Founding
            if ent.type == EntityType.PERSON and re.search(r"\b(?:what\s+(?:company|organization|org|lab)|which\s+(?:organization|company|lab))\b.*\b(?:found|establish|start|set\s+up)\b", ql):
                return _single("FOUNDED", "outgoing", EntityType.ORGANIZATION)
            if re.search(r"\b(?:who|whom)\s+(?:founded|established|started|launched|set\s+up)\b", ql):
                t = EntityType.ORGANIZATION if "organization" in ql or ent.type == EntityType.PROJECT else EntityType.PERSON
                return _single("FOUNDED", "incoming", constraints.expected_return_type or t)
            # Collaboration
            if re.search(r"\bcollaborat|worked\s+alongside|partnered\s+with\b", ql) and "employer" not in ql and "funded" not in ql:
                rtype = constraints.expected_return_type or ent.type
                return _single("COLLABORATED_WITH", "outgoing", rtype)
            # Funding
            if ent.type in (EntityType.ORGANIZATION, EntityType.PROJECT) and re.search(r"\b(?:who|which\s+organizations?)\s+(?:funded|financed|sponsored)\b", ql):
                return _single("FUNDED", "incoming", EntityType.ORGANIZATION)
            if ent.type == EntityType.ORGANIZATION and re.search(r"\b(?:what|which)\s+(?:organizations?|projects?)\b.*\b(?:fund(?:ed)?|financ(?:e|ed))\b", ql):
                t = EntityType.ORGANIZATION if "organization" in ql else EntityType.PROJECT
                return _single("FUNDED", "outgoing", t)
            # Worked on
            if re.search(r"\b(?:who|how\s+many\s+\w+|which\s+\w+)\s+(?:worked\s+on|researched|contributed\s+to)\b", ql):
                return _single("WORKED_ON", "incoming", EntityType.PERSON)
            if ent.type == EntityType.PERSON and re.search(r"\b(?:what|which)\s+projects?\b.*\b(?:work\s+on|worked\s+on)\b", ql):
                return _single("WORKED_ON", "outgoing", EntityType.PROJECT)
            # Uses
            if re.search(r"\b(?:uses?|used\s+by|rel(?:y|ies)\s+on|utilizes?)\b", ql) and "developed" not in ql:
                return _single("USES", "outgoing", EntityType.TECHNOLOGY)
            # Developed (organization/person outgoing OR technology incoming)
            if ent.type == EntityType.TECHNOLOGY and re.search(r"\b(?:who|what\s+organization|which\s+(?:organization|lab|company|foundry))\b.*\b(?:developed|built|created|engineered|originated)\b", ql):
                return _single("DEVELOPED", "incoming", constraints.expected_return_type or EntityType.ORGANIZATION)
            if ent.type in (EntityType.ORGANIZATION, EntityType.PERSON) and re.search(r"\b(?:develop(?:ed)?|built|created|engineered|originated)\b", ql):
                return _single("DEVELOPED", "outgoing", EntityType.TECHNOLOGY)

        # 4. General Right-to-Left Multi-Hop Decomposition ("the A of the B of the C who D X", "A developed by B that funded X")
        raw_segs = re.split(
            r"\b(?:of\s+the|who\s+|that\s+|which\s+|by\s+the\s+(?:organization|org|lab|laboratory|company|foundry|researcher|scientist|person|institution)\s+(?:that|who|which)\s+|by\s+the)\b",
            ql,
        )
        if len(raw_segs) >= 2:
            anchor_pos = -1
            m_text_l = (anchor_res.matched_text or "").lower()
            for idx_seg, seg in enumerate(raw_segs):
                if (m_text_l and m_text_l in seg) or ent.canonical_name.lower() in seg:
                    anchor_pos = idx_seg
                    break
            if anchor_pos != -1 and anchor_pos >= 1:
                steps: List[TraversalStep] = []
                cur_types: Tuple[EntityType, ...] = (ent.type,)
                # Walk right-to-left from anchor_pos down to 0
                ok = True
                for s_idx in range(anchor_pos, -1, -1):
                    # Skip the trailing segment if it only names the anchor without a verb/role
                    seg_txt = raw_segs[s_idx]
                    if s_idx == anchor_pos and not re.search(r"\b(?:worked|founded|developed|employed|collaborated|funded|located|uses|authored|acquired)\b", seg_txt):
                        continue
                    step_info = self._step_for_clause(seg_txt, cur_types)
                    if not step_info:
                        ok = False
                        break
                    st, cur_types = step_info
                    steps.append(st)

                if ok and 1 <= len(steps) <= 5:
                    # Handle leading "Where is ... located?" if step 0 segment didn't capture LOCATED_IN yet
                    if re.search(r"\blocated\b", ql) and steps[-1].predicate != "LOCATED_IN":
                        steps.append(TraversalStep(predicate="LOCATED_IN", direction="outgoing", target_type=EntityType.LOCATION))
                    ret_type = constraints.expected_return_type or steps[-1].target_type
                    return StructuredQueryPlan(
                        steps=steps,
                        return_type=ret_type,
                        max_hops=len(steps),
                        **base_common,
                    )

        return None

    def _parse_llm_json_to_plan(
        self,
        raw_text: str,
        anchor_res: EntityAnchorResult,
        constraints: ExtractedConstraints,
    ) -> StructuredQueryPlan:
        fence_match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", raw_text.strip(), re.DOTALL)
        if fence_match:
            json_str = fence_match.group(1)
        else:
            s_i, e_i = raw_text.find("{"), raw_text.rfind("}")
            json_str = raw_text[s_i : e_i + 1] if (s_i != -1 and e_i != -1) else raw_text

        try:
            parsed = json.loads(json_str)
        except json.JSONDecodeError as jde:
            raise QueryPlanningError(f"LLM produced non-JSON output for query plan: {raw_text[:200]}") from jde

        for key in ("cypher", "query", "sql", "statement"):
            if key in parsed:
                raise QueryPlanningError("Direct query execution language detected; Cypher/SQL injection rejected.")

        if anchor_res.matched_entity:
            parsed["start_entity"] = anchor_res.matched_entity.id

        valid_types = {et.value for et in EntityType}
        if parsed.get("return_type"):
            rt = str(parsed["return_type"]).upper().strip()
            parsed["return_type"] = next((et for et in valid_types if et in rt or rt[:5] in et), None)

        for step_dict in parsed.get("steps", []):
            if isinstance(step_dict, dict) and step_dict.get("target_type"):
                tt = str(step_dict["target_type"]).upper().strip()
                step_dict["target_type"] = next((et for et in valid_types if et in tt or tt[:5] in et), None)

        if constraints.temporal_constraint and not parsed.get("temporal_constraint"):
            parsed["temporal_constraint"] = constraints.temporal_constraint
        if constraints.excluded_document_ids and not parsed.get("excluded_document_ids"):
            parsed["excluded_document_ids"] = constraints.excluded_document_ids
        if constraints.source_document_ids and not parsed.get("source_document_ids"):
            parsed["source_document_ids"] = constraints.source_document_ids
        if constraints.unsupported_constraints and not parsed.get("unsupported_constraints"):
            parsed["unsupported_constraints"] = constraints.unsupported_constraints

        try:
            plan = StructuredQueryPlan(**parsed)
        except ValidationError as ve:
            raise QueryPlanningError(f"Generated query plan failed schema validation: {ve}") from ve

        for idx, step in enumerate(plan.steps):
            pred_upper = step.predicate.strip().upper()
            if self.legacy_eaqc_mode and pred_upper not in ALLOWED_PREDICATES:
                raise QueryPlanningError(
                    f"Step {idx} uses unsupported predicate '{step.predicate}'. "
                    f"Allowed predicates: {sorted(ALLOWED_PREDICATES)}"
                )
            step.predicate = pred_upper

        return plan

    def _generate_plan_with_llm(
        self,
        question: str,
        anchor_res: EntityAnchorResult,
        constraints: ExtractedConstraints,
    ) -> StructuredQueryPlan:
        """Invokes local LLM with compact anchor + constraint context."""
        if not self.llm_provider:
            raise LLMUnavailableError("No LLM provider configured.")

        if anchor_res.all_matched_entities:
            anchor_lines = [
                f"- {c.entity.canonical_name} (ID={c.entity.id}, TYPE={c.entity.type.value})"
                for c in anchor_res.all_matched_entities
            ]
            anchor_context = (
                "Anchored Entities (LOCKED):\n"
                + "\n".join(anchor_lines)
                + f"\nUse start_entity='{anchor_res.matched_entity.id}'."
            )
        elif anchor_res.matched_entity:
            ent = anchor_res.matched_entity
            anchor_context = f"Anchored Start Entity (LOCKED): {ent.canonical_name} (ID={ent.id}, TYPE={ent.type.value})"
        else:
            anchor_context = "No specific graph entity anchored."

        c_notes = []
        if constraints.temporal_constraint:
            c_notes.append(f"temporal={constraints.temporal_constraint}")
        if constraints.excluded_document_ids:
            c_notes.append(f"exclude_docs={constraints.excluded_document_ids}")
        if constraints.source_document_ids:
            c_notes.append(f"source_docs={constraints.source_document_ids}")
        if constraints.expected_return_type:
            c_notes.append(f"return_type={constraints.expected_return_type.value}")

        user_prompt = (
            f"{anchor_context}\n"
            f"Explicit Constraints: {', '.join(c_notes) or 'none'}\n"
            f"Question: {question.strip()}\n"
            "JSON StructuredQueryPlan:"
        )

        try:
            response = self.llm_provider.generate(
                prompt=user_prompt,
                system_prompt=SYSTEM_PLANNER_PROMPT,
                schema="json",
            )
        except Exception as e:
            logger.error("LLM query plan generation failed: %s", e)
            raise LLMInferenceError(f"Failed to generate query plan from LLM: {str(e)}") from e

        return self._parse_llm_json_to_plan(response.text, anchor_res, constraints)

    def _repair_plan_with_llm(
        self,
        question: str,
        anchor_res: EntityAnchorResult,
        constraints: ExtractedConstraints,
        defective_plan: StructuredQueryPlan,
        report: PlanValidationReport,
    ) -> StructuredQueryPlan:
        """Executes at most one targeted constraint-guided repair LLM call."""
        if not self.llm_provider:
            raise LLMUnavailableError("No LLM provider configured for repair.")

        anchors_summary = ", ".join(
            f"{c.entity.id} ({c.entity.canonical_name}: {c.entity.type.value})"
            for c in anchor_res.all_matched_entities
        ) or str(anchor_res.matched_entity.id if anchor_res.matched_entity else "none")

        repair_prompt = REPAIR_PROMPT_TEMPLATE.format(
            question=question.strip(),
            anchors_summary=anchors_summary,
            constraints_summary=constraints.model_dump_json(),
            defective_plan=defective_plan.model_dump_json(),
            violations="; ".join(f"{v.code}: {v.message}" for v in report.violations),
        )
        resp = self.llm_provider.generate(
            prompt=repair_prompt,
            system_prompt=SYSTEM_PLANNER_PROMPT,
            schema="json",
        )
        return self._parse_llm_json_to_plan(resp.text, anchor_res, constraints)
