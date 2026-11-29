"""Evidence Quotation, Semantic Grounding, Modality, and Offset Validation Gate."""

import re
from typing import List, Optional, Tuple

from pydantic import BaseModel

from backend.app.extraction.resolution import normalize_entity_name, normalize_variant_key
from backend.app.extraction.schema import ClaimValidationOutcome, FactualModality
from backend.app.ontology.models import EntityType, Polarity
from backend.app.ontology.predicates import PREDICATE_REGISTRY, get_predicate_semantics, validate_domain_range
from backend.app.ontology.temporal import normalize_temporal_expression

_UNCERTAINTY_CUE_RE = re.compile(
    r"\b(?:may have|might have|could have|possibly|perhaps|reportedly|alleged(?:ly)?|alleges?|"
    r"rumou?r(?:s|ed)?|unverified|speculat(?:e[sd]?|ing|ion)|hypothe(?:sis|tical)|"
    r"plans? to|planned to|proposed to|expected to|supposedly|unconfirmed)\b",
    re.IGNORECASE,
)
_ATTRIBUTION_CUE_RE = re.compile(
    r"\b(?:according to|claimed by|stated by|reported by|cited by|alleged by)\b",
    re.IGNORECASE,
)
_NEGATION_CUE_RE = re.compile(
    r"\b(?:did not|was not|were not|never|not\s+(?:founded|employed|developed|funded|located|worked)|"
    r"no longer|refuted|denied|false that|failed to establish)\b",
    re.IGNORECASE,
)
_ANY_NEGATION_MARKER_RE = re.compile(
    r"\b(?:not|never|no|none|nor|neither|cannot|can't|didn't|wasn't|weren't|refuted|denied|disputed|without|untrue|false)\b",
    re.IGNORECASE,
)
_PRONOUN_REF_RE = re.compile(
    r"\b(?:he|she|they|her|his|their|it|its|this company|this lab|this institute|this organization)\b",
    re.IGNORECASE,
)
_YEAR_IN_TEXT_RE = re.compile(r"\b(\d{4})\b")


class QuotationValidationResult:
    """Outcome of quotation span verification."""

    def __init__(self, is_valid: bool, reason: str, matched_text: str = ""):
        self.is_valid = is_valid
        self.reason = reason
        self.matched_text = matched_text

    def to_dict(self):
        return {
            "is_valid": self.is_valid,
            "reason": self.reason,
            "matched_text": self.matched_text,
            "disclaimer": "Quotation matching verifies text existence, not semantic claim correctness.",
        }


class ClaimGateDecision(BaseModel):
    """Structured result emitted by the Evidence Integrity Gate."""

    outcome: ClaimValidationOutcome
    effective_polarity: Polarity
    effective_modality: FactualModality
    reason: str
    is_lexically_verified: bool = True
    normalized_temporal: Optional[str] = None
    repaired_predicate: Optional[str] = None


_PREDICATE_SURFACE_CUES: dict[str, re.Pattern[str]] = {
    "FOUNDED": re.compile(r"\b(?:found(?:ed|ing|er)?|establish(?:ed|ing)?|incorporated)\b", re.IGNORECASE),
    "WORKED_ON": re.compile(r"\b(?:worked\s+on|researched|contributed\s+to|participated\s+in)\b", re.IGNORECASE),
    "DEVELOPED": re.compile(r"\b(?:develop(?:ed|s|ing|ment)?|engineered|built|created)\b", re.IGNORECASE),
    "EMPLOYED_BY": re.compile(r"\b(?:employed\s+by|worked\s+(?:for|at)|staff\s+member|director\s+at)\b", re.IGNORECASE),
    "COLLABORATED_WITH": re.compile(r"\b(?:collaborat(?:ed|es|ing|ion)?\s+with|partner(?:ed)?\s+with|co-authored)\b", re.IGNORECASE),
    "AUTHORED": re.compile(r"\b(?:authored|wrote|written\s+by)\b", re.IGNORECASE),
    "PUBLISHED": re.compile(r"\b(?:published|released\s+paper|issued\s+report)\b", re.IGNORECASE),
    "ACQUIRED": re.compile(r"\b(?:acquired|acquisition\s+of|bought|purchased)\b", re.IGNORECASE),
    "FUNDED": re.compile(r"\b(?:funded|financed|sponsored|backed)\b", re.IGNORECASE),
    "LOCATED_IN": re.compile(r"\b(?:located\s+in|headquartered\s+in|based\s+in|situated\s+in)\b", re.IGNORECASE),
    "USES": re.compile(r"\b(?:uses|used|utilized|adopts?|relies\s+on)\b", re.IGNORECASE),
    "DISPUTES": re.compile(r"\b(?:disputes?|challenges?|refutes?|contradicts?)\b", re.IGNORECASE),
}


