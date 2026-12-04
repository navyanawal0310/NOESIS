"""Deterministic Graph Analytics: Articulation Points, Bounded Betweenness, and Community Detection."""

from __future__ import annotations

from collections import Counter, deque
from typing import Any, Dict, List, Set, Tuple

from backend.app.ontology.models import Claim, Entity


def build_undirected_adjacency(
    entity_ids: List[str],
    eligible_claims: List[Claim],
) -> Dict[str, Set[str]]:
    """Constructs a sorted undirected adjacency map from strictly eligible claims."""
    valid = set(entity_ids)
    adj: Dict[str, Set[str]] = {eid: set() for eid in valid}
    for claim in eligible_claims:
        if claim.subject_id in valid and claim.object_id in valid and claim.subject_id != claim.object_id:
            adj[claim.subject_id].add(claim.object_id)
            adj[claim.object_id].add(claim.subject_id)
    return adj


def find_articulation_points(adj: Dict[str, Set[str]]) -> Set[str]:
    """Iterative-safe Tarjan articulation point detection over deterministic sorted node order."""
    visited: Set[str] = set()
    disc: Dict[str, int] = {}
    low: Dict[str, int] = {}
    parent: Dict[str, str | None] = {}
    articulation: Set[str] = set()
    timer = 0

    def dfs(root: str) -> None:
        nonlocal timer
        # Explicit stack to avoid Python recursion limits on larger subgraphs
        stack: List[Tuple[str, List[str], int]] = []
        visited.add(root)
        disc[root] = low[root] = timer
        timer += 1
        parent[root] = None
        neighbors = sorted(adj.get(root, set()))
        stack.append((root, neighbors, 0))
        root_children = 0

        while stack:
            u, nbrs, idx = stack[-1]
            if idx < len(nbrs):
                v = nbrs[idx]
                stack[-1] = (u, nbrs, idx + 1)
                if v not in visited:
                    visited.add(v)
                    parent[v] = u
                    disc[v] = low[v] = timer
                    timer += 1
                    if u == root:
                        root_children += 1
                    stack.append((v, sorted(adj.get(v, set())), 0))
                elif v != parent.get(u):
                    low[u] = min(low[u], disc[v])
            else:
                stack.pop()
                p = parent.get(u)
                if p is not None:
                    low[p] = min(low[p], low[u])
                    if p != root and low[u] >= disc[p]:
                        articulation.add(p)

        if root_children > 1:
            articulation.add(root)

    for node in sorted(adj.keys()):
        if node not in visited and len(adj[node]) > 0:
            dfs(node)

    return articulation


def compute_bounded_betweenness(
    adj: Dict[str, Set[str]],
    max_sources: int = 80,
) -> Tuple[Dict[str, float], bool]:
    """Brandes shortest-path betweenness centrality bounded to top-degree pivot sources."""
    nodes = sorted(adj.keys())
    betweenness: Dict[str, float] = {n: 0.0 for n in nodes}
    if len(nodes) < 3:
        return betweenness, False

    # Deterministically prioritize connected nodes (highest degree first, lex tie-break)
    active_nodes = [n for n in nodes if len(adj[n]) >= 1]
    active_nodes.sort(key=lambda n: (-len(adj[n]), n))
    truncated = len(active_nodes) > max_sources
    pivot_sources = active_nodes[:max_sources]

    for s in pivot_sources:
        stack: List[str] = []
        pred: Dict[str, List[str]] = {w: [] for w in active_nodes}
        sigma: Dict[str, float] = {w: 0.0 for w in active_nodes}
        dist: Dict[str, int] = {w: -1 for w in active_nodes}
        sigma[s] = 1.0
        dist[s] = 0
        q: deque[str] = deque([s])

        while q:
            v = q.popleft()
            stack.append(v)
            d_v = dist[v]
            for w in sorted(adj.get(v, set())):
                if w not in dist:
                    continue
                if dist[w] < 0:
                    q.append(w)
                    dist[w] = d_v + 1
                if dist[w] == d_v + 1:
                    sigma[w] += sigma[v]
                    pred[w].append(v)

        delta: Dict[str, float] = {w: 0.0 for w in active_nodes}
        while stack:
            w = stack.pop()
            for v in pred[w]:
                if sigma[w] > 0:
                    delta[v] += (sigma[v] / sigma[w]) * (1.0 + delta[w])
            if w != s:
                betweenness[w] += delta[w]

    # Normalize to [0, 1] scale relative to sampled pairs
    scale = max(1, (len(active_nodes) - 1) * max(1, len(pivot_sources)))
    for k in betweenness:
        betweenness[k] = round(betweenness[k] / (2.0 * scale), 4)

    return betweenness, truncated


