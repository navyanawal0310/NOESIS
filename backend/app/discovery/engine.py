"""Deterministic Graph Discovery Engine for Proactive Knowledge Intelligence."""

from __future__ import annotations

import hashlib
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from backend.app.discovery.graph_analytics import (
    build_undirected_adjacency,
    compute_bounded_betweenness,
    detect_deterministic_communities,
    find_articulation_points,
)
from backend.app.discovery.models import (
    DISCOVERY_TYPE_TO_CATEGORY,
    DiscoveriesResponse,
    DiscoveryActionPayload,
    DiscoveryBudgetConfig,
    DiscoveryPreviewGraph,
    DiscoveryRecord,
    DiscoveryType,
    KnowledgeCommunityRecord,
)
from backend.app.evidence.classification import EvidenceAssessment, classify_claim_evidence
from backend.app.evidence.contradictions import evaluate_claim_pair_conflict
from backend.app.evidence.dependency import SourceDependencyAnalyzer
from backend.app.graph.base import BaseGraphRepository
from backend.app.ontology.models import Claim, Document, Entity, EntityType, Evidence, EvidenceClassification, Polarity
from backend.app.reasoning.ablation import evaluate_evidence_ablation
from backend.app.reasoning.engine import BoundedReasoningEngine
from backend.app.reasoning.models import StructuredQueryPlan, TraversalStep


def _stable_id(prefix: str, parts: List[str]) -> str:
    raw = "|".join(parts)
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:12]
    return f"{prefix}_{digest}"


def _build_preview_graph(
    entity_ids: List[str],
    claims: List[Claim],
    entities_by_id: Dict[str, Entity],
    primary_roles: Optional[Dict[str, str]] = None,
    disputed_claim_ids: Optional[Set[str]] = None,
) -> DiscoveryPreviewGraph:
    roles = primary_roles or {}
    disputed = disputed_claim_ids or set()
    unique_eids = list(dict.fromkeys([eid for eid in entity_ids if eid in entities_by_id]))
    allowed_set = set(unique_eids)

    nodes = [
        {
            "id": eid,
            "label": entities_by_id[eid].canonical_name,
            "type": entities_by_id[eid].type.value,
            "role": roles.get(eid, "member"),
        }
        for eid in unique_eids
    ]

    seen_claims: Set[str] = set()
    edges: List[Dict[str, Any]] = []
    for clm in claims:
        if clm.id in seen_claims:
            continue
        if clm.subject_id in allowed_set and clm.object_id in allowed_set:
            seen_claims.add(clm.id)
            edges.append(
                {
                    "id": clm.id,
                    "source": clm.subject_id,
                    "target": clm.object_id,
                    "label": clm.predicate,
                    "claim_id": clm.id,
                    "polarity": clm.polarity.value,
                    "temporal_scope": clm.temporal_scope,
                    "is_disputed": clm.id in disputed or bool(clm.contradiction_ids) or clm.polarity == Polarity.NEGATED,
                    "evidence_ids": list(clm.evidence_ids),
                }
            )
    return DiscoveryPreviewGraph(nodes=nodes, edges=edges)


