"""Multi-workspace lifecycle, persistent analyst state, and concurrency manager."""

from __future__ import annotations

import json
import logging
import re
import sqlite3
import threading
import uuid
from collections import OrderedDict
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from backend.app.storage.models import (
    ANALYST_RECORD_TYPES,
    CURRENT_DB_SCHEMA_VERSION,
    AnalystRecordEnvelope,
    AnalystRecordUpsert,
    BrowserMigrationItemSummary,
    BrowserMigrationRequest,
    BrowserMigrationResponse,
    PersistentThreadPayload,
    StorageStatusResponse,
    WorkspaceCreateRequest,
    WorkspaceMetadata,
    WorkspaceType,
    WorkspaceUpdateRequest,
)
from backend.app.storage.sqlite_db import SQLiteStorageEngine
from backend.app.storage.sqlite_repository import SQLiteWorkspaceGraphRepository

logger = logging.getLogger("noesis.storage.workspace_manager")

DEFAULT_WORKSPACE_ID = "research-workspace"
DEMO_WORKSPACE_ID = "demo-synthetic"


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _slugify(value: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", (value or "").strip().lower()).strip("-")
    return cleaned[:24] or "workspace"


class VersionConflictError(RuntimeError):
    """Raised when optimistic version check fails during concurrent record/thread save."""

    def __init__(self, current_version: int, expected_version: int, entity_id: str) -> None:
        self.current_version = current_version
        self.expected_version = expected_version
        self.entity_id = entity_id
        super().__init__(
            f"Version conflict for '{entity_id}': expected v{expected_version}, stored v{current_version}."
        )


class WorkspaceNotFoundError(KeyError):
    """Raised when a requested workspace ID does not exist."""


class WorkspaceManager:
    """Coordinates isolated SQLite workspaces, lazy repository caching, and durable analyst state."""

    def __init__(self, db_engine: SQLiteStorageEngine, max_cached_repos: int = 8) -> None:
        self.db_engine = db_engine
        self.max_cached_repos = max(2, max_cached_repos)
        self._repo_cache: "OrderedDict[str, SQLiteWorkspaceGraphRepository]" = OrderedDict()
        self._lock = threading.RLock()

    def initialize_on_startup(self) -> str:
        """Initializes fresh DB cleanly without ever overwriting existing user workspaces."""
        with self._lock:
            with self.db_engine.read_conn() as conn:
                count_row = conn.execute("SELECT COUNT(*) AS cnt FROM workspaces").fetchone()
                ws_count = int(count_row["cnt"]) if count_row else 0

            if ws_count == 0:
                logger.info("Fresh SQLite store detected. Creating default personal & demo workspaces.")
                self.create_workspace(
                    WorkspaceCreateRequest(
                        workspace_id=DEFAULT_WORKSPACE_ID,
                        name="Research Workspace",
                        description="Clean personal intelligence workspace for your uploaded documents and investigations.",
                        workspace_type=WorkspaceType.PERSONAL_INVESTIGATION,
                    ),
                    activate=False,
                    _allow_demo_flag=False,
                )
                demo_ws = self.load_or_reset_demo_workspace(reset=True, activate=True)
                return demo_ws.workspace_id

            # Existing DB: preserve every workspace untouched and restore active workspace pointer
            active_id = self.get_active_workspace_id()
            logger.info("Restored existing durable SQLite database (%d workspaces, active=%s).", ws_count, active_id)
            return active_id

    def _compute_workspace_metadata(self, conn: sqlite3.Connection, row: sqlite3.Row) -> WorkspaceMetadata:
        ws_id = row["workspace_id"]
        doc_c = conn.execute("SELECT COUNT(*) FROM documents WHERE workspace_id = ?", (ws_id,)).fetchone()[0]
        ent_c = conn.execute("SELECT COUNT(*) FROM entities WHERE workspace_id = ?", (ws_id,)).fetchone()[0]
        clm_c = conn.execute("SELECT COUNT(*) FROM claims WHERE workspace_id = ?", (ws_id,)).fetchone()[0]
        ev_c = conn.execute("SELECT COUNT(*) FROM evidence WHERE workspace_id = ?", (ws_id,)).fetchone()[0]
        ct_c = conn.execute("SELECT COUNT(*) FROM contradictions WHERE workspace_id = ?", (ws_id,)).fetchone()[0]
        th_c = conn.execute("SELECT COUNT(*) FROM investigation_threads WHERE workspace_id = ?", (ws_id,)).fetchone()[0]
        rec_c = conn.execute("SELECT COUNT(*) FROM analyst_records WHERE workspace_id = ?", (ws_id,)).fetchone()[0]

        rev = (
            f"{ws_id}:e{int(row['entity_rev'])}_c{int(row['claim_rev'])}_"
            f"ev{int(row['evidence_rev'])}_d{int(row['document_rev'])}_"
            f"dep{int(row['dependency_rev'])}_ct{int(row['contradiction_rev'])}"
        )
        return WorkspaceMetadata(
            workspace_id=ws_id,
            name=row["name"],
            description=row["description"] or "",
            workspace_type=WorkspaceType(row["workspace_type"]),
            created_at=row["created_at"],
            updated_at=row["updated_at"],
            last_opened_at=row["last_opened_at"],
            archived_at=row["archived_at"],
            is_demo=bool(row["is_demo"]),
            storage_schema_version=int(row["storage_schema_version"]),
            document_count=int(doc_c),
            entity_count=int(ent_c),
            claim_count=int(clm_c),
            evidence_count=int(ev_c),
            contradiction_count=int(ct_c),
            thread_count=int(th_c),
            analyst_record_count=int(rec_c),
            graph_revision=rev,
            settings=json.loads(row["settings_json"] or "{}"),
        )

    def list_workspaces(self, include_archived: bool = True) -> List[WorkspaceMetadata]:
        with self.db_engine.read_conn() as conn:
            sql = "SELECT * FROM workspaces"
            if not include_archived:
                sql += " WHERE archived_at IS NULL"
            sql += " ORDER BY is_demo ASC, last_opened_at DESC, created_at ASC"
            rows = conn.execute(sql).fetchall()
            return [self._compute_workspace_metadata(conn, r) for r in rows]

    def get_workspace(self, workspace_id: str) -> Optional[WorkspaceMetadata]:
        with self.db_engine.read_conn() as conn:
            row = conn.execute(
                "SELECT * FROM workspaces WHERE workspace_id = ?",
                (workspace_id,),
            ).fetchone()
            if row is None:
                return None
            return self._compute_workspace_metadata(conn, row)

    def get_active_workspace_id(self) -> str:
        with self.db_engine.read_conn() as conn:
            row = conn.execute(
                "SELECT value FROM app_state WHERE key = 'active_workspace_id'"
            ).fetchone()
            if row is not None:
                candidate = row["value"]
                exists = conn.execute(
                    "SELECT workspace_id FROM workspaces WHERE workspace_id = ?",
                    (candidate,),
                ).fetchone()
                if exists is not None:
                    return candidate

            fallback = conn.execute(
                """
                SELECT workspace_id FROM workspaces
                WHERE archived_at IS NULL
                ORDER BY last_opened_at DESC, created_at ASC
                LIMIT 1
                """
            ).fetchone()
            if fallback is not None:
                return fallback["workspace_id"]

            any_ws = conn.execute("SELECT workspace_id FROM workspaces LIMIT 1").fetchone()
            if any_ws is not None:
                return any_ws["workspace_id"]

        # Create clean empty workspace if database has none
        ws = self.create_workspace(
            WorkspaceCreateRequest(
                workspace_id=DEFAULT_WORKSPACE_ID,
                name="Research Workspace",
                workspace_type=WorkspaceType.PERSONAL_INVESTIGATION,
            ),
            activate=True,
        )
        return ws.workspace_id

    def set_active_workspace_id(self, workspace_id: str) -> WorkspaceMetadata:
        with self._lock:
            now_iso = _utc_now_iso()
            with self.db_engine.transaction() as conn:
                row = conn.execute(
                    "SELECT * FROM workspaces WHERE workspace_id = ?",
                    (workspace_id,),
                ).fetchone()
                if row is None:
                    raise WorkspaceNotFoundError(f"Workspace '{workspace_id}' does not exist.")
                conn.execute(
                    "UPDATE workspaces SET last_opened_at = ? WHERE workspace_id = ?",
                    (now_iso, workspace_id),
                )
                conn.execute(
                    """
                    INSERT INTO app_state (key, value, updated_at)
                    VALUES ('active_workspace_id', ?, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                    """,
                    (workspace_id, now_iso),
                )
            ws = self.get_workspace(workspace_id)
            assert ws is not None
            return ws

    def resolve_workspace_id(self, requested_workspace_id: Optional[str] = None) -> str:
        if requested_workspace_id and requested_workspace_id.strip():
            ws_id = requested_workspace_id.strip()
            with self.db_engine.read_conn() as conn:
                row = conn.execute(
                    "SELECT workspace_id FROM workspaces WHERE workspace_id = ?",
                    (ws_id,),
                ).fetchone()
                if row is None:
                    raise WorkspaceNotFoundError(f"Workspace '{ws_id}' not found.")
            return ws_id
        return self.get_active_workspace_id()

    def get_repository(self, workspace_id: Optional[str] = None) -> SQLiteWorkspaceGraphRepository:
        ws_id = self.resolve_workspace_id(workspace_id)
        with self._lock:
            repo = self._repo_cache.get(ws_id)
            if repo is not None:
                self._repo_cache.move_to_end(ws_id)
                return repo
            repo = SQLiteWorkspaceGraphRepository(ws_id, self.db_engine, lazy_hydrate=False)
            self._repo_cache[ws_id] = repo
            while len(self._repo_cache) > self.max_cached_repos:
                self._repo_cache.popitem(last=False)
            return repo

    def evict_cached_repository(self, workspace_id: Optional[str] = None) -> None:
        with self._lock:
            if workspace_id is None:
                self._repo_cache.clear()
            else:
                self._repo_cache.pop(workspace_id, None)

    def create_workspace(
        self,
        req: WorkspaceCreateRequest,
        activate: bool = True,
        _allow_demo_flag: bool = False,
    ) -> WorkspaceMetadata:
        with self._lock:
            now_iso = _utc_now_iso()
            requested_id = (req.workspace_id or "").strip()
            if requested_id:
                ws_id = re.sub(r"[^a-zA-Z0-9_-]", "-", requested_id)[:48]
            else:
                ws_id = f"ws-{_slugify(req.name)}-{uuid.uuid4().hex[:6]}"

            is_demo = 1 if (_allow_demo_flag and req.workspace_type == WorkspaceType.SYNTHETIC_DEMONSTRATION) else 0
            with self.db_engine.transaction() as conn:
                existing = conn.execute(
                    "SELECT workspace_id FROM workspaces WHERE workspace_id = ?",
                    (ws_id,),
                ).fetchone()
                if existing is not None:
                    ws_id = f"{ws_id}-{uuid.uuid4().hex[:4]}"

                conn.execute(
                    """
                    INSERT INTO workspaces (
                        workspace_id, name, description, workspace_type,
                        created_at, updated_at, last_opened_at, archived_at,
                        is_demo, storage_schema_version, settings_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
                    """,
                    (
                        ws_id,
                        req.name.strip(),
                        (req.description or "").strip(),
                        req.workspace_type.value,
                        now_iso,
                        now_iso,
                        now_iso,
                        is_demo,
                        CURRENT_DB_SCHEMA_VERSION,
                        json.dumps(req.settings or {}),
                    ),
                )
                if activate:
                    conn.execute(
                        """
                        INSERT INTO app_state (key, value, updated_at)
                        VALUES ('active_workspace_id', ?, ?)
                        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                        """,
                        (ws_id, now_iso),
                    )
            repo = self.get_repository(ws_id)
            repo.append_activity(
                "workspace_created",
                f"Created workspace '{req.name.strip()}' ({req.workspace_type.value}).",
                actor_kind="user",
                details={"workspace_type": req.workspace_type.value},
            )
            ws = self.get_workspace(ws_id)
            assert ws is not None
            return ws

    def update_workspace(self, workspace_id: str, req: WorkspaceUpdateRequest) -> WorkspaceMetadata:
        with self._lock:
            existing = self.get_workspace(workspace_id)
            if existing is None:
                raise WorkspaceNotFoundError(f"Workspace '{workspace_id}' not found.")
            now_iso = _utc_now_iso()
            new_name = req.name.strip() if req.name is not None else existing.name
            new_desc = req.description.strip() if req.description is not None else existing.description
            new_type = req.workspace_type.value if req.workspace_type is not None else existing.workspace_type.value
            new_settings = req.settings if req.settings is not None else existing.settings
            with self.db_engine.transaction() as conn:
                conn.execute(
                    """
                    UPDATE workspaces
                    SET name = ?, description = ?, workspace_type = ?, settings_json = ?, updated_at = ?
                    WHERE workspace_id = ?
                    """,
                    (new_name, new_desc, new_type, json.dumps(new_settings), now_iso, workspace_id),
                )
            repo = self.get_repository(workspace_id)
            repo.append_activity("workspace_updated", f"Updated workspace '{new_name}'.", actor_kind="user")
            ws = self.get_workspace(workspace_id)
            assert ws is not None
            return ws

    def archive_workspace(self, workspace_id: str) -> WorkspaceMetadata:
        with self._lock:
            ws = self.get_workspace(workspace_id)
            if ws is None:
                raise WorkspaceNotFoundError(f"Workspace '{workspace_id}' not found.")
            now_iso = _utc_now_iso()
            with self.db_engine.transaction() as conn:
                conn.execute(
                    "UPDATE workspaces SET archived_at = ?, updated_at = ? WHERE workspace_id = ?",
                    (now_iso, now_iso, workspace_id),
                )
            self.get_repository(workspace_id).append_activity(
                "workspace_archived", f"Archived workspace '{ws.name}'.", actor_kind="user"
            )
            updated = self.get_workspace(workspace_id)
            assert updated is not None
            return updated

    def restore_workspace(self, workspace_id: str) -> WorkspaceMetadata:
        with self._lock:
            ws = self.get_workspace(workspace_id)
            if ws is None:
                raise WorkspaceNotFoundError(f"Workspace '{workspace_id}' not found.")
            now_iso = _utc_now_iso()
            with self.db_engine.transaction() as conn:
                conn.execute(
                    "UPDATE workspaces SET archived_at = NULL, updated_at = ? WHERE workspace_id = ?",
                    (now_iso, workspace_id),
                )
            self.get_repository(workspace_id).append_activity(
                "workspace_restored", f"Restored archived workspace '{ws.name}'.", actor_kind="user"
            )
            updated = self.get_workspace(workspace_id)
            assert updated is not None
            return updated

    def delete_workspace(self, workspace_id: str) -> bool:
        with self._lock:
            existing = self.get_workspace(workspace_id)
            if existing is None:
                raise WorkspaceNotFoundError(f"Workspace '{workspace_id}' not found.")
            all_ws = self.list_workspaces(include_archived=True)
            if len(all_ws) <= 1:
                raise ValueError("Cannot delete the only remaining workspace. Create another workspace first.")

            active_id = self.get_active_workspace_id()
            self.evict_cached_repository(workspace_id)
            with self.db_engine.transaction() as conn:
                conn.execute("DELETE FROM workspaces WHERE workspace_id = ?", (workspace_id,))
            if active_id == workspace_id:
                remaining = self.list_workspaces(include_archived=False) or self.list_workspaces(include_archived=True)
                if remaining:
                    self.set_active_workspace_id(remaining[0].workspace_id)
            return True

    def duplicate_workspace(
        self,
        source_workspace_id: str,
        new_name: Optional[str] = None,
        include_analyst_state: bool = True,
        as_non_demo: bool = True,
    ) -> WorkspaceMetadata:
        with self._lock:
            src = self.get_workspace(source_workspace_id)
            if src is None:
                raise WorkspaceNotFoundError(f"Workspace '{source_workspace_id}' not found.")
            clone_name = (new_name or f"{src.name} (Copy)").strip()
            target_type = (
                WorkspaceType.PERSONAL_INVESTIGATION
                if (as_non_demo and src.workspace_type == WorkspaceType.SYNTHETIC_DEMONSTRATION)
                else src.workspace_type
            )
            now_iso = _utc_now_iso()
            new_id = f"ws-{_slugify(clone_name)}-{uuid.uuid4().hex[:6]}"

            with self.db_engine.transaction() as conn:
                src_row = conn.execute(
                    "SELECT * FROM workspaces WHERE workspace_id = ?",
                    (source_workspace_id,),
                ).fetchone()
                assert src_row is not None
                conn.execute(
                    """
                    INSERT INTO workspaces (
                        workspace_id, name, description, workspace_type,
                        created_at, updated_at, last_opened_at, archived_at,
                        is_demo, storage_schema_version, settings_json,
                        entity_rev, claim_rev, evidence_rev, document_rev, dependency_rev, contradiction_rev
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        new_id,
                        clone_name,
                        src.description,
                        target_type.value,
                        now_iso,
                        now_iso,
                        now_iso,
                        0 if as_non_demo else int(src_row["is_demo"]),
                        CURRENT_DB_SCHEMA_VERSION,
                        src_row["settings_json"],
                        int(src_row["entity_rev"]),
                        int(src_row["claim_rev"]),
                        int(src_row["evidence_rev"]),
                        int(src_row["document_rev"]),
                        int(src_row["dependency_rev"]),
                        int(src_row["contradiction_rev"]),
                    ),
                )
                for table in ("entities", "claims", "documents", "evidence", "contradictions"):
                    cols_info = conn.execute(f"PRAGMA table_info({table})").fetchall()
                    col_names = [c["name"] for c in cols_info]
                    select_exprs = ["?" if c == "workspace_id" else c for c in col_names]
                    col_list = ", ".join(col_names)
                    sel_list = ", ".join(select_exprs)
                    conn.execute(
                        f"INSERT INTO {table} ({col_list}) SELECT {sel_list} FROM {table} WHERE workspace_id = ?",
                        (new_id, source_workspace_id),
                    )
                for row in conn.execute(
                    "SELECT * FROM document_versions WHERE workspace_id = ?",
                    (source_workspace_id,),
                ).fetchall():
                    conn.execute(
                        """
                        INSERT INTO document_versions (
                            version_id, workspace_id, document_id, version_number, filename,
                            content_hash, raw_text, ingestion_timestamp, processing_status,
                            claim_ids_json, evidence_ids_json, metadata_json
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            f"docver_{uuid.uuid4().hex[:12]}",
                            new_id,
                            row["document_id"],
                            row["version_number"],
                            row["filename"],
                            row["content_hash"],
                            row["raw_text"],
                            row["ingestion_timestamp"],
                            row["processing_status"],
                            row["claim_ids_json"],
                            row["evidence_ids_json"],
                            row["metadata_json"],
                        ),
                    )
                if include_analyst_state:
                    for row in conn.execute(
                        "SELECT * FROM investigation_threads WHERE workspace_id = ?",
                        (source_workspace_id,),
                    ).fetchall():
                        conn.execute(
                            """
                            INSERT INTO investigation_threads (
                                workspace_id, thread_id, title, parent_thread_id, parent_message_id,
                                branched_from_entity_name, graph_revision_at_last_run, context_json,
                                messages_json, created_at, updated_at, version
                            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                            """,
                            (
                                new_id,
                                row["thread_id"],
                                row["title"],
                                row["parent_thread_id"],
                                row["parent_message_id"],
                                row["branched_from_entity_name"],
                                row["graph_revision_at_last_run"],
                                row["context_json"],
                                row["messages_json"],
                                row["created_at"],
                                now_iso,
                                row["version"],
                            ),
                        )
                    for row in conn.execute(
                        "SELECT * FROM analyst_records WHERE workspace_id = ?",
                        (source_workspace_id,),
                    ).fetchall():
                        conn.execute(
                            """
                            INSERT INTO analyst_records (
                                workspace_id, record_type, record_id, title, payload_json,
                                graph_revision, schema_version, created_at, updated_at, version
                            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                            """,
                            (
                                new_id,
                                row["record_type"],
                                row["record_id"],
                                row["title"],
                                row["payload_json"],
                                row["graph_revision"],
                                row["schema_version"],
                                row["created_at"],
                                now_iso,
                                row["version"],
                            ),
                        )

            self.get_repository(new_id).append_activity(
                "workspace_duplicated",
                f"Duplicated workspace '{src.name}' into '{clone_name}'.",
                actor_kind="user",
                details={"source_workspace_id": source_workspace_id},
            )
            cloned = self.get_workspace(new_id)
            assert cloned is not None
            return cloned

    def load_or_reset_demo_workspace(self, reset: bool = False, activate: bool = True) -> WorkspaceMetadata:
        """Creates or resets the explicit synthetic demo workspace without touching user workspaces."""
        from scripts.seed_graph import seed_database

        with self._lock:
            existing = self.get_workspace(DEMO_WORKSPACE_ID)
            if existing is None:
                self.create_workspace(
                    WorkspaceCreateRequest(
                        workspace_id=DEMO_WORKSPACE_ID,
                        name="Synthetic Research Demo",
                        description="Isolated curated synthetic benchmark corpus for NOESIS demonstrations and stress tests.",
                        workspace_type=WorkspaceType.SYNTHETIC_DEMONSTRATION,
                    ),
                    activate=activate,
                    _allow_demo_flag=True,
                )
            demo_repo = self.get_repository(DEMO_WORKSPACE_ID)
            if reset or len(demo_repo.entities) == 0:
                seed_database(clear_existing=True, repo=demo_repo)
                demo_repo.append_evolution_event(
                    "demo_seeded",
                    f"Seeded synthetic demonstration corpus ({len(demo_repo.documents)} documents, {len(demo_repo.claims)} claims).",
                    details={"reset": reset},
                )
                demo_repo.append_activity(
                    "demo_reset" if reset else "demo_loaded",
                    "Synthetic demonstration workspace initialized with curated benchmark corpus.",
                    actor_kind="system",
                )
            if activate:
                return self.set_active_workspace_id(DEMO_WORKSPACE_ID)
            ws = self.get_workspace(DEMO_WORKSPACE_ID)
            assert ws is not None
            return ws

    def duplicate_demo_workspace(self, new_name: str = "Demo Sandbox Copy") -> WorkspaceMetadata:
        self.load_or_reset_demo_workspace(reset=False, activate=False)
        cloned = self.duplicate_workspace(
            DEMO_WORKSPACE_ID,
            new_name=new_name,
            include_analyst_state=True,
            as_non_demo=True,
        )
        return self.set_active_workspace_id(cloned.workspace_id)

    # ------------------------------------------------------------------
    # Investigation Threads Persistence
    # ------------------------------------------------------------------

    def list_threads(self, workspace_id: str) -> List[PersistentThreadPayload]:
        self.resolve_workspace_id(workspace_id)
        with self.db_engine.read_conn() as conn:
            rows = conn.execute(
                """
                SELECT * FROM investigation_threads
                WHERE workspace_id = ?
                ORDER BY updated_at DESC
                """,
                (workspace_id,),
            ).fetchall()
            return [
                PersistentThreadPayload(
                    thread_id=r["thread_id"],
                    title=r["title"],
                    parent_thread_id=r["parent_thread_id"],
                    parent_message_id=r["parent_message_id"],
                    branched_from_entity_name=r["branched_from_entity_name"],
                    graph_revision_at_last_run=r["graph_revision_at_last_run"] or "",
                    context=json.loads(r["context_json"] or "{}"),
                    messages=json.loads(r["messages_json"] or "[]"),
                    created_at=r["created_at"],
                    updated_at=r["updated_at"],
                    version=int(r["version"]),
                )
                for r in rows
            ]

    def upsert_thread(self, workspace_id: str, payload: PersistentThreadPayload) -> PersistentThreadPayload:
        self.resolve_workspace_id(workspace_id)
        now_iso = _utc_now_iso()
        with self.db_engine.transaction() as conn:
            existing = conn.execute(
                "SELECT version, created_at FROM investigation_threads WHERE workspace_id = ? AND thread_id = ?",
                (workspace_id, payload.thread_id),
            ).fetchone()
            if existing is not None:
                cur_v = int(existing["version"])
                if payload.expected_version is not None and payload.expected_version != cur_v:
                    raise VersionConflictError(cur_v, payload.expected_version, payload.thread_id)
                next_v = cur_v + 1
                created_at = existing["created_at"]
            else:
                next_v = 1
                created_at = payload.created_at or now_iso

            updated_at = payload.updated_at or now_iso
            conn.execute(
                """
                INSERT INTO investigation_threads (
                    workspace_id, thread_id, title, parent_thread_id, parent_message_id,
                    branched_from_entity_name, graph_revision_at_last_run, context_json,
                    messages_json, created_at, updated_at, version
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(workspace_id, thread_id) DO UPDATE SET
                    title = excluded.title,
                    parent_thread_id = excluded.parent_thread_id,
                    parent_message_id = excluded.parent_message_id,
                    branched_from_entity_name = excluded.branched_from_entity_name,
                    graph_revision_at_last_run = excluded.graph_revision_at_last_run,
                    context_json = excluded.context_json,
                    messages_json = excluded.messages_json,
                    updated_at = excluded.updated_at,
                    version = excluded.version
                """,
                (
                    workspace_id,
                    payload.thread_id,
                    payload.title,
                    payload.parent_thread_id,
                    payload.parent_message_id,
                    payload.branched_from_entity_name,
                    payload.graph_revision_at_last_run,
                    json.dumps(payload.context or {}),
                    json.dumps(payload.messages or []),
                    created_at,
                    updated_at,
                    next_v,
                ),
            )
            conn.execute(
                "UPDATE workspaces SET updated_at = ? WHERE workspace_id = ?",
                (now_iso, workspace_id),
            )
        return PersistentThreadPayload(
            thread_id=payload.thread_id,
            title=payload.title,
            parent_thread_id=payload.parent_thread_id,
            parent_message_id=payload.parent_message_id,
            branched_from_entity_name=payload.branched_from_entity_name,
            graph_revision_at_last_run=payload.graph_revision_at_last_run,
            context=payload.context,
            messages=payload.messages,
            created_at=created_at,
            updated_at=updated_at,
            version=next_v,
        )

    def delete_thread(self, workspace_id: str, thread_id: str) -> bool:
        self.resolve_workspace_id(workspace_id)
        with self.db_engine.transaction() as conn:
            cur = conn.execute(
                "DELETE FROM investigation_threads WHERE workspace_id = ? AND thread_id = ?",
                (workspace_id, thread_id),
            )
            return cur.rowcount > 0

    # ------------------------------------------------------------------
    # Unified Analyst Records Persistence
    # ------------------------------------------------------------------

    @staticmethod
    def _validate_record_type(record_type: str) -> str:
        rt = record_type.strip().lower()
        if rt not in ANALYST_RECORD_TYPES:
            raise ValueError(
                f"Unsupported analyst record_type '{record_type}'. Expected one of {sorted(ANALYST_RECORD_TYPES)}."
            )
        return rt

    def list_records(self, workspace_id: str, record_type: Optional[str] = None) -> List[AnalystRecordEnvelope]:
        self.resolve_workspace_id(workspace_id)
        with self.db_engine.read_conn() as conn:
            if record_type:
                rt = self._validate_record_type(record_type)
                rows = conn.execute(
                    """
                    SELECT * FROM analyst_records
                    WHERE workspace_id = ? AND record_type = ?
                    ORDER BY updated_at DESC
                    """,
                    (workspace_id, rt),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT * FROM analyst_records
                    WHERE workspace_id = ?
                    ORDER BY updated_at DESC
                    """,
                    (workspace_id,),
                ).fetchall()
            return [
                AnalystRecordEnvelope(
                    workspace_id=r["workspace_id"],
                    record_type=r["record_type"],
                    record_id=r["record_id"],
                    title=r["title"] or "",
                    payload=json.loads(r["payload_json"] or "{}"),
                    graph_revision=r["graph_revision"] or "",
                    schema_version=int(r["schema_version"]),
                    created_at=r["created_at"],
                    updated_at=r["updated_at"],
                    version=int(r["version"]),
                )
                for r in rows
            ]

    def upsert_record(
        self,
        workspace_id: str,
        record_type: str,
        req: AnalystRecordUpsert,
    ) -> AnalystRecordEnvelope:
        self.resolve_workspace_id(workspace_id)
        rt = self._validate_record_type(record_type)
        now_iso = _utc_now_iso()
        with self.db_engine.transaction() as conn:
            existing = conn.execute(
                """
                SELECT version, created_at FROM analyst_records
                WHERE workspace_id = ? AND record_type = ? AND record_id = ?
                """,
                (workspace_id, rt, req.record_id),
            ).fetchone()
            if existing is not None:
                cur_v = int(existing["version"])
                if req.expected_version is not None and req.expected_version != cur_v:
                    raise VersionConflictError(cur_v, req.expected_version, req.record_id)
                next_v = cur_v + 1
                created_at = existing["created_at"]
            else:
                next_v = 1
                created_at = now_iso

            conn.execute(
                """
                INSERT INTO analyst_records (
                    workspace_id, record_type, record_id, title, payload_json,
                    graph_revision, schema_version, created_at, updated_at, version
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(workspace_id, record_type, record_id) DO UPDATE SET
                    title = excluded.title,
                    payload_json = excluded.payload_json,
                    graph_revision = excluded.graph_revision,
                    schema_version = excluded.schema_version,
                    updated_at = excluded.updated_at,
                    version = excluded.version
                """,
                (
                    workspace_id,
                    rt,
                    req.record_id,
                    req.title or "",
                    json.dumps(req.payload or {}),
                    req.graph_revision or "",
                    CURRENT_DB_SCHEMA_VERSION,
                    created_at,
                    now_iso,
                    next_v,
                ),
            )
            conn.execute(
                "UPDATE workspaces SET updated_at = ? WHERE workspace_id = ?",
                (now_iso, workspace_id),
            )
        return AnalystRecordEnvelope(
            workspace_id=workspace_id,
            record_type=rt,
            record_id=req.record_id,
            title=req.title or "",
            payload=req.payload or {},
            graph_revision=req.graph_revision or "",
            schema_version=CURRENT_DB_SCHEMA_VERSION,
            created_at=created_at,
            updated_at=now_iso,
            version=next_v,
        )

    def bulk_upsert_records(
        self,
        workspace_id: str,
        record_type: str,
        items: List[AnalystRecordUpsert],
    ) -> List[AnalystRecordEnvelope]:
        return [self.upsert_record(workspace_id, record_type, item) for item in items]

    def delete_record(self, workspace_id: str, record_type: str, record_id: str) -> bool:
        self.resolve_workspace_id(workspace_id)
        rt = self._validate_record_type(record_type)
        with self.db_engine.transaction() as conn:
            cur = conn.execute(
                """
                DELETE FROM analyst_records
                WHERE workspace_id = ? AND record_type = ? AND record_id = ?
                """,
                (workspace_id, rt, record_id),
            )
            return cur.rowcount > 0

    # ------------------------------------------------------------------
    # Idempotent Browser LocalStorage Migration
    # ------------------------------------------------------------------

    def migrate_browser_data(
        self,
        workspace_id: str,
        req: BrowserMigrationRequest,
    ) -> BrowserMigrationResponse:
        self.resolve_workspace_id(workspace_id)
        repo = self.get_repository(workspace_id)
        items_summary: List[BrowserMigrationItemSummary] = []
        errors: List[str] = []
        migrated_count = 0
        duplicate_count = 0
        incompatible_count = 0
        unresolved_ref_count = 0

        with self.db_engine.read_conn() as conn:
            existing_threads = {
                r["thread_id"]
                for r in conn.execute(
                    "SELECT thread_id FROM investigation_threads WHERE workspace_id = ?",
                    (workspace_id,),
                ).fetchall()
            }
            existing_records = {
                (r["record_type"], r["record_id"])
                for r in conn.execute(
                    "SELECT record_type, record_id FROM analyst_records WHERE workspace_id = ?",
                    (workspace_id,),
                ).fetchall()
            }

        def _check_refs(payload: Dict[str, Any]) -> List[str]:
            warnings: List[str] = []
            for ent_id in payload.get("entityIds") or payload.get("linkedEntityIds") or []:
                if ent_id and ent_id not in repo.entities:
                    warnings.append(f"Entity '{ent_id}' not found in workspace graph.")
            for cid in payload.get("claimIds") or payload.get("supportingClaimIds") or []:
                if cid and cid not in repo.claims:
                    warnings.append(f"Claim '{cid}' not found in workspace graph.")
            for did in payload.get("documentIds") or []:
                if did and did not in repo.documents:
                    warnings.append(f"Document '{did}' not found in workspace graph.")
            return warnings

        # 1. Threads
        for th in req.threads:
            if not isinstance(th, dict):
                incompatible_count += 1
                continue
            tid = str(th.get("id") or th.get("thread_id") or "")
            title = str(th.get("title") or "Migrated Thread")
            if not tid:
                incompatible_count += 1
                items_summary.append(
                    BrowserMigrationItemSummary(
                        record_id="missing_id",
                        record_type="thread",
                        title=title,
                        status="incompatible",
                        warnings=["Thread entry is missing an identifier."],
                    )
                )
                continue
            if tid in existing_threads:
                duplicate_count += 1
                items_summary.append(
                    BrowserMigrationItemSummary(
                        record_id=tid,
                        record_type="thread",
                        title=title,
                        status="duplicate",
                    )
                )
                continue
            if not req.dry_run:
                payload = PersistentThreadPayload(
                    thread_id=tid,
                    title=title,
                    parent_thread_id=th.get("parentThreadId") or th.get("parent_thread_id"),
                    parent_message_id=th.get("parentMessageId") or th.get("parent_message_id"),
                    branched_from_entity_name=th.get("branchedFromEntityName") or th.get("branched_from_entity_name"),
                    graph_revision_at_last_run=str(th.get("graphRevisionAtLastRun") or ""),
                    context=dict(th.get("context") or {}),
                    messages=list(th.get("messages") or []),
                )
                self.upsert_thread(workspace_id, payload)
            existing_threads.add(tid)
            migrated_count += 1
            items_summary.append(
                BrowserMigrationItemSummary(
                    record_id=tid,
                    record_type="thread",
                    title=title,
                    status="new",
                )
            )

        # 2. Analyst record collections
        record_buckets: Dict[str, List[Dict[str, Any]]] = {
            "saved_finding": req.saved_findings,
            "saved_discovery": req.saved_discoveries,
            "atlas_bookmark": req.bookmarks,
            "canvas_board": req.canvas_boards,
            "hypothesis": req.hypotheses,
            "evidence_assignment": req.evidence_assignments,
            "collection": req.collections,
            "research_task": req.tasks,
            "stress_experiment": req.experiments,
            "conflict_review": req.conflict_reviews,
            "journal_entry": req.journal_entries,
        }

        for rtype, items in record_buckets.items():
            for item in items:
                if not isinstance(item, dict):
                    incompatible_count += 1
                    continue
                rid = str(
                    item.get("id")
                    or item.get("record_id")
                    or item.get("claimId")
                    or item.get("bookmark_id")
                    or ""
                )
                if not rid:
                    rid = uuid.uuid4().hex[:10]
                title = str(
                    item.get("title")
                    or item.get("name")
                    or item.get("statement")
                    or item.get("label")
                    or item.get("question")
                    or rid
                )[:200]
                key = (rtype, rid)
                if key in existing_records:
                    duplicate_count += 1
                    items_summary.append(
                        BrowserMigrationItemSummary(
                            record_id=rid,
                            record_type=rtype,
                            title=title,
                            status="duplicate",
                        )
                    )
                    continue

                warnings = _check_refs(item)
                item_status = "unresolved_refs" if warnings else "new"
                if warnings:
                    unresolved_ref_count += 1

                if not req.dry_run:
                    self.upsert_record(
                        workspace_id,
                        rtype,
                        AnalystRecordUpsert(
                            record_id=rid,
                            record_type=rtype,
                            title=title,
                            payload=item,
                            graph_revision=repo.get_revisions().global_revision,
                        ),
                    )
                existing_records.add(key)
                migrated_count += 1
                items_summary.append(
                    BrowserMigrationItemSummary(
                        record_id=rid,
                        record_type=rtype,
                        title=title,
                        status=item_status,
                        warnings=warnings,
                    )
                )

        if not req.dry_run and migrated_count > 0:
            repo.append_activity(
                "browser_migration",
                f"Migrated {migrated_count} browser local records into durable SQLite storage.",
                actor_kind="user",
                details={
                    "migrated_count": migrated_count,
                    "duplicate_count": duplicate_count,
                    "unresolved_reference_count": unresolved_ref_count,
                },
            )

        return BrowserMigrationResponse(
            dry_run=req.dry_run,
            workspace_id=workspace_id,
            migrated_count=migrated_count,
            duplicate_count=duplicate_count,
            incompatible_count=incompatible_count,
            unresolved_reference_count=unresolved_ref_count,
            items=items_summary,
            errors=errors,
        )

    # ------------------------------------------------------------------
    # Storage Diagnostics
    # ------------------------------------------------------------------

    def get_storage_status(self) -> StorageStatusResponse:
        health = self.db_engine.get_health_info()
        workspaces = self.list_workspaces(include_archived=True)
        with self.db_engine.read_conn() as conn:
            last_bak = conn.execute(
                """
                SELECT created_at, checksum_sha256
                FROM backup_history
                ORDER BY created_at DESC
                LIMIT 1
                """
            ).fetchone()
        return StorageStatusResponse(
            storage_mode="sqlite",
            db_path=str(health["db_path"]),
            is_healthy=bool(health["is_healthy"]),
            schema_version=int(health["schema_version"]),
            workspace_count=len(workspaces),
            total_documents=sum(w.document_count for w in workspaces),
            total_analyst_records=sum(w.analyst_record_count for w in workspaces),
            total_threads=sum(w.thread_count for w in workspaces),
            db_size_bytes=int(health["db_size_bytes"]),
            wal_size_bytes=int(health["wal_size_bytes"]),
            last_backup_at=last_bak["created_at"] if last_bak else None,
            last_backup_checksum=last_bak["checksum_sha256"] if last_bak else None,
            error=health.get("error"),
        )