def attempt_unique_predicate_repair(
    quote: str,
    extracted_predicate: str,
    subject_type: EntityType,
    object_type: EntityType,
) -> Optional[str]:
    """Deterministically repairs a domain/range-invalid predicate ONLY when a single ontology predicate
    is both compatible with (subject_type, object_type) and uniquely evidenced by surface cues in quote.
    Never coerces unsupported out-of-ontology relationships.
    """
    if not quote or validate_domain_range(extracted_predicate, subject_type, object_type):
        return None
    # Do not coerce verbs explicitly outside ontology (e.g., mentored, rivaled)
    if re.search(r"\b(?:mentored|advised|taught|supervised|competed|sued)\b", quote, re.IGNORECASE):
        return None

    compatible_cued: List[str] = []
    for pred_enum, sem in PREDICATE_REGISTRY.items():
        if subject_type in sem.domain_types and object_type in sem.range_types:
            pat = _PREDICATE_SURFACE_CUES.get(pred_enum.value)
            if pat and pat.search(quote):
                compatible_cued.append(pred_enum.value)

    if len(compatible_cued) == 1:
        return compatible_cued[0]
    return None


def validate_evidence_quotation(
    raw_text: str,
    quote: str,
    start_offset: int,
    end_offset: int,
) -> QuotationValidationResult:
    """Verifies that an evidence record's quotation exactly matches the source document text

    at the specified character offsets.

    IMPORTANT NOTE:
    Quotation matching proves that the exact words exist in the document at that position,
    but does not in itself guarantee that the semantic claim extracted from it is true or valid.
    """
    if not raw_text:
        return QuotationValidationResult(False, "Document text is empty")

    if start_offset < 0 or end_offset > len(raw_text) or start_offset >= end_offset:
        return QuotationValidationResult(
            False,
            f"Offsets [{start_offset}:{end_offset}] out of bounds for text length {len(raw_text)}",
        )

    extracted_slice = raw_text[start_offset:end_offset]

    if extracted_slice == quote:
        return QuotationValidationResult(True, "Exact character match confirmed", extracted_slice)

    # Normalize whitespace check as fallback for minor carriage return differences
    norm_slice = " ".join(extracted_slice.split())
    norm_quote = " ".join(quote.split())
    if norm_slice == norm_quote:
        return QuotationValidationResult(
            True,
            "Normalized whitespace match confirmed",
            extracted_slice,
        )

    # Substring search check
    pos = raw_text.find(quote)
    if pos != -1:
        return QuotationValidationResult(
            False,
            f"Offset mismatch: expected [{start_offset}:{end_offset}], found at [{pos}:{pos + len(quote)}]",
            extracted_slice,
        )

    return QuotationValidationResult(
        False,
        "Quotation not found in source text",
        extracted_slice,
    )