class DeterministicDiscoveryEngine:
    """Computes reproducible, revision-consistent discoveries from verified graph state."""

    def __init__(
        self,
        repository: BaseGraphRepository,
        reasoning_engine: Optional[BoundedReasoningEngine] = None,
    ):
        self.repo = repository
        self.reasoning_engine = reasoning_engine or BoundedReasoningEngine(repository=repository)
        self.dependency_analyzer = SourceDependencyAnalyzer()
        self._cache: Dict[Tuple[str, str], DiscoveriesResponse] = {}
        self._last_snapshot_by_repo: Dict[int, Dict[str, Any]] = {}

    def invalidate_cache(self) -> None:
        """Clears cached discovery sets."""
        self._cache.clear()

    def _compute_revision_key(
        self,
        entities: List[Entity],
        claims: List[Claim],
        docs: List[Document],
    ) -> str:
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
        return f"e{len(entities)}_c{len(claims)}_d{len(docs)}"

    def _classify_all_claims(
        self,
        claims: List[Claim],
        docs_by_id: Dict[str, Document],
        entity_names_map: Dict[str, List[str]],
    ) -> Tuple[
        Dict[str, List[Evidence]],
        Dict[str, List[EvidenceAssessment]],
        List[Claim],
        Dict[str, List[Claim]],
    ]:
        """Partitions claims strictly into positive-eligible vs uncertain/insufficient/negated."""
        ev_by_claim: Dict[str, List[Evidence]] = {}
        assess_by_claim: Dict[str, List[EvidenceAssessment]] = {}
        eligible_positive: List[Claim] = []
        excluded_buckets: Dict[str, List[Claim]] = {
            "uncertain": [],
            "attributed": [],
            "insufficient": [],
        }

        for claim in claims:
            ev_list = self.repo.get_evidence_for_claim(claim.id)
            ev_by_claim[claim.id] = ev_list
            assessments = classify_claim_evidence(
                claim=claim,
                evidence_list=ev_list,
                docs_by_id=docs_by_id,
                entity_names_map=entity_names_map,
            )
            assess_by_claim[claim.id] = assessments

            has_positive = any(a.eligible_for_positive_reasoning for a in assessments)
            if claim.polarity == Polarity.AFFIRMED and has_positive:
                eligible_positive.append(claim)
            elif claim.polarity == Polarity.AFFIRMED:
                classes = {a.classification for a in assessments}
                mod = (claim.modality or "").strip().lower()
                if EvidenceClassification.UNCERTAIN in classes or mod in ("uncertain", "hypothetical", "planned"):
                    excluded_buckets["uncertain"].append(claim)
                elif EvidenceClassification.ATTRIBUTED in classes or mod in ("alleged", "attributed"):
                    excluded_buckets["attributed"].append(claim)
                else:
                    excluded_buckets["insufficient"].append(claim)

        return ev_by_claim, assess_by_claim, eligible_positive, excluded_buckets

    def _discover_hidden_connections(
        self,
        entities_by_id: Dict[str, Entity],
        eligible_claims: List[Claim],
        ev_by_claim: Dict[str, List[Evidence]],
        node_to_comm: Dict[str, str],
        budget: DiscoveryBudgetConfig,
        graph_rev: str,
        now_iso: str,
        is_demo: bool,
    ) -> Tuple[List[DiscoveryRecord], bool]:
        """Finds bounded 2-hop & 3-hop nontrivial indirect connections missing direct edges."""
        direct_pairs: Set[frozenset[str]] = set()
        incident: Dict[str, List[Tuple[Claim, str, str]]] = {}

        for c in eligible_claims:
            if c.subject_id not in entities_by_id or c.object_id not in entities_by_id:
                continue
            if c.subject_id == c.object_id:
                continue
            direct_pairs.add(frozenset({c.subject_id, c.object_id}))
            incident.setdefault(c.subject_id, []).append((c, c.object_id, "outgoing"))
            incident.setdefault(c.object_id, []).append((c, c.subject_id, "incoming"))

        for eid in incident:
            incident[eid].sort(key=lambda item: (-item[0].confidence, item[0].id))

        # Prioritize entities with >=2 incident eligible edges so we find genuine chains fast
        anchor_ids = sorted(
            [eid for eid, edges in incident.items() if len(edges) >= 1],
            key=lambda eid: (-len(incident[eid]), eid),
        )[: budget.max_entities_analyzed]

        # Canonical deduplication: same terminal pair (regardless of direction) & same unordered claim set
        best_by_pair: Dict[frozenset[str], Tuple[float, Dict[str, Any]]] = {}
        candidate_count = 0
        truncated = False

        for start_id in anchor_ids:
            start_ent = entities_by_id[start_id]
            # Depth-limited deterministic search (2 or 3 hops)
            stack: List[Tuple[str, List[Tuple[str, Claim, str, str]]]] = [(start_id, [])]
            while stack:
                curr_id, path_steps = stack.pop()
                depth = len(path_steps)
                if depth >= budget.max_hops:
                    continue

                for clm, nxt_id, direction in incident.get(curr_id, []):
                    visited_nodes = {start_id} | {s[2] for s in path_steps}
                    if nxt_id in visited_nodes:
                        continue
                    next_steps = path_steps + [(curr_id, clm, nxt_id, direction)]
                    next_depth = len(next_steps)

                    if next_depth >= 2:
                        pair_key = frozenset({start_id, nxt_id})
                        if pair_key not in direct_pairs:
                            candidate_count += 1
                            if candidate_count > budget.max_candidate_pairs:
                                truncated = True
                                break

                            end_ent = entities_by_id[nxt_id]
                            # Score prioritizes cross-type nontrivial semantic links (e.g. Org-Tech, Person-Person, Person-Tech),
                            # supporting source diversity, cross-community bridges, and clean 2-3 hop clarity
                            all_evs: List[Evidence] = []
                            for _, step_c, _, _ in next_steps:
                                all_evs.extend(ev_by_claim.get(step_c.id, []))
                            doc_ids = sorted({ev.document_id for ev in all_evs})
                            cross_comm = (
                                start_id in node_to_comm
                                and nxt_id in node_to_comm
                                and node_to_comm[start_id] != node_to_comm[nxt_id]
                            )
                            same_org_collab = (
                                start_ent.type == EntityType.PERSON
                                and end_ent.type == EntityType.PERSON
                            ) or (
                                start_ent.type == EntityType.ORGANIZATION
                                and end_ent.type == EntityType.ORGANIZATION
                            )
                            nontrivial_bonus = 1.4 if (start_ent.type != end_ent.type or same_org_collab) else 0.8
                            min_conf = min(s[1].confidence for s in next_steps)
                            score = round(
                                nontrivial_bonus
                                + 0.35 * min(len(doc_ids), 4)
                                + (0.8 if cross_comm else 0.0)
                                + (0.4 if next_depth == 3 else 0.25)
                                + min_conf,
                                4,
                            )

                            # Orient deterministically if storing canonical start -> end: keep higher priority orientation or lex start < end
                            existing = best_by_pair.get(pair_key)
                            if existing is None or score > existing[0]:
                                best_by_pair[pair_key] = (
                                    score,
                                    {
                                        "start_id": start_id,
                                        "end_id": nxt_id,
                                        "steps": next_steps,
                                        "doc_ids": doc_ids,
                                        "ev_ids": sorted({ev.id for ev in all_evs}),
                                        "cross_comm": cross_comm,
                                    },
                                )

                    if next_depth < budget.max_hops:
                        stack.append((nxt_id, next_steps))
                if truncated:
                    break
            if truncated:
                break

        ranked = sorted(best_by_pair.values(), key=lambda x: -x[0])[: budget.max_per_category]
        records: List[DiscoveryRecord] = []

        for score, payload in ranked:
            s_ent = entities_by_id[payload["start_id"]]
            e_ent = entities_by_id[payload["end_id"]]
            steps = payload["steps"]
            node_seq = [payload["start_id"]] + [st[2] for st in steps]
            claim_seq = [st[1] for st in steps]
            claim_ids = [c.id for c in claim_seq]
            did = _stable_id("disc_conn", sorted([payload["start_id"], payload["end_id"]]) + sorted(claim_ids))

            inter_names = [
                entities_by_id[nid].canonical_name
                for nid in node_seq[1:-1]
                if nid in entities_by_id
            ]
            via_str = f" via {', '.join(inter_names)}" if inter_names else ""
            title = f"{s_ent.canonical_name} linked to {e_ent.canonical_name}{via_str}"

            chain_phrases = [
                f"{entities_by_id[u].canonical_name} —[{c.predicate} ({dir_})]→ {entities_by_id[v].canonical_name}"
                for u, c, v, dir_ in steps
            ]
            description = (
                f"No direct relationship links {s_ent.canonical_name} and {e_ent.canonical_name}, "
                f"but a verified {len(steps)}-hop chain connects them across {len(payload['doc_ids'])} source document(s): "
                + " ; ".join(chain_phrases)
                + "."
            )
            why = (
                "Reveals a multi-document structural connection spanning intermediate entities "
                "that cannot be seen from direct 1-hop claim lookup alone."
            )

            factors: List[str] = [f"{len(steps)}-hop indirect path"]
            if len(payload["doc_ids"]) >= 2:
                factors.append("Multiple supporting sources")
            elif len(payload["doc_ids"]) == 1:
                factors.append("Single-source dependency")
            if payload["cross_comm"]:
                factors.append("Cross-community connection")

            plan = StructuredQueryPlan(
                start_entity=s_ent.id,
                target_entity_id=e_ent.id,
                steps=[
                    TraversalStep(
                        predicate=c.predicate,
                        direction=dir_,
                        target_type=entities_by_id[v].type,
                    )
                    for _, c, v, dir_ in steps
                ],
                return_type=e_ent.type,
                max_hops=len(steps),
            )

            question_str = f"How are {s_ent.canonical_name} and {e_ent.canonical_name} connected?"
            ev_list_flat = [ev for c in claim_seq for ev in ev_by_claim.get(c.id, [])]
            first_ev = ev_list_flat[0] if ev_list_flat else None

            reasoning_path_obj = {
                "path_index": 0,
                "terminal_entity_id": e_ent.id,
                "terminal_entity_name": e_ent.canonical_name,
                "hop_count": len(steps),
                "supporting_document_ids": payload["doc_ids"],
                "segments": [
                    {
                        "from_entity_id": u,
                        "from_entity_name": entities_by_id[u].canonical_name,
                        "from_entity_type": entities_by_id[u].type.value,
                        "claim_id": c.id,
                        "predicate": c.predicate,
                        "polarity": c.polarity.value,
                        "temporal_scope": c.temporal_scope,
                        "to_entity_id": v,
                        "to_entity_name": entities_by_id[v].canonical_name,
                        "to_entity_type": entities_by_id[v].type.value,
                        "direction": dir_,
                        "segment_confidence": round(c.confidence, 4),
                        "is_disputed": bool(c.contradiction_ids),
                        "evidence_ids": [ev.id for ev in ev_by_claim.get(c.id, [])],
                        "evidence_quotes": [ev.quote for ev in ev_by_claim.get(c.id, [])],
                        "document_ids": sorted({ev.document_id for ev in ev_by_claim.get(c.id, [])}),
                    }
                    for u, c, v, dir_ in steps
                ],
            }

            preview = _build_preview_graph(
                entity_ids=node_seq,
                claims=claim_seq,
                entities_by_id=entities_by_id,
                primary_roles={s_ent.id: "source", e_ent.id: "target"},
            )

            actions = [
                DiscoveryActionPayload(
                    action_id="investigate",
                    label="Investigate path",
                    target_tab="investigation",
                    discovery_id=did,
                    entity_id=s_ent.id,
                    target_entity_id=e_ent.id,
                    target_entity_name=e_ent.canonical_name,
                    question=question_str,
                    structured_plan=plan.model_dump(),
                ),
                DiscoveryActionPayload(
                    action_id="open_atlas",
                    label="Explore in Atlas",
                    target_tab="atlas",
                    discovery_id=did,
                    entity_id=s_ent.id,
                ),
                DiscoveryActionPayload(
                    action_id="challenge_conclusion",
                    label="Challenge path",
                    target_tab="stress",
                    discovery_id=did,
                    target_entity_id=e_ent.id,
                    target_entity_name=e_ent.canonical_name,
                    question=question_str,
                    structured_plan=plan.model_dump(),
                ),
            ]
            if first_ev is not None:
                actions.append(
                    DiscoveryActionPayload(
                        action_id="inspect_evidence",
                        label="Inspect evidence",
                        target_tab="investigation",
                        discovery_id=did,
                        claim_id=first_ev.claim_id,
                        evidence_id=first_ev.id,
                        document_id=first_ev.document_id,
                    )
                )

            records.append(
                DiscoveryRecord(
                    discovery_id=did,
                    discovery_type=DiscoveryType.HIDDEN_CONNECTION,
                    category=DISCOVERY_TYPE_TO_CATEGORY[DiscoveryType.HIDDEN_CONNECTION],
                    title=title,
                    description=description,
                    why_it_matters=why,
                    entity_ids=node_seq,
                    entities_summary=[
                        {
                            "id": eid,
                            "canonical_name": entities_by_id[eid].canonical_name,
                            "type": entities_by_id[eid].type.value,
                        }
                        for eid in node_seq
                        if eid in entities_by_id
                    ],
                    claim_ids=claim_ids,
                    evidence_ids=payload["ev_ids"],
                    source_document_ids=payload["doc_ids"],
                    reasoning_paths=[reasoning_path_obj],
                    preview_graph=preview,
                    importance_factors=factors,
                    priority_score=score,
                    limitations=[
                        "Establishes an indirect multi-hop link from indexed claims; does not prove causation, ownership, or unstated personal association."
                    ],
                    graph_revision=graph_rev,
                    created_at=now_iso,
                    is_demo_data=is_demo,
                    supported_actions=actions,
                    metadata={
                        "hop_count": len(steps),
                        "cross_community": payload["cross_comm"],
                        "structured_plan": plan.model_dump(),
                    },
                )
            )

        return records, truncated

    def _discover_bridge_entities(
        self,
        entities_by_id: Dict[str, Entity],
        adj: Dict[str, Set[str]],
        eligible_claims: List[Claim],
        ev_by_claim: Dict[str, List[Evidence]],
        node_to_comm: Dict[str, str],
        budget: DiscoveryBudgetConfig,
        graph_rev: str,
        now_iso: str,
        is_demo: bool,
    ) -> Tuple[List[DiscoveryRecord], bool]:
        articulation_ids = find_articulation_points(adj)
        betweenness, truncated = compute_bounded_betweenness(adj, max_sources=80)

        scored: List[Tuple[float, str, Set[str], int]] = []
        for eid in sorted(adj.keys()):
            nbrs = adj[eid]
            if len(nbrs) < 2:
                continue
            comm_set = {node_to_comm[eid]} if eid in node_to_comm else set()
            for nbr in nbrs:
                if nbr in node_to_comm:
                    comm_set.add(node_to_comm[nbr])
            is_art = eid in articulation_ids
            bt = betweenness.get(eid, 0.0)
            cross_cnt = max(0, len(comm_set) - 1)
            if not is_art and bt < 0.03 and cross_cnt == 0 and len(nbrs) < 3:
                continue
            score = round(
                (1.2 if is_art else 0.0)
                + 2.5 * bt
                + 0.45 * cross_cnt
                + 0.2 * min(len(nbrs), 6),
                4,
            )
            scored.append((score, eid, comm_set, cross_cnt))

        scored.sort(key=lambda x: (-x[0], x[1]))
        records: List[DiscoveryRecord] = []

        for score, eid, comm_set, cross_cnt in scored[: budget.max_per_category]:
            ent = entities_by_id[eid]
            nbr_ids = sorted(adj[eid])[:10]
            incident_claims = [
                c
                for c in eligible_claims
                if (c.subject_id == eid and c.object_id in nbr_ids)
                or (c.object_id == eid and c.subject_id in nbr_ids)
            ]
            ev_ids = sorted({ev.id for c in incident_claims for ev in ev_by_claim.get(c.id, [])})
            doc_ids = sorted({ev.document_id for c in incident_claims for ev in ev_by_claim.get(c.id, [])})
            is_art = eid in articulation_ids
            deg = len(adj[eid])
            bt = betweenness.get(eid, 0.0)

            role_bits = []
            if is_art:
                role_bits.append("structural articulation point (removing it disconnects indexed neighbors)")
            if cross_cnt > 0:
                role_bits.append(f"connects {len(comm_set)} distinct graph communities")
            if bt > 0:
                role_bits.append(f"appears on shortest paths across {deg} verified entity links")

            did = _stable_id("disc_bridge", [eid])
            title = f"{ent.canonical_name} acts as a key structural bridge"
            description = (
                f"{ent.canonical_name} ({ent.type.value}) links {deg} directly connected entities across "
                f"{len(doc_ids)} source(s)"
                + (f", functioning as a {'; '.join(role_bits)}." if role_bits else ".")
            )
            why = (
                "High-centrality bridge entities mediate indirect multi-hop paths across subgraphs. "
                "Graph centrality reflects connectivity within the indexed documents rather than external real-world stature."
            )

            factors = []
            if is_art:
                factors.append("Articulation point")
            if cross_cnt > 0:
                factors.append("Cross-community connection")
            if len(doc_ids) >= 2:
                factors.append("Multiple supporting sources")
            else:
                factors.append("Single-source dependency")

            preview = _build_preview_graph(
                entity_ids=[eid] + nbr_ids[:6],
                claims=incident_claims,
                entities_by_id=entities_by_id,
                primary_roles={eid: "bridge"},
            )
            node_eids = [eid] + nbr_ids[:6]

            records.append(
                DiscoveryRecord(
                    discovery_id=did,
                    discovery_type=DiscoveryType.BRIDGE_ENTITY,
                    category=DISCOVERY_TYPE_TO_CATEGORY[DiscoveryType.BRIDGE_ENTITY],
                    title=title,
                    description=description,
                    why_it_matters=why,
                    entity_ids=node_eids,
                    entities_summary=[
                        {
                            "id": x,
                            "canonical_name": entities_by_id[x].canonical_name,
                            "type": entities_by_id[x].type.value,
                        }
                        for x in node_eids
                        if x in entities_by_id
                    ],
                    claim_ids=[c.id for c in incident_claims],
                    evidence_ids=ev_ids,
                    source_document_ids=doc_ids,
                    preview_graph=preview,
                    importance_factors=factors,
                    priority_score=score,
                    limitations=[
                        "Graph centrality measures connectivity in the indexed corpus and does not imply external authority or real-world influence."
                    ],
                    graph_revision=graph_rev,
                    created_at=now_iso,
                    is_demo_data=is_demo,
                    supported_actions=[
                        DiscoveryActionPayload(
                            action_id="investigate",
                            label="Investigate entity",
                            target_tab="investigation",
                            discovery_id=did,
                            entity_id=eid,
                            question=f"Who is connected to {ent.canonical_name}?",
                        ),
                        DiscoveryActionPayload(
                            action_id="open_atlas",
                            label="Explore in Atlas",
                            target_tab="atlas",
                            discovery_id=did,
                            entity_id=eid,
                        ),
                    ],
                    metadata={
                        "degree_centrality": deg,
                        "betweenness_centrality": bt,
                        "is_articulation_point": is_art,
                        "communities_bridged": len(comm_set),
                    },
                )
            )
        return records, truncated

    def _discover_communities(
        self,
        entities_by_id: Dict[str, Entity],
        raw_communities: List[Dict[str, Any]],
        ev_by_claim: Dict[str, List[Evidence]],
        budget: DiscoveryBudgetConfig,
        graph_rev: str,
        now_iso: str,
        is_demo: bool,
    ) -> Tuple[List[KnowledgeCommunityRecord], List[DiscoveryRecord]]:
        comm_models: List[KnowledgeCommunityRecord] = []
        comm_discoveries: List[DiscoveryRecord] = []

        for raw in raw_communities[: budget.max_communities]:
            mems: List[str] = raw["member_ids"]
            internal_claims: List[Claim] = raw["internal_claims"]
            ev_ids = sorted({ev.id for c in internal_claims for ev in ev_by_claim.get(c.id, [])})
            doc_ids = sorted({ev.document_id for c in internal_claims for ev in ev_by_claim.get(c.id, [])})
            member_details = [
                {
                    "id": mid,
                    "canonical_name": entities_by_id[mid].canonical_name,
                    "type": entities_by_id[mid].type.value,
                }
                for mid in mems
                if mid in entities_by_id
            ]
            cm = KnowledgeCommunityRecord(
                community_id=raw["community_id"],
                label=raw["label"],
                member_entities=member_details,
                internal_claims_count=len(internal_claims),
                connecting_entities=raw["connecting_entities"],
                associated_documents=doc_ids,
                relationship_categories=raw["relationship_categories"],
                representative_entities=raw["representative_entities"],
                is_truncated=raw["is_truncated"],
            )
            comm_models.append(cm)

            rep = cm.representative_entities[0] if cm.representative_entities else None
            did = _stable_id("disc_comm", [cm.community_id])
            preds_str = ", ".join(cm.relationship_categories[:4]) or "verified relations"
            desc = (
                f"Cluster of {len(cm.member_entities)} interconnected entities linked by "
                f"{cm.internal_claims_count} eligible claim(s) ({preds_str}) across {len(doc_ids)} document(s)."
            )
            factors = [f"{len(cm.member_entities)} clustered entities"]
            if len(doc_ids) >= 2:
                factors.append("Multiple supporting sources")
            if len(cm.connecting_entities) > 0:
                factors.append("Has external bridge links")

            preview = _build_preview_graph(
                entity_ids=mems[:12],
                claims=internal_claims,
                entities_by_id=entities_by_id,
                primary_roles={rep["id"]: "bridge"} if rep else {},
            )

            actions = []
            if rep:
                actions.append(
                    DiscoveryActionPayload(
                        action_id="open_atlas",
                        label="Explore community in Atlas",
                        target_tab="atlas",
                        discovery_id=did,
                        entity_id=rep["id"],
                    )
                )
                actions.append(
                    DiscoveryActionPayload(
                        action_id="investigate",
                        label=f"Investigate {rep['canonical_name']}",
                        target_tab="investigation",
                        discovery_id=did,
                        entity_id=rep["id"],
                        question=f"Who is connected to {rep['canonical_name']}?",
                    )
                )

            comm_discoveries.append(
                DiscoveryRecord(
                    discovery_id=did,
                    discovery_type=DiscoveryType.KNOWLEDGE_COMMUNITY,
                    category=DISCOVERY_TYPE_TO_CATEGORY[DiscoveryType.KNOWLEDGE_COMMUNITY],
                    title=cm.label,
                    description=desc,
                    why_it_matters="Groups tightly coupled entities sharing recurring evidentiary links for focused structural inspection.",
                    entity_ids=mems[:12],
                    entities_summary=member_details[:10],
                    claim_ids=[c.id for c in internal_claims],
                    evidence_ids=ev_ids,
                    source_document_ids=doc_ids,
                    preview_graph=preview,
                    importance_factors=factors,
                    priority_score=round(min(2.35, 0.65 + 0.07 * len(mems) + 0.08 * len(doc_ids)), 4),
                    limitations=[
                        "Communities reflect label-propagation density over indexed claims rather than formal organizational boundaries."
                    ],
                    graph_revision=graph_rev,
                    created_at=now_iso,
                    is_demo_data=is_demo,
                    supported_actions=actions,
                    metadata={
                        "community_id": cm.community_id,
                        "relationship_categories": cm.relationship_categories,
                        "connecting_entities": cm.connecting_entities,
                        "member_count": len(cm.member_entities),
                    },
                )
            )

        return comm_models, comm_discoveries

    def _discover_conflicts(
        self,
        entities_by_id: Dict[str, Entity],
        docs_by_id: Dict[str, Document],
        entity_names_map: Dict[str, List[str]],
        ev_by_claim: Dict[str, List[Evidence]],
        budget: DiscoveryBudgetConfig,
        graph_rev: str,
        now_iso: str,
        is_demo: bool,
    ) -> List[DiscoveryRecord]:
        pairs = self.repo.get_contradictions()
        if not pairs:
            return []

        records: List[DiscoveryRecord] = []
        seen_pair_keys: Set[Tuple[str, str]] = set()

        for c1, c2 in pairs:
            pair_key = tuple(sorted((c1.id, c2.id)))
            if pair_key in seen_pair_keys:
                continue
            seen_pair_keys.add(pair_key)

            ev1 = ev_by_claim.get(c1.id) or self.repo.get_evidence_for_claim(c1.id)
            ev2 = ev_by_claim.get(c2.id) or self.repo.get_evidence_for_claim(c2.id)
            assessment = evaluate_claim_pair_conflict(
                c1=c1,
                c2=c2,
                ev1_list=ev1,
                ev2_list=ev2,
                docs_by_id=docs_by_id,
                entity_names_map=entity_names_map,
            )

            sub_name = entities_by_id.get(c1.subject_id).canonical_name if c1.subject_id in entities_by_id else c1.subject_id
            obj1_name = entities_by_id.get(c1.object_id).canonical_name if c1.object_id in entities_by_id else c1.object_id
            obj2_name = entities_by_id.get(c2.object_id).canonical_name if c2.object_id in entities_by_id else c2.object_id

            supporting_quote = ev1[0].quote if ev1 else f"{sub_name} {c1.predicate} {obj1_name} ({c1.polarity.value})"
            opposing_quote = ev2[0].quote if ev2 else f"{sub_name} {c2.predicate} {obj2_name} ({c2.polarity.value})"
            docs1 = sorted({e.document_id for e in ev1})
            docs2 = sorted({e.document_id for e in ev2})
            all_docs = sorted(set(docs1) | set(docs2))
            eids = list(dict.fromkeys([c1.subject_id, c1.object_id, c2.object_id]))

            did = _stable_id("disc_conflict", list(pair_key))
            cls_label = assessment.classification.value.replace("_", " ").title()
            title = f"{cls_label}: {sub_name} — {c1.predicate}"
            description = (
                f"{assessment.reason} Sources [{', '.join(all_docs) or 'unassigned'}] contain diverging assertions "
                f"regarding {sub_name} ({c1.predicate} -> {obj1_name}"
                + (f" vs {obj2_name}" if obj1_name != obj2_name else "")
                + ")."
            )

            preview = _build_preview_graph(
                entity_ids=eids,
                claims=[c1, c2],
                entities_by_id=entities_by_id,
                primary_roles={c1.subject_id: "source"},
                disputed_claim_ids={c1.id, c2.id},
            )

            actions = [
                DiscoveryActionPayload(
                    action_id="review_conflict",
                    label="Open in Conflict Radar",
                    target_tab="radar",
                    discovery_id=did,
                    claim_id=c1.id,
                    entity_id=c1.subject_id,
                ),
                DiscoveryActionPayload(
                    action_id="inspect_evidence",
                    label="Inspect evidence",
                    target_tab="radar",
                    discovery_id=did,
                    claim_id=c1.id,
                    evidence_id=ev1[0].id if ev1 else None,
                    document_id=docs1[0] if docs1 else None,
                ),
                DiscoveryActionPayload(
                    action_id="investigate",
                    label="Investigate claim",
                    target_tab="investigation",
                    discovery_id=did,
                    entity_id=c1.subject_id,
                    question=f"Did {sub_name} {c1.predicate.lower().replace('_', ' ')} {obj1_name}?",
                ),
            ]
            if docs1:
                actions.append(
                    DiscoveryActionPayload(
                        action_id="open_source",
                        label=f"Open {docs1[0]}",
                        target_tab="vault",
                        discovery_id=did,
                        document_id=docs1[0],
                    )
                )

            score = round((3.4 if assessment.is_active_conflict else 2.1) + 0.15 * len(all_docs), 4)
            records.append(
                DiscoveryRecord(
                    discovery_id=did,
                    discovery_type=DiscoveryType.CONFLICT,
                    category=DISCOVERY_TYPE_TO_CATEGORY[DiscoveryType.CONFLICT],
                    title=title,
                    description=description,
                    why_it_matters="Active evidentiary contradictions prevent unqualified certainty and require source comparison.",
                    entity_ids=[eid for eid in eids if eid in entities_by_id],
                    entities_summary=[
                        {
                            "id": eid,
                            "canonical_name": entities_by_id[eid].canonical_name,
                            "type": entities_by_id[eid].type.value,
                        }
                        for eid in eids
                        if eid in entities_by_id
                    ],
                    claim_ids=[c1.id, c2.id],
                    evidence_ids=[ev.id for ev in ev1 + ev2],
                    source_document_ids=docs1,
                    opposing_document_ids=docs2,
                    preview_graph=preview,
                    importance_factors=[
                        "Conflicting evidence",
                        f"Classification: {cls_label}",
                        f"Temporal status: {assessment.temporal_verdict.status}",
                    ],
                    priority_score=score,
                    limitations=[
                        "Conflict classification identifies textual disagreement in indexed quotes without adjudicating real-world truth."
                    ],
                    graph_revision=graph_rev,
                    created_at=now_iso,
                    is_demo_data=is_demo,
                    supported_actions=actions,
                    metadata={
                        "supporting_statement": supporting_quote,
                        "opposing_statement": opposing_quote,
                        "temporal_compatibility": assessment.temporal_verdict.model_dump(),
                        "conflict_classification": assessment.classification.value,
                        "is_active_conflict": assessment.is_active_conflict,
                    },
                )
            )

        records.sort(key=lambda r: (-r.priority_score, r.discovery_id))
        return records[: budget.max_per_category]

    def _discover_critical_evidence(
        self,
        entities_by_id: Dict[str, Entity],
        hidden_connections: List[DiscoveryRecord],
        eligible_claims: List[Claim],
        budget: DiscoveryBudgetConfig,
        graph_rev: str,
        now_iso: str,
        is_demo: bool,
    ) -> Tuple[List[DiscoveryRecord], bool]:
        """Runs bounded real counterfactual ablation on high-value conclusions."""
        probes: List[Tuple[str, StructuredQueryPlan, str]] = []
        seen_targets: Set[Tuple[str, str]] = set()

        # First probe discovered multi-hop hidden connection endpoints
        for hc in hidden_connections:
            raw_plan = hc.metadata.get("structured_plan")
            if not raw_plan or len(hc.entity_ids) < 2:
                continue
            target_id = hc.entity_ids[-1]
            key = (raw_plan["start_entity"], target_id)
            if key not in seen_targets:
                seen_targets.add(key)
                probes.append((hc.title, StructuredQueryPlan(**raw_plan), target_id))

        # Also probe direct high-value claims (FOUNDED / DEVELOPED / FUNDED)
        for c in sorted(eligible_claims, key=lambda x: (-x.confidence, x.id)):
            if len(probes) >= budget.max_critical_source_probes:
                break
            if c.predicate not in ("FOUNDED", "DEVELOPED", "FUNDED", "WORKED_ON"):
                continue
            if c.subject_id not in entities_by_id or c.object_id not in entities_by_id:
                continue
            key = (c.subject_id, c.object_id)
            if key in seen_targets:
                continue
            seen_targets.add(key)
            s_name = entities_by_id[c.subject_id].canonical_name
            o_name = entities_by_id[c.object_id].canonical_name
            plan = StructuredQueryPlan(
                start_entity=c.subject_id,
                target_entity_id=c.object_id,
                steps=[
                    TraversalStep(
                        predicate=c.predicate,
                        direction="outgoing",
                        target_type=entities_by_id[c.object_id].type,
                    )
                ],
                return_type=entities_by_id[c.object_id].type,
                max_hops=1,
            )
            probes.append((f"{s_name} —{c.predicate}→ {o_name}", plan, c.object_id))

        truncated = len(probes) > budget.max_critical_source_probes
        records: List[DiscoveryRecord] = []

        for conclusion_label, plan, target_id in probes[: budget.max_critical_source_probes]:
            target_ent = entities_by_id.get(target_id)
            if not target_ent:
                continue
            report = evaluate_evidence_ablation(
                engine=self.reasoning_engine,
                plan=plan,
                target_entity_id=target_id,
                max_single_tests=15,
                max_group_tests=15,
                compute_minimal_sets=False,
            )
            if not report.get("baseline_supported"):
                continue

            critical_sources: List[str] = report.get("critical_sources", [])
            critical_groups: List[str] = report.get("critical_source_groups", [])
            if not critical_sources and not critical_groups:
                continue

            base_res = self.reasoning_engine.execute_query(plan)
            target_paths = [p for p in base_res.paths if p.terminal_entity.id == target_id]
            claim_ids = list(dict.fromkeys(seg.claim.id for p in target_paths for seg in p.segments))
            ev_ids = list(dict.fromkeys(ev.id for p in target_paths for seg in p.segments for ev in seg.evidence))
            doc_ids = sorted({ev.document_id for p in target_paths for seg in p.segments for ev in seg.evidence})
            involved_eids = list(
                dict.fromkeys(
                    [plan.start_entity]
                    + [seg.to_entity.id for p in target_paths for seg in p.segments]
                )
            )

            crit_str = ", ".join(critical_sources) if critical_sources else f"source group(s) {', '.join(critical_groups)}"
            did = _stable_id("disc_crit", [plan.start_entity, target_id] + sorted(claim_ids))
            title = f"Single-point dependency for {target_ent.canonical_name} conclusion"
            description = (
                f"Counterfactual source removal confirms that the conclusion '{conclusion_label}' collapses "
                f"if {crit_str} is excluded (survival robustness {report['robustness_score']:.2f}, "
                f"{len(target_paths)} baseline path(s))."
            )

            preview = _build_preview_graph(
                entity_ids=involved_eids,
                claims=[seg.claim for p in target_paths for seg in p.segments],
                entities_by_id=entities_by_id,
                primary_roles={plan.start_entity: "source", target_id: "target"},
            )

            actions = [
                DiscoveryActionPayload(
                    action_id="challenge_conclusion",
                    label="Challenge this conclusion",
                    target_tab="stress",
                    discovery_id=did,
                    target_entity_id=target_id,
                    target_entity_name=target_ent.canonical_name,
                    question=f"Verify dependency for: {conclusion_label}",
                    structured_plan=plan.model_dump(),
                ),
                DiscoveryActionPayload(
                    action_id="investigate",
                    label="Investigate path",
                    target_tab="investigation",
                    discovery_id=did,
                    entity_id=plan.start_entity,
                    target_entity_id=target_id,
                    target_entity_name=target_ent.canonical_name,
                    question=f"How does {entities_by_id[plan.start_entity].canonical_name} connect to {target_ent.canonical_name}?",
                    structured_plan=plan.model_dump(),
                ),
            ]
            if critical_sources:
                actions.append(
                    DiscoveryActionPayload(
                        action_id="open_source",
                        label=f"Open critical source {critical_sources[0]}",
                        target_tab="vault",
                        discovery_id=did,
                        document_id=critical_sources[0],
                    )
                )

            records.append(
                DiscoveryRecord(
                    discovery_id=did,
                    discovery_type=DiscoveryType.CRITICAL_EVIDENCE,
                    category=DISCOVERY_TYPE_TO_CATEGORY[DiscoveryType.CRITICAL_EVIDENCE],
                    title=title,
                    description=description,
                    why_it_matters="Conclusions relying on a single document or dependent cluster carry heightened fragility if that source is disputed or retracted.",
                    entity_ids=[eid for eid in involved_eids if eid in entities_by_id],
                    entities_summary=[
                        {
                            "id": eid,
                            "canonical_name": entities_by_id[eid].canonical_name,
                            "type": entities_by_id[eid].type.value,
                        }
                        for eid in involved_eids
                        if eid in entities_by_id
                    ],
                    claim_ids=claim_ids,
                    evidence_ids=ev_ids,
                    source_document_ids=doc_ids,
                    preview_graph=preview,
                    importance_factors=[
                        "Single-source dependency" if critical_sources else "Dependent source group",
                        f"Critical: {crit_str}",
                    ],
                    priority_score=round(2.75 + 0.15 * len(target_paths) - 0.5 * report.get("robustness_score", 0.0), 4),
                    limitations=[
                        "Criticality reflects source availability inside the currently indexed corpus."
                    ],
                    graph_revision=graph_rev,
                    created_at=now_iso,
                    is_demo_data=is_demo,
                    supported_actions=actions,
                    metadata={
                        "affected_conclusion": conclusion_label,
                        "critical_sources": critical_sources,
                        "critical_source_groups": critical_groups,
                        "robustness_score": report.get("robustness_score", 0.0),
                        "alternative_paths_count": max(0, len(target_paths) - 1),
                        "analysis_completeness": report.get("analysis_completeness", "complete"),
                        "structured_plan": plan.model_dump(),
                    },
                )
            )

        records.sort(key=lambda r: (-r.priority_score, r.discovery_id))
        return records[: budget.max_per_category], truncated

    def _discover_evidence_redundancy(
        self,
        entities_by_id: Dict[str, Entity],
        docs_by_id: Dict[str, Document],
        eligible_claims: List[Claim],
        ev_by_claim: Dict[str, List[Evidence]],
        assess_by_claim: Dict[str, List[EvidenceAssessment]],
        budget: DiscoveryBudgetConfig,
        graph_rev: str,
        now_iso: str,
        is_demo: bool,
    ) -> List[DiscoveryRecord]:
        records: List[DiscoveryRecord] = []

        for claim in eligible_claims:
            assessments = assess_by_claim.get(claim.id, [])
            sup_ev_ids = {a.evidence_id for a in assessments if a.eligible_for_positive_reasoning}
            sup_evs = [ev for ev in ev_by_claim.get(claim.id, []) if ev.id in sup_ev_ids]
            if len(sup_evs) < 2:
                continue
            if claim.subject_id not in entities_by_id or claim.object_id not in entities_by_id:
                continue

            sup_docs = [docs_by_id[did] for did in sorted({e.document_id for e in sup_evs}) if did in docs_by_id]
            dep = self.dependency_analyzer.analyze_documents(sup_docs, sup_evs)

            s_ent = entities_by_id[claim.subject_id]
            o_ent = entities_by_id[claim.object_id]
            unique_quotes = sorted({ev.quote.strip() for ev in sup_evs if ev.quote.strip()})
            doc_ids = sorted({ev.document_id for ev in sup_evs})

            did = _stable_id("disc_red", [claim.id])
            if dep.estimated_independent_source_groups < len(doc_ids):
                headline_tag = "Overlapping or duplicate source dependency detected"
                score = round(2.2 + 0.2 * len(doc_ids), 4)
            elif dep.has_unknown_independence:
                headline_tag = "Multiple passages with unknown origin independence"
                score = round(1.8 + 0.15 * len(doc_ids), 4)
            else:
                headline_tag = "Independent multi-source corroboration"
                score = round(1.9 + 0.2 * dep.estimated_independent_source_groups, 4)

            title = f"{s_ent.canonical_name} —{claim.predicate}→ {o_ent.canonical_name}: {headline_tag}"
            description = (
                f"Backed by {len(doc_ids)} document(s) and {len(unique_quotes)} distinct quotation(s), "
                f"consolidated into {dep.estimated_independent_source_groups} estimated independent source group(s). "
                + (
                    "Some supporting passages share duplicate content, citations, or overlapping origin and should not be counted as independent proof."
                    if dep.estimated_independent_source_groups < len(doc_ids)
                    else "Origin metadata is insufficient to verify full independence."
                    if dep.has_unknown_independence
                    else "Supporting documents show distinct content and provenance metadata."
                )
            )

            preview = _build_preview_graph(
                entity_ids=[claim.subject_id, claim.object_id],
                claims=[claim],
                entities_by_id=entities_by_id,
                primary_roles={claim.subject_id: "source", claim.object_id: "target"},
            )

            records.append(
                DiscoveryRecord(
                    discovery_id=did,
                    discovery_type=DiscoveryType.EVIDENCE_REDUNDANCY,
                    category=DISCOVERY_TYPE_TO_CATEGORY[DiscoveryType.EVIDENCE_REDUNDANCY],
                    title=title,
                    description=description,
                    why_it_matters="Distinguishes true multi-source corroboration from echoed reprints or shared secondary citations.",
                    entity_ids=[claim.subject_id, claim.object_id],
                    entities_summary=[
                        {"id": s_ent.id, "canonical_name": s_ent.canonical_name, "type": s_ent.type.value},
                        {"id": o_ent.id, "canonical_name": o_ent.canonical_name, "type": o_ent.type.value},
                    ],
                    claim_ids=[claim.id],
                    evidence_ids=[ev.id for ev in sup_evs],
                    source_document_ids=doc_ids,
                    preview_graph=preview,
                    importance_factors=[
                        f"{len(doc_ids)} supporting documents",
                        f"{dep.estimated_independent_source_groups} independent groups",
                        "Unknown independence" if dep.has_unknown_independence else "Dependency analyzed",
                    ],
                    priority_score=score,
                    limitations=[
                        "Source independence estimates rely on text similarity, citations, and explicit origin metadata."
                    ],
                    graph_revision=graph_rev,
                    created_at=now_iso,
                    is_demo_data=is_demo,
                    supported_actions=[
                        DiscoveryActionPayload(
                            action_id="inspect_evidence",
                            label="Inspect quotations",
                            target_tab="investigation",
                            discovery_id=did,
                            claim_id=claim.id,
                            evidence_id=sup_evs[0].id,
                            document_id=sup_evs[0].document_id,
                        ),
                        DiscoveryActionPayload(
                            action_id="investigate",
                            label="Investigate claim",
                            target_tab="investigation",
                            discovery_id=did,
                            entity_id=s_ent.id,
                            question=f"Which sources support {s_ent.canonical_name} {claim.predicate.lower().replace('_', ' ')} {o_ent.canonical_name}?",
                        ),
                    ],
                    metadata={
                        "supporting_document_count": len(doc_ids),
                        "unique_supporting_passages": len(unique_quotes),
                        "estimated_independent_source_groups": dep.estimated_independent_source_groups,
                        "has_unknown_independence": dep.has_unknown_independence,
                        "independence_status": dep.independence_status,
                        "dependency_groups": [g.model_dump() for g in dep.dependency_groups],
                    },
                )
            )

        records.sort(key=lambda r: (-r.priority_score, r.discovery_id))
        return records[: budget.max_per_category]

    def _discover_knowledge_gaps(
        self,
        entities_by_id: Dict[str, Entity],
        eligible_claims: List[Claim],
        ev_by_claim: Dict[str, List[Evidence]],
        budget: DiscoveryBudgetConfig,
        graph_rev: str,
        now_iso: str,
        is_demo: bool,
    ) -> List[DiscoveryRecord]:
        """Surfaces meaningful structural ontology omissions without claiming real-world non-existence."""
        out_by_entity: Dict[str, List[Claim]] = {}
        in_by_entity: Dict[str, List[Claim]] = {}
        for c in eligible_claims:
            out_by_entity.setdefault(c.subject_id, []).append(c)
            in_by_entity.setdefault(c.object_id, []).append(c)

        records: List[DiscoveryRecord] = []

        for eid in sorted(entities_by_id.keys()):
            ent = entities_by_id[eid]
            out_claims = out_by_entity.get(eid, [])
            in_claims = in_by_entity.get(eid, [])
            if not out_claims and not in_claims:
                continue

            gap_spec: Optional[Tuple[str, str, str, str]] = None
            if ent.type == EntityType.ORGANIZATION:
                has_founder = any(c.predicate == "FOUNDED" for c in in_claims)
                has_products = any(c.predicate == "DEVELOPED" for c in out_claims)
                if has_products and not has_founder:
                    gap_spec = (
                        f"Founder not established for {ent.canonical_name}",
                        f"{ent.canonical_name} has indexed product development claims, but no supporting FOUNDED relationship is currently indexed.",
                        "FOUNDED",
                        "PERSON",
                    )
            elif ent.type == EntityType.TECHNOLOGY:
                has_dev = any(c.predicate == "DEVELOPED" for c in in_claims)
                if not has_dev and (out_claims or in_claims):
                    gap_spec = (
                        f"Developer not established for {ent.canonical_name}",
                        f"No supporting developer relationship is currently indexed for {ent.canonical_name}.",
                        "DEVELOPED",
                        "ORGANIZATION",
                    )
            elif ent.type == EntityType.PROJECT:
                has_fund = any(c.predicate == "FUNDED" for c in in_claims)
                has_researcher = any(c.predicate == "WORKED_ON" for c in in_claims)
                if has_researcher and not has_fund:
                    gap_spec = (
                        f"Funding information unavailable for {ent.canonical_name}",
                        f"Researchers are indexed under {ent.canonical_name}, but no supporting FUNDED relationship is currently established by available sources.",
                        "FUNDED",
                        "ORGANIZATION",
                    )

            if gap_spec is None:
                continue

            title, description, missing_pred, expected_type = gap_spec
            rel_claims = (out_claims + in_claims)[:5]
            doc_ids = sorted({ev.document_id for c in rel_claims for ev in ev_by_claim.get(c.id, [])})
            neighbor_ids = sorted(
                {
                    c.object_id if c.subject_id == eid else c.subject_id
                    for c in rel_claims
                }
            )
            node_eids = [eid] + neighbor_ids[:4]
            did = _stable_id("disc_gap", [eid, missing_pred])

            preview = _build_preview_graph(
                entity_ids=node_eids,
                claims=rel_claims,
                entities_by_id=entities_by_id,
                primary_roles={eid: "source"},
            )

            records.append(
                DiscoveryRecord(
                    discovery_id=did,
                    discovery_type=DiscoveryType.KNOWLEDGE_GAP,
                    category=DISCOVERY_TYPE_TO_CATEGORY[DiscoveryType.KNOWLEDGE_GAP],
                    title=title,
                    description=description,
                    why_it_matters="Highlights an important unindexed structural link so investigators can check whether external documents are missing.",
                    entity_ids=[x for x in node_eids if x in entities_by_id],
                    entities_summary=[
                        {
                            "id": x,
                            "canonical_name": entities_by_id[x].canonical_name,
                            "type": entities_by_id[x].type.value,
                        }
                        for x in node_eids
                        if x in entities_by_id
                    ],
                    claim_ids=[c.id for c in rel_claims],
                    evidence_ids=sorted({ev.id for c in rel_claims for ev in ev_by_claim.get(c.id, [])}),
                    source_document_ids=doc_ids,
                    preview_graph=preview,
                    importance_factors=[
                        f"Missing {missing_pred} link",
                        f"Expected {expected_type}",
                    ],
                    priority_score=round(1.5 + 0.12 * len(rel_claims), 4),
                    limitations=[
                        "Missing relationships indicate only that supporting claims are absent from the currently indexed documents—not that they do not exist."
                    ],
                    graph_revision=graph_rev,
                    created_at=now_iso,
                    is_demo_data=is_demo,
                    supported_actions=[
                        DiscoveryActionPayload(
                            action_id="open_atlas",
                            label="Explore in Atlas",
                            target_tab="atlas",
                            discovery_id=did,
                            entity_id=eid,
                        ),
                        DiscoveryActionPayload(
                            action_id="open_source",
                            label="Upload missing source",
                            target_tab="vault",
                            discovery_id=did,
                            document_id=doc_ids[0] if doc_ids else None,
                        ),
                    ],
                    metadata={
                        "missing_predicate": missing_pred,
                        "expected_target_type": expected_type,
                        "gap_epistemic_status": "not_established_in_indexed_sources",
                    },
                )
            )

        records.sort(key=lambda r: (-r.priority_score, r.discovery_id))
        return records[: budget.max_per_category]

    def _discover_emerging_connections(
        self,
        entities_by_id: Dict[str, Entity],
        claims: List[Claim],
        docs: List[Document],
        ev_by_claim: Dict[str, List[Evidence]],
        conflicts: List[DiscoveryRecord],
        budget: DiscoveryBudgetConfig,
        graph_rev: str,
        now_iso: str,
        is_demo: bool,
    ) -> List[DiscoveryRecord]:
        """Tracks real structural deltas across observed graph revisions in this session without fabricating history."""
        repo_key = id(self.repo)
        prev_snap = self._last_snapshot_by_repo.get(repo_key)
        curr_eids = set(entities_by_id.keys())
        curr_cids = {c.id for c in claims}
        curr_ev_ids = {ev.id for evs in ev_by_claim.values() for ev in evs}
        curr_conflict_ids = {c.discovery_id for c in conflicts}

        records: List[DiscoveryRecord] = []

        if prev_snap is not None and prev_snap.get("revision") != graph_rev:
            new_eids = sorted(curr_eids - prev_snap["entity_ids"])
            new_cids = sorted(curr_cids - prev_snap["claim_ids"])
            new_evs = sorted(curr_ev_ids - prev_snap["evidence_ids"])
            new_conf = sorted(curr_conflict_ids - prev_snap["conflict_ids"])

            if new_cids or new_eids or new_evs or new_conf:
                new_claims = [c for c in claims if c.id in new_cids][:10]
                involved_eids = list(
                    dict.fromkeys(
                        new_eids[:6]
                        + [c.subject_id for c in new_claims]
                        + [c.object_id for c in new_claims]
                    )
                )
                doc_ids = sorted({ev.document_id for c in new_claims for ev in ev_by_claim.get(c.id, [])})
                did = _stable_id("disc_emerging", [prev_snap["revision"], graph_rev])
                summary_parts = []
                if new_eids:
                    summary_parts.append(f"+{len(new_eids)} new entities")
                if new_cids:
                    summary_parts.append(f"+{len(new_cids)} new claims")
                if new_evs:
                    summary_parts.append(f"+{len(new_evs)} new evidence records")
                if new_conf:
                    summary_parts.append(f"+{len(new_conf)} newly flagged conflicts")

                preview = _build_preview_graph(
                    entity_ids=involved_eids,
                    claims=new_claims,
                    entities_by_id=entities_by_id,
                )

                records.append(
                    DiscoveryRecord(
                        discovery_id=did,
                        discovery_type=DiscoveryType.EMERGING_CONNECTION,
                        category=DISCOVERY_TYPE_TO_CATEGORY[DiscoveryType.EMERGING_CONNECTION],
                        title=f"Graph update: {', '.join(summary_parts)}",
                        description=(
                            f"Compared to previous observed graph revision ({prev_snap['revision']}), "
                            f"revision {graph_rev} introduced {', '.join(summary_parts)}."
                        ),
                        why_it_matters="Shows verified incremental additions from newly ingested sources or graph updates.",
                        entity_ids=[x for x in involved_eids if x in entities_by_id],
                        entities_summary=[
                            {
                                "id": x,
                                "canonical_name": entities_by_id[x].canonical_name,
                                "type": entities_by_id[x].type.value,
                            }
                            for x in involved_eids
                            if x in entities_by_id
                        ],
                        claim_ids=new_cids[:15],
                        evidence_ids=new_evs[:15],
                        source_document_ids=doc_ids,
                        preview_graph=preview,
                        importance_factors=["Recently added", f"Revision delta {prev_snap['revision']} → {graph_rev}"],
                        priority_score=2.5,
                        limitations=[
                            "Revision comparison covers updates observed since the previous graph snapshot in this backend session."
                        ],
                        graph_revision=graph_rev,
                        created_at=now_iso,
                        is_demo_data=is_demo,
                        supported_actions=(
                            [
                                DiscoveryActionPayload(
                                    action_id="open_source",
                                    label=f"Open {doc_ids[0]}",
                                    target_tab="vault",
                                    discovery_id=did,
                                    document_id=doc_ids[0],
                                )
                            ]
                            if doc_ids
                            else []
                        ),
                        metadata={
                            "previous_revision": prev_snap["revision"],
                            "new_entities_count": len(new_eids),
                            "new_claims_count": len(new_cids),
                            "new_evidence_count": len(new_evs),
                            "new_conflicts_count": len(new_conf),
                        },
                    )
                )

        # Also surface distinct multi-timestamp ingestion batches when documents carry genuine timestamps
        if not records and docs:
            sorted_docs = sorted(
                docs,
                key=lambda d: str(d.ingestion_timestamp),
                reverse=True,
            )
            latest_doc = sorted_docs[0]
            doc_claim_ids = [
                c.id
                for c in claims
                if any(ev.document_id == latest_doc.id for ev in ev_by_claim.get(c.id, []))
            ]
            doc_claims = [c for c in claims if c.id in doc_claim_ids][:8]
            doc_eids = list(
                dict.fromkeys([c.subject_id for c in doc_claims] + [c.object_id for c in doc_claims])
            )
            if doc_claims:
                did = _stable_id("disc_recent_doc", [latest_doc.id, graph_rev])
                preview = _build_preview_graph(
                    entity_ids=doc_eids,
                    claims=doc_claims,
                    entities_by_id=entities_by_id,
                )
                records.append(
                    DiscoveryRecord(
                        discovery_id=did,
                        discovery_type=DiscoveryType.EMERGING_CONNECTION,
                        category=DISCOVERY_TYPE_TO_CATEGORY[DiscoveryType.EMERGING_CONNECTION],
                        title=f"Latest indexed source: {latest_doc.title or latest_doc.id}",
                        description=(
                            f"Recorded baseline ingestion for {latest_doc.id} contributes {len(doc_claim_ids)} claim(s) "
                            f"across {len(doc_eids)} entity node(s) in revision {graph_rev}."
                        ),
                        why_it_matters="Establishes the most recent recorded document contribution; future uploads will compute direct revision diffs.",
                        entity_ids=[x for x in doc_eids if x in entities_by_id],
                        entities_summary=[
                            {
                                "id": x,
                                "canonical_name": entities_by_id[x].canonical_name,
                                "type": entities_by_id[x].type.value,
                            }
                            for x in doc_eids
                            if x in entities_by_id
                        ],
                        claim_ids=doc_claim_ids,
                        evidence_ids=[ev.id for c in doc_claims for ev in ev_by_claim.get(c.id, [])],
                        source_document_ids=[latest_doc.id],
                        preview_graph=preview,
                        importance_factors=["Latest ingested source", "Baseline revision snapshot recorded"],
                        priority_score=1.25,
                        limitations=[
                            "No earlier historical graph snapshot was available in memory; future document ingestions will show explicit incremental diffs."
                        ],
                        graph_revision=graph_rev,
                        created_at=now_iso,
                        is_demo_data=is_demo,
                        supported_actions=[
                            DiscoveryActionPayload(
                                action_id="open_source",
                                label=f"Open {latest_doc.id}",
                                target_tab="vault",
                                discovery_id=did,
                                document_id=latest_doc.id,
                            ),
                            DiscoveryActionPayload(
                                action_id="open_atlas",
                                label="Explore in Atlas",
                                target_tab="atlas",
                                discovery_id=did,
                                entity_id=doc_eids[0] if doc_eids else None,
                            ),
                        ],
                        metadata={
                            "document_id": latest_doc.id,
                            "ingestion_timestamp": str(latest_doc.ingestion_timestamp),
                            "snapshot_baseline": True,
                        },
                    )
                )

        # Update snapshot cleanly for future revision comparisons
        self._last_snapshot_by_repo[repo_key] = {
            "revision": graph_rev,
            "entity_ids": curr_eids,
            "claim_ids": curr_cids,
            "evidence_ids": curr_ev_ids,
            "conflict_ids": curr_conflict_ids,
        }

        return records[: budget.max_per_category]

    def _discover_uncertain_intelligence(
        self,
        entities_by_id: Dict[str, Entity],
        excluded_buckets: Dict[str, List[Claim]],
        ev_by_claim: Dict[str, List[Evidence]],
        assess_by_claim: Dict[str, List[EvidenceAssessment]],
        budget: DiscoveryBudgetConfig,
        graph_rev: str,
        now_iso: str,
        is_demo: bool,
    ) -> List[DiscoveryRecord]:
        records: List[DiscoveryRecord] = []
        bucket_labels = [
            ("uncertain", "Uncertain / Speculative Assertion"),
            ("attributed", "Attributed / Alleged Claim"),
            ("insufficient", "Insufficiently Grounded Claim"),
        ]

        for bucket_key, label in bucket_labels:
            for claim in excluded_buckets.get(bucket_key, []):
                if claim.subject_id not in entities_by_id or claim.object_id not in entities_by_id:
                    continue
                s_ent = entities_by_id[claim.subject_id]
                o_ent = entities_by_id[claim.object_id]
                evs = ev_by_claim.get(claim.id, [])
                assesses = assess_by_claim.get(claim.id, [])
                reason = assesses[0].reason if assesses else "Does not meet eligible supporting primary evidence criteria."
                quote = evs[0].quote if evs else ""
                doc_ids = sorted({e.document_id for e in evs})

                did = _stable_id("disc_uncert", [claim.id, bucket_key])
                title = f"{label}: {s_ent.canonical_name} —{claim.predicate}→ {o_ent.canonical_name}"
                description = (
                    f"Source text states: \"{quote}\" — flagged as {bucket_key} ({reason}) and strictly isolated "
                    f"from positive reasoning paths."
                    if quote
                    else f"Claim lacks verified primary quotation ({reason}) and is excluded from positive reasoning."
                )

                preview = _build_preview_graph(
                    entity_ids=[s_ent.id, o_ent.id],
                    claims=[claim],
                    entities_by_id=entities_by_id,
                    primary_roles={s_ent.id: "source", o_ent.id: "target"},
                    disputed_claim_ids={claim.id},
                )

                records.append(
                    DiscoveryRecord(
                        discovery_id=did,
                        discovery_type=DiscoveryType.UNCERTAIN_INTELLIGENCE,
                        category=DISCOVERY_TYPE_TO_CATEGORY[DiscoveryType.UNCERTAIN_INTELLIGENCE],
                        title=title,
                        description=description,
                        why_it_matters="Prevents speculative, attributed, or ungrounded mentions from contaminating multi-hop graph conclusions.",
                        entity_ids=[s_ent.id, o_ent.id],
                        entities_summary=[
                            {"id": s_ent.id, "canonical_name": s_ent.canonical_name, "type": s_ent.type.value},
                            {"id": o_ent.id, "canonical_name": o_ent.canonical_name, "type": o_ent.type.value},
                        ],
                        claim_ids=[claim.id],
                        evidence_ids=[ev.id for ev in evs],
                        source_document_ids=doc_ids,
                        preview_graph=preview,
                        importance_factors=[
                            f"Excluded from positive paths ({bucket_key})",
                            f"{len(doc_ids)} source(s)",
                        ],
                        priority_score=round(1.65 + (0.2 if bucket_key == "attributed" else 0.1), 4),
                        limitations=[
                            "Isolated by NOESIS epistemic gate; requires primary corroborating documentation before entering positive reasoning paths."
                        ],
                        graph_revision=graph_rev,
                        created_at=now_iso,
                        is_demo_data=is_demo,
                        supported_actions=(
                            [
                                DiscoveryActionPayload(
                                    action_id="inspect_evidence",
                                    label="Inspect quote & gate verdict",
                                    target_tab="investigation",
                                    discovery_id=did,
                                    claim_id=claim.id,
                                    evidence_id=evs[0].id if evs else None,
                                    document_id=doc_ids[0] if doc_ids else None,
                                )
                            ]
                            if evs
                            else []
                        ),
                        metadata={
                            "bucket": bucket_key,
                            "quoted_text": quote,
                            "gate_reason": reason,
                            "excluded_from_positive_reasoning": True,
                        },
                    )
                )

        records.sort(key=lambda r: (-r.priority_score, r.discovery_id))
        return records[: budget.max_per_category]

    def discover(
        self,
        entity_id: Optional[str] = None,
        categories: Optional[List[str]] = None,
        discovery_types: Optional[List[DiscoveryType]] = None,
        sort_by: str = "relevance",
        limit: Optional[int] = None,
        offset: int = 0,
        force_refresh: bool = False,
        budget: Optional[DiscoveryBudgetConfig] = None,
    ) -> DiscoveriesResponse:
        """Generates or retrieves revision-cached deterministic discoveries across all intelligence signals."""
        eff_budget = budget or DiscoveryBudgetConfig()
        entities = self.repo.list_entities()
        claims = self.repo.list_claims()
        docs = self.repo.list_documents()

        graph_rev = self._compute_revision_key(entities, claims, docs)
        is_demo = bool(docs) and all(
            d.source_type == "synthetic" or bool(d.metadata.get("benchmark"))
            for d in docs
        )
        now_iso = datetime.now(timezone.utc).isoformat()

        if not entities or not claims:
            empty_resp = DiscoveriesResponse(
                discoveries=[],
                featured_discovery=None,
                communities=[],
                total_count=0,
                returned_count=0,
                category_counts={},
                graph_revision=graph_rev,
                generated_at=now_iso,
                analysis_complete=True,
                truncated_sections=[],
                is_demo_data=is_demo,
                limitations=[
                    "The active knowledge graph contains no indexed claims yet. Upload and ingest documents in Source Vault to surface discoveries."
                ],
                diagnostics={"cache_hit": False, "entities_analyzed": len(entities)},
            )
            return empty_resp

        budget_sig = f"{eff_budget.max_entities_analyzed}:{eff_budget.max_hops}:{eff_budget.max_per_category}:{eff_budget.max_critical_source_probes}"
        cache_key = (graph_rev, budget_sig)

        if force_refresh:
            self.invalidate_cache()

        if cache_key in self._cache:
            full_bundle = self._cache[cache_key]
            cache_hit = True
        else:
            cache_hit = False
            entities_by_id = {e.id: e for e in entities}
            docs_by_id = {d.id: d for d in docs}
            entity_names_map = {e.id: [e.canonical_name, *e.aliases] for e in entities}

            ev_by_claim, assess_by_claim, eligible_positive, excluded_buckets = self._classify_all_claims(
                claims=claims,
                docs_by_id=docs_by_id,
                entity_names_map=entity_names_map,
            )

            analyzed_entities = sorted(entities_by_id.keys())[: eff_budget.max_entities_analyzed]
            adj = build_undirected_adjacency(analyzed_entities, eligible_positive)
            node_to_comm, raw_communities, comm_truncated = detect_deterministic_communities(
                entities_by_id=entities_by_id,
                adj=adj,
                eligible_claims=eligible_positive,
                max_communities=eff_budget.max_communities,
            )

            truncated_sections: List[str] = []
            if len(entities_by_id) > eff_budget.max_entities_analyzed:
                truncated_sections.append("entity_budget")
            if comm_truncated:
                truncated_sections.append("communities")

            hidden_conns, hc_trunc = self._discover_hidden_connections(
                entities_by_id=entities_by_id,
                eligible_claims=eligible_positive,
                ev_by_claim=ev_by_claim,
                node_to_comm=node_to_comm,
                budget=eff_budget,
                graph_rev=graph_rev,
                now_iso=now_iso,
                is_demo=is_demo,
            )
            if hc_trunc:
                truncated_sections.append("hidden_connections")

            bridges, br_trunc = self._discover_bridge_entities(
                entities_by_id=entities_by_id,
                adj=adj,
                eligible_claims=eligible_positive,
                ev_by_claim=ev_by_claim,
                node_to_comm=node_to_comm,
                budget=eff_budget,
                graph_rev=graph_rev,
                now_iso=now_iso,
                is_demo=is_demo,
            )
            if br_trunc:
                truncated_sections.append("bridge_entities")

            comm_models, comm_discoveries = self._discover_communities(
                entities_by_id=entities_by_id,
                raw_communities=raw_communities,
                ev_by_claim=ev_by_claim,
                budget=eff_budget,
                graph_rev=graph_rev,
                now_iso=now_iso,
                is_demo=is_demo,
            )

            conflicts = self._discover_conflicts(
                entities_by_id=entities_by_id,
                docs_by_id=docs_by_id,
                entity_names_map=entity_names_map,
                ev_by_claim=ev_by_claim,
                budget=eff_budget,
                graph_rev=graph_rev,
                now_iso=now_iso,
                is_demo=is_demo,
            )

            critical_ev, crit_trunc = self._discover_critical_evidence(
                entities_by_id=entities_by_id,
                hidden_connections=hidden_conns,
                eligible_claims=eligible_positive,
                budget=eff_budget,
                graph_rev=graph_rev,
                now_iso=now_iso,
                is_demo=is_demo,
            )
            if crit_trunc:
                truncated_sections.append("critical_evidence")

            redundancies = self._discover_evidence_redundancy(
                entities_by_id=entities_by_id,
                docs_by_id=docs_by_id,
                eligible_claims=eligible_positive,
                ev_by_claim=ev_by_claim,
                assess_by_claim=assess_by_claim,
                budget=eff_budget,
                graph_rev=graph_rev,
                now_iso=now_iso,
                is_demo=is_demo,
            )

            gaps = self._discover_knowledge_gaps(
                entities_by_id=entities_by_id,
                eligible_claims=eligible_positive,
                ev_by_claim=ev_by_claim,
                budget=eff_budget,
                graph_rev=graph_rev,
                now_iso=now_iso,
                is_demo=is_demo,
            )

            emerging = self._discover_emerging_connections(
                entities_by_id=entities_by_id,
                claims=claims,
                docs=docs,
                ev_by_claim=ev_by_claim,
                conflicts=conflicts,
                budget=eff_budget,
                graph_rev=graph_rev,
                now_iso=now_iso,
                is_demo=is_demo,
            )

            uncertain = self._discover_uncertain_intelligence(
                entities_by_id=entities_by_id,
                excluded_buckets=excluded_buckets,
                ev_by_claim=ev_by_claim,
                assess_by_claim=assess_by_claim,
                budget=eff_budget,
                graph_rev=graph_rev,
                now_iso=now_iso,
                is_demo=is_demo,
            )

            all_records = (
                hidden_conns
                + critical_ev
                + conflicts
                + bridges
                + comm_discoveries
                + redundancies
                + gaps
                + emerging
                + uncertain
            )

            cat_counts: Dict[str, int] = {}
            for r in all_records:
                cat_counts[r.category] = cat_counts.get(r.category, 0) + 1

            full_bundle = DiscoveriesResponse(
                discoveries=all_records,
                featured_discovery=None,
                communities=comm_models,
                total_count=len(all_records),
                returned_count=len(all_records),
                category_counts=cat_counts,
                graph_revision=graph_rev,
                generated_at=now_iso,
                analysis_complete=len(truncated_sections) == 0,
                truncated_sections=truncated_sections,
                is_demo_data=is_demo,
                limitations=[
                    "Discoveries are deterministically derived from currently indexed entities, claims, and verified evidence records without LLM speculation."
                ],
                diagnostics={
                    "cache_hit": False,
                    "entities_analyzed": len(analyzed_entities),
                    "eligible_claims_count": len(eligible_positive),
                    "excluded_uncertain_count": sum(len(v) for v in excluded_buckets.values()),
                },
            )
            self._cache[cache_key] = full_bundle

        # Apply request-level filtering, entity focus boosting, sorting, and pagination
        items = list(full_bundle.discoveries)
        if entity_id:
            items = [d for d in items if entity_id in d.entity_ids]
        if categories:
            cat_set = {c.strip().lower() for c in categories if c.strip()}
            items = [d for d in items if d.category in cat_set]
        if discovery_types:
            dt_set = set(discovery_types)
            items = [d for d in items if d.discovery_type in dt_set]

        if sort_by == "type":
            items.sort(key=lambda d: (d.discovery_type.value, -d.priority_score, d.discovery_id))
        elif sort_by == "recency":
            items.sort(
                key=lambda d: (
                    1 if d.discovery_type == DiscoveryType.EMERGING_CONNECTION else 0,
                    d.created_at,
                    d.priority_score,
                ),
                reverse=True,
            )
        else:
            # Default: transparent priority relevance score + stable ID tie-break
            items.sort(key=lambda d: (-d.priority_score, d.discovery_id))

        featured = items[0] if items else None
        total_filtered = len(items)
        sliced = items[offset : offset + limit] if limit is not None else items[offset:]

        filtered_counts: Dict[str, int] = {}
        for d in full_bundle.discoveries:
            if entity_id and entity_id not in d.entity_ids:
                continue
            filtered_counts[d.category] = filtered_counts.get(d.category, 0) + 1

        return DiscoveriesResponse(
            discoveries=sliced,
            featured_discovery=featured,
            communities=full_bundle.communities,
            total_count=total_filtered,
            returned_count=len(sliced),
            category_counts=filtered_counts,
            graph_revision=full_bundle.graph_revision,
            generated_at=full_bundle.generated_at,
            analysis_complete=full_bundle.analysis_complete,
            truncated_sections=full_bundle.truncated_sections,
            is_demo_data=full_bundle.is_demo_data,
            limitations=full_bundle.limitations,
            diagnostics={**full_bundle.diagnostics, "cache_hit": cache_hit},
        )
