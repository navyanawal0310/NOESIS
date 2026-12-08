"""Conversational context resolution, constraint preservation, and detailed path serialization."""

import re
from typing import Any, Dict, List, Optional, Tuple

from pydantic import BaseModel, Field

from backend.app.graph.base import BaseGraphRepository
from backend.app.ontology.models import Entity, EntityType
from backend.app.reasoning.models import ReasoningResult, StructuredQueryPlan
from backend.app.reasoning.nl_planner import EntityAnchorResolver


class ConversationContextInput(BaseModel):
    """Explicit conversational state supplied by the client for follow-up resolution."""

    focused_entity_id: Optional[str] = None
    focused_entity_name: Optional[str] = None
    previous_entity_ids: List[str] = Field(default_factory=list)
    previous_answer_entity_ids: List[str] = Field(default_factory=list)
    previous_question: Optional[str] = None
    source_document_ids: List[str] = Field(default_factory=list)
    excluded_document_ids: List[str] = Field(default_factory=list)
    temporal_constraint: Optional[str] = None


class ConversationResolutionResult(BaseModel):
    """Result of deterministic follow-up resolution and constraint inheritance."""

    original_question: str
    resolved_question: str
    used_context: bool = False
    resolved_references: List[Dict[str, str]] = Field(default_factory=list)
    applied_source_document_ids: List[str] = Field(default_factory=list)
    applied_excluded_document_ids: List[str] = Field(default_factory=list)
    applied_temporal_constraint: Optional[str] = None
    needs_clarification: bool = False
    clarification_candidates: List[str] = Field(default_factory=list)
    clarification_reason: Optional[str] = None
    is_source_verification_followup: bool = False


_PERSON_PRONOUN_RE = re.compile(
    r"\b(she|he|her|his|him|hers|that researcher|this researcher|the researcher|that person|who else)\b",
    re.IGNORECASE,
)
_ORG_DEMONSTRATIVE_RE = re.compile(
    r"\b(that company|this company|the company|that organization|this organization|the organization|"
    r"that lab|this lab|that startup|this startup|that team|her company|his company|their company)\b",
    re.IGNORECASE,
)
_PROJECT_DEMONSTRATIVE_RE = re.compile(
    r"\b(that project|this project|the project|that technology|this technology|the technology|"
    r"that system|this system|that engine|this engine)\b",
    re.IGNORECASE,
)
_GENERIC_REF_RE = re.compile(
    r"\b(that|it|its|this|those)\b",
    re.IGNORECASE,
)
_TEMPORAL_SHIFT_RE = re.compile(
    r"^(?:what about|how about|and)\s+(?:(?:in|from|since|until|before|during)\s+)?(\d{4}(?:\s*[-–to]+\s*\d{4})?)\??$",
    re.IGNORECASE,
)
_SUPPORT_FOLLOWUP_RE = re.compile(
    r"\b(?:which|what)\s+(?:sources?|documents?|evidence)\s+(?:support|back|confirm|contradict)\s+(?:that|it|this|those)\b",
    re.IGNORECASE,
)
_TEMPORAL_IN_Q_RE = re.compile(
    r"\b(?:(?:since|from|until|till|before)\s+\d{4}|\d{4}\s*[-–to]+\s*\d{4}|in\s+\d{4})\b",
    re.IGNORECASE,
)


def _lookup_entities_in_order(
    candidate_ids: List[str],
    repo: BaseGraphRepository,
) -> List[Entity]:
    """Resolves entity IDs into unique Entity records preserving priority order."""
    seen: set[str] = set()
    resolved: List[Entity] = []
    for eid in candidate_ids:
        if not eid or eid in seen:
            continue
        ent = repo.get_entity(eid)
        if ent is not None:
            seen.add(eid)
            resolved.append(ent)
    return resolved


def _pick_candidate(
    candidates: List[Entity],
    allowed_types: Optional[Tuple[EntityType, ...]],
    focused_id: Optional[str],
) -> Tuple[Optional[Entity], List[Entity]]:
    """Selects an unambiguous candidate or returns multiple competing matches for clarification."""
    if allowed_types is not None:
        filtered = [c for c in candidates if c.type in allowed_types]
    else:
        filtered = list(candidates)

    if not filtered:
        return None, []
    if focused_id:
        for cand in filtered:
            if cand.id == focused_id:
                return cand, [cand]
    if len(filtered) == 1:
        return filtered[0], filtered
    return None, filtered