def detect_deterministic_communities(
    entities_by_id: Dict[str, Entity],
    adj: Dict[str, Set[str]],
    eligible_claims: List[Claim],
    max_iterations: int = 12,
    max_communities: int = 10,
) -> Tuple[Dict[str, str], List[Dict[str, Any]], bool]:
    """Deterministic Label Propagation clustering with cross-community bridge tracking."""
    connected_ids = sorted(eid for eid in entities_by_id if len(adj.get(eid, set())) > 0)
    if not connected_ids:
        return {}, [], False

    labels: Dict[str, str] = {eid: eid for eid in connected_ids}
    for _ in range(max_iterations):
        changed = False
        new_labels = dict(labels)
        for nid in connected_ids:
            nbrs = adj.get(nid, set())
            if not nbrs:
                continue
            counts = Counter(labels[nbr] for nbr in nbrs if nbr in labels)
            if not counts:
                continue
            best_count = max(counts.values())
            best_label = min(lbl for lbl, cnt in counts.items() if cnt == best_count)
            if best_label != labels[nid]:
                new_labels[nid] = best_label
                changed = True
        labels = new_labels
        if not changed:
            break

    grouped: Dict[str, List[str]] = {}
    for nid, lbl in labels.items():
        grouped.setdefault(lbl, []).append(nid)

    # Sort communities by size desc then stable canonical entity ID
    clusters = [sorted(mems) for mems in grouped.values() if len(mems) >= 2]
    clusters.sort(key=lambda mems: (-len(mems), mems[0]))
    truncated = len(clusters) > max_communities
    selected_clusters = clusters[:max_communities]

    node_to_comm: Dict[str, str] = {}
    for idx, mems in enumerate(selected_clusters):
        cid = f"comm_{mems[0]}"
        for m in mems:
            node_to_comm[m] = cid

    records: List[Dict[str, Any]] = []
    for idx, mems in enumerate(selected_clusters):
        cid = f"comm_{mems[0]}"
        mems_set = set(mems)
        internal_claims = [
            c
            for c in eligible_claims
            if c.subject_id in mems_set and c.object_id in mems_set
        ]
        pred_counts = Counter(c.predicate for c in internal_claims)
        doc_ids: Set[str] = set()
        for c in internal_claims:
            for eid in c.evidence_ids:
                # Document IDs attached in caller using evidence map
                doc_ids.add(eid)

        # Entities inside this cluster that also connect to another cluster
        connecting = []
        for nid in mems:
            ext_nbrs = [nbr for nbr in adj.get(nid, set()) if nbr not in mems_set]
            if ext_nbrs and nid in entities_by_id:
                ent = entities_by_id[nid]
                connecting.append(
                    {
                        "id": ent.id,
                        "canonical_name": ent.canonical_name,
                        "type": ent.type.value,
                        "external_links": str(len(ext_nbrs)),
                    }
                )

        # Representative entities (top internal degree, deterministic tie-break)
        internal_deg = Counter()
        for c in internal_claims:
            internal_deg[c.subject_id] += 1
            internal_deg[c.object_id] += 1
        reps = sorted(
            [entities_by_id[m] for m in mems if m in entities_by_id],
            key=lambda e: (-internal_deg[e.id], e.canonical_name),
        )[:3]

        # Honest label strictly from dominant types & representative names
        type_counts = Counter(entities_by_id[m].type.value for m in mems if m in entities_by_id)
        top_type = type_counts.most_common(1)[0][0].title() if type_counts else "Entity"
        rep_names = " & ".join(r.canonical_name for r in reps[:2]) if reps else cid
        label = f"{rep_names} ({top_type} Cluster)"

        records.append(
            {
                "community_id": cid,
                "label": label,
                "member_ids": mems,
                "internal_claims": internal_claims,
                "connecting_entities": connecting[:6],
                "relationship_categories": [p for p, _ in pred_counts.most_common(6)],
                "representative_entities": [
                    {"id": r.id, "canonical_name": r.canonical_name, "type": r.type.value}
                    for r in reps
                ],
                "is_truncated": truncated,
            }
        )

    return node_to_comm, records, truncated
