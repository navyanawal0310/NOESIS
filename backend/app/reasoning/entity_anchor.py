"""Entity-Anchored Query Compilation (EAQC / ASQC) Multi-Entity Mention Resolver."""

import logging
import re
from dataclasses import dataclass, field
from typing import List, Optional, Tuple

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

    def __init__(self, repository: BaseGraphRepository):
        self.repo = repository

    def _find_all_candidates(self, question: str, all_entities: List[Entity]) -> List[EntityMatchCandidate]:
        q_lower = question.lower()
        q_norm = normalize_entity_name(question)
        raw_hits: List[EntityMatchCandidate] = []

        # Track surnames across PERSON entities for ambiguous honorific+surname detection ("Dr. Mercer")
        surname_index: dict[str, List[Entity]] = {}
        for ent in all_entities:
            if ent.type == EntityType.PERSON:
                parts = normalize_entity_name(ent.canonical_name).split()
                if len(parts) >= 2:
                    surname_index.setdefault(parts[-1], []).append(ent)

        for ent in all_entities:
            canon = ent.canonical_name.strip()
            canon_lower = canon.lower()
            canon_norm = normalize_entity_name(canon)
            matched_this = False

            # Tier 1: Exact canonical match
            pat_canon = r"\b" + re.escape(canon_lower) + r"\b"
            m = re.search(pat_canon, q_lower)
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
            if not matched_this and canon_norm and len(canon_norm) >= 3:
                pat_norm = r"\b" + re.escape(canon_norm) + r"\b"
                m_l = re.search(pat_norm, q_lower)
                m_n = re.search(pat_norm, q_norm) if not m_l else None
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
            if not matched_this and ent.type == EntityType.ORGANIZATION:
                var_canon = normalize_variant_key(canon, EntityType.ORGANIZATION)
                if var_canon and len(var_canon) >= 4:
                    q_org_norm = normalize_variant_key(question, EntityType.ORGANIZATION)
                    if re.search(r"\b" + re.escape(var_canon) + r"\b", q_org_norm):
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
                for alias in ent.aliases:
                    alias_clean = alias.strip()
                    if not alias_clean or len(alias_clean) < 2:
                        continue
                    pat_alias = r"\b" + re.escape(alias_clean.lower()) + r"\b"
                    m_a = re.search(pat_alias, q_lower)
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
            if not matched_this and ent.type == EntityType.ORGANIZATION:
                for acro in generate_acronym_candidates(canon):
                    pat_acro = r"\b" + re.escape(acro.upper()) + r"\b"
                    m_ac = re.search(pat_acro, question)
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
        for m_sur in re.finditer(r"\b(?:Dr|Prof|Professor|Mr|Mrs|Ms)\.?\s+([A-Z][a-z]+)\b", question):
            full_m = m_sur.group(0)
            surname = m_sur.group(1).lower()
            if any(m_sur.start() >= h.span_start and m_sur.end() <= h.span_end for h in raw_hits):
                continue
            cands = surname_index.get(surname, [])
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
        all_entities = self.repo.list_entities()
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
        patterns = [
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
        known_entities = self.repo.list_entities()
        spans = covered_spans or []

        for pat in patterns:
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
                # Ignore generic WH/stop phrases or single titles
                if mention.lower() in {"what project", "which project", "dr", "dr.", "prof", "prof."}:
                    continue
                if any(
                    ent.canonical_name.lower() in mention.lower() or mention.lower() in ent.canonical_name.lower()
                    for ent in known_entities
                ):
                    continue
                return mention
        return None
