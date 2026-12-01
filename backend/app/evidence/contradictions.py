"""Predicate-Aware Contradiction Semantics and Temporal Conflict Classification."""

from __future__ import annotations

import re
from enum import Enum
from typing import Dict, List, Optional

from pydantic import BaseModel

from backend.app.evidence.classification import classify_claim_evidence
from backend.app.ontology.models import Claim, Document, Evidence, EvidenceClassification, Polarity
from backend.app.ontology.predicates import get_predicate_semantics, is_functional_predicate, is_symmetric_predicate
from backend.app.ontology.temporal import (
    TemporalCompatibilityVerdict,
    evaluate_temporal_compatibility,
)

_EXCLUSIVITY_CUE_RE = re.compile(
    r"\b(?:exclusively|solely|only\s+employed|sole\s+(?:location|headquarters|employer|residence))\b",
    re.IGNORECASE,
)


class ConflictClassification(str, Enum):
    """Fine-grained semantic classification of claim-pair relationships."""

    EXPLICIT_NEGATION = "EXPLICIT_NEGATION"
    FUNCTIONAL_VALUE_CONFLICT = "FUNCTIONAL_VALUE_CONFLICT"
    TEMPORAL_CONFLICT = "TEMPORAL_CONFLICT"
    ATTRIBUTION_CONFLICT = "ATTRIBUTION_CONFLICT"
    POTENTIAL_CONFLICT = "POTENTIAL_CONFLICT"
    COMPATIBLE_CLAIMS = "COMPATIBLE_CLAIMS"


class ConflictAssessment(BaseModel):
    """Interpretable verdict explaining whether and why two claims conflict."""

    claim_1_id: str
    claim_2_id: str
    predicate: str
    classification: ConflictClassification
    is_active_conflict: bool
    temporal_verdict: TemporalCompatibilityVerdict
    claim_1_modality: str = "certain"
    claim_2_modality: str = "certain"
    reason: str


def _claim_has_exclusivity(claim: Claim, ev_list: List[Evidence]) -> bool:
    if claim.qualifiers.get("exclusive") or claim.qualifiers.get("exclusivity") == "exclusive":
        return True
    return any(_EXCLUSIVITY_CUE_RE.search(ev.quote or "") for ev in ev_list)


def _claim_allows_multi_value(claim: Claim, ev_list: List[Evidence]) -> bool:
    if claim.qualifiers.get("multi_site") or claim.qualifiers.get("branch_office") or claim.qualifiers.get("non_exclusive"):
        return True
    return any(re.search(r"\b(?:branch|satellite|additional\s+campus|secondary\s+office)\b", ev.quote or "", re.I) for ev in ev_list)


def _dominant_modality(claim: Claim, assessments: list) -> str:
    if claim.modality:
        return claim.modality.strip().lower()
    if any(a.classification == EvidenceClassification.ATTRIBUTED for a in assessments) and not any(
        a.classification == EvidenceClassification.SUPPORTING for a in assessments
    ):
        return "attributed"
    if any(a.classification == EvidenceClassification.UNCERTAIN for a in assessments) and not any(
        a.classification == EvidenceClassification.SUPPORTING for a in assessments
    ):
        return "uncertain"
    return "negated" if claim.polarity == Polarity.NEGATED else "certain"


