"""Conservative Question Normalizer, Query Intent Classifier, and Predicate Semantic Lexicon."""

import re
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

from backend.app.ontology.models import EntityType, Predicate
from backend.app.ontology.predicates import PREDICATE_REGISTRY, is_symmetric_predicate
from backend.app.reasoning.models import QueryIntent


@dataclass(frozen=True)
class PredicateLexiconEntry:
    """Maps a natural-language relational expression pattern to ontology predicate semantics."""

    predicate: Predicate
    default_direction: str  # 'outgoing' (Subj -> Obj) or 'incoming' (Obj <- Subj)
    passive_direction: str
    synonyms: Tuple[str, ...]
    expected_domain: Tuple[EntityType, ...]
    expected_range: Tuple[EntityType, ...]


PREDICATE_LEXICON: Dict[Predicate, PredicateLexiconEntry] = {
    Predicate.FOUNDED: PredicateLexiconEntry(
        predicate=Predicate.FOUNDED,
        default_direction="outgoing",
        passive_direction="incoming",
        synonyms=("founded", "established", "started", "set up", "launched", "instituted", "created"),
        expected_domain=PREDICATE_REGISTRY[Predicate.FOUNDED].domain_types,
        expected_range=PREDICATE_REGISTRY[Predicate.FOUNDED].range_types,
    ),
    Predicate.DEVELOPED: PredicateLexiconEntry(
        predicate=Predicate.DEVELOPED,
        default_direction="outgoing",
        passive_direction="incoming",
        synonyms=("developed", "engineered", "built", "created", "designed", "originated"),
        expected_domain=PREDICATE_REGISTRY[Predicate.DEVELOPED].domain_types,
        expected_range=PREDICATE_REGISTRY[Predicate.DEVELOPED].range_types,
    ),
    Predicate.WORKED_ON: PredicateLexiconEntry(
        predicate=Predicate.WORKED_ON,
        default_direction="outgoing",
        passive_direction="incoming",
        synonyms=("worked on", "contributed to", "researched", "participated in", "involved in"),
        expected_domain=PREDICATE_REGISTRY[Predicate.WORKED_ON].domain_types,
        expected_range=PREDICATE_REGISTRY[Predicate.WORKED_ON].range_types,
    ),
    Predicate.EMPLOYED_BY: PredicateLexiconEntry(
        predicate=Predicate.EMPLOYED_BY,
        default_direction="outgoing",
        passive_direction="incoming",
        synonyms=("employed by", "worked for", "worked at", "employed at", "affiliated with"),
        expected_domain=PREDICATE_REGISTRY[Predicate.EMPLOYED_BY].domain_types,
        expected_range=PREDICATE_REGISTRY[Predicate.EMPLOYED_BY].range_types,
    ),
    Predicate.COLLABORATED_WITH: PredicateLexiconEntry(
        predicate=Predicate.COLLABORATED_WITH,
        default_direction="outgoing",
        passive_direction="outgoing",
        synonyms=("collaborated with", "worked alongside", "partnered with", "collaborator of"),
        expected_domain=PREDICATE_REGISTRY[Predicate.COLLABORATED_WITH].domain_types,
        expected_range=PREDICATE_REGISTRY[Predicate.COLLABORATED_WITH].range_types,
    ),
    Predicate.FUNDED: PredicateLexiconEntry(
        predicate=Predicate.FUNDED,
        default_direction="outgoing",
        passive_direction="incoming",
        synonyms=("funded", "financed", "sponsored", "backed"),
        expected_domain=PREDICATE_REGISTRY[Predicate.FUNDED].domain_types,
        expected_range=PREDICATE_REGISTRY[Predicate.FUNDED].range_types,
    ),
    Predicate.LOCATED_IN: PredicateLexiconEntry(
        predicate=Predicate.LOCATED_IN,
        default_direction="outgoing",
        passive_direction="incoming",
        synonyms=("located in", "based in", "headquartered in", "situated in", "sited in"),
        expected_domain=PREDICATE_REGISTRY[Predicate.LOCATED_IN].domain_types,
        expected_range=PREDICATE_REGISTRY[Predicate.LOCATED_IN].range_types,
    ),
    Predicate.USES: PredicateLexiconEntry(
        predicate=Predicate.USES,
        default_direction="outgoing",
        passive_direction="incoming",
        synonyms=("uses", "used", "utilizes", "relies on", "adopts"),
        expected_domain=PREDICATE_REGISTRY[Predicate.USES].domain_types,
        expected_range=PREDICATE_REGISTRY[Predicate.USES].range_types,
    ),
    Predicate.AUTHORED: PredicateLexiconEntry(
        predicate=Predicate.AUTHORED,
        default_direction="outgoing",
        passive_direction="incoming",
        synonyms=("authored", "wrote", "written by"),
        expected_domain=PREDICATE_REGISTRY[Predicate.AUTHORED].domain_types,
        expected_range=PREDICATE_REGISTRY[Predicate.AUTHORED].range_types,
    ),
    Predicate.PUBLISHED: PredicateLexiconEntry(
        predicate=Predicate.PUBLISHED,
        default_direction="outgoing",
        passive_direction="incoming",
        synonyms=("published", "issued", "released"),
        expected_domain=PREDICATE_REGISTRY[Predicate.PUBLISHED].domain_types,
        expected_range=PREDICATE_REGISTRY[Predicate.PUBLISHED].range_types,
    ),
    Predicate.ACQUIRED: PredicateLexiconEntry(
        predicate=Predicate.ACQUIRED,
        default_direction="outgoing",
        passive_direction="incoming",
        synonyms=("acquired", "bought", "purchased", "took over"),
        expected_domain=PREDICATE_REGISTRY[Predicate.ACQUIRED].domain_types,
        expected_range=PREDICATE_REGISTRY[Predicate.ACQUIRED].range_types,
    ),
    Predicate.DISPUTES: PredicateLexiconEntry(
        predicate=Predicate.DISPUTES,
        default_direction="outgoing",
        passive_direction="incoming",
        synonyms=("disputes", "challenges", "contradicts", "refutes"),
        expected_domain=PREDICATE_REGISTRY[Predicate.DISPUTES].domain_types,
        expected_range=PREDICATE_REGISTRY[Predicate.DISPUTES].range_types,
    ),
}

