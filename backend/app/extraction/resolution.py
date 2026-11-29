"""Conservative Contextual Entity Resolution and Alias Canonicalization."""

import re
from typing import Dict, List, Optional, Set, Tuple

from backend.app.ontology.models import Entity, EntityType

_HONORIFIC_RE = re.compile(
    r"^(?:dr|prof|professor|doctor|mr|mrs|ms|sir|madam)\.?\s+",
    re.IGNORECASE,
)

_ORG_SUFFIX_MAP: Dict[str, str] = {
    "laboratories": "labs",
    "laboratory": "labs",
    "labs": "labs",
    "incorporated": "inc",
    "inc": "inc",
    "corporation": "corp",
    "corp": "corp",
    "company": "co",
    "limited": "ltd",
    "ltd": "ltd",
    "technologies": "tech",
    "technology": "tech",
    "institute": "inst",
}

_STOP_INITIAL_WORDS = {"of", "the", "and", "for", "in", "on", "at", "de"}


def normalize_entity_name(name: str, strip_honorifics: bool = False) -> str:
    """Standardizes casing, punctuation spacing, and optional honorifics for entity matching."""
    norm = re.sub(r"\s+", " ", name.strip().lower())
    if strip_honorifics:
        prev = None
        while prev != norm:
            prev = norm
            norm = _HONORIFIC_RE.sub("", norm).strip()
    return norm


def normalize_variant_key(name: str, entity_type: Optional[EntityType] = None) -> str:
    """Normalizes honorifics and organizational suffixes for conservative candidate comparison."""
    cleaned = re.sub(r"[^\w\s-]", " ", name.strip().lower())
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if entity_type in (None, EntityType.PERSON):
        cleaned = normalize_entity_name(cleaned, strip_honorifics=True)
    tokens = cleaned.split()
    if entity_type in (None, EntityType.ORGANIZATION) and len(tokens) >= 2:
        tokens = [_ORG_SUFFIX_MAP.get(tok, tok) for tok in tokens]
    return " ".join(tokens)


def generate_acronym_candidates(name: str) -> Set[str]:
    """Generates candidate acronyms (e.g., 'QuantumBridge Labs' -> {'qbl'}) for multi-word org names."""
    # Split CamelCase subwords as well as whitespace ('QuantumBridge Labs' -> ['Quantum', 'Bridge', 'Labs'])
    words = re.findall(r"[A-Z][a-z0-9]*|[a-z0-9]+", name.strip())
    significant = [w for w in words if w.lower() not in _STOP_INITIAL_WORDS]
    candidates: Set[str] = set()
    if len(significant) >= 2:
        initials = "".join(w[0].lower() for w in significant)
        if 2 <= len(initials) <= 6:
            candidates.add(initials)
    ws_words = [w for w in re.split(r"\s+", name.strip()) if w and w.lower() not in _STOP_INITIAL_WORDS]
    if len(ws_words) >= 2:
        ws_init = "".join(w[0].lower() for w in ws_words)
        if 2 <= len(ws_init) <= 6:
            candidates.add(ws_init)
    return candidates


def slugify_name(name: str) -> str:
    """Constructs a deterministic canonical ID slug from entity name."""
    clean = re.sub(r"[^\w\s-]", "", name).strip().lower()
    slug = re.sub(r"[-\s]+", "_", clean)
    return slug[:40]


class EntityResolutionResult:
    """Outcome of resolving an entity mention against the repository."""

    def __init__(
        self,
        entity_id: str,
        canonical_name: str,
        entity_type: EntityType,
        is_new: bool,
        aliases: Optional[List[str]] = None,
        ambiguous_candidates: Optional[List[str]] = None,
        resolution_status: str = "RESOLVED",
        resolution_tier: str = "new",
    ):
        self.entity_id = entity_id
        self.canonical_name = canonical_name
        self.entity_type = entity_type
        self.is_new = is_new
        self.aliases = aliases or []
        self.ambiguous_candidates = ambiguous_candidates or []
        self.resolution_status = resolution_status  # 'RESOLVED', 'NEW', 'AMBIGUOUS_ENTITY'
        self.resolution_tier = resolution_tier