def evaluate_claim_pair_conflict(
    c1: Claim,
    c2: Claim,
    ev1_list: List[Evidence],
    ev2_list: List[Evidence],
    docs_by_id: Dict[str, Document],
    entity_names_map: Optional[Dict[str, List[str]]] = None,
) -> ConflictAssessment:
    """Evaluates conflict semantics using predicate semantics, qualifiers, attribution/modality, and temporal bounds."""
    pred = c1.predicate.strip().upper()
    sem = get_predicate_semantics(pred)
    behavior = sem.temporal_behavior if sem else "state"
    t_verdict = evaluate_temporal_compatibility(c1.temporal_scope, c2.temporal_scope, predicate_behavior=behavior)

    if pred != c2.predicate.strip().upper():
        return ConflictAssessment(
            claim_1_id=c1.id,
            claim_2_id=c2.id,
            predicate=pred,
            classification=ConflictClassification.COMPATIBLE_CLAIMS,
            is_active_conflict=False,
            temporal_verdict=t_verdict,
            reason="Distinct predicates do not contradict under schema semantics.",
        )

    a1 = classify_claim_evidence(c1, ev1_list, docs_by_id, entity_names_map)
    a2 = classify_claim_evidence(c2, ev2_list, docs_by_id, entity_names_map)
    mod1 = _dominant_modality(c1, a1)
    mod2 = _dominant_modality(c2, a2)

    # Check whether either claim has zero valid non-insufficient/non-invalid evidence
    has_grounding_1 = any(
        x.classification
        not in (EvidenceClassification.INVALID, EvidenceClassification.INSUFFICIENT)
        for x in a1
    ) if a1 else bool(ev1_list)
    has_grounding_2 = any(
        x.classification
        not in (EvidenceClassification.INVALID, EvidenceClassification.INSUFFICIENT)
        for x in a2
    ) if a2 else bool(ev2_list)

    if not has_grounding_1 or not has_grounding_2:
        return ConflictAssessment(
            claim_1_id=c1.id,
            claim_2_id=c2.id,
            predicate=pred,
            classification=ConflictClassification.COMPATIBLE_CLAIMS,
            is_active_conflict=False,
            temporal_verdict=t_verdict,
            claim_1_modality=mod1,
            claim_2_modality=mod2,
            reason="At least one claim lacks valid grounded evidence after filtering invalid/insufficient quotations.",
        )

    same_endpoints = (
        (c1.subject_id == c2.subject_id and c1.object_id == c2.object_id)
        or (is_symmetric_predicate(pred) and {c1.subject_id, c1.object_id} == {c2.subject_id, c2.object_id})
    )
    same_subject_diff_obj = (c1.subject_id == c2.subject_id and c1.object_id != c2.object_id)

    # 1. Opposite polarity on identical (or symmetric) endpoints
    if same_endpoints and c1.polarity != c2.polarity:
        if t_verdict.compatible is False:
            return ConflictAssessment(
                claim_1_id=c1.id,
                claim_2_id=c2.id,
                predicate=pred,
                classification=ConflictClassification.COMPATIBLE_CLAIMS,
                is_active_conflict=False,
                temporal_verdict=t_verdict,
                claim_1_modality=mod1,
                claim_2_modality=mod2,
                reason=f"Affirmed vs negated assertions cover disjoint periods ({c1.temporal_scope} vs {c2.temporal_scope}).",
            )
        if mod1 in ("attributed", "uncertain") or mod2 in ("attributed", "uncertain"):
            return ConflictAssessment(
                claim_1_id=c1.id,
                claim_2_id=c2.id,
                predicate=pred,
                classification=ConflictClassification.ATTRIBUTION_CONFLICT,
                is_active_conflict=True,
                temporal_verdict=t_verdict,
                claim_1_modality=mod1,
                claim_2_modality=mod2,
                reason="Opposing assertion originates from attributed/uncertain reporting rather than settled primary observation.",
            )
        # Disputed explicit negation (when overlapping OR global unscoped negation)
        neg_claim_unscoped = (
            (c1.polarity == Polarity.NEGATED and not (c1.temporal_scope or "").strip())
            or (c2.polarity == Polarity.NEGATED and not (c2.temporal_scope or "").strip())
        )
        if t_verdict.status == "unknown" and not neg_claim_unscoped:
            return ConflictAssessment(
                claim_1_id=c1.id,
                claim_2_id=c2.id,
                predicate=pred,
                classification=ConflictClassification.POTENTIAL_CONFLICT,
                is_active_conflict=True,
                temporal_verdict=t_verdict,
                claim_1_modality=mod1,
                claim_2_modality=mod2,
                reason="Opposite polarity claims have missing/unknown temporal scopes; conflict is potential until dates align.",
            )
        return ConflictAssessment(
            claim_1_id=c1.id,
            claim_2_id=c2.id,
            predicate=pred,
            classification=ConflictClassification.EXPLICIT_NEGATION,
            is_active_conflict=True,
            temporal_verdict=t_verdict,
            claim_1_modality=mod1,
            claim_2_modality=mod2,
            reason=f"Explicit polarity negation conflict on {pred} between affirmed and negated claims.",
        )

    # 2. Same affirmed event assertion with conflicting explicit dates (e.g., founded in 2018 vs 2022)
    if (
        same_endpoints
        and c1.polarity == Polarity.AFFIRMED
        and c2.polarity == Polarity.AFFIRMED
        and behavior == "event"
        and t_verdict.compatible is False
    ):
        return ConflictAssessment(
            claim_1_id=c1.id,
            claim_2_id=c2.id,
            predicate=pred,
            classification=ConflictClassification.TEMPORAL_CONFLICT,
            is_active_conflict=True,
            temporal_verdict=t_verdict,
            claim_1_modality=mod1,
            claim_2_modality=mod2,
            reason=f"Point event predicate '{pred}' has mutually inconsistent non-overlapping timestamps ({c1.temporal_scope} vs {c2.temporal_scope}).",
        )

    # 3. Multi-object differing assertions for the same subject + predicate
    if same_subject_diff_obj and c1.polarity == Polarity.AFFIRMED and c2.polarity == Polarity.AFFIRMED:
        is_func = is_functional_predicate(pred)
        has_excl = bool(
            (sem and sem.exclusive_when_qualified) and (_claim_has_exclusivity(c1, ev1_list) or _claim_has_exclusivity(c2, ev2_list))
        )
        multi_ok = _claim_allows_multi_value(c1, ev1_list) or _claim_allows_multi_value(c2, ev2_list)

        if (is_func and not multi_ok) or has_excl:
            if t_verdict.compatible is False:
                return ConflictAssessment(
                    claim_1_id=c1.id,
                    claim_2_id=c2.id,
                    predicate=pred,
                    classification=ConflictClassification.COMPATIBLE_CLAIMS,
                    is_active_conflict=False,
                    temporal_verdict=t_verdict,
                    claim_1_modality=mod1,
                    claim_2_modality=mod2,
                    reason=f"Sequential non-overlapping periods ({c1.temporal_scope} vs {c2.temporal_scope}) permit different values on '{pred}'.",
                )
            if mod1 in ("attributed", "uncertain") or mod2 in ("attributed", "uncertain"):
                return ConflictAssessment(
                    claim_1_id=c1.id,
                    claim_2_id=c2.id,
                    predicate=pred,
                    classification=ConflictClassification.ATTRIBUTION_CONFLICT,
                    is_active_conflict=True,
                    temporal_verdict=t_verdict,
                    claim_1_modality=mod1,
                    claim_2_modality=mod2,
                    reason=f"Incompatible value on '{pred}' stems from attributed or uncertain reporting.",
                )
            if t_verdict.status == "unknown" and ((c1.temporal_scope or "") != (c2.temporal_scope or "") or not has_excl and pred == "LOCATED_IN" and not c1.temporal_scope and not c2.temporal_scope):
                # When one/both lack explicit dates, flag POTENTIAL_CONFLICT rather than assuming concurrency unless identical unscoped primary claims
                return ConflictAssessment(
                    claim_1_id=c1.id,
                    claim_2_id=c2.id,
                    predicate=pred,
                    classification=ConflictClassification.POTENTIAL_CONFLICT,
                    is_active_conflict=True,
                    temporal_verdict=t_verdict,
                    claim_1_modality=mod1,
                    claim_2_modality=mod2,
                    reason=f"Distinct values on '{pred}' without complete overlapping temporal scopes; concurrent conflict is potential.",
                )
            return ConflictAssessment(
                claim_1_id=c1.id,
                claim_2_id=c2.id,
                predicate=pred,
                classification=ConflictClassification.FUNCTIONAL_VALUE_CONFLICT,
                is_active_conflict=True,
                temporal_verdict=t_verdict,
                claim_1_modality=mod1,
                claim_2_modality=mod2,
                reason=f"Exclusive/functional conflict on '{pred}' with overlapping temporal scopes ({c1.temporal_scope or 'unspecified'} vs {c2.temporal_scope or 'unspecified'}).",
            )

    return ConflictAssessment(
        claim_1_id=c1.id,
        claim_2_id=c2.id,
        predicate=pred,
        classification=ConflictClassification.COMPATIBLE_CLAIMS,
        is_active_conflict=False,
        temporal_verdict=t_verdict,
        claim_1_modality=mod1,
        claim_2_modality=mod2,
        reason=f"Non-exclusive multi-valued or compatible temporal assertions on '{pred}'.",
    )