def _entity_mentioned_in_text(
    text: str,
    names: List[str],
    allow_pronoun_if_context: Optional[str] = None,
) -> bool:
    """Checks whether an entity (via any name/variant) is supported by text or pronoun+antecedent context."""
    text_lower = text.lower()
    for n in names:
        if not n or not n.strip():
            continue
        raw_n = n.strip().lower()
        stripped_n = normalize_entity_name(n, strip_honorifics=True)
        var_n = normalize_variant_key(n)
        for cand in {raw_n, stripped_n, var_n}:
            if cand and cand in text_lower:
                return True
        # Also allow last token for multi-word person/org names within exact quote (e.g. "Mercer" -> "Dr. Elena Mercer")
        parts = [p for p in stripped_n.split() if len(p) >= 3]
        if parts and re.search(r"\b" + re.escape(parts[-1]) + r"\b", text_lower):
            return True

    if allow_pronoun_if_context and _PRONOUN_REF_RE.search(text):
        ctx_lower = allow_pronoun_if_context.lower()
        for n in names:
            stripped_n = normalize_entity_name(n, strip_honorifics=True)
            if stripped_n and stripped_n in ctx_lower:
                return True
    return False


def locate_best_quote_span(chunk_text: str, quote: str, hints: List[str]) -> Tuple[int, int]:
    """Finds the best-matching span for quote in chunk_text, disambiguating repeated substrings."""
    positions: List[int] = []
    start = 0
    while True:
        pos = chunk_text.find(quote, start)
        if pos == -1:
            break
        positions.append(pos)
        start = pos + 1

    if not positions:
        return -1, -1
    if len(positions) == 1:
        return positions[0], positions[0] + len(quote)

    # Prefer occurrence whose surrounding +-120 chars mentions more entity hints
    best_pos = positions[0]
    best_score = -1
    for p in positions:
        win = chunk_text[max(0, p - 120) : min(len(chunk_text), p + len(quote) + 120)].lower()
        score = sum(1 for h in hints if h and h.lower() in win)
        if score > best_score:
            best_score = score
            best_pos = p
    return best_pos, best_pos + len(quote)


