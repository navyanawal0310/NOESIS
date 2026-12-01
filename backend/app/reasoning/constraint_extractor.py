"""Deterministic Natural-Language Constraint Extractor for ASQC."""

import re
from typing import List, Optional

from pydantic import BaseModel, Field

from backend.app.ontology.models import EntityType, Polarity

_DOC_ID_RE = r"(?:CH_)?DOC_\d+"

_DOC_LIST_RE = rf"(?:sources?\s+|documents?\s+)?({_DOC_ID_RE}(?:\s*(?:,|and)\s*(?:sources?\s+|documents?\s+)?{_DOC_ID_RE})*)"

_EXCLUDED_DOC_RE = re.compile(
    rf"(?:without|excluding|exclude|ablat(?:e|ed|ing)|remov(?:e|ed|ing)|if\s+(?:the\s+)?|except)\s+{_DOC_LIST_RE}",
    re.IGNORECASE,
)
_EXCLUDED_PASSIVE_RE = re.compile(
    rf"\b({_DOC_ID_RE})\s+(?:is|are|were)\s+(?:excluded|ablated|removed|omitted)\b",
    re.IGNORECASE,
)
_SOURCE_ONLY_RE = re.compile(
    rf"(?:according\s+to|based\s+(?:only\s+)?on|using\s+(?:only\s+)?|from\s+(?:only\s+)?|restricted\s+to|within)\s+{_DOC_LIST_RE}",
    re.IGNORECASE,
)

_TEMPORAL_PATTERNS = [
    re.compile(r"\b(?:between|from)\s+(\d{4})\s+(?:and|to|-|–)\s+(\d{4})\b", re.IGNORECASE),
    re.compile(r"\b(?:in|during|since|before|after)\s+(?:the\s+year\s+)?(\d{4}(?:\s*-\s*\d{4})?)\b", re.IGNORECASE),
    re.compile(r"\bnineteenth\s+century\b", re.IGNORECASE),
]

_NEGATION_RE = re.compile(
    r"\b(?:did not|didn't|does not|doesn't|was not|wasn't|were not|never|not\s+(?:found|founded|develop|developed|employ|employed|fund|funded|work|worked|located))\b",
    re.IGNORECASE,
)

# Comparative, superlative, or unbounded aggregation requests that CANNOT be executed reliably by linear graph traversal
_UNSUPPORTED_OP_PATTERNS = [
    ("superlative_ranking", re.compile(r"\b(?:most|least|oldest|newest|earliest|latest|largest|highest|lowest|top\s+\d+|rank\s+all)\b", re.IGNORECASE)),
    ("comparative_arithmetic", re.compile(r"\b(?:more\s+than|less\s+than|greater\s+than|fewer\s+than|older\s+than|compare\s+the\s+(?:revenue|age|size|duration|funding))\b", re.IGNORECASE)),
    ("unsupported_aggregation", re.compile(r"\b(?:average|mean|median|sum\s+of|total\s+funding\s+amount|percentage\s+of)\b", re.IGNORECASE)),
    ("unsupported_hypothetical", re.compile(r"\b(?:what\s+would\s+have\s+happened\s+if\s+the\s+founder\s+had\s+changed)\b", re.IGNORECASE)),
]


class ExtractedConstraints(BaseModel):
    """Structured representation of all constraints explicitly stated in a natural-language question."""

    excluded_document_ids: List[str] = Field(default_factory=list)
    source_document_ids: List[str] = Field(default_factory=list)
    temporal_constraint: Optional[str] = None
    expected_return_type: Optional[EntityType] = None
    negation_requested: bool = False
    polarity_constraint: Optional[Polarity] = None
    contradiction_requested: bool = False
    has_conjunction: bool = False
    has_disjunction: bool = False
    is_count_requested: bool = False
    unsupported_constraints: List[str] = Field(default_factory=list)


