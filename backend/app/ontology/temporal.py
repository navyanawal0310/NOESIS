"""Temporal Scope Parsing, Normalization, Overlap Detection, and Constraint Verification."""

import re
from typing import Optional, Tuple

from pydantic import BaseModel

_YEAR_PATTERN = re.compile(r"\b(\d{4})\b")
_ISO_DATE_PATTERN = re.compile(r"\b(\d{4}-\d{2}-\d{2})\b")
_APPROX_PREFIX_RE = re.compile(r"\b(?:circa|ca\.?|approx(?:\.|imately)?|around|about|c\.)\b|~", re.IGNORECASE)
_ONGOING_RE = re.compile(r"\b(?:since|from)\s+(\d{4})\b|\b(\d{4})\s*(?:-|–|to)\s*(?:present|now|ongoing|current)\b", re.IGNORECASE)
_END_ONLY_RE = re.compile(r"\b(?:until|till|before|ended\s+in|through)\s+(\d{4})\b", re.IGNORECASE)
_INTERVAL_RE = re.compile(r"\b(?:from\s+)?(\d{4})\s*(?:-|–|to)\s*(\d{4})\b", re.IGNORECASE)


class NormalizedTemporal(BaseModel):
    """Structured representation of an extracted or queried temporal expression."""

    raw: str
    normalized: str
    kind: str  # 'year', 'exact_date', 'interval', 'ongoing', 'start_date', 'end_date', 'approximate', 'unknown'
    start_year: Optional[int] = None
    end_year: Optional[int] = None
    is_ongoing: bool = False
    is_approximate: bool = False


class TemporalCompatibilityVerdict(BaseModel):
    """Detailed compatibility judgment between two claim temporal scopes."""

    status: str  # 'identical', 'overlapping', 'disjoint', 'open_ended_overlap', 'approximate_overlap', 'unknown'
    compatible: Optional[bool] = None  # True=overlap, False=disjoint, None=unknown
    is_uncertain: bool = False
    confidence_factor: float = 1.0
    explanation: str = ""


def normalize_temporal_expression(scope: Optional[str]) -> Optional[NormalizedTemporal]:
    """Parses and normalizes an explicit temporal expression into structured semantics."""
    if not scope or not scope.strip():
        return None
    raw = scope.strip()
    is_approx = bool(_APPROX_PREFIX_RE.search(raw))

    # 1. Exact ISO date
    iso_m = _ISO_DATE_PATTERN.search(raw)
    if iso_m:
        y = int(iso_m.group(1)[:4])
        norm = f"~{iso_m.group(1)}" if is_approx else iso_m.group(1)
        return NormalizedTemporal(
            raw=raw,
            normalized=norm,
            kind="approximate" if is_approx else "exact_date",
            start_year=y,
            end_year=y,
            is_approximate=is_approx,
        )

    # 2. Closed year interval ('2019-2023', 'from 2019 to 2023') — check BEFORE open 'from YYYY' ongoing match
    int_m = _INTERVAL_RE.search(raw)
    if int_m:
        y1, y2 = int(int_m.group(1)), int(int_m.group(2))
        lo, hi = min(y1, y2), max(y1, y2)
        norm = f"~{lo}-{hi}" if is_approx else f"{lo}-{hi}"
        return NormalizedTemporal(
            raw=raw,
            normalized=norm,
            kind="approximate" if is_approx else "interval",
            start_year=lo,
            end_year=hi,
            is_approximate=is_approx,
        )

    # 3. Ongoing interval ('since 2020', '2020-present')
    ong_m = _ONGOING_RE.search(raw)
    if ong_m:
        y_str = ong_m.group(1) or ong_m.group(2)
        y = int(y_str)
        return NormalizedTemporal(
            raw=raw,
            normalized=f"{y}-present",
            kind="ongoing",
            start_year=y,
            end_year=None,
            is_ongoing=True,
            is_approximate=is_approx,
        )

    # 4. End-bounded date ('until 2021', 'before 2020')
    end_m = _END_ONLY_RE.search(raw)
    if end_m:
        y = int(end_m.group(1))
        return NormalizedTemporal(
            raw=raw,
            normalized=f"..-{y}",
            kind="end_date",
            start_year=None,
            end_year=y,
            is_approximate=is_approx,
        )

    # 5. Single or list of years
    years = [int(y) for y in _YEAR_PATTERN.findall(raw)]
    if years:
        lo, hi = min(years), max(years)
        if lo == hi:
            norm = f"~{lo}" if is_approx else str(lo)
            kind = "approximate" if is_approx else "year"
        else:
            norm = f"~{lo}-{hi}" if is_approx else f"{lo}-{hi}"
            kind = "approximate" if is_approx else "interval"
        return NormalizedTemporal(
            raw=raw,
            normalized=norm,
            kind=kind,
            start_year=lo,
            end_year=hi,
            is_approximate=is_approx,
        )

    return NormalizedTemporal(
        raw=raw,
        normalized=raw.lower(),
        kind="approximate" if is_approx else "unknown",
        is_approximate=is_approx,
    )


def extract_year_bounds(scope: Optional[str]) -> Optional[Tuple[int, int]]:
    """Extracts inclusive (start_year, end_year) bounds from a temporal scope string.

    For ongoing spans (e.g. '2020-present'), caps upper bound at 9999 so future containment checks succeed.
    """
    norm = normalize_temporal_expression(scope)
    if norm is None:
        return None
    if norm.is_ongoing and norm.start_year is not None:
        return norm.start_year, 9999
    if norm.kind == "end_date" and norm.end_year is not None:
        return 0, norm.end_year
    if norm.start_year is not None and norm.end_year is not None:
        return norm.start_year, norm.end_year
    return None


