"""Grounded Answer Generation from Reasoning Results, Provenance, and ASQC Telemetry."""

import time
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field

from backend.app.llm.base import BaseLLMProvider, LLMUnavailableError
from backend.app.reasoning.gap_detector import KnowledgeGap, KnowledgeGapDetector
from backend.app.reasoning.models import ReasoningResult, StructuredQueryPlan


class GroundedAnswer(BaseModel):
    """Provenance-backed answer synthesized strictly from verified graph evidence."""

    model_config = ConfigDict(protected_namespaces=())

    answer: str
    status: str
    confidence: float
    hop_count: int
    terminal_entities: List[str]
    supporting_document_ids: List[str]
    supporting_quotes: List[str]
    has_contradictions: bool
    contradiction_notes: List[str] = Field(default_factory=list)
    gap_diagnostics: Optional[KnowledgeGap] = None
    synthesized_by_llm: bool = False
    execution_time_ms: float = 0.0
    status_code: str = "SUCCESS"
    executed_plan: Optional[StructuredQueryPlan] = None
    latencies: Dict[str, float] = Field(default_factory=dict)
    planning_route: Optional[str] = "DETERMINISTIC"
    cache_hit: bool = False
    llm_calls: int = 0
    model_id: Optional[str] = None
    # Q-03 ASQC Provenance & Telemetry Fields (backwards-compatible defaults)
    intent: Optional[str] = None
    compilation_route: Optional[str] = None
    cache_status: Optional[str] = None
    repair_attempted: bool = False
    repair_successful: bool = False
    plan_validation_status: Optional[str] = None
    claim_ids: List[str] = Field(default_factory=list)
    reasoning_paths: List[List[str]] = Field(default_factory=list)
    inference_mode: Optional[str] = None
    search_limit_reached: bool = False
    clarification_candidates: List[str] = Field(default_factory=list)
    # Q-04 Evidence Intelligence Fields (backwards-compatible defaults)
    claim_support_profiles: Dict[str, Any] = Field(default_factory=dict)
    path_evidence_profiles: List[Dict[str, Any]] = Field(default_factory=list)
    conflict_propagation: Optional[Dict[str, Any]] = None
    source_dependency_summary: Optional[Dict[str, Any]] = None
    opposing_quotes: List[str] = Field(default_factory=list)
    explanation_limitations: List[str] = Field(default_factory=list)
    evidence_analysis_complete: bool = True
    # Q-05 Performance & Reuse Telemetry Fields (backwards-compatible defaults)
    template_reuse: bool = False
    request_telemetry: Optional[Dict[str, Any]] = None
    # P-02 Conversational & Interactive Reasoning Fields (backwards-compatible defaults)
    resolved_question: Optional[str] = None
    context_resolution: Optional[Dict[str, Any]] = None
    paths_detail: List[Dict[str, Any]] = Field(default_factory=list)
    evidence_records: List[Dict[str, Any]] = Field(default_factory=list)
    opposing_evidence_records: List[Dict[str, Any]] = Field(default_factory=list)
    paths_truncated_count: int = 0