def validate_claim_integrity(
    raw_text: str,
    chunk_text: str,
    quote: str,
    doc_offset_start: int,
    doc_offset_end: int,
    subject_names: List[str],
    object_names: List[str],
    subject_type: EntityType,
    object_type: EntityType,
    predicate: str,
    polarity: Polarity,
    modality: FactualModality,
    temporal_scope: Optional[str],
    context_text: str = "",
) -> ClaimGateDecision:
    """Deterministic Evidence Integrity Gate checking quotation, entities, predicate, polarity, modality, and dates."""
    # 1. Lexical quotation and offset verification
    q_res = validate_evidence_quotation(raw_text, quote, doc_offset_start, doc_offset_end)
    if not q_res.is_valid:
        return ClaimGateDecision(
            outcome=ClaimValidationOutcome.INVALID_EVIDENCE,
            effective_polarity=polarity,
            effective_modality=modality,
            reason=f"Source document offset/quotation validation failed: {q_res.reason}",
            is_lexically_verified=False,
        )

    # 2. Ontology predicate & domain/range check
    sem = get_predicate_semantics(predicate)
    if sem is None:
        return ClaimGateDecision(
            outcome=ClaimValidationOutcome.UNSUPPORTED_PREDICATE,
            effective_polarity=polarity,
            effective_modality=modality,
            reason=f"Predicate '{predicate}' is not part of the canonical ontology",
        )

    repaired_pred: Optional[str] = None
    if not validate_domain_range(sem.predicate.value, subject_type, object_type):
        repaired_pred = attempt_unique_predicate_repair(
            quote=quote,
            extracted_predicate=sem.predicate.value,
            subject_type=subject_type,
            object_type=object_type,
        )
        if not repaired_pred:
            return ClaimGateDecision(
                outcome=ClaimValidationOutcome.UNSUPPORTED_PREDICATE,
                effective_polarity=polarity,
                effective_modality=modality,
                reason=(
                    f"Entity type pair ({subject_type.value}, {object_type.value}) violates "
                    f"domain/range constraints for predicate '{sem.predicate.value}'"
                ),
            )

    # 3. Entity mention grounding inside quotation (+ coreference context window)
    combined_ctx = f"{context_text}\n{chunk_text}".strip()
    subj_ok = _entity_mentioned_in_text(quote, subject_names, allow_pronoun_if_context=combined_ctx)
    obj_ok = _entity_mentioned_in_text(quote, object_names, allow_pronoun_if_context=combined_ctx)
    if not subj_ok or not obj_ok:
        missing = []
        if not subj_ok:
            missing.append(f"subject '{subject_names[0] if subject_names else ''}'")
        if not obj_ok:
            missing.append(f"object '{object_names[0] if object_names else ''}'")
        return ClaimGateDecision(
            outcome=ClaimValidationOutcome.INVALID_EVIDENCE,
            effective_polarity=polarity,
            effective_modality=modality,
            reason=f"Quotation does not semantically ground {' and '.join(missing)}: '{quote[:70]}'",
        )

    # 4. Polarity vs. surface negation consistency
    if polarity == Polarity.AFFIRMED and _NEGATION_CUE_RE.search(quote):
        return ClaimGateDecision(
            outcome=ClaimValidationOutcome.INVALID_EVIDENCE,
            effective_polarity=polarity,
            effective_modality=modality,
            reason="Quotation contains explicit negation cue conflicting with affirmed polarity extraction",
        )
    if (polarity == Polarity.NEGATED or modality == FactualModality.NEGATED) and not _ANY_NEGATION_MARKER_RE.search(quote):
        return ClaimGateDecision(
            outcome=ClaimValidationOutcome.INVALID_EVIDENCE,
            effective_polarity=polarity,
            effective_modality=modality,
            reason="Extracted negated polarity without any negation marker in supporting quotation",
        )

    # 5. Factual modality & hedging gating
    eff_modality = modality
    if _UNCERTAINTY_CUE_RE.search(quote) or (
        _ATTRIBUTION_CUE_RE.search(quote) and eff_modality == FactualModality.CERTAIN
    ):
        if "allege" in quote.lower():
            eff_modality = FactualModality.ALLEGED
        elif "rumor" in quote.lower() or "rumour" in quote.lower():
            eff_modality = FactualModality.RUMOR
        elif _ATTRIBUTION_CUE_RE.search(quote):
            eff_modality = FactualModality.QUOTED_THIRD_PARTY
        else:
            eff_modality = FactualModality.UNCERTAIN

    if eff_modality in (
        FactualModality.UNCERTAIN,
        FactualModality.HYPOTHETICAL,
        FactualModality.ALLEGED,
        FactualModality.RUMOR,
        FactualModality.PLANNED,
        FactualModality.QUOTED_THIRD_PARTY,
    ):
        return ClaimGateDecision(
            outcome=ClaimValidationOutcome.UNCERTAIN,
            effective_polarity=polarity,
            effective_modality=eff_modality,
            reason=f"Non-certain modality '{eff_modality.value}' isolated from established factual graph",
        )

    # 6. Temporal grounding (prevent hallucinated/publication-date substitution)
    norm_t_str: Optional[str] = None
    if temporal_scope and temporal_scope.strip():
        norm_t = normalize_temporal_expression(temporal_scope)
        years_in_scope = _YEAR_IN_TEXT_RE.findall(temporal_scope)
        years_in_quote = set(_YEAR_IN_TEXT_RE.findall(quote))
        years_in_chunk = set(_YEAR_IN_TEXT_RE.findall(chunk_text))
        if years_in_scope and not any(y in years_in_quote or y in years_in_chunk for y in years_in_scope):
            return ClaimGateDecision(
                outcome=ClaimValidationOutcome.INVALID_EVIDENCE,
                effective_polarity=polarity,
                effective_modality=eff_modality,
                reason=f"Temporal scope '{temporal_scope}' is unsupported by source passage text",
            )
        norm_t_str = norm_t.normalized if norm_t else temporal_scope.strip()

    return ClaimGateDecision(
        outcome=ClaimValidationOutcome.ACCEPTED,
        effective_polarity=Polarity.NEGATED if eff_modality == FactualModality.NEGATED else polarity,
        effective_modality=eff_modality,
        reason=(
            f"Verified by Evidence Integrity Gate (predicate deterministically repaired to '{repaired_pred}')"
            if repaired_pred
            else "Verified by Evidence Integrity Gate"
        ),
        is_lexically_verified=True,
        normalized_temporal=norm_t_str,
        repaired_predicate=repaired_pred,
    )