class EntityResolver:
    """Conservative 5-tier entity resolver preventing unwarranted merging of distinct entities."""

    def __init__(self, existing_entities: List[Entity]):
        self.canonical_map: Dict[str, List[Entity]] = {}
        self.variant_map: Dict[str, List[Entity]] = {}
        self.alias_map: Dict[str, List[Entity]] = {}
        self.surname_map: Dict[str, List[Entity]] = {}
        self.acronym_map: Dict[str, List[Entity]] = {}
        self.id_map: Dict[str, Entity] = {}

        for ent in existing_entities:
            self._index_entity(ent)

    def _append_unique(self, mapping: Dict[str, List[Entity]], key: str, ent: Entity) -> None:
        if not key:
            return
        bucket = mapping.setdefault(key, [])
        if all(existing.id != ent.id for existing in bucket):
            bucket.append(ent)

    def _index_entity(self, ent: Entity) -> None:
        self.id_map[ent.id] = ent
        norm_canon = normalize_entity_name(ent.canonical_name)
        self._append_unique(self.canonical_map, norm_canon, ent)

        var_key = normalize_variant_key(ent.canonical_name, ent.type)
        self._append_unique(self.variant_map, var_key, ent)

        if ent.type == EntityType.PERSON:
            parts = normalize_entity_name(ent.canonical_name, strip_honorifics=True).split()
            if len(parts) >= 2:
                self._append_unique(self.surname_map, parts[-1], ent)

        if ent.type == EntityType.ORGANIZATION:
            for acro in generate_acronym_candidates(ent.canonical_name):
                self._append_unique(self.acronym_map, acro, ent)

        for alias in ent.aliases:
            norm_alias = normalize_entity_name(alias)
            self._append_unique(self.alias_map, norm_alias, ent)
            var_alias = normalize_variant_key(alias, ent.type)
            self._append_unique(self.variant_map, var_alias, ent)

    def _unique_or_ambiguous(
        self,
        candidates: List[Entity],
        tier: str,
        requested_type: Optional[EntityType] = None,
        context_text: Optional[str] = None,
    ) -> Tuple[Optional[Entity], List[Entity], str]:
        if not candidates:
            return None, [], tier

        # Prefer type-matching candidates when multiple types share a string (unless still >1)
        filtered = (
            [c for c in candidates if c.type == requested_type]
            if requested_type is not None
            else list(candidates)
        )
        pool = filtered if filtered else list(candidates)
        if len(pool) == 1:
            return pool[0], [], tier

        # Tier 4 contextual tie-break ONLY if context uniquely mentions exactly one candidate's full name
        if context_text:
            ctx_lower = context_text.lower()
            ctx_matches = [c for c in pool if c.canonical_name.lower() in ctx_lower]
            if len(ctx_matches) == 1:
                return ctx_matches[0], [], f"{tier}_contextual"

        return None, pool, tier

    def resolve(
        self,
        name: str,
        entity_type: EntityType,
        aliases: Optional[List[str]] = None,
        context_text: Optional[str] = None,
    ) -> EntityResolutionResult:
        """Conservatively resolves an entity mention using 5 ordered tiers + ambiguity detection."""
        norm_name = normalize_entity_name(name)
        var_name = normalize_variant_key(name, entity_type)

        # Tier 1: Exact canonical match
        cands = self.canonical_map.get(norm_name, [])
        if cands:
            chosen, amb, tier = self._unique_or_ambiguous(cands, "canonical", entity_type, context_text)
            if chosen:
                return EntityResolutionResult(
                    entity_id=chosen.id,
                    canonical_name=chosen.canonical_name,
                    entity_type=chosen.type,
                    is_new=False,
                    aliases=chosen.aliases,
                    resolution_status="RESOLVED",
                    resolution_tier=tier,
                )
            return EntityResolutionResult(
                entity_id=f"amb_{slugify_name(name)}",
                canonical_name=name.strip(),
                entity_type=entity_type,
                is_new=False,
                ambiguous_candidates=[e.canonical_name for e in amb],
                resolution_status="AMBIGUOUS_ENTITY",
                resolution_tier=tier,
            )

        # Tier 2: Normalized honorific / organizational suffix variant match (type-compatible)
        var_cands = [e for e in self.variant_map.get(var_name, []) if e.type == entity_type]
        if var_cands:
            chosen, amb, tier = self._unique_or_ambiguous(var_cands, "normalized_variant", entity_type, context_text)
            if chosen:
                return EntityResolutionResult(
                    entity_id=chosen.id,
                    canonical_name=chosen.canonical_name,
                    entity_type=chosen.type,
                    is_new=False,
                    aliases=chosen.aliases,
                    resolution_status="RESOLVED",
                    resolution_tier=tier,
                )
            return EntityResolutionResult(
                entity_id=f"amb_{slugify_name(name)}",
                canonical_name=name.strip(),
                entity_type=entity_type,
                is_new=False,
                ambiguous_candidates=[e.canonical_name for e in amb],
                resolution_status="AMBIGUOUS_ENTITY",
                resolution_tier=tier,
            )

        # Tier 3: Explicit alias match (mention against known aliases, or supplied aliases against canonical/aliases)
        alias_cands = self.alias_map.get(norm_name, [])
        if alias_cands:
            chosen, amb, tier = self._unique_or_ambiguous(alias_cands, "explicit_alias", entity_type, context_text)
            if chosen:
                return EntityResolutionResult(
                    entity_id=chosen.id,
                    canonical_name=chosen.canonical_name,
                    entity_type=chosen.type,
                    is_new=False,
                    aliases=chosen.aliases,
                    resolution_status="RESOLVED",
                    resolution_tier=tier,
                )
            return EntityResolutionResult(
                entity_id=f"amb_{slugify_name(name)}",
                canonical_name=name.strip(),
                entity_type=entity_type,
                is_new=False,
                ambiguous_candidates=[e.canonical_name for e in amb],
                resolution_status="AMBIGUOUS_ENTITY",
                resolution_tier=tier,
            )

        if aliases:
            for alias in aliases:
                norm_a = normalize_entity_name(alias)
                for pool_map, tier_lbl in ((self.canonical_map, "supplied_alias_canon"), (self.alias_map, "supplied_alias")):
                    hit = [e for e in pool_map.get(norm_a, []) if e.type == entity_type]
                    if len(hit) == 1:
                        ent = hit[0]
                        return EntityResolutionResult(
                            entity_id=ent.id,
                            canonical_name=ent.canonical_name,
                            entity_type=ent.type,
                            is_new=False,
                            aliases=ent.aliases,
                            resolution_status="RESOLVED",
                            resolution_tier=tier_lbl,
                        )
                    if len(hit) > 1:
                        return EntityResolutionResult(
                            entity_id=f"amb_{slugify_name(name)}",
                            canonical_name=name.strip(),
                            entity_type=entity_type,
                            is_new=False,
                            ambiguous_candidates=[e.canonical_name for e in hit],
                            resolution_status="AMBIGUOUS_ENTITY",
                            resolution_tier=tier_lbl,
                        )

        # Tier 4: Contextual candidate ranking for honorific+surname ("Dr. Mercer") or acronym ("QBL")
        if entity_type == EntityType.PERSON and _HONORIFIC_RE.match(name.strip()):
            stripped = normalize_entity_name(name, strip_honorifics=True)
            tokens = stripped.split()
            if len(tokens) == 1 and tokens[0] in self.surname_map:
                sur_cands = self.surname_map[tokens[0]]
                chosen, amb, tier = self._unique_or_ambiguous(sur_cands, "honorific_surname", entity_type, context_text)
                if chosen and context_text and chosen.canonical_name.lower() in context_text.lower():
                    return EntityResolutionResult(
                        entity_id=chosen.id,
                        canonical_name=chosen.canonical_name,
                        entity_type=chosen.type,
                        is_new=False,
                        aliases=chosen.aliases,
                        resolution_status="RESOLVED",
                        resolution_tier=tier,
                    )
                if len(sur_cands) > 1:
                    return EntityResolutionResult(
                        entity_id=f"amb_{slugify_name(name)}",
                        canonical_name=name.strip(),
                        entity_type=entity_type,
                        is_new=False,
                        ambiguous_candidates=[e.canonical_name for e in sur_cands],
                        resolution_status="AMBIGUOUS_ENTITY",
                        resolution_tier="honorific_surname",
                    )

        if entity_type == EntityType.ORGANIZATION and name.strip().isupper() and 2 <= len(name.strip()) <= 6:
            acro_key = name.strip().lower()
            acro_cands = self.acronym_map.get(acro_key, [])
            if len(acro_cands) == 1 and context_text and acro_cands[0].canonical_name.lower() in context_text.lower():
                ent = acro_cands[0]
                return EntityResolutionResult(
                    entity_id=ent.id,
                    canonical_name=ent.canonical_name,
                    entity_type=ent.type,
                    is_new=False,
                    aliases=ent.aliases,
                    resolution_status="RESOLVED",
                    resolution_tier="contextual_acronym",
                )
            if len(acro_cands) > 1:
                return EntityResolutionResult(
                    entity_id=f"amb_{slugify_name(name)}",
                    canonical_name=name.strip(),
                    entity_type=entity_type,
                    is_new=False,
                    ambiguous_candidates=[e.canonical_name for e in acro_cands],
                    resolution_status="AMBIGUOUS_ENTITY",
                    resolution_tier="contextual_acronym",
                )

        # Tier 5: Conservative new entity creation (allocate deterministic unique ID if collision)
        base_id = f"ent_{slugify_name(name)}"
        new_id = base_id
        suffix_n = 2
        while new_id in self.id_map:
            new_id = f"{base_id}_{suffix_n}"
            suffix_n += 1

        new_entity = Entity(
            id=new_id,
            canonical_name=name.strip(),
            type=entity_type,
            aliases=aliases or [],
        )
        self._index_entity(new_entity)

        return EntityResolutionResult(
            entity_id=new_id,
            canonical_name=name.strip(),
            entity_type=entity_type,
            is_new=True,
            aliases=aliases or [],
            resolution_status="NEW",
            resolution_tier="new_entity",
        )

    def select_relevant_candidates(self, passage_text: str, limit: int = 12) -> List[Entity]:
        """Retrieves a compact subset of existing entities likely relevant to a chunk."""
        if not passage_text or not self.id_map:
            return []
        text_lower = passage_text.lower()
        scored: List[Tuple[int, Entity]] = []

        for ent in self.id_map.values():
            score = 0
            if ent.canonical_name.lower() in text_lower:
                score += 10
            for a in ent.aliases:
                if a.lower() in text_lower:
                    score += 7
            # Check meaningful words (>=4 chars) for candidate hints without false merging
            tokens = [t for t in normalize_variant_key(ent.canonical_name, ent.type).split() if len(t) >= 4]
            for tok in tokens:
                if re.search(r"\b" + re.escape(tok) + r"\b", text_lower):
                    score += 3
            if score > 0:
                scored.append((score, ent))

        scored.sort(key=lambda item: (-item[0], item[1].canonical_name))
        return [ent for _, ent in scored[:limit]]