def _infer_expected_return_type(question: str) -> Optional[EntityType]:
    ql = question.strip().lower()
    if re.search(r"^\s*(?:where\b|which\s+(?:city|location|place|hub|region|country))", ql) or re.search(
        r"\b(?:located|based|headquartered)\b", ql
    ):
        if re.match(r"^(?:where|in\s+which\s+city|what\s+location)\b", ql):
            return EntityType.LOCATION
    if re.search(
        r"\bwhat\s+(?:company|organization|org|firm|institute|institution|lab|laboratory|foundry|backer|funder)\b|"
        r"\bwhich\s+(?:organization|company|organizations|companies|labs|institutes|foundries)\b",
        ql,
    ):
        return EntityType.ORGANIZATION
    if re.search(
        r"\bwhat\s+(?:technology|tech|software|system|protocol|engine|platform|architecture|runtime|compiler)\b|"
        r"\bwhich\s+(?:technology|technologies|protocol|system|software|engine|architecture)\b",
        ql,
    ):
        return EntityType.TECHNOLOGY
    if re.search(r"\bwhat\s+project|\bwhich\s+projects?\b", ql):
        return EntityType.PROJECT
    if re.search(r"\b(?:publication|paper|monograph|report|book|article)\b", ql) and re.match(
        r"^(?:what|which)\b", ql
    ):
        return EntityType.PUBLICATION
    if re.match(r"^(?:who|whom)\b", ql) or re.search(
        r"\b(?:which|how\s+many)\s+(?:researchers?|scientists?|people|persons?|investigators?|founders?|staff|employees?)\b",
        ql,
    ):
        return EntityType.PERSON
    return None


def extract_query_constraints(question: str) -> ExtractedConstraints:
    """Deterministically extracts temporal, source, ablation, negation, return-type, and unsupported constraints."""
    q = question.strip()

    # 1. Excluded documents vs restricted source documents
    excluded: List[str] = []
    for pat in (_EXCLUDED_DOC_RE, _EXCLUDED_PASSIVE_RE):
        for m in pat.finditer(q):
            for doc_tok in re.findall(_DOC_ID_RE, m.group(1), re.IGNORECASE):
                doc_id = doc_tok.upper()
                if doc_id not in excluded:
                    excluded.append(doc_id)

    source_only: List[str] = []
    for m in _SOURCE_ONLY_RE.finditer(q):
        for doc_tok in re.findall(_DOC_ID_RE, m.group(1), re.IGNORECASE):
            doc_id = doc_tok.upper()
            if doc_id not in excluded and doc_id not in source_only:
                source_only.append(doc_id)

    # 2. Temporal constraints (point years, intervals, nineteenth century)
    temporal: Optional[str] = None
    for idx_pat, pat in enumerate(_TEMPORAL_PATTERNS):
        m = pat.search(q)
        if m:
            if idx_pat == 0:
                temporal = f"{m.group(1)}-{m.group(2)}"
            elif idx_pat == 1:
                temporal = re.sub(r"\s+", "", m.group(1))
            elif idx_pat == 2:
                temporal = "1850"
            break

    # 3. Return type & polarity/contradiction flags
    ret_type = _infer_expected_return_type(q)
    neg = bool(_NEGATION_RE.search(q))
    contra = bool(re.search(r"\b(?:contradict|dispute[sd]?|conflict(?:ing)?|inconsistent)\b", q, re.IGNORECASE))
    is_count = bool(re.match(r"^\s*how\s+many\b", q, re.IGNORECASE))

    # 4. Conjunction / disjunction outside entity names (e.g. "... and collaborated with ...")
    has_conj = bool(
        re.search(
            r"\b(?:and\s+(?:who\s+|also\s+)?(?:worked|founded|developed|employed|collaborated|funded|located|used|authored)|both\s+.*\s+and)\b",
            q,
            re.IGNORECASE,
        )
    )
    has_disj = bool(
        re.search(
            r"\b(?:or\s+(?:who\s+)?(?:worked|founded|developed|employed|collaborated|funded|located))\b",
            q,
            re.IGNORECASE,
        )
    )

    # 5. Unsupported constraints
    unsupported: List[str] = []
    for label, pat in _UNSUPPORTED_OP_PATTERNS:
        if pat.search(q):
            unsupported.append(label)

    # Disjunction without bounded rewrite safety or mixed nested comparatives
    if has_disj and has_conj:
        unsupported.append("mixed_conjunction_disjunction")

    return ExtractedConstraints(
        excluded_document_ids=excluded,
        source_document_ids=source_only,
        temporal_constraint=temporal,
        expected_return_type=ret_type,
        negation_requested=neg,
        polarity_constraint=Polarity.NEGATED if neg else None,
        contradiction_requested=contra,
        has_conjunction=has_conj,
        has_disjunction=has_disj,
        is_count_requested=is_count,
        unsupported_constraints=unsupported,
    )