_SYNONYM_TO_PREDICATES: Dict[str, List[Predicate]] = {}
for _p, _entry in PREDICATE_LEXICON.items():
    for _syn in _entry.synonyms:
        _SYNONYM_TO_PREDICATES.setdefault(_syn, []).append(_p)

_CORP_EQUIV_RE = re.compile(r"\b(company|firm|institute|institution|corporation|laboratory|lab|enterprise)\b", re.I)


@dataclass
class NormalizedQuestion:
    """Preserves original question for auditing alongside conservative normalized forms."""

    original: str
    normalized_text: str
    lower_clean: str
    is_boolean_question: bool
    is_passive_whom: bool
    is_count_question: bool


def normalize_question(question: str) -> NormalizedQuestion:
    """Applies conservative lexical normalization without rewriting question meaning."""
    orig = question.strip()
    collapsed = re.sub(r"\s+", " ", orig)
    clean_punct = re.sub(r"[?!.]+$", "", collapsed).strip()
    lower_clean = clean_punct.lower()

    is_bool = bool(re.match(r"^(?:did|does|do|was|were|is|are|can|has|have)\b", lower_clean))
    is_passive_whom = bool(re.search(r"\b(?:was|were)\s+.*\bby\s+whom\b|\bby\s+whom\s+(?:was|were)\b", lower_clean))
    is_count = bool(re.match(r"^how\s+many\b", lower_clean))

    return NormalizedQuestion(
        original=orig,
        normalized_text=collapsed,
        lower_clean=lower_clean,
        is_boolean_question=is_bool,
        is_passive_whom=is_passive_whom,
        is_count_question=is_count,
    )


def map_synonym_to_predicate(
    phrase: str,
    expected_domain: Optional[EntityType] = None,
    expected_range: Optional[EntityType] = None,
) -> Optional[Predicate]:
    """Maps a verb phrase conservatively to a canonical Predicate, disambiguating shared verbs ('created')."""
    p_low = re.sub(r"\s+", " ", phrase.strip().lower())
    cands = _SYNONYM_TO_PREDICATES.get(p_low, [])
    if not cands:
        return None
    if len(cands) == 1:
        return cands[0]

    filtered = []
    for pred in cands:
        sem = PREDICATE_REGISTRY[pred]
        dom_ok = expected_domain is None or expected_domain in sem.domain_types
        rng_ok = expected_range is None or expected_range in sem.range_types
        if dom_ok and rng_ok:
            filtered.append(pred)
    if len(filtered) == 1:
        return filtered[0]
    if expected_range == EntityType.TECHNOLOGY and Predicate.DEVELOPED in cands:
        return Predicate.DEVELOPED
    if expected_range == EntityType.ORGANIZATION and Predicate.FOUNDED in cands:
        return Predicate.FOUNDED
    return None


def is_symmetric(predicate: Predicate | str) -> bool:
    """Delegates to ontology predicate registry."""
    name = predicate.value if isinstance(predicate, Predicate) else str(predicate)
    return is_symmetric_predicate(name)


def classify_query_intent(
    norm_q: NormalizedQuestion,
    unsupported_constraints: List[str],
    excluded_docs: List[str],
    source_docs: List[str],
    temporal_constraint: Optional[str],
    has_target_entity: bool,
    hop_estimate: int,
    has_conjunction: bool,
) -> QueryIntent:
    """Deterministic lightweight intent classifier aligned strictly with supported engine operations."""
    ql = norm_q.lower_clean

    # Check comparative / unsupported analytical operations first
    if any(u.startswith("comparative_") or u.startswith("superlative_") or u.startswith("unsupported_") for u in unsupported_constraints):
        if any(u.startswith("comparative_") for u in unsupported_constraints):
            return QueryIntent.COMPARATIVE_QUERY
        return QueryIntent.UNSUPPORTED_QUERY

    if unsupported_constraints:
        return QueryIntent.UNSUPPORTED_QUERY

    if norm_q.is_count_question:
        return QueryIntent.AGGREGATION_QUERY

    if excluded_docs:
        return QueryIntent.EVIDENCE_ABLATION

    if source_docs:
        return QueryIntent.SOURCE_RESTRICTED_QUERY

    if re.search(r"\b(?:contradict|dispute[sd]?|conflict(?:ing)?|inconsistent|retract)\b", ql):
        return QueryIntent.CONTRADICTION_QUERY

    if has_conjunction:
        return QueryIntent.CONJUNCTIVE_QUERY

    if norm_q.is_boolean_question and has_target_entity:
        return QueryIntent.CLAIM_VERIFICATION

    if temporal_constraint:
        return QueryIntent.TEMPORAL_QUERY

    if hop_estimate >= 2:
        return QueryIntent.MULTI_HOP_REASONING

    if re.search(r"\b(?:who|what|which|where|whom)\b", ql):
        return QueryIntent.RELATIONSHIP_LOOKUP

    return QueryIntent.ENTITY_LOOKUP