def _substitute_temporal_phrase(base_question: str, temporal_text: str) -> str:
    """Rewrites a previous question with an updated temporal filter expression."""
    cleaned = base_question.strip().rstrip("?.!")
    if _TEMPORAL_IN_Q_RE.search(cleaned):
        rewritten = _TEMPORAL_IN_Q_RE.sub(temporal_text, cleaned, count=1)
        return f"{rewritten}?"
    return f"{cleaned} {temporal_text}?"


def resolve_conversational_question(
    question: str,
    context: Optional[ConversationContextInput],
    repo: BaseGraphRepository,
) -> ConversationResolutionResult:
    """Resolves contextual follow-ups and preserves explicit active constraints without silent guessing."""
    raw_q = question.strip()
    ctx = context or ConversationContextInput()

    base_source_ids = list(dict.fromkeys([d for d in ctx.source_document_ids if d]))
    base_excluded_ids = list(dict.fromkeys([d for d in ctx.excluded_document_ids if d]))
    applied_temporal = ctx.temporal_constraint.strip() if ctx.temporal_constraint and ctx.temporal_constraint.strip() else None

    if context is None:
        return ConversationResolutionResult(
            original_question=raw_q,
            resolved_question=raw_q,
            applied_source_document_ids=base_source_ids,
            applied_excluded_document_ids=base_excluded_ids,
            applied_temporal_constraint=applied_temporal,
        )

    anchor_resolver = EntityAnchorResolver(repo)
    explicit_anchors = anchor_resolver.resolve_all(raw_q)
    explicit_entity_ids = {c.entity.id for c in explicit_anchors.all_matched_entities}

    # Build ordered candidate pools: focused entity > answer entities > prior mentioned entities
    ordered_ids: List[str] = []
    if ctx.focused_entity_id:
        ordered_ids.append(ctx.focused_entity_id)
    ordered_ids.extend(ctx.previous_answer_entity_ids)
    ordered_ids.extend(ctx.previous_entity_ids)
    candidates = _lookup_entities_in_order(ordered_ids, repo)

    # Also allow fallback resolution by focused_entity_name if ID omitted
    if not candidates and ctx.focused_entity_name:
        focus_anchor = anchor_resolver.resolve_all(ctx.focused_entity_name)
        if focus_anchor.matched_entity is not None:
            candidates.append(focus_anchor.matched_entity)

    # Shorthand temporal follow-up ("What about 2023?", "And before 2021?")
    shift_m = _TEMPORAL_SHIFT_RE.match(raw_q)
    if shift_m and ctx.previous_question:
        new_temporal = shift_m.group(1).strip()
        lower_q = raw_q.lower()
        if "before " in lower_q:
            applied_temporal = f"before {new_temporal}"
            phrase = f"before {new_temporal}"
        elif "since " in lower_q or "from " in lower_q:
            applied_temporal = f"since {new_temporal}"
            phrase = f"since {new_temporal}"
        else:
            applied_temporal = new_temporal
            phrase = f"in {new_temporal}"
        rewritten = _substitute_temporal_phrase(ctx.previous_question, phrase)
        return ConversationResolutionResult(
            original_question=raw_q,
            resolved_question=rewritten,
            used_context=True,
            resolved_references=[{"phrase": raw_q, "entity_id": candidates[0].id if candidates else "", "entity_name": candidates[0].canonical_name if candidates else "previous question"}],
            applied_source_document_ids=base_source_ids,
            applied_excluded_document_ids=base_excluded_ids,
            applied_temporal_constraint=applied_temporal,
        )

    resolved_q = raw_q
    refs: List[Dict[str, str]] = []
    used_context = False

    # Case 1: Organization / lab demonstrative ("that company", "her company")
    if _ORG_DEMONSTRATIVE_RE.search(resolved_q):
        chosen, pool = _pick_candidate(candidates, (EntityType.ORGANIZATION,), ctx.focused_entity_id)
        if chosen is not None:
            m = _ORG_DEMONSTRATIVE_RE.search(resolved_q)
            phrase = m.group(0) if m else "that organization"
            resolved_q = _ORG_DEMONSTRATIVE_RE.sub(chosen.canonical_name, resolved_q, count=1)
            refs.append({"phrase": phrase, "entity_id": chosen.id, "entity_name": chosen.canonical_name})
            used_context = True
        elif len(pool) > 1:
            return ConversationResolutionResult(
                original_question=raw_q,
                resolved_question=raw_q,
                applied_source_document_ids=base_source_ids,
                applied_excluded_document_ids=base_excluded_ids,
                applied_temporal_constraint=applied_temporal,
                needs_clarification=True,
                clarification_candidates=[e.canonical_name for e in pool],
                clarification_reason="Multiple organizations from recent turns could match this reference.",
            )

    # Case 2: Project / technology demonstrative ("that project", "that technology")
    if _PROJECT_DEMONSTRATIVE_RE.search(resolved_q):
        chosen, pool = _pick_candidate(
            candidates,
            (EntityType.PROJECT, EntityType.TECHNOLOGY, EntityType.PUBLICATION),
            ctx.focused_entity_id,
        )
        if chosen is not None:
            m = _PROJECT_DEMONSTRATIVE_RE.search(resolved_q)
            phrase = m.group(0) if m else "that entity"
            resolved_q = _PROJECT_DEMONSTRATIVE_RE.sub(chosen.canonical_name, resolved_q, count=1)
            refs.append({"phrase": phrase, "entity_id": chosen.id, "entity_name": chosen.canonical_name})
            used_context = True
        elif len(pool) > 1:
            return ConversationResolutionResult(
                original_question=raw_q,
                resolved_question=raw_q,
                applied_source_document_ids=base_source_ids,
                applied_excluded_document_ids=base_excluded_ids,
                applied_temporal_constraint=applied_temporal,
                needs_clarification=True,
                clarification_candidates=[e.canonical_name for e in pool],
                clarification_reason="Multiple projects or technologies from recent turns could match this reference.",
            )

    # Case 3: Person pronouns ("she", "her", "he", "him", "who else")
    if _PERSON_PRONOUN_RE.search(resolved_q):
        chosen, pool = _pick_candidate(candidates, (EntityType.PERSON,), ctx.focused_entity_id)
        if chosen is not None and chosen.id not in explicit_entity_ids:
            m = _PERSON_PRONOUN_RE.search(resolved_q)
            phrase = m.group(0) if m else "person"
            if phrase.lower() == "who else":
                # Keep "Who else" semantics while anchoring person/target
                resolved_q = _PERSON_PRONOUN_RE.sub(f"Who other than {chosen.canonical_name}", resolved_q, count=1)
            else:
                resolved_q = _PERSON_PRONOUN_RE.sub(chosen.canonical_name, resolved_q, count=1)
            refs.append({"phrase": phrase, "entity_id": chosen.id, "entity_name": chosen.canonical_name})
            used_context = True
        elif len(pool) > 1:
            return ConversationResolutionResult(
                original_question=raw_q,
                resolved_question=raw_q,
                applied_source_document_ids=base_source_ids,
                applied_excluded_document_ids=base_excluded_ids,
                applied_temporal_constraint=applied_temporal,
                needs_clarification=True,
                clarification_candidates=[e.canonical_name for e in pool],
                clarification_reason="Multiple people from recent turns match this pronoun reference.",
            )

    # Case 4: Evidence/source verification follow-up or generic demonstrative ("which sources support that?", "it")
    if _SUPPORT_FOLLOWUP_RE.search(resolved_q) and ctx.previous_question:
        return ConversationResolutionResult(
            original_question=raw_q,
            resolved_question=ctx.previous_question,
            used_context=True,
            resolved_references=[
                {
                    "phrase": raw_q,
                    "entity_id": ctx.focused_entity_id or (ctx.previous_answer_entity_ids[0] if ctx.previous_answer_entity_ids else ""),
                    "entity_name": ctx.focused_entity_name or "previous conclusion",
                }
            ],
            applied_source_document_ids=base_source_ids,
            applied_excluded_document_ids=base_excluded_ids,
            applied_temporal_constraint=applied_temporal,
            is_source_verification_followup=True,
        )

    if not explicit_entity_ids and not used_context and (_SUPPORT_FOLLOWUP_RE.search(resolved_q) or _GENERIC_REF_RE.search(resolved_q)):
        # Do not guess blindly if several distinct candidates exist without a focus entity
        answer_pool = _lookup_entities_in_order(
            [ctx.focused_entity_id] if ctx.focused_entity_id else ctx.previous_answer_entity_ids or ctx.previous_entity_ids,
            repo,
        )
        if ctx.focused_entity_id and answer_pool:
            chosen = answer_pool[0]
            resolved_q = _GENERIC_REF_RE.sub(chosen.canonical_name, resolved_q, count=1)
            refs.append({"phrase": "focus reference", "entity_id": chosen.id, "entity_name": chosen.canonical_name})
            used_context = True
        elif len(answer_pool) == 1:
            chosen = answer_pool[0]
            resolved_q = _GENERIC_REF_RE.sub(chosen.canonical_name, resolved_q, count=1)
            refs.append({"phrase": "prior reference", "entity_id": chosen.id, "entity_name": chosen.canonical_name})
            used_context = True
        elif len(answer_pool) > 1:
            return ConversationResolutionResult(
                original_question=raw_q,
                resolved_question=raw_q,
                applied_source_document_ids=base_source_ids,
                applied_excluded_document_ids=base_excluded_ids,
                applied_temporal_constraint=applied_temporal,
                needs_clarification=True,
                clarification_candidates=[e.canonical_name for e in answer_pool],
                clarification_reason="Multiple entities appeared in the previous answer; select which one you mean.",
            )

    return ConversationResolutionResult(
        original_question=raw_q,
        resolved_question=resolved_q,
        used_context=used_context or bool(base_source_ids or base_excluded_ids or applied_temporal),
        resolved_references=refs,
        applied_source_document_ids=base_source_ids,
        applied_excluded_document_ids=base_excluded_ids,
        applied_temporal_constraint=applied_temporal,
    )


