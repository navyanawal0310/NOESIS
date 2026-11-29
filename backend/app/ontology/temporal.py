"""Temporal Scope Parsing, Overlap Detection, and Constraint Verification Utilities."""

import re
from typing import Optional, Tuple

_YEAR_PATTERN = re.compile(r"\b(\d{4})\b")


def extract_year_bounds(scope: Optional[str]) -> Optional[Tuple[int, int]]:
    """Extracts inclusive (start_year, end_year) bounds from a temporal scope string.

    Examples:
      - "2022" -> (2022, 2022)
      - "2019-2023" -> (2019, 2023)
      - "from 2012 to 2015" -> (2012, 2015)
    Returns None if no 4-digit year is found.
    """
    if not scope:
        return None
    years = [int(y) for y in _YEAR_PATTERN.findall(scope.strip())]
    if not years:
        return None
    return min(years), max(years)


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

    Handles both exact strings and numeric year/interval containment (e.g., claim_scope='2019-2023'
    satisfies required_constraint='2022').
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
        # Point query (e.g. '2022'): must lie inside claim interval [c_min, c_max]
        if r_min == r_max:
            return c_min <= r_min <= c_max
        # Interval query (e.g. '2021-2022'): check non-empty overlap
        return not (c_max < r_min or r_max < c_min)

    return False
