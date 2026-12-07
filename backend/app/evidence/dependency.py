"""Deterministic Source Dependency Analysis and Dependency Group Clustering."""

from __future__ import annotations

import re
from typing import Dict, List, Optional, Set, Tuple

from pydantic import BaseModel, Field

from backend.app.ontology.models import Document, Evidence

_SECONDARY_REF_RE = re.compile(
    r"\b(?:according\s+to|citing|reprinted\s+from|based\s+on|sourced\s+from|copied\s+from|derived\s+from)\s+"
    r"(?:document\s+|source\s+|report\s+)?([A-Za-z0-9_-]{3,})\b",
    re.IGNORECASE,
)


def _normalize_for_comparison(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", text.lower())).strip()


def compute_char_ngram_jaccard(text_a: str, text_b: str, n: int = 5) -> float:
    """Computes deterministic character n-gram Jaccard similarity for near-duplicate passage detection."""
    norm_a = _normalize_for_comparison(text_a)
    norm_b = _normalize_for_comparison(text_b)
    if not norm_a or not norm_b:
        return 0.0
    if norm_a == norm_b:
        return 1.0
    if len(norm_a) < n or len(norm_b) < n:
        tok_a, tok_b = set(norm_a.split()), set(norm_b.split())
        return (len(tok_a & tok_b) / len(tok_a | tok_b)) if (tok_a and tok_b) else 0.0

    shingles_a = {norm_a[i : i + n] for i in range(len(norm_a) - n + 1)}
    shingles_b = {norm_b[i : i + n] for i in range(len(norm_b) - n + 1)}
    union = shingles_a | shingles_b
    return (len(shingles_a & shingles_b) / len(union)) if union else 0.0


class SourceDependencyGroup(BaseModel):
    """Cluster of mutually dependent documents originating from a common source, duplicate, or citation."""

    group_id: str
    document_ids: List[str]
    canonical_representative_id: str
    dependency_type: str  # 'independent', 'exact_duplicate', 'duplicate_passage', 'near_duplicate', 'attributed_secondary', 'shared_origin', 'unknown'
    independence_status: str  # 'established', 'dependent', 'unknown'
    similarity_score: float = 0.0
    notes: str = ""


class SourceDependencySummary(BaseModel):
    """Aggregated source independence report distinguishing raw counts from dependency clusters."""

    total_supporting_documents: int
    unique_supporting_evidence: int
    estimated_independent_source_groups: int
    has_unknown_independence: bool
    independence_status: str  # 'established', 'dependent_clusters', 'unknown'
    dependency_groups: List[SourceDependencyGroup] = Field(default_factory=list)
    document_to_group: Dict[str, str] = Field(default_factory=dict)


class SourceDependencyAnalyzer:
    """Deterministic analyzer grouping exact/near-duplicate documents, identical passages, shared origins, and secondary reports."""

    def __init__(self, near_duplicate_threshold: float = 0.78):
        self.near_duplicate_threshold = near_duplicate_threshold

    def _detect_pair_dependency(
        self,
        d1: Document,
        d2: Document,
        quotes_by_doc: Dict[str, List[str]],
    ) -> Optional[Tuple[str, float, str]]:
        """Returns (dependency_type, similarity_score, note) if two documents share a verifiable dependency."""
        # 1. Exact duplicate document hash or exact normalized raw text
        if (
            d1.content_hash
            and d2.content_hash
            and d1.content_hash != "hash_placeholder"
            and d1.content_hash == d2.content_hash
        ):
            return ("exact_duplicate", 1.0, f"Identical SHA-256 content hash between {d1.id} and {d2.id}.")
        norm1 = _normalize_for_comparison(d1.raw_text)
        norm2 = _normalize_for_comparison(d2.raw_text)
        if norm1 and norm1 == norm2:
            return ("exact_duplicate", 1.0, f"Identical normalized raw text between {d1.id} and {d2.id}.")

        # 2. Explicit source origin / syndicate metadata
        origin1 = d1.metadata.get("source_origin") or d1.metadata.get("syndicate_id") or d1.metadata.get("parent_document_id")
        origin2 = d2.metadata.get("source_origin") or d2.metadata.get("syndicate_id") or d2.metadata.get("parent_document_id")
        if origin1 and origin2:
            if str(origin1).strip().lower() == str(origin2).strip().lower():
                return ("shared_origin", 1.0, f"Shared source origin metadata '{origin1}'.")
            # Explicit distinct independent origin labels prevent false passage clustering on short claims
            if (
                not d1.metadata.get("cites_document_id")
                and not d2.metadata.get("cites_document_id")
                and len(norm1) < 160
                and len(norm2) < 160
            ):
                return None
        if d1.metadata.get("parent_document_id") == d2.id or d2.metadata.get("parent_document_id") == d1.id:
            return ("attributed_secondary", 0.9, f"Explicit derivative link between {d1.id} and {d2.id}.")
        if (
            d1.source_uri
            and d2.source_uri
            and d1.source_uri == d2.source_uri
            and not str(d1.source_uri).startswith("synthetic://")
            and not str(d1.source_uri).endswith(".txt")
        ):
            return ("shared_origin", 1.0, f"Identical source URI '{d1.source_uri}'.")

        # 3. Attributed secondary reporting referencing the other document's ID or title
        refs_in_1 = {m.group(1).upper() for m in _SECONDARY_REF_RE.finditer(d1.raw_text or "")}
        refs_in_2 = {m.group(1).upper() for m in _SECONDARY_REF_RE.finditer(d2.raw_text or "")}
        cites_1 = str(d1.metadata.get("cites_document_id", "")).upper()
        cites_2 = str(d2.metadata.get("cites_document_id", "")).upper()
        if d2.id.upper() in refs_in_1 or d1.id.upper() in refs_in_2 or cites_1 == d2.id.upper() or cites_2 == d1.id.upper():
            return ("attributed_secondary", 0.85, f"Explicitly attributed secondary reporting linking {d1.id} and {d2.id}.")

        # 4. Duplicate copied passage embedded inside longer wrapper document(s)
        q1_set = {_normalize_for_comparison(q): q for q in quotes_by_doc.get(d1.id, []) if len(q.strip()) >= 25}
        q2_set = {_normalize_for_comparison(q): q for q in quotes_by_doc.get(d2.id, []) if len(q.strip()) >= 25}
        shared_norm_quotes = set(q1_set.keys()) & set(q2_set.keys())
        for nq in shared_norm_quotes:
            if (len(norm1) >= 25 and norm1 in norm2) or (len(norm2) >= 25 and norm2 in norm1):
                return ("duplicate_passage", 1.0, f"Document text embedded verbatim inside {d1.id}/{d2.id}.")
            if len(norm1) > len(nq) + 15 and len(norm2) > len(nq) + 15:
                return ("duplicate_passage", 1.0, f"Identical embedded passage copied across {d1.id} and {d2.id}.")

        # Check full normalized document embedded inside another document even without shared quote match
        if (len(norm1) >= 30 and norm1 in norm2) or (len(norm2) >= 30 and norm2 in norm1):
            return ("duplicate_passage", 0.98, f"Complete passage of one document embedded verbatim in {d1.id}/{d2.id}.")

        # Check overlapping multi-clause sentence passages inside longer raw texts
        sents1 = {_normalize_for_comparison(s) for s in re.split(r"[.!?;\n]+", d1.raw_text or "") if len(s.strip()) >= 40}
        sents2 = {_normalize_for_comparison(s) for s in re.split(r"[.!?;\n]+", d2.raw_text or "") if len(s.strip()) >= 40}
        if (sents1 & sents2) and (len(sents1) >= 2 or len(sents2) >= 2):
            return ("duplicate_passage", 0.95, f"Identical embedded sentence passage shared between {d1.id} and {d2.id}.")

        # 5. Near-duplicate similarity over substantive document text (must not differ on explicit years)
        years1 = set(re.findall(r"\b\d{4}\b", norm1))
        years2 = set(re.findall(r"\b\d{4}\b", norm2))
        if not (years1 and years2 and years1 != years2):
            sim = compute_char_ngram_jaccard(d1.raw_text or "", d2.raw_text or "", n=5)
            if sim >= self.near_duplicate_threshold:
                return ("near_duplicate", round(sim, 4), f"High character 5-gram Jaccard similarity ({round(sim, 3)}) between {d1.id} and {d2.id}.")

        return None

    def analyze_documents(
        self,
        documents: List[Document],
        evidence_records: Optional[List[Evidence]] = None,
    ) -> SourceDependencySummary:
        """Clusters documents into source dependency groups and measures unique vs dependent counts."""
        unique_docs: Dict[str, Document] = {}
        for d in documents:
            unique_docs[d.id] = d

        doc_ids = sorted(unique_docs.keys())
        ev_list = evidence_records or []
        unique_ev_signatures: Set[Tuple[str, str, str]] = set()
        quotes_by_doc: Dict[str, List[str]] = {}
        for ev in ev_list:
            quotes_by_doc.setdefault(ev.document_id, []).append(ev.quote)
            unique_ev_signatures.add((ev.claim_id, ev.document_id, _normalize_for_comparison(ev.quote)))

        if not doc_ids:
            return SourceDependencySummary(
                total_supporting_documents=0,
                unique_supporting_evidence=0,
                estimated_independent_source_groups=0,
                has_unknown_independence=False,
                independence_status="established",
                dependency_groups=[],
                document_to_group={},
            )

        # Disjoint-set clustering
        parent: Dict[str, str] = {did: did for did in doc_ids}
        pair_meta: Dict[Tuple[str, str], Tuple[str, float, str]] = {}

        def find(x: str) -> str:
            while parent[x] != x:
                parent[x] = parent[parent[x]]
                x = parent[x]
            return x

        def union(a: str, b: str) -> None:
            ra, rb = find(a), find(b)
            if ra != rb:
                if ra < rb:
                    parent[rb] = ra
                else:
                    parent[ra] = rb

        for i in range(len(doc_ids)):
            for j in range(i + 1, len(doc_ids)):
                d1, d2 = unique_docs[doc_ids[i]], unique_docs[doc_ids[j]]
                dep = self._detect_pair_dependency(d1, d2, quotes_by_doc)
                if dep is not None:
                    union(d1.id, d2.id)
                    pair_meta[(d1.id, d2.id)] = dep

        clusters: Dict[str, List[str]] = {}
        for did in doc_ids:
            clusters.setdefault(find(did), []).append(did)

        groups: List[SourceDependencyGroup] = []
        doc_to_group: Dict[str, str] = {}
        any_unknown = False
        any_dependent = False

        for idx, root_id in enumerate(sorted(clusters.keys()), start=1):
            members = sorted(clusters[root_id])
            grp_id = f"srcgrp_{root_id}"
            for mid in members:
                doc_to_group[mid] = grp_id

            if len(members) > 1:
                any_dependent = True
                # Pick highest-priority dependency label in cluster
                types_in_cluster: List[Tuple[str, float, str]] = []
                for a_i in range(len(members)):
                    for b_i in range(a_i + 1, len(members)):
                        m_info = pair_meta.get((members[a_i], members[b_i]))
                        if m_info:
                            types_in_cluster.append(m_info)
                top_type = types_in_cluster[0][0] if types_in_cluster else "near_duplicate"
                max_sim = max((t[1] for t in types_in_cluster), default=0.85)
                notes = "; ".join(dict.fromkeys(t[2] for t in types_in_cluster))
                groups.append(
                    SourceDependencyGroup(
                        group_id=grp_id,
                        document_ids=members,
                        canonical_representative_id=members[0],
                        dependency_type=top_type,
                        independence_status="dependent",
                        similarity_score=max_sim,
                        notes=notes,
                    )
                )
            else:
                doc_obj = unique_docs[members[0]]
                # Independence cannot be established when document text/hash is missing or explicitly flagged unknown
                text_too_short = len((doc_obj.raw_text or "").strip()) < 20
                missing_hash = not (doc_obj.content_hash or "").strip()
                flagged_unknown = bool(doc_obj.metadata.get("independence_unknown"))
                # Also if document cites an unindexed external report not present in repository
                has_external_ref = bool(_SECONDARY_REF_RE.search(doc_obj.raw_text or ""))
                if text_too_short or missing_hash or flagged_unknown or has_external_ref:
                    any_unknown = True
                    groups.append(
                        SourceDependencyGroup(
                            group_id=grp_id,
                            document_ids=members,
                            canonical_representative_id=members[0],
                            dependency_type="unknown",
                            independence_status="unknown",
                            similarity_score=0.0,
                            notes=(
                                "Independence cannot be verified (short/missing provenance or unindexed external citation)."
                            ),
                        )
                    )
                else:
                    groups.append(
                        SourceDependencyGroup(
                            group_id=grp_id,
                            document_ids=members,
                            canonical_representative_id=members[0],
                            dependency_type="independent",
                            independence_status="established",
                            similarity_score=0.0,
                            notes="No duplicate, shared origin, or secondary citation dependency detected.",
                        )
                    )

        overall_status = (
            "unknown"
            if any_unknown and not any_dependent
            else ("dependent_clusters" if any_dependent else "established")
        )
        return SourceDependencySummary(
            total_supporting_documents=len(doc_ids),
            unique_supporting_evidence=len(unique_ev_signatures),
            estimated_independent_source_groups=len(groups),
            has_unknown_independence=any_unknown,
            independence_status=overall_status,
            dependency_groups=groups,
            document_to_group=doc_to_group,
        )
