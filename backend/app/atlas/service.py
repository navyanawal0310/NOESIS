"""Deterministic Knowledge Atlas Analytics, Path Finder, Comparison, Timeline & Matrix Service."""

from __future__ import annotations

from collections import deque
from typing import Any, Dict, List, Optional, Set, Tuple

from backend.app.atlas.models import (
    AtlasPathResponse,
    AtlasPathResult,
    AtlasPathSegment,
    EntityComparisonResponse,
    EntityCoverageMetrics,
    EntityProfileResponse,
    EvidenceCoverageResponse,
    EvolutionResponse,
    MatrixResponse,
    TimelineEventItem,
    TimelineResponse,
)
from backend.app.discovery.engine import DeterministicDiscoveryEngine
from backend.app.evidence.classification import EvidenceAssessment, classify_claim_evidence
from backend.app.evidence.dependency import SourceDependencyAnalyzer
from backend.app.graph.base import BaseGraphRepository
from backend.app.ontology.models import Claim, Document, Entity, Evidence, EvidenceClassification, Polarity
from backend.app.ontology.temporal import extract_year_bounds, normalize_temporal_expression, temporal_scope_satisfies
from backend.app.reasoning.models import StructuredQueryPlan, TraversalStep

_PREDICATE_TO_EVENT_CATEGORY: Dict[str, str] = {
    "FOUNDED": "founding",
    "DEVELOPED": "development",
    "EMPLOYED_BY": "employment",
    "ACQUIRED": "acquisition",
    "AUTHORED": "publication",
    "PUBLISHED": "publication",
    "FUNDED": "funding",
    "COLLABORATED_WITH": "collaboration",
    "WORKED_ON": "collaboration",
}


