"""High-Performance In-Memory Graph Repository with Native Traversal."""

import logging
import uuid
from typing import Any, Dict, List, Optional, Set, Tuple

from backend.app.graph.base import BaseGraphRepository, GraphRevisions
from backend.app.ontology.models import Claim, Document, Entity, Evidence
from backend.app.ontology.predicates import is_symmetric_predicate

logger = logging.getLogger("noesis.graph.in_memory")


class InMemoryGraphRepository(BaseGraphRepository):
    """In-memory graph repository providing native graph indexing, revisions, and traversal.

    Performs actual graph search and path traversal without hardcoded demonstration responses.
    """

    def __init__(self):
        self.entities: Dict[str, Entity] = {}
        self.claims: Dict[str, Claim] = {}
        self.evidence: Dict[str, Evidence] = {}
        self.documents: Dict[str, Document] = {}
        self.document_versions: List[Dict[str, Any]] = []

        # Granular monotonic revisions for stale cache/plan invalidation
        self._revisions = GraphRevisions()

        # Adjacency and lookup indexes
        self.subject_to_claims: Dict[str, Set[str]] = {}
        self.object_to_claims: Dict[str, Set[str]] = {}
        self.predicate_to_claims: Dict[str, Set[str]] = {}
        self.adj_outgoing: Dict[Tuple[str, str], Set[str]] = {}
        self.adj_incoming: Dict[Tuple[str, str], Set[str]] = {}
        self.claim_to_evidence: Dict[str, Set[str]] = {}
        self.document_to_evidence: Dict[str, Set[str]] = {}
        self.document_to_claims: Dict[str, Set[str]] = {}
        self.temporal_to_claims: Dict[str, Set[str]] = {}
        self.contradictions: Set[Tuple[str, str]] = set()
        self.contradiction_adjacency: Dict[str, Set[str]] = {}

        # Entity lookup indexes
        self.entities_by_canonical_lower: Dict[str, Set[str]] = {}
        self.entities_by_normalized_name: Dict[str, Set[str]] = {}
        self.entities_by_alias_lower: Dict[str, Set[str]] = {}
        self.entities_by_type: Dict[str, Set[str]] = {}

        # Revision-keyed derived caches (invalidated automatically when relevant revisions advance)
        self._entity_names_cache_rev: Optional[Tuple[int, int]] = None
        self._entity_names_cache: Dict[str, List[str]] = {}
        self._corpus_dep_cache_key: Optional[Tuple[int, int, int, int, int]] = None
        self._corpus_dep_cache: Any = None
        self._evidence_assessment_cache_rev: Optional[Tuple[int, int, int, int, int]] = None
        self._evidence_assessment_cache: Dict[str, Any] = {}
        self._claim_profile_cache_rev: Optional[str] = None
        self._claim_profile_cache: Dict[str, Any] = {}

    def get_storage_mode(self) -> str:
        return "in_memory"

    def is_healthy(self) -> bool:
        return True

    def get_revisions(self) -> GraphRevisions:
        return self._revisions.model_copy()

    def clear(self) -> None:
        self.entities.clear()
        self.claims.clear()
        self.evidence.clear()
        self.documents.clear()
        self.document_versions.clear()
        self.subject_to_claims.clear()
        self.object_to_claims.clear()
        self.predicate_to_claims.clear()
        self.adj_outgoing.clear()
        self.adj_incoming.clear()
        self.claim_to_evidence.clear()
        self.document_to_evidence.clear()
        self.document_to_claims.clear()
        self.temporal_to_claims.clear()
        self.contradictions.clear()
        self.contradiction_adjacency.clear()
        self.entities_by_canonical_lower.clear()
        self.entities_by_normalized_name.clear()
        self.entities_by_alias_lower.clear()
        self.entities_by_type.clear()
        self._entity_names_cache_rev = None
        self._entity_names_cache.clear()
        self._corpus_dep_cache_key = None
        self._corpus_dep_cache = None
        self._evidence_assessment_cache_rev = None
        self._evidence_assessment_cache.clear()
        self._claim_profile_cache_rev = None
        self._claim_profile_cache.clear()
        self._revisions = GraphRevisions(
            entity_revision=self._revisions.entity_revision + 1,
            claim_revision=self._revisions.claim_revision + 1,
            evidence_revision=self._revisions.evidence_revision + 1,
            document_revision=self._revisions.document_revision + 1,
            dependency_revision=self._revisions.dependency_revision + 1,
            contradiction_revision=self._revisions.contradiction_revision + 1,
        )

    @staticmethod
    def _normalize_name_key(text: str) -> str:
        cleaned = " ".join((text or "").strip().lower().split())
        for prefix in ("dr. ", "dr ", "prof. ", "prof ", "doctor ", "professor ", "mr. ", "mr ", "ms. ", "ms ", "mrs. ", "mrs "):
            if cleaned.startswith(prefix):
                cleaned = cleaned[len(prefix) :].strip()
                break
        return cleaned

    def _index_entity(self, entity: Entity) -> None:
        canon_l = entity.canonical_name.strip().lower()
        if canon_l:
            self.entities_by_canonical_lower.setdefault(canon_l, set()).add(entity.id)
        norm_l = self._normalize_name_key(entity.canonical_name)
        if norm_l:
            self.entities_by_normalized_name.setdefault(norm_l, set()).add(entity.id)
        for alias in entity.aliases:
            al = alias.strip().lower()
            if al:
                self.entities_by_alias_lower.setdefault(al, set()).add(entity.id)
            al_norm = self._normalize_name_key(alias)
            if al_norm:
                self.entities_by_normalized_name.setdefault(al_norm, set()).add(entity.id)
        self.entities_by_type.setdefault(entity.type.value.upper(), set()).add(entity.id)

    def add_entity(self, entity: Entity) -> Entity:
        existing = self.entities.get(entity.id)
        if existing is not None:
            merged_aliases = list(dict.fromkeys([*existing.aliases, *entity.aliases]))
            desc = entity.description or existing.description
            entity = existing.model_copy(update={"aliases": merged_aliases, "description": desc})
        self.entities[entity.id] = entity
        self.subject_to_claims.setdefault(entity.id, set())
        self.object_to_claims.setdefault(entity.id, set())
        self._index_entity(entity)
        self._revisions.entity_revision += 1
        return entity

    def get_entity(self, entity_id: str) -> Optional[Entity]:
        return self.entities.get(entity_id)

    def resolve_entity_fast(self, identifier: str) -> Optional[Entity]:
        """O(1) indexed entity lookup by ID, canonical lowercase, normalized name, or alias."""
        if not identifier:
            return None
        ent = self.entities.get(identifier)
        if ent is not None:
            return ent
        target_low = identifier.strip().lower()
        for bucket in (self.entities_by_canonical_lower, self.entities_by_alias_lower):
            eids = bucket.get(target_low)
            if eids:
                return self.entities.get(sorted(eids)[0])
        norm_low = self._normalize_name_key(identifier)
        eids = self.entities_by_normalized_name.get(norm_low)
        if eids:
            return self.entities.get(sorted(eids)[0])
        return None

    def list_entities(self, type_filter: Optional[str] = None) -> List[Entity]:
        if not type_filter:
            return list(self.entities.values())
        key = type_filter.strip().upper()
        ids = self.entities_by_type.get(key)
        if ids is not None:
            return [self.entities[eid] for eid in ids if eid in self.entities]
        return [
            e
            for e in self.entities.values()
            if e.type.value.upper() == key or e.type.name.upper() == key
        ]

    def _index_claim(self, claim: Claim) -> None:
        pred_u = claim.predicate.strip().upper()
        self.subject_to_claims.setdefault(claim.subject_id, set()).add(claim.id)
        self.object_to_claims.setdefault(claim.object_id, set()).add(claim.id)
        self.predicate_to_claims.setdefault(pred_u, set()).add(claim.id)
        self.adj_outgoing.setdefault((claim.subject_id, pred_u), set()).add(claim.id)
        self.adj_incoming.setdefault((claim.object_id, pred_u), set()).add(claim.id)
        if claim.temporal_scope:
            t_key = claim.temporal_scope.strip().lower()
            self.temporal_to_claims.setdefault(t_key, set()).add(claim.id)

    def add_claim(self, claim: Claim) -> Claim:
        # Merge or insert claim
        if claim.id in self.claims:
            existing = self.claims[claim.id]
            # Merge evidence IDs and contradictions preserving order/determinism
            merged_ev = list(dict.fromkeys([*existing.evidence_ids, *claim.evidence_ids]))
            merged_contra = list(dict.fromkeys([*existing.contradiction_ids, *claim.contradiction_ids]))
            updated = existing.model_copy(
                update={
                    "evidence_ids": merged_ev,
                    "contradiction_ids": merged_contra,
                }
            )
            self.claims[claim.id] = updated
            self._index_claim(updated)
            self._revisions.claim_revision += 1
            return updated

        self.claims[claim.id] = claim
        self._index_claim(claim)
        self._revisions.claim_revision += 1
        return claim

    def get_claim(self, claim_id: str) -> Optional[Claim]:
        return self.claims.get(claim_id)

    def list_claims(
        self,
        subject_id: Optional[str] = None,
        predicate: Optional[str] = None,
        object_id: Optional[str] = None,
    ) -> List[Claim]:
        candidate_sets: List[Set[str]] = []
        if subject_id:
            candidate_sets.append(self.subject_to_claims.get(subject_id, set()))
        if predicate:
            candidate_sets.append(self.predicate_to_claims.get(predicate.strip().upper(), set()))
        if object_id:
            candidate_sets.append(self.object_to_claims.get(object_id, set()))

        if not candidate_sets:
            return list(self.claims.values())

        # Intersect smallest index sets first for O(min-bucket) complexity
        candidate_sets.sort(key=len)
        matched_ids = set(candidate_sets[0])
        for s in candidate_sets[1:]:
            matched_ids.intersection_update(s)
            if not matched_ids:
                return []
        return [self.claims[cid] for cid in sorted(matched_ids) if cid in self.claims]

    def get_claims_for_document(self, document_id: str) -> List[Claim]:
        """Returns all claims with at least one evidence record from document_id via O(1) index."""
        cids = self.document_to_claims.get(document_id, set())
        return [self.claims[cid] for cid in sorted(cids) if cid in self.claims]

    def get_contradictions_for_claim(self, claim_id: str) -> List[Claim]:
        """Returns all conflicting Claim objects for a given claim_id via O(1) index."""
        cids = self.contradiction_adjacency.get(claim_id, set())
        return [self.claims[cid] for cid in sorted(cids) if cid in self.claims]

    def add_evidence(self, evidence: Evidence) -> Evidence:
        self.evidence[evidence.id] = evidence
        self.claim_to_evidence.setdefault(evidence.claim_id, set()).add(evidence.id)
        self.document_to_evidence.setdefault(evidence.document_id, set()).add(evidence.id)
        self.document_to_claims.setdefault(evidence.document_id, set()).add(evidence.claim_id)

        # Update parent claim evidence_ids
        if evidence.claim_id in self.claims:
            claim = self.claims[evidence.claim_id]
            if evidence.id not in claim.evidence_ids:
                claim.evidence_ids.append(evidence.id)

        self._revisions.evidence_revision += 1
        self._revisions.dependency_revision += 1
        return evidence

    def get_evidence(self, evidence_id: str) -> Optional[Evidence]:
        return self.evidence.get(evidence_id)

    def get_evidence_for_claim(self, claim_id: str) -> List[Evidence]:
        ev_ids = self.claim_to_evidence.get(claim_id, set())
        return [self.evidence[eid] for eid in sorted(ev_ids) if eid in self.evidence]

    def add_document(self, document: Document) -> Document:
        self.documents[document.id] = document
        self._revisions.document_revision += 1
        self._revisions.dependency_revision += 1
        return document

    def get_document(self, document_id: str) -> Optional[Document]:
        return self.documents.get(document_id)

    def list_documents(self) -> List[Document]:
        return list(self.documents.values())

    def check_document_ingest_status(self, title: str, content_hash: str) -> Dict[str, Any]:
        """Detects exact duplicate content vs updated version for an existing document title."""
        norm_title = (title or "").strip().lower()
        for doc in self.documents.values():
            proc_status = str((doc.metadata or {}).get("processing_status", "")).lower()
            if doc.content_hash == content_hash and proc_status != "failed":
                return {
                    "status": "duplicate",
                    "existing_document_id": doc.id,
                    "existing_title": doc.title,
                    "version_number": int((doc.metadata or {}).get("version_number", 1)),
                }

        same_title_docs = [
            doc
            for doc in self.documents.values()
            if (doc.title or "").strip().lower() == norm_title
        ]
        if same_title_docs:
            latest = max(
                same_title_docs,
                key=lambda d: int((d.metadata or {}).get("version_number", 1)),
            )
            return {
                "status": "new_version",
                "parent_document_id": latest.id,
                "next_version_number": int((latest.metadata or {}).get("version_number", 1)) + 1,
            }
        return {"status": "new", "parent_document_id": None, "next_version_number": 1}

    def record_document_version(
        self,
        document: Document,
        version_number: int = 1,
        parent_document_id: Optional[str] = None,
        processing_status: str = "indexed",
        claim_ids: Optional[List[str]] = None,
        evidence_ids: Optional[List[str]] = None,
    ) -> str:
        """Records a version entry for a document and updates latest-version lineage in memory."""
        version_id = f"docver_{uuid.uuid4().hex[:12]}"
        norm_title = (document.title or "").strip().lower()
        if parent_document_id:
            for doc_id, existing in list(self.documents.items()):
                if doc_id == parent_document_id or (existing.title or "").strip().lower() == norm_title:
                    prior_meta = dict(existing.metadata or {})
                    prior_meta["is_latest_version"] = False
                    self.documents[doc_id] = existing.model_copy(update={"metadata": prior_meta})

        updated_meta = dict(document.metadata or {})
        updated_meta["version_number"] = version_number
        updated_meta["parent_document_id"] = parent_document_id
        updated_meta["is_latest_version"] = True
        updated_meta["processing_status"] = processing_status
        updated_doc = document.model_copy(update={"metadata": updated_meta})
        self.documents[updated_doc.id] = updated_doc

        self.document_versions.append(
            {
                "version_id": version_id,
                "document_id": document.id,
                "version_number": int(version_number),
                "filename": document.title,
                "content_hash": document.content_hash,
                "ingestion_timestamp": document.ingestion_timestamp,
                "processing_status": processing_status,
                "claim_count": len(claim_ids or []),
                "evidence_count": len(evidence_ids or []),
                "metadata": updated_meta,
            }
        )
        return version_id

    def list_document_versions(self) -> List[Dict[str, Any]]:
        """Lists recorded document versions sorted newest first."""
        ordered = sorted(
            self.document_versions,
            key=lambda row: (str(row.get("ingestion_timestamp", "")), int(row.get("version_number", 1))),
            reverse=True,
        )
        return [dict(row) for row in ordered]

    def add_contradiction(self, claim_id_1: str, claim_id_2: str) -> None:
        if claim_id_1 in self.claims and claim_id_2 in self.claims:
            pair = tuple(sorted([claim_id_1, claim_id_2]))
            is_new = pair not in self.contradictions
            self.contradictions.add(pair)
            self.contradiction_adjacency.setdefault(claim_id_1, set()).add(claim_id_2)
            self.contradiction_adjacency.setdefault(claim_id_2, set()).add(claim_id_1)
            c1 = self.claims[claim_id_1]
            c2 = self.claims[claim_id_2]
            if claim_id_2 not in c1.contradiction_ids:
                c1.contradiction_ids.append(claim_id_2)
            if claim_id_1 not in c2.contradiction_ids:
                c2.contradiction_ids.append(claim_id_1)
            if is_new:
                self._revisions.contradiction_revision += 1

    def get_contradictions(self) -> List[Tuple[Claim, Claim]]:
        pairs = []
        for c1_id, c2_id in self.contradictions:
            if c1_id in self.claims and c2_id in self.claims:
                pairs.append((self.claims[c1_id], self.claims[c2_id]))
        return pairs

    def get_adjacent_claims(
        self,
        entity_id: str,
        direction: str = "outgoing",
        predicate: Optional[str] = None,
    ) -> List[Tuple[Claim, Entity]]:
        """Traverses adjacent claims from entity_id using predicate adjacency indexes."""
        results: List[Tuple[Claim, Entity]] = []
        seen_pairs: Set[Tuple[str, str]] = set()
        pred_upper = predicate.strip().upper() if predicate else None
        pred_is_symmetric = is_symmetric_predicate(pred_upper) if pred_upper else False

        def _append_unique(claim: Claim, neighbor: Optional[Entity]) -> None:
            if neighbor and (claim.id, neighbor.id) not in seen_pairs:
                seen_pairs.add((claim.id, neighbor.id))
                results.append((claim, neighbor))

        if direction in ("outgoing", "both") or pred_is_symmetric:
            if pred_upper:
                claim_ids = sorted(self.adj_outgoing.get((entity_id, pred_upper), set()))
            else:
                claim_ids = sorted(self.subject_to_claims.get(entity_id, set()))
            for cid in claim_ids:
                claim = self.claims.get(cid)
                if not claim:
                    continue
                if direction in ("outgoing", "both") or is_symmetric_predicate(claim.predicate):
                    _append_unique(claim, self.entities.get(claim.object_id))

        if direction in ("incoming", "both") or pred_is_symmetric:
            if pred_upper:
                claim_ids = sorted(self.adj_incoming.get((entity_id, pred_upper), set()))
            else:
                claim_ids = sorted(self.object_to_claims.get(entity_id, set()))
            for cid in claim_ids:
                claim = self.claims.get(cid)
                if not claim:
                    continue
                if direction in ("incoming", "both") or is_symmetric_predicate(claim.predicate):
                    _append_unique(claim, self.entities.get(claim.subject_id))

        return results

    # ------------------------------------------------------------------
    # Revision-validated reusable derived graph intelligence helpers
    # ------------------------------------------------------------------

    def get_entity_names_map(self) -> Dict[str, List[str]]:
        """Returns cached mapping entity_id -> [canonical_name, *aliases], refreshed on entity changes."""
        key = (self._revisions.entity_revision, len(self.entities))
        if self._entity_names_cache_rev != key:
            self._entity_names_cache = {
                e.id: [e.canonical_name, *e.aliases]
                for e in self.entities.values()
            }
            self._entity_names_cache_rev = key
        return self._entity_names_cache

    def get_cached_corpus_dependency(self) -> Any:
        """Returns cached SourceDependencySummary across documents, invalidated on doc/evidence changes."""
        key = (
            self._revisions.document_revision,
            self._revisions.evidence_revision,
            self._revisions.dependency_revision,
            len(self.documents),
            len(self.evidence),
        )
        if self._corpus_dep_cache_key != key:
            if not self.documents:
                self._corpus_dep_cache = None
            else:
                from backend.app.evidence.dependency import SourceDependencyAnalyzer

                analyzer = SourceDependencyAnalyzer()
                self._corpus_dep_cache = analyzer.analyze_documents(
                    list(self.documents.values()),
                    list(self.evidence.values()),
                )
            self._corpus_dep_cache_key = key
        return self._corpus_dep_cache

    def get_cached_evidence_assessment(
        self,
        evidence: Evidence,
        claim: Claim,
        document: Optional[Document],
    ) -> Any:
        """Returns revision-keyed classify_evidence_record verdict for (evidence_id, claim_id)."""
        rev_key = (
            self._revisions.entity_revision,
            self._revisions.document_revision,
            self._revisions.evidence_revision,
            len(self.entities),
            len(self.documents),
        )
        if self._evidence_assessment_cache_rev != rev_key:
            self._evidence_assessment_cache.clear()
            self._evidence_assessment_cache_rev = rev_key

        cache_entry_key = f"{evidence.id}|{claim.id}"
        cached = self._evidence_assessment_cache.get(cache_entry_key)
        if cached is not None:
            return cached

        from backend.app.evidence.classification import classify_evidence_record

        assess = classify_evidence_record(
            evidence=evidence,
            claim=claim,
            document=document,
            entity_names_map=self.get_entity_names_map(),
        )
        self._evidence_assessment_cache[cache_entry_key] = assess
        return assess

    def get_cached_claim_support_profile(self, claim: Claim, conflict_count: int = 0) -> Any:
        """Returns revision-keyed ClaimSupportProfile reusing cached corpus dependency groups."""
        rev_token = (
            f"{self._revisions.global_revision}|"
            f"e{len(self.entities)}_c{len(self.claims)}_ev{len(self.evidence)}_d{len(self.documents)}"
        )
        if self._claim_profile_cache_rev != rev_token:
            self._claim_profile_cache.clear()
            self._claim_profile_cache_rev = rev_token

        cache_entry_key = f"{claim.id}|{conflict_count}"
        cached = self._claim_profile_cache.get(cache_entry_key)
        if cached is not None:
            return cached

        from backend.app.evidence.profiles import build_claim_support_profile

        ev_list = self.get_evidence_for_claim(claim.id)
        ev_doc_ids = {ev.document_id for ev in ev_list}
        sup_docs = [self.documents[did] for did in ev_doc_ids if did in self.documents]
        profile = build_claim_support_profile(
            claim=claim,
            evidence_list=ev_list,
            docs_by_id={d.id: d for d in sup_docs},
            entity_names_map=self.get_entity_names_map(),
            conflict_count=conflict_count,
        )
        self._claim_profile_cache[cache_entry_key] = profile
        return profile

    def get_full_graph(self) -> Dict[str, Any]:
        """Constructs an exportable Cytoscape.js compatible graph payload."""
        nodes = []
        edges = []

        # Entities
        for e in self.entities.values():
            nodes.append(
                {
                    "data": {
                        "id": e.id,
                        "label": e.canonical_name,
                        "type": "Entity",
                        "entity_type": e.type.value,
                        "description": e.description or "",
                        "aliases": e.aliases,
                    }
                }
            )

        # Claims
        for c in self.claims.values():
            nodes.append(
                {
                    "data": {
                        "id": c.id,
                        "label": f"{c.predicate} ({c.polarity.value})",
                        "type": "Claim",
                        "predicate": c.predicate,
                        "polarity": c.polarity.value,
                        "temporal_scope": c.temporal_scope or "",
                        "confidence": c.confidence,
                        "has_contradiction": len(c.contradiction_ids) > 0,
                    }
                }
            )
            # Edges: Subject -> Claim -> Object
            edges.append(
                {
                    "data": {
                        "id": f"{c.subject_id}_subj_{c.id}",
                        "source": c.subject_id,
                        "target": c.id,
                        "label": "SUBJECT_OF",
                        "rel_type": "SUBJECT_OF",
                    }
                }
            )
            edges.append(
                {
                    "data": {
                        "id": f"{c.id}_obj_{c.object_id}",
                        "source": c.id,
                        "target": c.object_id,
                        "label": "OBJECT",
                        "rel_type": "OBJECT",
                    }
                }
            )

        # Documents
        for d in self.documents.values():
            nodes.append(
                {
                    "data": {
                        "id": d.id,
                        "label": d.title,
                        "type": "Document",
                        "source_type": d.source_type,
                        "content_hash": d.content_hash,
                    }
                }
            )

        # Evidence
        for ev in self.evidence.values():
            nodes.append(
                {
                    "data": {
                        "id": ev.id,
                        "label": f"Quote [{ev.char_offset_start}:{ev.char_offset_end}]",
                        "type": "Evidence",
                        "quote": ev.quote,
                        "page": ev.page,
                        "offsets": [ev.char_offset_start, ev.char_offset_end],
                        "confidence": ev.confidence,
                    }
                }
            )
            # Edges: Claim -> Evidence -> Document
            edges.append(
                {
                    "data": {
                        "id": f"{ev.claim_id}_supp_{ev.id}",
                        "source": ev.claim_id,
                        "target": ev.id,
                        "label": "SUPPORTED_BY",
                        "rel_type": "SUPPORTED_BY",
                    }
                }
            )
            edges.append(
                {
                    "data": {
                        "id": f"{ev.id}_from_{ev.document_id}",
                        "source": ev.id,
                        "target": ev.document_id,
                        "label": "FROM_DOCUMENT",
                        "rel_type": "FROM_DOCUMENT",
                    }
                }
            )

        # Contradictions
        for c1_id, c2_id in self.contradictions:
            edges.append(
                {
                    "data": {
                        "id": f"{c1_id}_contra_{c2_id}",
                        "source": c1_id,
                        "target": c2_id,
                        "label": "CONTRADICTS",
                        "rel_type": "CONTRADICTS",
                    }
                }
            )

        return {
            "storage_mode": self.get_storage_mode(),
            "elements": {
                "nodes": nodes,
                "edges": edges,
            },
            "stats": {
                "entities": len(self.entities),
                "claims": len(self.claims),
                "evidence": len(self.evidence),
                "documents": len(self.documents),
                "contradictions": len(self.contradictions),
            },
        }
