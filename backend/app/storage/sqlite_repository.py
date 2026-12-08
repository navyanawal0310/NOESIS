"""SQLite-backed graph repository preserving native in-memory indexing & Q-05 latency."""

from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from backend.app.graph.base import GraphRevisions
from backend.app.graph.in_memory import InMemoryGraphRepository
from backend.app.ontology.models import (
    Claim,
    Document,
    Entity,
    EntityType,
    Evidence,
    EvidenceClassification,
    Polarity,
)
from backend.app.storage.sqlite_db import SQLiteStorageEngine


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class SQLiteWorkspaceGraphRepository(InMemoryGraphRepository):
    """Per-workspace durable graph repository backed by SQLite with full RAM indexing."""

    def __init__(
        self,
        workspace_id: str,
        db_engine: SQLiteStorageEngine,
        lazy_hydrate: bool = False,
    ) -> None:
        super().__init__()
        self.workspace_id = workspace_id
        self.db_engine = db_engine
        self._lock = threading.RLock()
        self._revisions = GraphRevisions(workspace_id=workspace_id)
        self._hydrated = False
        if not lazy_hydrate:
            self.hydrate()

    def get_storage_mode(self) -> str:
        return "sqlite"

    def is_healthy(self) -> bool:
        return bool(self.db_engine.get_health_info().get("is_healthy"))

    def _clear_ram_only(self) -> None:
        self.entities.clear()
        self.claims.clear()
        self.evidence.clear()
        self.documents.clear()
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

    def hydrate(self) -> None:
        """Loads workspace graph state from SQLite into native O(1) RAM indexes once."""
        with self._lock:
            self._clear_ram_only()
            with self.db_engine.read_conn() as conn:
                ws_row = conn.execute(
                    """
                    SELECT entity_rev, claim_rev, evidence_rev, document_rev, dependency_rev, contradiction_rev
                    FROM workspaces WHERE workspace_id = ?
                    """,
                    (self.workspace_id,),
                ).fetchone()

                doc_rows = conn.execute(
                    "SELECT * FROM documents WHERE workspace_id = ?",
                    (self.workspace_id,),
                ).fetchall()
                for row in doc_rows:
                    meta = json.loads(row["metadata_json"] or "{}")
                    meta.setdefault("version_number", int(row["version_number"]))
                    meta.setdefault("is_latest_version", bool(row["is_latest_version"]))
                    meta.setdefault("processing_status", row["processing_status"])
                    if row["parent_document_id"]:
                        meta.setdefault("parent_document_id", row["parent_document_id"])
                    doc = Document(
                        id=row["id"],
                        title=row["title"],
                        source_type=row["source_type"],
                        publication_date=row["publication_date"],
                        source_uri=row["source_uri"],
                        content_hash=row["content_hash"],
                        ingestion_timestamp=row["ingestion_timestamp"],
                        raw_text=row["raw_text"],
                        metadata=meta,
                    )
                    self.documents[doc.id] = doc

                ent_rows = conn.execute(
                    "SELECT * FROM entities WHERE workspace_id = ?",
                    (self.workspace_id,),
                ).fetchall()
                for row in ent_rows:
                    entity = Entity(
                        id=row["id"],
                        canonical_name=row["canonical_name"],
                        type=EntityType(row["entity_type"]),
                        aliases=json.loads(row["aliases_json"] or "[]"),
                        description=row["description"],
                        metadata=json.loads(row["metadata_json"] or "{}"),
                    )
                    self.entities[entity.id] = entity
                    self.subject_to_claims.setdefault(entity.id, set())
                    self.object_to_claims.setdefault(entity.id, set())
                    self._index_entity(entity)

                claim_rows = conn.execute(
                    "SELECT * FROM claims WHERE workspace_id = ?",
                    (self.workspace_id,),
                ).fetchall()
                for row in claim_rows:
                    claim = Claim(
                        id=row["id"],
                        subject_id=row["subject_id"],
                        predicate=row["predicate"],
                        object_id=row["object_id"],
                        polarity=Polarity(row["polarity"]),
                        temporal_scope=row["temporal_scope"],
                        confidence=float(row["confidence"]),
                        evidence_ids=json.loads(row["evidence_ids_json"] or "[]"),
                        contradiction_ids=json.loads(row["contradiction_ids_json"] or "[]"),
                        modality=row["modality"],
                        attribution=row["attribution"],
                        qualifiers=json.loads(row["qualifiers_json"] or "{}"),
                    )
                    self.claims[claim.id] = claim
                    self._index_claim(claim)

                ev_rows = conn.execute(
                    "SELECT * FROM evidence WHERE workspace_id = ?",
                    (self.workspace_id,),
                ).fetchall()
                for row in ev_rows:
                    cls_val = row["classification"]
                    cls_enum = EvidenceClassification(cls_val) if cls_val else None
                    ev = Evidence(
                        id=row["id"],
                        claim_id=row["claim_id"],
                        document_id=row["document_id"],
                        quote=row["quote"],
                        page=row["page"],
                        chunk_id=row["chunk_id"],
                        char_offset_start=int(row["char_offset_start"]),
                        char_offset_end=int(row["char_offset_end"]),
                        confidence=float(row["confidence"]),
                        classification=cls_enum,
                        modality=row["modality"],
                        attribution=row["attribution"],
                        source_origin=row["source_origin"],
                    )
                    self.evidence[ev.id] = ev
                    self.claim_to_evidence.setdefault(ev.claim_id, set()).add(ev.id)
                    self.document_to_evidence.setdefault(ev.document_id, set()).add(ev.id)
                    self.document_to_claims.setdefault(ev.document_id, set()).add(ev.claim_id)
                    if ev.claim_id in self.claims and ev.id not in self.claims[ev.claim_id].evidence_ids:
                        self.claims[ev.claim_id].evidence_ids.append(ev.id)

                contra_rows = conn.execute(
                    "SELECT claim_id_1, claim_id_2 FROM contradictions WHERE workspace_id = ?",
                    (self.workspace_id,),
                ).fetchall()
                for row in contra_rows:
                    c1_id = row["claim_id_1"]
                    c2_id = row["claim_id_2"]
                    if c1_id in self.claims and c2_id in self.claims:
                        pair = tuple(sorted([c1_id, c2_id]))
                        self.contradictions.add(pair)
                        self.contradiction_adjacency.setdefault(c1_id, set()).add(c2_id)
                        self.contradiction_adjacency.setdefault(c2_id, set()).add(c1_id)
                        if c2_id not in self.claims[c1_id].contradiction_ids:
                            self.claims[c1_id].contradiction_ids.append(c2_id)
                        if c1_id not in self.claims[c2_id].contradiction_ids:
                            self.claims[c2_id].contradiction_ids.append(c1_id)

                if ws_row is not None:
                    self._revisions = GraphRevisions(
                        workspace_id=self.workspace_id,
                        entity_revision=int(ws_row["entity_rev"]),
                        claim_revision=int(ws_row["claim_rev"]),
                        evidence_revision=int(ws_row["evidence_rev"]),
                        document_revision=int(ws_row["document_rev"]),
                        dependency_revision=int(ws_row["dependency_rev"]),
                        contradiction_revision=int(ws_row["contradiction_rev"]),
                    )
                else:
                    self._revisions = GraphRevisions(workspace_id=self.workspace_id)
                self._hydrated = True

    def _sync_revisions_tx(self, conn: sqlite3.Connection) -> None:
        conn.execute(
            """
            UPDATE workspaces
            SET entity_rev = ?, claim_rev = ?, evidence_rev = ?,
                document_rev = ?, dependency_rev = ?, contradiction_rev = ?,
                updated_at = ?
            WHERE workspace_id = ?
            """,
            (
                self._revisions.entity_revision,
                self._revisions.claim_revision,
                self._revisions.evidence_revision,
                self._revisions.document_revision,
                self._revisions.dependency_revision,
                self._revisions.contradiction_revision,
                _utc_now_iso(),
                self.workspace_id,
            ),
        )

    def add_entity(self, entity: Entity) -> Entity:
        with self._lock:
            saved = super().add_entity(entity)
            with self.db_engine.transaction() as conn:
                conn.execute(
                    """
                    INSERT INTO entities (
                        workspace_id, id, canonical_name, entity_type,
                        description, aliases_json, metadata_json, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(workspace_id, id) DO UPDATE SET
                        canonical_name = excluded.canonical_name,
                        entity_type = excluded.entity_type,
                        description = excluded.description,
                        aliases_json = excluded.aliases_json,
                        metadata_json = excluded.metadata_json,
                        updated_at = excluded.updated_at
                    """,
                    (
                        self.workspace_id,
                        saved.id,
                        saved.canonical_name,
                        saved.type.value,
                        saved.description,
                        json.dumps(saved.aliases),
                        json.dumps(saved.metadata),
                        _utc_now_iso(),
                    ),
                )
                self._sync_revisions_tx(conn)
            return saved

    def add_claim(self, claim: Claim) -> Claim:
        with self._lock:
            saved = super().add_claim(claim)
            with self.db_engine.transaction() as conn:
                conn.execute(
                    """
                    INSERT INTO claims (
                        workspace_id, id, subject_id, predicate, object_id, polarity,
                        temporal_scope, confidence, evidence_ids_json, contradiction_ids_json,
                        modality, attribution, qualifiers_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(workspace_id, id) DO UPDATE SET
                        confidence = excluded.confidence,
                        evidence_ids_json = excluded.evidence_ids_json,
                        contradiction_ids_json = excluded.contradiction_ids_json,
                        modality = COALESCE(excluded.modality, claims.modality),
                        attribution = COALESCE(excluded.attribution, claims.attribution),
                        qualifiers_json = excluded.qualifiers_json
                    """,
                    (
                        self.workspace_id,
                        saved.id,
                        saved.subject_id,
                        saved.predicate,
                        saved.object_id,
                        saved.polarity.value,
                        saved.temporal_scope,
                        float(saved.confidence),
                        json.dumps(saved.evidence_ids),
                        json.dumps(saved.contradiction_ids),
                        saved.modality,
                        saved.attribution,
                        json.dumps(saved.qualifiers),
                    ),
                )
                self._sync_revisions_tx(conn)
            return saved

    def add_evidence(self, evidence: Evidence) -> Evidence:
        with self._lock:
            saved = super().add_evidence(evidence)
            with self.db_engine.transaction() as conn:
                conn.execute(
                    """
                    INSERT INTO evidence (
                        workspace_id, id, claim_id, document_id, document_version_id,
                        quote, page, chunk_id, char_offset_start, char_offset_end,
                        confidence, classification, modality, attribution, source_origin
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(workspace_id, id) DO UPDATE SET
                        quote = excluded.quote,
                        page = excluded.page,
                        chunk_id = excluded.chunk_id,
                        char_offset_start = excluded.char_offset_start,
                        char_offset_end = excluded.char_offset_end,
                        confidence = excluded.confidence,
                        classification = excluded.classification,
                        modality = excluded.modality,
                        attribution = excluded.attribution,
                        source_origin = excluded.source_origin
                    """,
                    (
                        self.workspace_id,
                        saved.id,
                        saved.claim_id,
                        saved.document_id,
                        None,
                        saved.quote,
                        saved.page,
                        saved.chunk_id,
                        int(saved.char_offset_start),
                        int(saved.char_offset_end),
                        float(saved.confidence),
                        saved.classification.value if saved.classification else None,
                        saved.modality,
                        saved.attribution,
                        saved.source_origin,
                    ),
                )
                if saved.claim_id in self.claims:
                    claim = self.claims[saved.claim_id]
                    conn.execute(
                        "UPDATE claims SET evidence_ids_json = ? WHERE workspace_id = ? AND id = ?",
                        (json.dumps(claim.evidence_ids), self.workspace_id, claim.id),
                    )
                self._sync_revisions_tx(conn)
            return saved

    def add_document(self, document: Document) -> Document:
        with self._lock:
            saved = super().add_document(document)
            version_number = int(saved.metadata.get("version_number", 1))
            parent_doc_id = saved.metadata.get("parent_document_id")
            is_latest = 1 if saved.metadata.get("is_latest_version", True) else 0
            proc_status = str(saved.metadata.get("processing_status", "indexed"))
            with self.db_engine.transaction() as conn:
                conn.execute(
                    """
                    INSERT INTO documents (
                        workspace_id, id, title, source_type, publication_date, source_uri,
                        content_hash, ingestion_timestamp, raw_text, version_number,
                        parent_document_id, is_latest_version, processing_status, metadata_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(workspace_id, id) DO UPDATE SET
                        title = excluded.title,
                        source_type = excluded.source_type,
                        publication_date = excluded.publication_date,
                        source_uri = excluded.source_uri,
                        content_hash = excluded.content_hash,
                        ingestion_timestamp = excluded.ingestion_timestamp,
                        raw_text = excluded.raw_text,
                        version_number = excluded.version_number,
                        parent_document_id = excluded.parent_document_id,
                        is_latest_version = excluded.is_latest_version,
                        processing_status = excluded.processing_status,
                        metadata_json = excluded.metadata_json
                    """,
                    (
                        self.workspace_id,
                        saved.id,
                        saved.title,
                        saved.source_type,
                        saved.publication_date,
                        saved.source_uri,
                        saved.content_hash,
                        saved.ingestion_timestamp,
                        saved.raw_text,
                        version_number,
                        parent_doc_id,
                        is_latest,
                        proc_status,
                        json.dumps(saved.metadata),
                    ),
                )
                self._sync_revisions_tx(conn)
            return saved

    def add_contradiction(self, claim_id_1: str, claim_id_2: str) -> None:
        with self._lock:
            before_rev = self._revisions.contradiction_revision
            super().add_contradiction(claim_id_1, claim_id_2)
            if claim_id_1 in self.claims and claim_id_2 in self.claims:
                pair = tuple(sorted([claim_id_1, claim_id_2]))
                with self.db_engine.transaction() as conn:
                    conn.execute(
                        """
                        INSERT OR IGNORE INTO contradictions (workspace_id, claim_id_1, claim_id_2)
                        VALUES (?, ?, ?)
                        """,
                        (self.workspace_id, pair[0], pair[1]),
                    )
                    conn.execute(
                        "UPDATE claims SET contradiction_ids_json = ? WHERE workspace_id = ? AND id = ?",
                        (json.dumps(self.claims[claim_id_1].contradiction_ids), self.workspace_id, claim_id_1),
                    )
                    conn.execute(
                        "UPDATE claims SET contradiction_ids_json = ? WHERE workspace_id = ? AND id = ?",
                        (json.dumps(self.claims[claim_id_2].contradiction_ids), self.workspace_id, claim_id_2),
                    )
                    if self._revisions.contradiction_revision != before_rev:
                        self._sync_revisions_tx(conn)

    def clear(self) -> None:
        with self._lock:
            super().clear()
            self._revisions.workspace_id = self.workspace_id
            with self.db_engine.transaction() as conn:
                conn.execute("DELETE FROM contradictions WHERE workspace_id = ?", (self.workspace_id,))
                conn.execute("DELETE FROM evidence WHERE workspace_id = ?", (self.workspace_id,))
                conn.execute("DELETE FROM claims WHERE workspace_id = ?", (self.workspace_id,))
                conn.execute("DELETE FROM document_versions WHERE workspace_id = ?", (self.workspace_id,))
                conn.execute("DELETE FROM documents WHERE workspace_id = ?", (self.workspace_id,))
                self._sync_revisions_tx(conn)

    def check_document_ingest_status(self, title: str, content_hash: str) -> Dict[str, Any]:
        """Detects exact duplicate content vs updated version for an existing document title."""
        norm_title = (title or "").strip().lower()
        with self.db_engine.read_conn() as conn:
            exact = conn.execute(
                """
                SELECT id, title, version_number, processing_status
                FROM documents
                WHERE workspace_id = ? AND content_hash = ? AND processing_status != 'failed'
                LIMIT 1
                """,
                (self.workspace_id, content_hash),
            ).fetchone()
            if exact is not None:
                return {
                    "status": "duplicate",
                    "existing_document_id": exact["id"],
                    "existing_title": exact["title"],
                    "version_number": int(exact["version_number"]),
                }

            same_title = conn.execute(
                """
                SELECT id, title, version_number, content_hash
                FROM documents
                WHERE workspace_id = ? AND LOWER(TRIM(title)) = ?
                ORDER BY version_number DESC
                LIMIT 1
                """,
                (self.workspace_id, norm_title),
            ).fetchone()
            if same_title is not None:
                return {
                    "status": "new_version",
                    "parent_document_id": same_title["id"],
                    "next_version_number": int(same_title["version_number"]) + 1,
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
        """Persists an immutable version entry for an ingested document and updates latest flag."""
        version_id = f"docver_{uuid.uuid4().hex[:12]}"
        with self._lock:
            updated_meta = dict(document.metadata or {})
            updated_meta["version_number"] = version_number
            updated_meta["parent_document_id"] = parent_document_id
            updated_meta["is_latest_version"] = True
            updated_meta["processing_status"] = processing_status
            updated_doc = document.model_copy(update={"metadata": updated_meta})
            self.documents[updated_doc.id] = updated_doc

            with self.db_engine.transaction() as conn:
                if parent_document_id:
                    conn.execute(
                        "UPDATE documents SET is_latest_version = 0 WHERE workspace_id = ? AND (id = ? OR LOWER(TRIM(title)) = ?)",
                        (self.workspace_id, parent_document_id, document.title.strip().lower()),
                    )
                conn.execute(
                    """
                    UPDATE documents
                    SET version_number = ?, parent_document_id = ?, is_latest_version = 1,
                        processing_status = ?, metadata_json = ?
                    WHERE workspace_id = ? AND id = ?
                    """,
                    (
                        version_number,
                        parent_document_id,
                        processing_status,
                        json.dumps(updated_meta),
                        self.workspace_id,
                        document.id,
                    ),
                )
                conn.execute(
                    """
                    INSERT INTO document_versions (
                        version_id, workspace_id, document_id, version_number, filename,
                        content_hash, raw_text, ingestion_timestamp, processing_status,
                        claim_ids_json, evidence_ids_json, metadata_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        version_id,
                        self.workspace_id,
                        document.id,
                        version_number,
                        document.title,
                        document.content_hash,
                        document.raw_text,
                        document.ingestion_timestamp,
                        processing_status,
                        json.dumps(claim_ids or []),
                        json.dumps(evidence_ids or []),
                        json.dumps(updated_meta),
                    ),
                )
        return version_id

    def list_document_versions(self) -> List[Dict[str, Any]]:
        with self.db_engine.read_conn() as conn:
            rows = conn.execute(
                """
                SELECT version_id, document_id, version_number, filename, content_hash,
                       ingestion_timestamp, processing_status, claim_ids_json, evidence_ids_json, metadata_json
                FROM document_versions
                WHERE workspace_id = ?
                ORDER BY ingestion_timestamp DESC, version_number DESC
                """,
                (self.workspace_id,),
            ).fetchall()
            result: List[Dict[str, Any]] = []
            for r in rows:
                cids = json.loads(r["claim_ids_json"] or "[]")
                eids = json.loads(r["evidence_ids_json"] or "[]")
                result.append(
                    {
                        "version_id": r["version_id"],
                        "document_id": r["document_id"],
                        "version_number": int(r["version_number"]),
                        "filename": r["filename"],
                        "content_hash": r["content_hash"],
                        "ingestion_timestamp": r["ingestion_timestamp"],
                        "processing_status": r["processing_status"],
                        "claim_count": len(cids),
                        "evidence_count": len(eids),
                        "metadata": json.loads(r["metadata_json"] or "{}"),
                    }
                )
            return result

    def append_evolution_event(
        self,
        event_type: str,
        summary: str,
        details: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """Persists a genuine timestamped graph evolution milestone for this workspace."""
        now_iso = _utc_now_iso()
        event_id = f"evo_{uuid.uuid4().hex[:12]}"
        counts = {
            "entities": len(self.entities),
            "claims": len(self.claims),
            "evidence": len(self.evidence),
            "documents": len(self.documents),
            "contradictions": len(self.contradictions),
        }
        rev = self._revisions.global_revision
        with self.db_engine.transaction() as conn:
            conn.execute(
                """
                INSERT INTO graph_evolution_events (
                    event_id, workspace_id, revision, event_type, summary,
                    details_json, counts_json, timestamp
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    event_id,
                    self.workspace_id,
                    rev,
                    event_type,
                    summary,
                    json.dumps(details or {}),
                    json.dumps(counts),
                    now_iso,
                ),
            )
        return {
            "event_id": event_id,
            "workspace_id": self.workspace_id,
            "revision": rev,
            "event_type": event_type,
            "summary": summary,
            "details": details or {},
            "counts": counts,
            "timestamp": now_iso,
        }

    def list_evolution_events(self, limit: int = 200) -> List[Dict[str, Any]]:
        with self.db_engine.read_conn() as conn:
            rows = conn.execute(
                """
                SELECT event_id, revision, event_type, summary, details_json, counts_json, timestamp
                FROM graph_evolution_events
                WHERE workspace_id = ?
                ORDER BY timestamp ASC
                LIMIT ?
                """,
                (self.workspace_id, limit),
            ).fetchall()
            return [
                {
                    "event_id": r["event_id"],
                    "revision": r["revision"],
                    "event_type": r["event_type"],
                    "summary": r["summary"],
                    "details": json.loads(r["details_json"] or "{}"),
                    "counts": json.loads(r["counts_json"] or "{}"),
                    "timestamp": r["timestamp"],
                }
                for r in rows
            ]

    def append_activity(
        self,
        event_type: str,
        summary: str,
        actor_kind: str = "system",
        details: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        now_iso = _utc_now_iso()
        log_id = f"act_{uuid.uuid4().hex[:12]}"
        with self.db_engine.transaction() as conn:
            conn.execute(
                """
                INSERT INTO workspace_activity_log (
                    log_id, workspace_id, event_type, actor_kind, summary, details_json, timestamp
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    log_id,
                    self.workspace_id,
                    event_type,
                    actor_kind,
                    summary,
                    json.dumps(details or {}),
                    now_iso,
                ),
            )
        return {
            "log_id": log_id,
            "workspace_id": self.workspace_id,
            "event_type": event_type,
            "actor_kind": actor_kind,
            "summary": summary,
            "details": details or {},
            "timestamp": now_iso,
        }

    def list_activity(self, limit: int = 100) -> List[Dict[str, Any]]:
        with self.db_engine.read_conn() as conn:
            rows = conn.execute(
                """
                SELECT log_id, event_type, actor_kind, summary, details_json, timestamp
                FROM workspace_activity_log
                WHERE workspace_id = ?
                ORDER BY timestamp DESC
                LIMIT ?
                """,
                (self.workspace_id, limit),
            ).fetchall()
            return [
                {
                    "log_id": r["log_id"],
                    "event_type": r["event_type"],
                    "actor_kind": r["actor_kind"],
                    "summary": r["summary"],
                    "details": json.loads(r["details_json"] or "{}"),
                    "timestamp": r["timestamp"],
                }
                for r in rows
            ]