class AtlasAnalyticsService:
    """Revision-aware analytical engine backing Knowledge Atlas 2.0 & Timeline."""

    def __init__(
        self,
        repository: BaseGraphRepository,
        discovery_engine: Optional[DeterministicDiscoveryEngine] = None,
    ):
        self.repo = repository
        self.discovery_engine = discovery_engine or DeterministicDiscoveryEngine(repository=repository)
        self.dep_analyzer = SourceDependencyAnalyzer()
        self._coverage_cache: Dict[str, EvidenceCoverageResponse] = {}
        self._evolution_history_by_repo: Dict[int, List[Dict[str, Any]]] = {}

    def _current_revision(self) -> str:
        rev = self.repo.get_revisions()
        if any(
            (
                rev.entity_revision,
                rev.claim_revision,
                rev.evidence_revision,
                rev.document_revision,
                rev.contradiction_revision,
            )
        ):
            return rev.global_revision
        return f"e{len(self.repo.list_entities())}_c{len(self.repo.list_claims())}_d{len(self.repo.list_documents())}"

    def _classify_claims_map(
        self,
    ) -> Tuple[
        Dict[str, Entity],
        Dict[str, Document],
        Dict[str, Claim],
        Dict[str, List[Evidence]],
        Dict[str, List[EvidenceAssessment]],
    ]:
        entities = self.repo.list_entities()
        claims = self.repo.list_claims()
        docs = self.repo.list_documents()
        entities_by_id = {e.id: e for e in entities}
        docs_by_id = {d.id: d for d in docs}
        claims_by_id = {c.id: c for c in claims}
        names_map = {e.id: [e.canonical_name, *e.aliases] for e in entities}

        ev_by_claim: Dict[str, List[Evidence]] = {}
        assess_by_claim: Dict[str, List[EvidenceAssessment]] = {}
        for c in claims:
            evs = self.repo.get_evidence_for_claim(c.id)
            ev_by_claim[c.id] = evs
            assess_by_claim[c.id] = classify_claim_evidence(
                claim=c,
                evidence_list=evs,
                docs_by_id=docs_by_id,
                entity_names_map=names_map,
            )
        return entities_by_id, docs_by_id, claims_by_id, ev_by_claim, assess_by_claim

    @staticmethod
    def _classify_coverage_category(
        sup_docs_count: int,
        dep_groups_count: int,
        conflicts_count: int,
        eligible_ev_count: int,
    ) -> str:
        if conflicts_count > 0:
            return "Conflicting evidence"
        if eligible_ev_count == 0 or sup_docs_count == 0:
            return "Insufficient evidence"
        if dep_groups_count >= 2 or sup_docs_count >= 2:
            return "Multiple supporting sources"
        return "Single-source support"

    def get_evidence_coverage(self) -> EvidenceCoverageResponse:
        rev = self._current_revision()
        if rev in self._coverage_cache:
            return self._coverage_cache[rev]

        entities_by_id, docs_by_id, claims_by_id, ev_by_claim, assess_by_claim = self._classify_claims_map()

        claim_cov: Dict[str, Dict[str, Any]] = {}
        for cid, claim in claims_by_id.items():
            assesses = assess_by_claim[cid]
            evs = ev_by_claim[cid]
            sup_ev_ids = {a.evidence_id for a in assesses if a.eligible_for_positive_reasoning}
            sup_evs = [ev for ev in evs if ev.id in sup_ev_ids]
            doc_ids = sorted({ev.document_id for ev in sup_evs})
            sup_docs = [docs_by_id[did] for did in doc_ids if did in docs_by_id]
            dep = (
                self.dep_analyzer.analyze_documents(sup_docs, sup_evs)
                if sup_docs
                else None
            )
            uncertain_cnt = sum(
                1
                for a in assesses
                if a.classification in (EvidenceClassification.UNCERTAIN, EvidenceClassification.ATTRIBUTED)
            )
            conflict_cnt = len(claim.contradiction_ids) + (1 if claim.polarity == Polarity.NEGATED else 0)
            dep_groups = dep.estimated_independent_source_groups if dep else 0
            cat = self._classify_coverage_category(
                sup_docs_count=len(doc_ids),
                dep_groups_count=dep_groups,
                conflicts_count=conflict_cnt,
                eligible_ev_count=len(sup_evs),
            )
            claim_cov[cid] = {
                "claim_id": cid,
                "supporting_evidence_count": len(sup_evs),
                "unique_supporting_documents": len(doc_ids),
                "estimated_independent_source_groups": dep_groups,
                "conflicting_evidence_count": conflict_cnt,
                "uncertain_evidence_count": uncertain_cnt,
                "coverage_category": cat,
            }

        entity_cov: Dict[str, EntityCoverageMetrics] = {}
        cat_counts: Dict[str, int] = {
            "Multiple supporting sources": 0,
            "Single-source support": 0,
            "Conflicting evidence": 0,
            "Insufficient evidence": 0,
        }

        for eid in entities_by_id:
            rel_claims = [c for c in claims_by_id.values() if c.subject_id == eid or c.object_id == eid]
            sup_evs: List[Evidence] = []
            doc_set: Set[str] = set()
            conflict_cnt = 0
            uncertain_cnt = 0
            sup_claim_cnt = 0

            for c in rel_claims:
                assesses = assess_by_claim[c.id]
                sup_ids = {a.evidence_id for a in assesses if a.eligible_for_positive_reasoning}
                if sup_ids and c.polarity == Polarity.AFFIRMED:
                    sup_claim_cnt += 1
                for ev in ev_by_claim[c.id]:
                    if ev.id in sup_ids:
                        sup_evs.append(ev)
                        doc_set.add(ev.document_id)
                if c.contradiction_ids or c.polarity == Polarity.NEGATED:
                    conflict_cnt += 1
                if any(
                    a.classification in (EvidenceClassification.UNCERTAIN, EvidenceClassification.ATTRIBUTED)
                    for a in assesses
                ):
                    uncertain_cnt += 1

            sup_docs = [docs_by_id[did] for did in sorted(doc_set) if did in docs_by_id]
            dep = self.dep_analyzer.analyze_documents(sup_docs, sup_evs) if sup_docs else None
            dep_groups = dep.estimated_independent_source_groups if dep else 0
            cat = self._classify_coverage_category(
                sup_docs_count=len(doc_set),
                dep_groups_count=dep_groups,
                conflicts_count=conflict_cnt,
                eligible_ev_count=len(sup_evs),
            )
            cat_counts[cat] = cat_counts.get(cat, 0) + 1
            entity_cov[eid] = EntityCoverageMetrics(
                entity_id=eid,
                supporting_claim_count=sup_claim_cnt,
                eligible_evidence_count=len(sup_evs),
                unique_supporting_documents=len(doc_set),
                estimated_independent_source_groups=dep_groups,
                conflicting_evidence_count=conflict_cnt,
                uncertain_claims_count=uncertain_cnt,
                coverage_category=cat,
            )

        res = EvidenceCoverageResponse(
            entity_coverage=entity_cov,
            claim_coverage=claim_cov,
            category_counts=cat_counts,
            limitations=[
                "Evidence availability measures indexed support and dependency counts within stored corpus documents and does not establish absolute factual truth."
            ],
            graph_revision=rev,
        )
        self._coverage_cache.clear()
        self._coverage_cache[rev] = res
        return res

    def get_entity_profile(self, entity_id: str) -> Optional[EntityProfileResponse]:
        ent = self.repo.get_entity(entity_id)
        if ent is None:
            return None

        entities_by_id, docs_by_id, claims_by_id, ev_by_claim, assess_by_claim = self._classify_claims_map()
        coverage_resp = self.get_evidence_coverage()
        entity_cov = coverage_resp.entity_coverage.get(
            entity_id,
            EntityCoverageMetrics(
                entity_id=entity_id,
                coverage_category="Insufficient evidence",
            ),
        )

        rel_claims = [
            c
            for c in claims_by_id.values()
            if c.subject_id == entity_id or c.object_id == entity_id
        ]
        connected_by_type: Dict[str, List[Dict[str, Any]]] = {}
        relationships: List[Dict[str, Any]] = []
        ev_map: Dict[str, Evidence] = {}
        doc_ids: Set[str] = set()
        temporal_items: List[Dict[str, Any]] = []
        conflicting: List[Dict[str, Any]] = []
        seen_neighbors: Set[Tuple[str, str, str]] = set()

        for c in sorted(rel_claims, key=lambda x: (-x.confidence, x.id)):
            is_out = c.subject_id == entity_id
            other_id = c.object_id if is_out else c.subject_id
            other = entities_by_id.get(other_id)
            evs = ev_by_claim.get(c.id, [])
            assesses = assess_by_claim.get(c.id, [])
            is_eligible = c.polarity == Polarity.AFFIRMED and any(
                a.eligible_for_positive_reasoning for a in assesses
            )
            is_disputed = bool(c.contradiction_ids) or c.polarity == Polarity.NEGATED

            for ev in evs:
                ev_map[ev.id] = ev
                doc_ids.add(ev.document_id)

            relationships.append(
                {
                    "claim_id": c.id,
                    "predicate": c.predicate,
                    "direction": "outgoing" if is_out else "incoming",
                    "polarity": c.polarity.value,
                    "temporal_scope": c.temporal_scope,
                    "modality": c.modality,
                    "is_eligible_positive": is_eligible,
                    "is_disputed": is_disputed,
                    "evidence_count": len(evs),
                    "document_ids": sorted({ev.document_id for ev in evs}),
                    "neighbor": (
                        {
                            "id": other.id,
                            "canonical_name": other.canonical_name,
                            "type": other.type.value,
                        }
                        if other
                        else {"id": other_id, "canonical_name": other_id, "type": "CONCEPT"}
                    ),
                }
            )

            if is_disputed:
                conflicting.append(
                    {
                        "claim_id": c.id,
                        "predicate": c.predicate,
                        "polarity": c.polarity.value,
                        "temporal_scope": c.temporal_scope,
                        "neighbor_name": other.canonical_name if other else other_id,
                        "contradiction_ids": c.contradiction_ids,
                        "quotes": [ev.quote for ev in evs[:2]],
                    }
                )

            if c.temporal_scope:
                norm_t = normalize_temporal_expression(c.temporal_scope)
                temporal_items.append(
                    {
                        "claim_id": c.id,
                        "predicate": c.predicate,
                        "raw_date": c.temporal_scope,
                        "start_year": norm_t.start_year if norm_t else None,
                        "end_year": norm_t.end_year if norm_t else None,
                        "neighbor_name": other.canonical_name if other else other_id,
                        "direction": "outgoing" if is_out else "incoming",
                    }
                )

            if other:
                key = (other.id, c.predicate, "out" if is_out else "in")
                if key not in seen_neighbors:
                    seen_neighbors.add(key)
                    bucket = other.type.value
                    connected_by_type.setdefault(bucket, []).append(
                        {
                            "id": other.id,
                            "canonical_name": other.canonical_name,
                            "type": other.type.value,
                            "predicate": c.predicate,
                            "direction": "outgoing" if is_out else "incoming",
                            "claim_id": c.id,
                            "is_disputed": is_disputed,
                        }
                    )

        temporal_items.sort(key=lambda item: (item["start_year"] or 9999, item["predicate"]))

        disc_resp = self.discovery_engine.discover(entity_id=entity_id, limit=10)
        comm_match = next(
            (
                cm.model_dump()
                for cm in disc_resp.communities
                if any(m["id"] == entity_id for m in cm.member_entities)
            ),
            None,
        )

        sup_docs = [
            {
                "id": docs_by_id[did].id,
                "title": docs_by_id[did].title,
                "source_type": docs_by_id[did].source_type,
                "publication_date": docs_by_id[did].publication_date,
            }
            for did in sorted(doc_ids)
            if did in docs_by_id
        ]

        return EntityProfileResponse(
            entity=ent.model_dump(),
            aliases=list(ent.aliases),
            connected_by_type=connected_by_type,
            relationships=relationships,
            supporting_documents=sup_docs,
            evidence_records=[ev.model_dump() for ev in ev_map.values()],
            temporal_history=temporal_items,
            conflicting_claims=conflicting,
            relevant_discoveries=[d.model_dump() for d in disc_resp.discoveries[:6]],
            community=comm_match,
            coverage=entity_cov,
            limitations=[
                "Entity attributes, relationships, and timelines reflect only records extracted from the indexed corpus."
            ],
            graph_revision=coverage_resp.graph_revision,
        )

    def find_paths(
        self,
        start_id: str,
        end_id: str,
        max_hops: int = 3,
        require_eligible: bool = True,
        excluded_document_ids: Optional[List[str]] = None,
        temporal_constraint: Optional[str] = None,
        max_paths: int = 12,
    ) -> Optional[AtlasPathResponse]:
        start_ent = self.repo.get_entity(start_id)
        end_ent = self.repo.get_entity(end_id)
        if start_ent is None or end_ent is None:
            return None

        entities_by_id, docs_by_id, claims_by_id, ev_by_claim, assess_by_claim = self._classify_claims_map()
        excluded_set = set(excluded_document_ids or [])
        rev = self._current_revision()

        # Adjacency across ALL claims, annotating per-claim evidence eligibility under current constraints
        adj: Dict[str, List[Tuple[Claim, str, str, bool, List[Evidence]]]] = {}
        for c in claims_by_id.values():
            if temporal_constraint and not temporal_scope_satisfies(c.temporal_scope, temporal_constraint):
                continue
            evs = [ev for ev in ev_by_claim.get(c.id, []) if ev.document_id not in excluded_set]
            if excluded_set and not evs and c.evidence_ids:
                continue
            assesses = [a for a in assess_by_claim.get(c.id, []) if any(ev.id == a.evidence_id for ev in evs)]
            is_eligible_pos = c.polarity == Polarity.AFFIRMED and any(
                a.eligible_for_positive_reasoning for a in assesses
            )
            if require_eligible and not is_eligible_pos:
                continue
            adj.setdefault(c.subject_id, []).append((c, c.object_id, "outgoing", is_eligible_pos, evs))
            adj.setdefault(c.object_id, []).append((c, c.subject_id, "incoming", is_eligible_pos, evs))

        for k in adj:
            adj[k].sort(key=lambda t: (-int(t[3]), -t[0].confidence, t[0].id))

        # Bounded BFS by hop depth so shortest paths appear first cleanly
        bfs_queue: deque[Tuple[str, List[Tuple[str, Claim, str, str, bool, List[Evidence]]]]] = deque([(start_id, [])])
        raw_paths: List[List[Tuple[str, Claim, str, str, bool, List[Evidence]]]] = []
        search_truncated = False
        expansions = 0
        max_expansions = 2500

        while bfs_queue:
            curr_id, steps = bfs_queue.popleft()
            if len(steps) >= max_hops:
                continue
            expansions += 1
            if expansions > max_expansions:
                search_truncated = True
                break

            visited = {start_id} | {s[2] for s in steps}
            for clm, nxt_id, direction, elig, evs in adj.get(curr_id, []):
                if nxt_id in visited:
                    continue
                nxt_steps = steps + [(curr_id, clm, nxt_id, direction, elig, evs)]
                if nxt_id == end_id:
                    raw_paths.append(nxt_steps)
                    if len(raw_paths) >= max_paths:
                        search_truncated = True
                        break
                elif len(nxt_steps) < max_hops:
                    bfs_queue.append((nxt_id, nxt_steps))
            if len(raw_paths) >= max_paths:
                break

        results: List[AtlasPathResult] = []
        for idx, steps in enumerate(raw_paths):
            segments: List[AtlasPathSegment] = []
            path_docs: Set[str] = set()
            path_evs: List[Evidence] = []
            conflict_ids: Set[str] = set()
            all_eligible = True
            all_outgoing = True

            for u, clm, v, direction, elig, evs in steps:
                u_ent = entities_by_id[u]
                v_ent = entities_by_id[v]
                if not elig:
                    all_eligible = False
                if direction != "outgoing":
                    all_outgoing = False
                if clm.contradiction_ids:
                    conflict_ids.update(clm.contradiction_ids)
                for ev in evs:
                    path_docs.add(ev.document_id)
                    path_evs.append(ev)
                segments.append(
                    AtlasPathSegment(
                        from_entity_id=u,
                        from_entity_name=u_ent.canonical_name,
                        from_entity_type=u_ent.type.value,
                        to_entity_id=v,
                        to_entity_name=v_ent.canonical_name,
                        to_entity_type=v_ent.type.value,
                        claim_id=clm.id,
                        predicate=clm.predicate,
                        direction=direction,
                        polarity=clm.polarity.value,
                        temporal_scope=clm.temporal_scope,
                        is_eligible_positive=elig,
                        is_disputed=bool(clm.contradiction_ids) or clm.polarity == Polarity.NEGATED,
                        evidence_records=[e.model_dump() for e in evs],
                        document_ids=sorted({e.document_id for e in evs}),
                    )
                )

            sup_docs_objs = [docs_by_id[did] for did in sorted(path_docs) if did in docs_by_id]
            dep = self.dep_analyzer.analyze_documents(sup_docs_objs, path_evs) if sup_docs_objs else None

            if not all_eligible:
                epistemic_label = "Exploratory Link (Contains Ineligible/Uncertain Claims)"
            elif all_outgoing:
                epistemic_label = "Supported Directed Conclusion"
            else:
                epistemic_label = "Supported Bidirectional Reasoning Path"

            entity_seq = [
                {
                    "id": start_ent.id,
                    "canonical_name": start_ent.canonical_name,
                    "type": start_ent.type.value,
                }
            ] + [
                {
                    "id": s.to_entity_id,
                    "canonical_name": s.to_entity_name,
                    "type": s.to_entity_type,
                }
                for s in segments
            ]

            plan = (
                StructuredQueryPlan(
                    start_entity=start_ent.id,
                    target_entity_id=end_ent.id,
                    steps=[
                        TraversalStep(
                            predicate=s.predicate,
                            direction=s.direction,  # type: ignore[arg-type]
                            target_type=entities_by_id[s.to_entity_id].type,
                        )
                        for s in segments
                    ],
                    return_type=end_ent.type,
                    max_hops=len(segments),
                    excluded_document_ids=list(excluded_set),
                    temporal_constraint=temporal_constraint,
                ).model_dump()
                if all_eligible
                else None
            )

            results.append(
                AtlasPathResult(
                    path_index=idx,
                    hop_count=len(segments),
                    is_supported_conclusion=all_eligible,
                    is_directed_valid=all_eligible and all_outgoing,
                    epistemic_label=epistemic_label,
                    entity_sequence=entity_seq,
                    segments=segments,
                    supporting_document_ids=sorted(path_docs),
                    conflict_claim_ids=sorted(conflict_ids),
                    source_dependency_summary=dep.model_dump() if dep else {},
                    structured_plan=plan,
                )
            )

        shortest_supported = next((p for p in results if p.is_supported_conclusion), None)
        return AtlasPathResponse(
            start_entity=start_ent.model_dump(),
            end_entity=end_ent.model_dump(),
            shortest_supported_path=shortest_supported,
            paths=results,
            analysis_completeness="truncated_search" if search_truncated else "complete",
            limitations=[
                "Exploratory graph connections traversing undirected or uncertain claims are explicitly distinguished from supported positive conclusions."
            ],
            graph_revision=rev,
        )

    def compare_entities(self, entity_a_id: str, entity_b_id: str) -> Optional[EntityComparisonResponse]:
        ent_a = self.repo.get_entity(entity_a_id)
        ent_b = self.repo.get_entity(entity_b_id)
        if ent_a is None or ent_b is None:
            return None

        entities_by_id, docs_by_id, claims_by_id, ev_by_claim, _ = self._classify_claims_map()
        coverage_resp = self.get_evidence_coverage()
        cov_a = coverage_resp.entity_coverage.get(
            entity_a_id, EntityCoverageMetrics(entity_id=entity_a_id, coverage_category="Insufficient evidence")
        )
        cov_b = coverage_resp.entity_coverage.get(
            entity_b_id, EntityCoverageMetrics(entity_id=entity_b_id, coverage_category="Insufficient evidence")
        )

        def collect(eid: str) -> Tuple[Dict[str, List[Dict[str, Any]]], Set[str], List[Dict[str, Any]], Set[str], Set[str]]:
            nbrs: Dict[str, List[Dict[str, Any]]] = {}
            docs: Set[str] = set()
            conflicts: List[Dict[str, Any]] = []
            preds: Set[str] = set()
            t_scopes: Set[str] = set()
            for c in claims_by_id.values():
                if c.subject_id != eid and c.object_id != eid:
                    continue
                preds.add(c.predicate)
                if c.temporal_scope:
                    t_scopes.add(c.temporal_scope)
                other_id = c.object_id if c.subject_id == eid else c.subject_id
                other = entities_by_id.get(other_id)
                evs = ev_by_claim.get(c.id, [])
                for ev in evs:
                    docs.add(ev.document_id)
                is_disputed = bool(c.contradiction_ids) or c.polarity == Polarity.NEGATED
                if is_disputed:
                    conflicts.append(
                        {
                            "claim_id": c.id,
                            "predicate": c.predicate,
                            "polarity": c.polarity.value,
                            "neighbor": other.canonical_name if other else other_id,
                        }
                    )
                nbrs.setdefault(other_id, []).append(
                    {
                        "id": other_id,
                        "canonical_name": other.canonical_name if other else other_id,
                        "type": other.type.value if other else "CONCEPT",
                        "predicate": c.predicate,
                        "direction": "outgoing" if c.subject_id == eid else "incoming",
                        "claim_id": c.id,
                        "is_disputed": is_disputed,
                    }
                )
            return nbrs, docs, conflicts, preds, t_scopes

        nbrs_a, docs_a, conf_a, preds_a, scopes_a = collect(entity_a_id)
        nbrs_b, docs_b, conf_b, preds_b, scopes_b = collect(entity_b_id)

        shared_ids = set(nbrs_a.keys()) & set(nbrs_b.keys())
        # Exclude comparing entity A or B directly from shared neighbors (put direct links in direct_links_between)
        shared_ids -= {entity_a_id, entity_b_id}
        only_a_ids = (set(nbrs_a.keys()) - shared_ids) - {entity_b_id}
        only_b_ids = (set(nbrs_b.keys()) - shared_ids) - {entity_a_id}

        shared_neighbors = [
            {
                "id": nid,
                "canonical_name": entities_by_id[nid].canonical_name if nid in entities_by_id else nid,
                "type": entities_by_id[nid].type.value if nid in entities_by_id else "CONCEPT",
                "links_from_a": nbrs_a[nid],
                "links_from_b": nbrs_b[nid],
            }
            for nid in sorted(shared_ids)
        ]
        unique_to_a = [item for nid in sorted(only_a_ids) for item in nbrs_a[nid]]
        unique_to_b = [item for nid in sorted(only_b_ids) for item in nbrs_b[nid]]

        direct_between = [
            item
            for item in (nbrs_a.get(entity_b_id, []) + nbrs_b.get(entity_a_id, []))
        ]
        # Deduplicate direct_between by claim_id
        seen_direct: Set[str] = set()
        direct_unique: List[Dict[str, Any]] = []
        for d in direct_between:
            if d["claim_id"] not in seen_direct:
                seen_direct.add(d["claim_id"])
                direct_unique.append(d)

        common_doc_ids = sorted(docs_a & docs_b)
        distinct_a_ids = sorted(docs_a - docs_b)
        distinct_b_ids = sorted(docs_b - docs_a)

        def fmt_docs(ids: List[str]) -> List[Dict[str, Any]]:
            return [
                {"id": docs_by_id[i].id, "title": docs_by_id[i].title, "publication_date": docs_by_id[i].publication_date}
                for i in ids
                if i in docs_by_id
            ]

        # Build shared neighbourhood graph highlighting common vs exclusive nodes/edges
        graph_node_ids = (
            [entity_a_id, entity_b_id]
            + sorted(shared_ids)[:8]
            + sorted(only_a_ids)[:6]
            + sorted(only_b_ids)[:6]
        )
        graph_node_set = set(graph_node_ids)
        g_nodes = [
            {
                "id": nid,
                "label": entities_by_id[nid].canonical_name if nid in entities_by_id else nid,
                "type": entities_by_id[nid].type.value if nid in entities_by_id else "CONCEPT",
                "group": (
                    "anchor_a"
                    if nid == entity_a_id
                    else "anchor_b"
                    if nid == entity_b_id
                    else "shared"
                    if nid in shared_ids
                    else "exclusive_a"
                    if nid in only_a_ids
                    else "exclusive_b"
                ),
            }
            for nid in graph_node_ids
            if nid in entities_by_id
        ]
        g_edges: List[Dict[str, Any]] = []
        for c in claims_by_id.values():
            if c.subject_id in graph_node_set and c.object_id in graph_node_set and (
                c.subject_id in (entity_a_id, entity_b_id) or c.object_id in (entity_a_id, entity_b_id)
            ):
                touches_a = c.subject_id == entity_a_id or c.object_id == entity_a_id
                touches_b = c.subject_id == entity_b_id or c.object_id == entity_b_id
                g_edges.append(
                    {
                        "id": c.id,
                        "source": c.subject_id,
                        "target": c.object_id,
                        "label": c.predicate,
                        "group": "bridge" if (touches_a and touches_b) else "a" if touches_a else "b",
                        "is_disputed": bool(c.contradiction_ids) or c.polarity == Polarity.NEGATED,
                    }
                )

        return EntityComparisonResponse(
            entity_a=ent_a.model_dump(),
            entity_b=ent_b.model_dump(),
            shared_neighbors=shared_neighbors,
            unique_to_a=unique_to_a,
            unique_to_b=unique_to_b,
            direct_links_between=direct_unique,
            common_sources=fmt_docs(common_doc_ids),
            distinct_sources_a=fmt_docs(distinct_a_ids),
            distinct_sources_b=fmt_docs(distinct_b_ids),
            shared_predicates=sorted(preds_a & preds_b),
            temporal_comparison={
                "scopes_a": sorted(scopes_a),
                "scopes_b": sorted(scopes_b),
                "shared_scopes": sorted(scopes_a & scopes_b),
            },
            conflicts_a=conf_a,
            conflicts_b=conf_b,
            coverage_a=cov_a,
            coverage_b=cov_b,
            shared_neighbourhood_graph={"nodes": g_nodes, "edges": g_edges},
            limitations=[
                "Shared and exclusive connections compare indexed corpus coverage only; higher graph centrality does not indicate real-world superiority."
            ],
            graph_revision=coverage_resp.graph_revision,
        )

    def get_timeline_events(
        self,
        year_from: Optional[int] = None,
        year_to: Optional[int] = None,
        include_undated: bool = True,
        predicate: Optional[str] = None,
        document_id: Optional[str] = None,
        entity_id: Optional[str] = None,
    ) -> TimelineResponse:
        entities_by_id, docs_by_id, claims_by_id, ev_by_claim, assess_by_claim = self._classify_claims_map()
        rev = self._current_revision()

        dated_events: List[TimelineEventItem] = []
        undated_events: List[TimelineEventItem] = []
        years_set: Set[int] = set()

        for c in claims_by_id.values():
            if predicate and c.predicate.upper() != predicate.upper():
                continue
            if entity_id and c.subject_id != entity_id and c.object_id != entity_id:
                continue
            evs = ev_by_claim.get(c.id, [])
            doc_ids = sorted({ev.document_id for ev in evs})
            if document_id and document_id not in doc_ids:
                continue

            sub_ent = entities_by_id.get(c.subject_id)
            obj_ent = entities_by_id.get(c.object_id)
            sub_name = sub_ent.canonical_name if sub_ent else c.subject_id
            obj_name = obj_ent.canonical_name if obj_ent else c.object_id
            assesses = assess_by_claim.get(c.id, [])
            is_elig = c.polarity == Polarity.AFFIRMED and any(
                a.eligible_for_positive_reasoning for a in assesses
            )
            cat = _PREDICATE_TO_EVENT_CATEGORY.get(c.predicate.upper(), "general")
            ent_objs = [
                {
                    "id": e.id,
                    "canonical_name": e.canonical_name,
                    "type": e.type.value,
                }
                for e in (sub_ent, obj_ent)
                if e is not None
            ]

            norm_t = normalize_temporal_expression(c.temporal_scope)
            if norm_t and (norm_t.start_year is not None or norm_t.end_year is not None):
                s_yr = norm_t.start_year
                e_yr = norm_t.end_year
                if year_from is not None and (e_yr is not None and e_yr < year_from):
                    continue
                if year_to is not None and (s_yr is not None and s_yr > year_to):
                    continue
                if s_yr:
                    years_set.add(s_yr)
                if e_yr and e_yr < 9999:
                    years_set.add(e_yr)

                dated_events.append(
                    TimelineEventItem(
                        event_id=f"tl_claim_{c.id}",
                        event_source="claim",
                        category=cat,
                        date_kind=norm_t.kind,
                        raw_date=c.temporal_scope,
                        start_year=s_yr,
                        end_year=e_yr,
                        is_ongoing=norm_t.is_ongoing,
                        is_disputed=bool(c.contradiction_ids) or c.polarity == Polarity.NEGATED,
                        is_eligible_positive=is_elig,
                        title=f"{sub_name} —[{c.predicate}]→ {obj_name}",
                        predicate=c.predicate,
                        entity_ids=[c.subject_id, c.object_id],
                        entities=ent_objs,
                        claim_id=c.id,
                        document_ids=doc_ids,
                        quotes=[ev.quote for ev in evs[:2]],
                    )
                )
            elif include_undated:
                undated_events.append(
                    TimelineEventItem(
                        event_id=f"tl_claim_{c.id}",
                        event_source="claim",
                        category=cat,
                        date_kind="undated",
                        raw_date=c.temporal_scope,
                        is_disputed=bool(c.contradiction_ids) or c.polarity == Polarity.NEGATED,
                        is_eligible_positive=is_elig,
                        title=f"{sub_name} —[{c.predicate}]→ {obj_name}",
                        predicate=c.predicate,
                        entity_ids=[c.subject_id, c.object_id],
                        entities=ent_objs,
                        claim_id=c.id,
                        document_ids=doc_ids,
                        quotes=[ev.quote for ev in evs[:2]],
                    )
                )

        # Include explicit Document Publication Dates clearly tagged as 'document_publication'
        if not predicate and not entity_id:
            for d in docs_by_id.values():
                if document_id and d.id != document_id:
                    continue
                if not d.publication_date:
                    continue
                bounds = extract_year_bounds(d.publication_date)
                pub_year = bounds[0] if bounds else None
                if year_from is not None and pub_year is not None and pub_year < year_from:
                    continue
                if year_to is not None and pub_year is not None and pub_year > year_to:
                    continue
                if pub_year:
                    years_set.add(pub_year)
                dated_events.append(
                    TimelineEventItem(
                        event_id=f"tl_doc_{d.id}",
                        event_source="document_publication",
                        category="publication",
                        date_kind="publication_date",
                        raw_date=d.publication_date,
                        start_year=pub_year,
                        end_year=pub_year,
                        is_eligible_positive=True,
                        title=f"Source Published: {d.title}",
                        document_ids=[d.id],
                    )
                )

        dated_events.sort(
            key=lambda e: (e.start_year or 9999, e.end_year or 9999, e.event_source, e.title)
        )
        sorted_years = sorted(years_set)

        return TimelineResponse(
            events=dated_events,
            undated_events=undated_events,
            min_year=sorted_years[0] if sorted_years else None,
            max_year=sorted_years[-1] if sorted_years else None,
            available_years=sorted_years,
            limitations=[
                "Distinguishes explicit claim event dates/intervals from document publication dates and undated claims. Does not imply the indexed corpus contains a complete historical record."
            ],
            graph_revision=rev,
        )

    def get_relationship_matrix(
        self,
        predicate: Optional[str] = None,
        source_id: Optional[str] = None,
        eligible_only: bool = False,
        max_entities: int = 24,
    ) -> MatrixResponse:
        entities_by_id, _, claims_by_id, ev_by_claim, assess_by_claim = self._classify_claims_map()
        rev = self._current_revision()

        # Degree count per entity so top-connected entities anchor the matrix deterministically
        deg: Dict[str, int] = {eid: 0 for eid in entities_by_id}
        filtered_claims: List[Claim] = []
        for c in claims_by_id.values():
            if predicate and predicate != "ALL" and c.predicate.upper() != predicate.upper():
                continue
            evs = ev_by_claim.get(c.id, [])
            if source_id and not any(ev.document_id == source_id for ev in evs):
                continue
            assesses = assess_by_claim.get(c.id, [])
            is_elig = c.polarity == Polarity.AFFIRMED and any(
                a.eligible_for_positive_reasoning for a in assesses
            )
            if eligible_only and not is_elig:
                continue
            filtered_claims.append(c)
            if c.subject_id in deg:
                deg[c.subject_id] += 1
            if c.object_id in deg:
                deg[c.object_id] += 1

        ordered = sorted(
            entities_by_id.values(),
            key=lambda e: (-deg.get(e.id, 0), e.canonical_name),
        )
        truncated = len(ordered) > max_entities
        selected = ordered[:max_entities]
        sel_ids = {e.id for e in selected}

        cells: Dict[str, Dict[str, Any]] = {}
        for c in filtered_claims:
            if c.subject_id not in sel_ids or c.object_id not in sel_ids:
                continue
            key = f"{c.subject_id}::{c.object_id}"
            cell = cells.setdefault(
                key,
                {
                    "row_id": c.subject_id,
                    "col_id": c.object_id,
                    "claim_ids": [],
                    "predicates": [],
                    "has_conflict": False,
                    "eligible_count": 0,
                    "count": 0,
                },
            )
            cell["claim_ids"].append(c.id)
            if c.predicate not in cell["predicates"]:
                cell["predicates"].append(c.predicate)
            if c.contradiction_ids or c.polarity == Polarity.NEGATED:
                cell["has_conflict"] = True
            assesses = assess_by_claim.get(c.id, [])
            if c.polarity == Polarity.AFFIRMED and any(a.eligible_for_positive_reasoning for a in assesses):
                cell["eligible_count"] += 1
            cell["count"] += 1

        return MatrixResponse(
            entities=[{"id": e.id, "canonical_name": e.canonical_name, "type": e.type.value, "degree": deg.get(e.id, 0)} for e in selected],
            cells=cells,
            truncated=truncated,
            total_entity_count=len(ordered),
            limitations=[
                "An empty matrix cell means no relationship matching the active filter is currently indexed — it does not prove that no relationship exists."
            ],
            graph_revision=rev,
        )

    def get_evolution(self) -> EvolutionResponse:
        entities_by_id, docs_by_id, claims_by_id, ev_by_claim, _ = self._classify_claims_map()
        rev = self._current_revision()
        repo_key = id(self.repo)
        history = self._evolution_history_by_repo.setdefault(repo_key, [])

        curr_snap = {
            "revision": rev,
            "entity_ids": set(entities_by_id.keys()),
            "claim_ids": set(claims_by_id.keys()),
            "evidence_ids": {ev.id for evs in ev_by_claim.values() for ev in evs},
            "document_ids": set(docs_by_id.keys()),
            "conflict_count": len(self.repo.get_contradictions()),
            "counts": {
                "entities": len(entities_by_id),
                "claims": len(claims_by_id),
                "evidence": sum(len(evs) for evs in ev_by_claim.values()),
                "documents": len(docs_by_id),
                "conflicts": len(self.repo.get_contradictions()),
            },
        }

        if not history or history[-1]["revision"] != rev:
            history.append(curr_snap)
            if len(history) > 25:
                history.pop(0)

        is_initial = len(history) <= 1
        latest_delta: Dict[str, Any] = {}
        baseline_rev = history[0]["revision"] if history else rev

        if len(history) >= 2:
            prev = history[-2]
            curr = history[-1]
            new_eids = sorted(curr["entity_ids"] - prev["entity_ids"])
            new_cids = sorted(curr["claim_ids"] - prev["claim_ids"])
            new_evs = sorted(curr["evidence_ids"] - prev["evidence_ids"])
            new_docs = sorted(curr["document_ids"] - prev["document_ids"])
            latest_delta = {
                "from_revision": prev["revision"],
                "to_revision": curr["revision"],
                "new_entities": [
                    {"id": eid, "canonical_name": entities_by_id[eid].canonical_name, "type": entities_by_id[eid].type.value}
                    for eid in new_eids
                    if eid in entities_by_id
                ],
                "new_claims": [
                    {
                        "id": cid,
                        "predicate": claims_by_id[cid].predicate,
                        "subject": entities_by_id[claims_by_id[cid].subject_id].canonical_name if claims_by_id[cid].subject_id in entities_by_id else claims_by_id[cid].subject_id,
                        "object": entities_by_id[claims_by_id[cid].object_id].canonical_name if claims_by_id[cid].object_id in entities_by_id else claims_by_id[cid].object_id,
                    }
                    for cid in new_cids
                    if cid in claims_by_id
                ],
                "new_evidence_count": len(new_evs),
                "new_documents": new_docs,
                "conflict_delta": curr["conflict_count"] - prev["conflict_count"],
            }

        formatted_snaps = [
            {"revision": s["revision"], "counts": s["counts"]}
            for s in history
        ]

        # Merge durable evolution milestones persisted across restarts when available
        durable_events = (
            self.repo.list_evolution_events(limit=50)
            if hasattr(self.repo, "list_evolution_events")
            else []
        )
        if durable_events:
            merged_durable = [
                {
                    "revision": ev["revision"],
                    "counts": ev.get("counts", {}),
                    "event_type": ev.get("event_type"),
                    "summary": ev.get("summary"),
                    "timestamp": ev.get("timestamp"),
                }
                for ev in durable_events
            ]
            for live_snap in formatted_snaps:
                if live_snap["revision"] not in {d["revision"] for d in merged_durable}:
                    merged_durable.append(live_snap)
            formatted_snaps = merged_durable
            baseline_rev = formatted_snaps[0]["revision"]
            is_initial = len(formatted_snaps) <= 1

        return EvolutionResponse(
            current_revision=rev,
            baseline_revision=baseline_rev,
            is_initial_baseline=is_initial,
            history_snapshots=formatted_snaps,
            latest_delta=latest_delta,
            limitations=[
                "Tracks durable recorded workspace evolution milestones and active session revisions; unlogged pre-persistence states are not fabricated."
                if durable_events
                else "Tracks graph revisions observed during the active backend session; historical states prior to server startup are not fabricated."
            ],
        )