def evaluate_temporal_compatibility(
    scope1: Optional[str],
    scope2: Optional[str],
    predicate_behavior: str = "state",
) -> TemporalCompatibilityVerdict:
    """Computes nuanced temporal compatibility between two scopes across identical, overlapping, disjoint, open-ended, approximate, and unknown cases."""
    s1_raw = (scope1 or "").strip()
    s2_raw = (scope2 or "").strip()

    if not s1_raw or not s2_raw:
        return TemporalCompatibilityVerdict(
            status="unknown",
            compatible=None,
            is_uncertain=True,
            confidence_factor=0.5,
            explanation="At least one claim lacks an explicit temporal scope; temporal overlap is uncertain.",
        )

    n1 = normalize_temporal_expression(s1_raw)
    n2 = normalize_temporal_expression(s2_raw)
    if n1 is None or n2 is None or n1.kind == "unknown" or n2.kind == "unknown":
        return TemporalCompatibilityVerdict(
            status="unknown",
            compatible=None,
            is_uncertain=True,
            confidence_factor=0.5,
            explanation="One or both temporal expressions cannot be normalized into comparable intervals.",
        )

    b1 = extract_year_bounds(s1_raw)
    b2 = extract_year_bounds(s2_raw)
    if not b1 or not b2:
        return TemporalCompatibilityVerdict(
            status="unknown",
            compatible=None,
            is_uncertain=True,
            confidence_factor=0.5,
            explanation="Year bounds unavailable for temporal comparison.",
        )

    min1, max1 = b1
    min2, max2 = b2

    # Approximate margin +-1 year when either scope is explicitly marked approximate
    approx_pair = n1.is_approximate or n2.is_approximate
    pad = 1 if approx_pair else 0

    if n1.normalized == n2.normalized:
        return TemporalCompatibilityVerdict(
            status="identical",
            compatible=True,
            is_uncertain=approx_pair,
            confidence_factor=0.85 if approx_pair else 1.0,
            explanation=f"Identical temporal scopes '{n1.normalized}'.",
        )

    # Disjoint check without approximate padding first, then with approx padding
    strict_overlap = not (max1 < min2 or max2 < min1)
    if strict_overlap:
        if n1.is_ongoing or n2.is_ongoing or n1.kind == "end_date" or n2.kind == "end_date":
            return TemporalCompatibilityVerdict(
                status="open_ended_overlap",
                compatible=True,
                is_uncertain=approx_pair,
                confidence_factor=0.85 if approx_pair else 1.0,
                explanation=f"Open-ended temporal interval '{n1.normalized}' overlaps '{n2.normalized}'.",
            )
        if approx_pair:
            return TemporalCompatibilityVerdict(
                status="approximate_overlap",
                compatible=True,
                is_uncertain=True,
                confidence_factor=0.8,
                explanation=f"Approximate temporal scope '{n1.normalized}' overlaps '{n2.normalized}'.",
            )
        return TemporalCompatibilityVerdict(
            status="overlapping",
            compatible=True,
            is_uncertain=False,
            confidence_factor=1.0,
            explanation=f"Closed temporal bounds '{n1.normalized}' and '{n2.normalized}' overlap.",
        )

    if approx_pair and not (max1 + pad < min2 or max2 + pad < min1):
        return TemporalCompatibilityVerdict(
            status="approximate_overlap",
            compatible=True,
            is_uncertain=True,
            confidence_factor=0.75,
            explanation=f"Approximate tolerance (+/-1y) links '{n1.normalized}' and '{n2.normalized}'.",
        )

    return TemporalCompatibilityVerdict(
        status="disjoint",
        compatible=False,
        is_uncertain=False,
        confidence_factor=1.0 if predicate_behavior == "event" else 0.0,
        explanation=f"Temporal bounds '{n1.normalized}' and '{n2.normalized}' are strictly disjoint.",
    )


def temporal_scopes_overlap(
    scope1: Optional[str],
    scope2: Optional[str],
    treat_missing_as_overlap: bool = True,
) -> bool:
    """Returns True if two temporal scopes are compatible/overlapping (or unresolvable)."""
    if not scope1 or not scope2:
        return treat_missing_as_overlap

    s1 = scope1.strip().lower()
    s2 = scope2.strip().lower()
    if s1 == s2:
        return True

    b1 = extract_year_bounds(s1)
    b2 = extract_year_bounds(s2)
    if b1 and b2:
        min1, max1 = b1
        min2, max2 = b2
        return not (max1 < min2 or max2 < min1)

    return True


def temporal_scope_satisfies(
    claim_scope: Optional[str],
    required_constraint: Optional[str],
) -> bool:
    """Checks whether a claim's temporal_scope verifies the requested temporal_constraint.

    Handles exact strings, ongoing spans ('2020-present' satisfies '2023'), and numeric
    year/interval containment ('2019-2023' satisfies '2022').
    If a temporal constraint is required but the claim lacks temporal_scope, returns False.
    """
    if not required_constraint or not required_constraint.strip():
        return True
    if not claim_scope or not claim_scope.strip():
        return False

    c_norm = claim_scope.strip().lower()
    r_norm = required_constraint.strip().lower()
    if r_norm in c_norm:
        return True

    c_bounds = extract_year_bounds(c_norm)
    r_bounds = extract_year_bounds(r_norm)
    if c_bounds and r_bounds:
        c_min, c_max = c_bounds
        r_min, r_max = r_bounds
        if r_min == r_max:
            return c_min <= r_min <= c_max
        return not (c_max < r_min or r_max < c_min)

    return False