def apply_conversation_constraints_to_plan(
    plan: StructuredQueryPlan,
    resolution: ConversationResolutionResult,
) -> StructuredQueryPlan:
    """Applies active conversation constraints while preserving any stricter query-level exclusions."""
    merged_excluded = list(
        dict.fromkeys([*plan.excluded_document_ids, *resolution.applied_excluded_document_ids])
    )

    if plan.source_document_ids and resolution.applied_source_document_ids:
        allowed_set = set(resolution.applied_source_document_ids)
        merged_sources = [doc for doc in plan.source_document_ids if doc in allowed_set]
    elif resolution.applied_source_document_ids:
        merged_sources = list(resolution.applied_source_document_ids)
    else:
        merged_sources = list(plan.source_document_ids)

    # Never silently re-enable an explicitly excluded document
    if merged_sources and merged_excluded:
        excluded_set = set(merged_excluded)
        merged_sources = [doc for doc in merged_sources if doc not in excluded_set]

    merged_temporal = plan.temporal_constraint or resolution.applied_temporal_constraint

    return plan.model_copy(
        deep=True,
        update={
            "excluded_document_ids": merged_excluded,
            "source_document_ids": merged_sources,
            "temporal_constraint": merged_temporal,
        },
    )


def serialize_reasoning_details(
    result: ReasoningResult,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Serializes exact multi-hop paths and evidence payloads for interactive UI highlighting."""
    paths_detail: List[Dict[str, Any]] = []
    for idx, path in enumerate(result.paths):
        seg_items: List[Dict[str, Any]] = []
        for seg in path.segments:
            seg_items.append(
                {
                    "from_entity_id": seg.from_entity.id,
                    "from_entity_name": seg.from_entity.canonical_name,
                    "from_entity_type": seg.from_entity.type.value,
                    "claim_id": seg.claim.id,
                    "predicate": seg.claim.predicate,
                    "polarity": seg.claim.polarity.value,
                    "temporal_scope": seg.claim.temporal_scope,
                    "to_entity_id": seg.to_entity.id,
                    "to_entity_name": seg.to_entity.canonical_name,
                    "to_entity_type": seg.to_entity.type.value,
                    "direction": seg.direction,
                    "segment_confidence": round(seg.segment_confidence, 4),
                    "is_disputed": bool(seg.is_disputed),
                    "evidence_ids": [ev.id for ev in seg.evidence],
                    "evidence_quotes": [ev.quote for ev in seg.evidence],
                    "document_ids": list(dict.fromkeys(ev.document_id for ev in seg.evidence)),
                }
            )
        paths_detail.append(
            {
                "path_index": idx,
                "terminal_entity_id": path.terminal_entity.id,
                "terminal_entity_name": path.terminal_entity.canonical_name,
                "hop_count": path.hop_count,
                "path_confidence": round(path.path_confidence, 4),
                "supporting_document_ids": list(path.supporting_document_ids),
                "segments": seg_items,
            }
        )

    evidence_records = [ev.model_dump() for ev in result.evidence_records]
    opposing_evidence_records = [ev.model_dump() for ev in result.opposing_evidence_records]
    return paths_detail, evidence_records, opposing_evidence_records
