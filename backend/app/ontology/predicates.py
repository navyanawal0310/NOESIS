"""Centralized Ontology Predicate Semantics Registry for NOESIS."""

from typing import Dict, FrozenSet, Optional, Tuple

from pydantic import BaseModel, ConfigDict

from backend.app.ontology.models import EntityType, Predicate


class PredicateSemantics(BaseModel):
    """Formal semantic metadata governing a canonical ontology predicate."""

    model_config = ConfigDict(frozen=True)

    predicate: Predicate
    is_symmetric: bool = False
    inverse_label: str
    domain_types: Tuple[EntityType, ...]
    range_types: Tuple[EntityType, ...]
    is_functional: bool = False
    is_temporally_scoped: bool = True
    temporal_behavior: str = "state"  # 'event' or 'state'
    exclusive_when_qualified: bool = False
    description: str


PREDICATE_REGISTRY: Dict[Predicate, PredicateSemantics] = {
    Predicate.FOUNDED: PredicateSemantics(
        predicate=Predicate.FOUNDED,
        is_symmetric=False,
        inverse_label="FOUNDED_BY",
        domain_types=(EntityType.PERSON, EntityType.ORGANIZATION),
        range_types=(EntityType.ORGANIZATION, EntityType.PROJECT),
        is_functional=False,
        is_temporally_scoped=True,
        temporal_behavior="event",
        description="Directed founding or establishment of an organization or research project.",
    ),
    Predicate.WORKED_ON: PredicateSemantics(
        predicate=Predicate.WORKED_ON,
        is_symmetric=False,
        inverse_label="WORKED_ON_BY",
        domain_types=(EntityType.PERSON,),
        range_types=(EntityType.PROJECT,),
        is_functional=False,
        is_temporally_scoped=True,
        temporal_behavior="state",
        description="Directed participation of a researcher in a research project.",
    ),
    Predicate.DEVELOPED: PredicateSemantics(
        predicate=Predicate.DEVELOPED,
        is_symmetric=False,
        inverse_label="DEVELOPED_BY",
        domain_types=(EntityType.PERSON, EntityType.ORGANIZATION),
        range_types=(EntityType.TECHNOLOGY, EntityType.PROJECT),
        is_functional=False,
        is_temporally_scoped=True,
        temporal_behavior="event",
        description="Directed creation or engineering of a technology or system.",
    ),
    Predicate.EMPLOYED_BY: PredicateSemantics(
        predicate=Predicate.EMPLOYED_BY,
        is_symmetric=False,
        inverse_label="EMPLOYS",
        domain_types=(EntityType.PERSON,),
        range_types=(EntityType.ORGANIZATION,),
        is_functional=False,
        is_temporally_scoped=True,
        temporal_behavior="state",
        exclusive_when_qualified=True,
        description="Directed employment affiliation between a person and an organization.",
    ),
    Predicate.COLLABORATED_WITH: PredicateSemantics(
        predicate=Predicate.COLLABORATED_WITH,
        is_symmetric=True,
        inverse_label="COLLABORATED_WITH",
        domain_types=(EntityType.PERSON, EntityType.ORGANIZATION),
        range_types=(EntityType.PERSON, EntityType.ORGANIZATION),
        is_functional=False,
        is_temporally_scoped=True,
        description="Symmetric peer or institutional collaboration relationship.",
    ),
    Predicate.AUTHORED: PredicateSemantics(
        predicate=Predicate.AUTHORED,
        is_symmetric=False,
        inverse_label="AUTHORED_BY",
        domain_types=(EntityType.PERSON,),
        range_types=(EntityType.PUBLICATION, EntityType.TECHNOLOGY, EntityType.PROJECT),
        is_functional=False,
        is_temporally_scoped=True,
        temporal_behavior="event",
        description="Directed authorship relationship.",
    ),
    Predicate.PUBLISHED: PredicateSemantics(
        predicate=Predicate.PUBLISHED,
        is_symmetric=False,
        inverse_label="PUBLISHED_BY",
        domain_types=(EntityType.PERSON, EntityType.ORGANIZATION),
        range_types=(EntityType.PUBLICATION, EntityType.TECHNOLOGY),
        is_functional=False,
        is_temporally_scoped=True,
        temporal_behavior="event",
        description="Directed publication or release relationship.",
    ),
    Predicate.ACQUIRED: PredicateSemantics(
        predicate=Predicate.ACQUIRED,
        is_symmetric=False,
        inverse_label="ACQUIRED_BY",
        domain_types=(EntityType.ORGANIZATION,),
        range_types=(EntityType.ORGANIZATION, EntityType.TECHNOLOGY, EntityType.PROJECT),
        is_functional=False,
        is_temporally_scoped=True,
        temporal_behavior="event",
        description="Directed corporate acquisition relationship.",
    ),
    Predicate.FUNDED: PredicateSemantics(
        predicate=Predicate.FUNDED,
        is_symmetric=False,
        inverse_label="FUNDED_BY",
        domain_types=(EntityType.ORGANIZATION, EntityType.PERSON),
        range_types=(EntityType.PROJECT, EntityType.ORGANIZATION),
        is_functional=False,
        is_temporally_scoped=True,
        temporal_behavior="state",
        exclusive_when_qualified=True,
        description="Directed financial sponsorship relationship.",
    ),
    Predicate.LOCATED_IN: PredicateSemantics(
        predicate=Predicate.LOCATED_IN,
        is_symmetric=False,
        inverse_label="HOSTS_ENTITY",
        domain_types=(EntityType.ORGANIZATION, EntityType.PERSON, EntityType.PROJECT),
        range_types=(EntityType.LOCATION,),
        is_functional=True,
        is_temporally_scoped=True,
        temporal_behavior="state",
        exclusive_when_qualified=True,
        description="Functional spatial headquarters or domicile relationship (single-valued per active period).",
    ),
    Predicate.USES: PredicateSemantics(
        predicate=Predicate.USES,
        is_symmetric=False,
        inverse_label="USED_BY",
        domain_types=(EntityType.ORGANIZATION, EntityType.PROJECT, EntityType.PERSON, EntityType.TECHNOLOGY),
        range_types=(EntityType.TECHNOLOGY,),
        is_functional=False,
        is_temporally_scoped=True,
        description="Directed adoption or usage of a technology.",
    ),
    Predicate.DISPUTES: PredicateSemantics(
        predicate=Predicate.DISPUTES,
        is_symmetric=False,
        inverse_label="DISPUTED_BY",
        domain_types=(EntityType.PERSON, EntityType.ORGANIZATION, EntityType.PUBLICATION),
        range_types=(EntityType.PERSON, EntityType.ORGANIZATION, EntityType.PROJECT, EntityType.TECHNOLOGY, EntityType.PUBLICATION),
        is_functional=False,
        is_temporally_scoped=True,
        description="Directed formal challenge or evidentiary dispute.",
    ),
}


