"""Ontology package."""

from .models import Claim, Document, Entity, EntityType, Evidence, Polarity, Predicate
from .predicates import (
    PREDICATE_REGISTRY,
    PredicateSemantics,
    get_inverse_label,
    get_predicate_semantics,
    is_functional_predicate,
    is_symmetric_predicate,
    list_symmetric_predicates,
    validate_domain_range,
)
from .temporal import extract_year_bounds, temporal_scope_satisfies, temporal_scopes_overlap

__all__ = [
    "Entity",
    "EntityType",
    "Claim",
    "Evidence",
    "Document",
    "Polarity",
    "Predicate",
    "PREDICATE_REGISTRY",
    "PredicateSemantics",
    "get_predicate_semantics",
    "is_symmetric_predicate",
    "is_functional_predicate",
    "get_inverse_label",
    "list_symmetric_predicates",
    "validate_domain_range",
    "extract_year_bounds",
    "temporal_scopes_overlap",
    "temporal_scope_satisfies",
]