class GroundedAnswerGenerator:
    """Generates structured, provenance-constrained answers from ReasoningResult instances."""

    def __init__(self, llm_provider: Optional[BaseLLMProvider] = None):
        self.llm_provider = llm_provider

    def generate_answer(
        self,
        result: ReasoningResult,
        plan: StructuredQueryPlan,
        question: Optional[str] = None,
        use_llm: bool = False,
        gap_detector: Optional[KnowledgeGapDetector] = None,
        status_code: Optional[str] = None,
        latencies: Optional[Dict[str, float]] = None,
        planning_route: Optional[str] = None,
        cache_hit: bool = False,
        llm_calls: int = 0,
        model_id: Optional[str] = None,
        telemetry_extra: Optional[Dict[str, Any]] = None,
    ) -> GroundedAnswer:
        """Synthesizes a grounded answer cleanly exposing evidence, gaps, limits, and contradictions."""
        start_time = time.perf_counter()
        latencies_dict = dict(latencies or {})
        extra = telemetry_extra or {}

        # Handle Insufficient Evidence / Unsupported Constraints
        if result.status == "insufficient_evidence":
            gap: Optional[KnowledgeGap] = None
            if gap_detector:
                gap = gap_detector.analyze_gap(plan=plan, result=result)

            diag = gap.diagnostic_message if gap else result.explanation
            if plan.unsupported_constraints:
                answer_text = (
                    f"Unsupported query constraint(s) [{', '.join(plan.unsupported_constraints)}]. "
                    f"Cannot verify this operation faithfully against the graph schema. Diagnostic: {diag}"
                )
                default_code = "UNSUPPORTED_CONSTRAINT"
            else:
                answer_text = (
                    f"Insufficient evidence in the knowledge graph. A factual conclusion cannot be established. "
                    f"Diagnostic: {diag}"
                )
                default_code = "UNSUPPORTED_CONSTRAINT" if plan.temporal_constraint else "INSUFFICIENT_EVIDENCE"

            elapsed = (time.perf_counter() - start_time) * 1000
            resolved_status_code = status_code or default_code

            insuff_lims: List[str] = []
            if plan.unsupported_constraints:
                insuff_lims.append("Unsupported query constraints prevented graph execution.")
            elif result.gap_reason == "temporal_unverified":
                insuff_lims.append("Temporal compatibility cannot be established.")
            else:
                insuff_lims.append("No eligible supporting evidence establishes the requested conclusion.")

            return GroundedAnswer(
                answer=answer_text,
                status="insufficient_evidence",
                status_code=resolved_status_code,
                confidence=0.0,
                hop_count=result.hop_count,
                terminal_entities=[],
                supporting_document_ids=[],
                supporting_quotes=[],
                has_contradictions=False,
                contradiction_notes=[],
                gap_diagnostics=gap,
                synthesized_by_llm=False,
                execution_time_ms=round(elapsed + result.execution_time_ms, 2),
                executed_plan=plan,
                latencies=latencies_dict,
                planning_route=planning_route or extra.get("compilation_route") or "DETERMINISTIC",
                cache_hit=cache_hit,
                llm_calls=llm_calls,
                model_id=model_id,
                intent=extra.get("intent"),
                compilation_route=extra.get("compilation_route") or planning_route,
                cache_status=extra.get("cache_status"),
                repair_attempted=bool(extra.get("repair_attempted", False)),
                repair_successful=bool(extra.get("repair_successful", False)),
                plan_validation_status=extra.get("plan_validation_status"),
                inference_mode="compound" if plan.compound else ("direct" if result.hop_count <= 1 else "multi_hop_inferred"),
                search_limit_reached=result.search_limit_reached,
                explanation_limitations=insuff_lims,
                conflict_propagation=result.conflict_propagation.model_dump() if result.conflict_propagation else None,
                evidence_analysis_complete=not result.search_limit_reached,
                template_reuse=bool(extra.get("template_reuse", False)),
                request_telemetry=extra.get("request_telemetry"),
            )

        # Extract verified facts, claim IDs, and canonical paths
        matching_names = [e.canonical_name for e in result.matching_entities]
        supporting_docs = list({doc_id for path in result.paths for doc_id in path.supporting_document_ids})
        supporting_quotes = [ev.quote for ev in result.evidence_records]

        claim_ids: List[str] = []
        reasoning_paths: List[List[str]] = []
        for path in result.paths:
            if path.segments:
                seq = [path.segments[0].from_entity.canonical_name]
                for seg in path.segments:
                    seq.append(seg.to_entity.canonical_name)
                    if seg.claim.id not in claim_ids:
                        claim_ids.append(seg.claim.id)
                reasoning_paths.append(seq)

        has_contradictions = len(result.conflicting_claims) > 0 or result.status == "contradiction_detected"
        contradiction_notes: List[str] = []
        if has_contradictions:
            for cc in result.conflicting_claims:
                contradiction_notes.append(
                    f"Competing Claim {cc.id[:8]} ({cc.polarity.value}) asserting '{cc.predicate}' "
                    f"between {cc.subject_id} and {cc.object_id}."
                )

        inference_mode = (
            "compound"
            if plan.compound
            else ("direct" if result.hop_count <= 1 else "multi_hop_inferred")
        )
        mode_desc = (
            f"compound {plan.compound.operation.value} traversal"
            if plan.compound
            else (
                "direct 1-hop evidentiary lookup"
                if result.hop_count <= 1
                else f"{result.hop_count}-hop inferred evidentiary traversal"
            )
        )

        start_name = result.start_entity.canonical_name if result.start_entity else plan.start_entity
        target_str = ", ".join(matching_names) if matching_names else "None"
        doc_str = ", ".join(supporting_docs) if supporting_docs else "None"

        limitations: List[str] = []
        if result.source_dependency_summary:
            grp_cnt = result.source_dependency_summary.get("estimated_independent_source_groups", 0)
            indep_st = result.source_dependency_summary.get("independence_status", "established")
            limitations.append(
                f"Supported by {grp_cnt} source group(s) (independence status: {indep_st})."
            )
            if indep_st == "unknown":
                limitations.append("Source independence could not be fully verified from document metadata.")
        if has_contradictions:
            limitations.append("Disputed by opposing claim(s) on active reasoning path(s).")
        if len(result.paths) > 1:
            limitations.append(f"Alternative evidence-bearing path(s) found ({len(result.paths)} valid paths).")
        if any(p.critical_claims for p in result.path_profiles):
            limitations.append("At least one hop relies on a single source dependency group.")
        if any(p.temporal_compatibility == "unknown" for p in result.path_profiles):
            limitations.append("Temporal compatibility cannot be verified for at least one hop.")
        if result.search_limit_reached:
            limitations.append(
                f"Search limit reached ({result.paths_truncated_count} path(s) truncated); analysis incomplete."
            )

        deterministic_text = (
            f"Based on {mode_desc} from '{start_name}', "
            f"matching indexed entities: {target_str} (Support Heuristic C(e): {result.confidence:.2f}; "
            f"Claims: [{', '.join(c[:10] for c in claim_ids[:5])}]). "
            f"Supporting sources: [{doc_str}]."
        )
        if plan.compound and result.metadata.get("count") is not None:
            deterministic_text += f" Verified count: {result.metadata['count']}."
        if has_contradictions:
            deterministic_text += " Disputed by opposing claim(s) on the selected reasoning path."
        if result.search_limit_reached:
            deterministic_text += (
                f" Notice: Search limit was reached ({result.paths_truncated_count} path(s) truncated); "
                "exploration may be incomplete."
            )

        synthesized_by_llm = False
        final_answer = deterministic_text

        if use_llm and self.llm_provider and self.llm_provider.is_available():
            try:
                system_prompt = (
                    "You are an evidence synthesist for NOESIS. "
                    "Summarize ONLY the provided entities, paths, and quotes in 2-3 clear sentences. "
                    "Distinguish direct facts from multi-hop inferences, note contradictions and incomplete exploration if flagged, "
                    "and never claim absolute truth beyond the cited documents."
                )
                user_prompt = (
                    f"Query: {question or 'Find connection from ' + start_name}\n"
                    f"Mode: {mode_desc}\n"
                    f"Start Entity: {start_name}\n"
                    f"Target Entities: {target_str}\n"
                    f"Hops: {result.hop_count}\n"
                    f"Confidence: {result.confidence:.2f}\n"
                    f"Supporting Documents: {doc_str}\n"
                    f"Contradictions: {contradiction_notes}\n"
                    f"Search Limit Reached: {result.search_limit_reached}\n"
                    f"Verified Quotations:\n" + "\n".join(f'- "{q}"' for q in supporting_quotes[:5])
                )
                resp = self.llm_provider.generate(
                    prompt=user_prompt,
                    system_prompt=system_prompt,
                )
                if resp.text and len(resp.text.strip()) > 10:
                    final_answer = resp.text.strip()
                    synthesized_by_llm = True
            except (LLMUnavailableError, Exception):
                final_answer = deterministic_text
                synthesized_by_llm = False

        elapsed = (time.perf_counter() - start_time) * 1000
        resolved_status_code = status_code or ("CONTRADICTION_DETECTED" if has_contradictions else "SUCCESS")
        total_llm_calls = llm_calls + (1 if synthesized_by_llm else 0)
        active_model_id = model_id or (getattr(self.llm_provider, "model_name", None) if synthesized_by_llm else None)

        return GroundedAnswer(
            answer=final_answer,
            status=result.status,
            status_code=resolved_status_code,
            confidence=result.confidence,
            hop_count=result.hop_count,
            terminal_entities=matching_names,
            supporting_document_ids=supporting_docs,
            supporting_quotes=supporting_quotes,
            has_contradictions=has_contradictions,
            contradiction_notes=contradiction_notes,
            gap_diagnostics=None,
            synthesized_by_llm=synthesized_by_llm,
            execution_time_ms=round(elapsed + result.execution_time_ms, 2),
            executed_plan=plan,
            latencies=latencies_dict,
            planning_route=planning_route or extra.get("compilation_route") or ("LLM" if synthesized_by_llm else "DETERMINISTIC"),
            cache_hit=cache_hit,
            llm_calls=total_llm_calls,
            model_id=active_model_id,
            intent=extra.get("intent"),
            compilation_route=extra.get("compilation_route") or planning_route,
            cache_status=extra.get("cache_status"),
            repair_attempted=bool(extra.get("repair_attempted", False)),
            repair_successful=bool(extra.get("repair_successful", False)),
            plan_validation_status=extra.get("plan_validation_status"),
            claim_ids=claim_ids,
            reasoning_paths=reasoning_paths,
            inference_mode=inference_mode,
            search_limit_reached=result.search_limit_reached,
            claim_support_profiles=result.claim_support_profiles,
            path_evidence_profiles=[p.model_dump() for p in result.path_profiles],
            conflict_propagation=result.conflict_propagation.model_dump() if result.conflict_propagation else None,
            source_dependency_summary=result.source_dependency_summary,
            opposing_quotes=[ev.quote for ev in result.opposing_evidence_records],
            explanation_limitations=limitations,
            evidence_analysis_complete=not result.search_limit_reached,
            template_reuse=bool(extra.get("template_reuse", False)),
            request_telemetry=extra.get("request_telemetry"),
        )