def get_predicate_semantics(predicate: str) -> Optional[PredicateSemantics]:
    """Returns formal semantics for a canonical predicate name, or None if unknown."""
    if not predicate:
        return None
    try:
        pred_enum = Predicate(predicate.strip().upper())
        return PREDICATE_REGISTRY.get(pred_enum)
    except ValueError:
        return None


def is_symmetric_predicate(predicate: str) -> bool:
    """Returns True if the predicate is declared symmetric in the ontology registry."""
    sem = get_predicate_semantics(predicate)
    return sem.is_symmetric if sem is not None else False


def is_functional_predicate(predicate: str) -> bool:
    """Returns True if the predicate is declared single-valued/functional in the ontology registry."""
    sem = get_predicate_semantics(predicate)
    return sem.is_functional if sem is not None else False


def get_inverse_label(predicate: str) -> str:
    """Returns the canonical inverse label for a directed predicate, or itself if symmetric."""
    sem = get_predicate_semantics(predicate)
    if sem is not None:
        return sem.inverse_label
    return f"{predicate.strip().upper()}_INVERSE"


def list_symmetric_predicates() -> FrozenSet[str]:
    """Returns the set of canonical predicate strings that are symmetric."""
    return frozenset(p.value for p, sem in PREDICATE_REGISTRY.items() if sem.is_symmetric)


def validate_domain_range(
    predicate: str,
    subject_type: EntityType,
    object_type: EntityType,
) -> bool:
    """Validates whether subject_type -> predicate -> object_type obeys registered domain/range types."""
    sem = get_predicate_semantics(predicate)
    if sem is None:
        return False
    return subject_type in sem.domain_types and object_type in sem.range_types
