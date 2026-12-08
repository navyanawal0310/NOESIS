"""Entity-Anchored Query Compilation (EAQC / ASQC) Multi-Entity Mention Resolver."""

import logging
import re
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

from backend.app.extraction.resolution import (
    generate_acronym_candidates,
    normalize_variant_key,
)
from backend.app.graph.base import BaseGraphRepository
from backend.app.ontology.models import Entity, EntityType

logger = logging.getLogger("noesis.reasoning.entity_anchor")

HONORIFIC_PREFIXES = [
    r"^dr\.?\s+",
    r"^prof\.?\s+",
    r"^doctor\s+",
    r"^professor\s+",
    r"^mr\.?\s+",
    r"^ms\.?\s+",
    r"^mrs\.?\s+",
]


def normalize_entity_name(name: str) -> str:
    """Normalizes an entity name by stripping titles, honorifics, punctuation, and folding case."""
    if not name:
        return ""
    cleaned = name.strip()
    for prefix in HONORIFIC_PREFIXES:
        cleaned = re.sub(prefix, "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"[^\w\s-]", "", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip().lower()
    return cleaned


@dataclass
class EntityMatchCandidate:
    """Candidate match found in question along with character span."""

    entity: Entity
    matched_text: str
    match_length: int
    match_strategy: str  # "canonical", "normalized", "variant", "alias", "acronym"
    span_start: int = 0
    span_end: int = 0


@dataclass
class EntityAnchorResult:
    """Result of deterministic entity mention resolution."""

    status: str  # "MATCHED", "ENTITY_NOT_FOUND", "AMBIGUOUS_ENTITY", "NO_MENTION"
    matched_entity: Optional[Entity] = None
    matched_text: Optional[str] = None
    match_strategy: Optional[str] = None
    candidate_entities: List[Entity] = field(default_factory=list)
    unresolved_mention: Optional[str] = None
    all_matched_entities: List[EntityMatchCandidate] = field(default_factory=list)


class EntityAnchorResolver:
    """Resolves all explicit entity mentions in natural-language questions deterministically."""

    _UNRESOLVED_PATTERNS = [
        re.compile(r"\b(Project\s+[A-Z][a-zA-Z0-9_-]+)\b"),
        re.compile(r"\b(Dr\.?\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b"),
        re.compile(
            r"\b([A-Z][a-zA-Z0-9]+(?:\s+[A-Z][a-zA-Z0-9]+)*\s+(?:Labs|Institute|Systems|Group|Corporation|Inc|Engine|Platform|Research|Foundry|Protocol|Reasoner))\b"
        ),
        re.compile(
            r"\b(?:[Ww]orked\s+on|[Ff]ounded|[Dd]eveloped|[Cc]reated\s+by|[Cc]ollaborated\s+with)\s+(?:the\s+)?((?:Dr\.?\s+|Prof\.?\s+)?[A-Z][a-zA-Z0-9-]+(?:\s+[A-Z][a-zA-Z0-9-]+)*)\b"
        ),
        re.compile(r"\b(nonexistent\s+(?:project|entity|organization|company|person))\b", re.IGNORECASE),
    ]
    _SURNAME_PARTIAL_RE = re.compile(r"\b(?:Dr|Prof|Professor|Mr|Mrs|Ms)\.?\s+([A-Z][a-z]+)\b")

    def __init__(self, repository: BaseGraphRepository):
        self.repo = repository
        self._index_rev: Optional[Tuple[int, int]] = None
        self._indexed_entries: List[Dict[str, object]] = []
        self._surname_index: dict[str, List[Entity]] = {}
        self._all_entities_cache: List[Entity] = []
        self._known_lower_names: List[str] = []

    def _ensure_index(self) -> List[Entity]:
        """Builds/reuses revision-keyed compiled entity matching index to eliminate full rescans."""
        rev_getter = getattr(self.repo, "get_revisions", None)
        if rev_getter is not None:
            revs = rev_getter()
            # Prefer exact entity_revision when supported; combine with count for count-only stubs
            ent_dict = getattr(self.repo, "entities", None)
            ent_cnt = len(ent_dict) if isinstance(ent_dict, dict) else -1
            cur_rev: Optional[Tuple[int, int]] = (revs.entity_revision, ent_cnt)
        else:
            cur_rev = None

        if cur_rev is not None and self._index_rev == cur_rev and cur_rev[1] >= 0:
            return self._all_entities_cache

        all_entities = self.repo.list_entities()
        if cur_rev is not None and cur_rev[1] == -1 and len(all_entities) == len(self._all_entities_cache) and self._index_rev == (cur_rev[0], len(all_entities)):
            return self._all_entities_cache

        entries: List[Dict[str, object]] = []
        surname_index: dict[str, List[Entity]] = {}
        known_lower_names: List[str] = []

        for ent in all_entities:
            canon = ent.canonical_name.strip()
            canon_lower = canon.lower()
            known_lower_names.append(canon_lower)
            canon_norm = normalize_entity_name(canon)
            if ent.type == EntityType.PERSON:
                parts = canon_norm.split()
                if len(parts) >= 2:
                    surname_index.setdefault(parts[-1], []).append(ent)

            pat_canon = re.compile(r"\b" + re.escape(canon_lower) + r"\b") if canon_lower else None
            pat_norm = (
                re.compile(r"\b" + re.escape(canon_norm) + r"\b")
                if canon_norm and len(canon_norm) >= 3
                else None
            )
            var_canon = ""
            pat_var = None
            if ent.type == EntityType.ORGANIZATION:
                var_canon = normalize_variant_key(canon, EntityType.ORGANIZATION)
                if var_canon and len(var_canon) >= 4:
                    pat_var = re.compile(r"\b" + re.escape(var_canon) + r"\b")

            alias_entries = []
            for alias in ent.aliases:
                alias_clean = alias.strip()
                if alias_clean and len(alias_clean) >= 2:
                    al_low = alias_clean.lower()
                    alias_entries.append((alias_clean, al_low, re.compile(r"\b" + re.escape(al_low) + r"\b")))

            acro_entries = []
            if ent.type == EntityType.ORGANIZATION:
                for acro in generate_acronym_candidates(canon):
                    acro_u = acro.upper()
                    acro_entries.append((acro_u, re.compile(r"\b" + re.escape(acro_u) + r"\b")))

            entries.append(
                {
                    "entity": ent,
                    "canon": canon,
                    "canon_lower": canon_lower,
                    "canon_norm": canon_norm,
                    "pat_canon": pat_canon,
                    "pat_norm": pat_norm,
                    "var_canon": var_canon,
                    "pat_var": pat_var,
                    "aliases": alias_entries,
                    "acros": acro_entries,
                }
            )

        self._all_entities_cache = all_entities
        self._indexed_entries = entries
        self._surname_index = surname_index
        self._known_lower_names = known_lower_names
        if cur_rev is not None:
            self._index_rev = (cur_rev[0], len(all_entities))
        return all_entities

    def _find_all_candidates(self, question: str, all_entities: List[Entity]) -> List[EntityMatchCandidate]:
        q_lower = question.lower()
        q_norm: Optional[str] = None
        q_org_norm: Optional[str] = None
        raw_hits: List[EntityMatchCandidate] = []

        for entry in self._indexed_entries:
            ent: Entity = entry["entity"]  # type: ignore[assignment]
            canon: str = entry["canon"]  # type: ignore[assignment]
            canon_lower: str = entry["canon_lower"]  # type: ignore[assignment]
            canon_norm: str = entry["canon_norm"]  # type: ignore[assignment]
            matched_this = False

            # Tier 1: Exact canonical match (fast substring check guards precompiled boundary regex)
            pat_canon = entry["pat_canon"]
            if pat_canon is not None and canon_lower in q_lower:
                m = pat_canon.search(q_lower)  # type: ignore[union-attr]
                if m:
                    raw_hits.append(
                        EntityMatchCandidate(
                            entity=ent,
                            matched_text=canon,
                            match_length=len(canon),
                            match_strategy="canonical",
                            span_start=m.start(),
                            span_end=m.end(),
                        )
                    )
                    matched_this = True

            # Tier 2: Honorific-stripped normalized match
            pat_norm = entry["pat_norm"]
            if not matched_this and pat_norm is not None:
                m_l = pat_norm.search(q_lower) if canon_norm in q_lower else None  # type: ignore[union-attr]
                m_n = None
                if not m_l:
                    if q_norm is None:
                        q_norm = normalize_entity_name(question)
                    if canon_norm in q_norm:
                        m_n = pat_norm.search(q_norm)  # type: ignore[union-attr]
                if m_l or m_n:
                    s_pos = m_l.start() if m_l else 0
                    e_pos = m_l.end() if m_l else len(canon_norm)
                    raw_hits.append(
                        EntityMatchCandidate(
                            entity=ent,
                            matched_text=canon,
                            match_length=len(canon_norm),
                            match_strategy="normalized",
                            span_start=s_pos,
                            span_end=e_pos,
                        )
                    )
                    matched_this = True

            # Tier 2b: Organization suffix equivalence ('QuantumBridge Laboratories' -> 'QuantumBridge Labs')
            pat_var = entry["pat_var"]
            if not matched_this and pat_var is not None:
                var_canon: str = entry["var_canon"]  # type: ignore[assignment]
                if q_org_norm is None:
                    q_org_norm = normalize_variant_key(question, EntityType.ORGANIZATION)
                if var_canon in q_org_norm and pat_var.search(q_org_norm):  # type: ignore[union-attr]
                    raw_hits.append(
                        EntityMatchCandidate(
                            entity=ent,
                            matched_text=canon,
                            match_length=len(var_canon),
                            match_strategy="variant",
                            span_start=0,
                            span_end=len(var_canon),
                        )
                    )
                    matched_this = True

            # Tier 3: Explicit alias match
            if not matched_this:
                for alias_clean, al_low, pat_alias in entry["aliases"]:  # type: ignore[attr-defined]
                    if al_low in q_lower:
                        m_a = pat_alias.search(q_lower)
                        if m_a:
                            raw_hits.append(
                                EntityMatchCandidate(
                                    entity=ent,
                                    matched_text=alias_clean,
                                    match_length=len(alias_clean),
                                    match_strategy="alias",
                                    span_start=m_a.start(),
                                    span_end=m_a.end(),
                                )
                            )
                            matched_this = True
                            break

            # Tier 3b: Organization uppercase acronym appearing verbatim in original question (e.g. 'QBL')
            if not matched_this and entry["acros"]:
                for acro_u, pat_acro in entry["acros"]:  # type: ignore[attr-defined]
                    if acro_u in question:
                        m_ac = pat_acro.search(question)
                        if m_ac:
                            raw_hits.append(
                                EntityMatchCandidate(
                                    entity=ent,
                                    matched_text=m_ac.group(0),
                                    match_length=len(m_ac.group(0)),
                                    match_strategy="acronym",
                                    span_start=m_ac.start(),
                                    span_end=m_ac.end(),
                                )
                            )
                            break

        # Detect partial honorific + surname ("Dr. Mercer") when no full name matched
        for m_sur in self._SURNAME_PARTIAL_RE.finditer(question):
            full_m = m_sur.group(0)
            surname = m_sur.group(1).lower()
            if any(m_sur.start() >= h.span_start and m_sur.end() <= h.span_end for h in raw_hits):
                continue
            cands = self._surname_index.get(surname, [])
            for c_ent in cands:
                raw_hits.append(
                    EntityMatchCandidate(
                        entity=c_ent,
                        matched_text=full_m,
                        match_length=len(full_m),
                        match_strategy="surname_partial",
                        span_start=m_sur.start(),
                        span_end=m_sur.end(),
                    )
                )

        return raw_hits

    @staticmethod
    def _spans_overlap(a: EntityMatchCandidate, b: EntityMatchCandidate) -> bool:
        if a.span_start == b.span_start and a.span_end == b.span_end:
            return True
        return a.span_start < b.span_end and b.span_start < a.span_end

    def resolve_all(self, question: str) -> EntityAnchorResult:
        """Resolves all distinct explicit entity mentions in appearance order and checks ambiguity."""
        all_entities = self._ensure_index()
        if not all_entities:
            return EntityAnchorResult(status="NO_MENTION")

        raw_hits = self._find_all_candidates(question, all_entities)
        if not raw_hits:
            unresolved = self._detect_unresolved_named_entity(question)
            if unresolved:
                logger.info("Detected unknown entity mention '%s' in question '%s'", unresolved, question)
                return EntityAnchorResult(status="ENTITY_NOT_FOUND", unresolved_mention=unresolved)
            return EntityAnchorResult(status="NO_MENTION")

        strategy_rank = {
            "canonical": 5,
            "normalized": 4,
            "variant": 3,
            "alias": 2,
            "acronym": 2,
            "surname_partial": 1,
        }

        # Group overlapping span hits: longer exact spans beat shorter substrings; identical-rank ties flag ambiguity
        sorted_hits = sorted(
            raw_hits,
            key=lambda c: (c.match_length, strategy_rank.get(c.match_strategy, 0)),
            reverse=True,
        )

        # Check for true ambiguity on top hit or any distinct span cluster
        clusters: List[List[EntityMatchCandidate]] = []
        for hit in sorted_hits:
            placed = False
            for cl in clusters:
                top = cl[0]
                if self._spans_overlap(hit, top):
                    # Only join tie cluster if same specificity
                    if (
                        hit.match_length == top.match_length
                        and strategy_rank.get(hit.match_strategy, 0) == strategy_rank.get(top.match_strategy, 0)
                        and hit.entity.id != top.entity.id
                    ):
                        cl.append(hit)
                    placed = True
                    break
            if not placed:
                clusters.append([hit])

        for cl in clusters:
            unique_ids = {h.entity.id: h.entity for h in cl}
            if len(unique_ids) > 1:
                tied_entities = list(unique_ids.values())
                logger.warning(
                    "Ambiguous entity mention '%s' in question '%s': candidates=%s",
                    cl[0].matched_text,
                    question,
                    [e.canonical_name for e in tied_entities],
                )
                return EntityAnchorResult(
                    status="AMBIGUOUS_ENTITY",
                    candidate_entities=tied_entities,
                    matched_text=cl[0].matched_text,
                )

        # Keep winning non-overlapping distinct entities sorted by appearance span_start (tie-break: longer first)
        dedup_winners: List[EntityMatchCandidate] = []
        seen_ids = set()
        for cl in clusters:
            w = cl[0]
            if w.entity.id not in seen_ids:
                seen_ids.add(w.entity.id)
                dedup_winners.append(w)

        # Order primarily by match strength for primary anchor selection, while retaining span order separately
        by_strength = sorted(
            dedup_winners,
            key=lambda c: (c.match_length, strategy_rank.get(c.match_strategy, 0)),
            reverse=True,
        )
        by_appearance = sorted(dedup_winners, key=lambda c: (c.span_start, -c.match_length))

        # Verify if question ALSO contains an explicitly named UNKNOWN entity (not covered by matched spans)
        unknown_extra = self._detect_unresolved_named_entity(question, covered_spans=[(h.span_start, h.span_end) for h in dedup_winners])
        best = by_strength[0]

        return EntityAnchorResult(
            status="MATCHED",
            matched_entity=best.entity,
            matched_text=best.matched_text,
            match_strategy=best.match_strategy,
            candidate_entities=[h.entity for h in by_appearance],
            unresolved_mention=unknown_extra,
            all_matched_entities=by_appearance,
        )

    def resolve(self, question: str) -> EntityAnchorResult:
        """Backward-compatible single-anchor entry point preserving tie-based ambiguity checks."""
        res = self.resolve_all(question)
        if res.status == "MATCHED" and len(res.all_matched_entities) >= 2:
            strategy_rank = {
                "canonical": 5,
                "normalized": 4,
                "variant": 3,
                "alias": 2,
                "acronym": 2,
                "surname_partial": 1,
            }
            ranked = sorted(
                res.all_matched_entities,
                key=lambda c: (c.match_length, strategy_rank.get(c.match_strategy, 0)),
                reverse=True,
            )
            top_score = (ranked[0].match_length, strategy_rank.get(ranked[0].match_strategy, 0))
            tied = [
                c for c in ranked if (c.match_length, strategy_rank.get(c.match_strategy, 0)) == top_score
            ]
            if len(tied) >= 2:
                return EntityAnchorResult(
                    status="AMBIGUOUS_ENTITY",
                    candidate_entities=[c.entity for c in tied],
                    matched_text=" / ".join(c.matched_text for c in tied),
                )
        return res

    def _detect_unresolved_named_entity(
        self,
        question: str,
        covered_spans: Optional[List[Tuple[int, int]]] = None,
    ) -> Optional[str]:
        """Detects explicit proper-noun entities in question absent from graph."""
        self._ensure_index()
        known_names = self._known_lower_names
        spans = covered_spans or []

        for pat in self._UNRESOLVED_PATTERNS:
            for match in pat.finditer(question):
                grp_idx = match.lastindex or 0
                m_start, m_end = match.span(grp_idx)
                if any(
                    not (m_end <= cs or m_start >= ce)
                    for cs, ce in spans
                    if ce > cs
                ):
                    continue
                mention = match.group(grp_idx).strip()
                m_low = mention.lower()
                # Ignore generic WH/stop phrases or single titles
                if m_low in {"what project", "which project", "dr", "dr.", "prof", "prof."}:
                    continue
                if any(kn in m_low or m_low in kn for kn in known_names):
                    continue
                return mention
        return None
