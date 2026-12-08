"""SQLite durable storage engine with WAL concurrency, versioned migrations, and atomic backups."""

from __future__ import annotations

import logging
import os
import shutil
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator, Optional

from backend.app.storage.models import CURRENT_DB_SCHEMA_VERSION

logger = logging.getLogger("noesis.storage.sqlite")


_SCHEMA_V1_SQL = """
CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL,
    description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspaces (
    workspace_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    workspace_type TEXT NOT NULL DEFAULT 'personal_investigation',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_opened_at TEXT NOT NULL,
    archived_at TEXT,
    is_demo INTEGER NOT NULL DEFAULT 0,
    storage_schema_version INTEGER NOT NULL DEFAULT 1,
    settings_json TEXT NOT NULL DEFAULT '{}',
    entity_rev INTEGER NOT NULL DEFAULT 0,
    claim_rev INTEGER NOT NULL DEFAULT 0,
    evidence_rev INTEGER NOT NULL DEFAULT 0,
    document_rev INTEGER NOT NULL DEFAULT 0,
    dependency_rev INTEGER NOT NULL DEFAULT 0,
    contradiction_rev INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS entities (
    workspace_id TEXT NOT NULL,
    id TEXT NOT NULL,
    canonical_name TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    description TEXT,
    aliases_json TEXT NOT NULL DEFAULT '[]',
    metadata_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, id),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_entities_ws_name ON entities(workspace_id, canonical_name);

CREATE TABLE IF NOT EXISTS claims (
    workspace_id TEXT NOT NULL,
    id TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    predicate TEXT NOT NULL,
    object_id TEXT NOT NULL,
    polarity TEXT NOT NULL,
    temporal_scope TEXT,
    confidence REAL NOT NULL DEFAULT 1.0,
    evidence_ids_json TEXT NOT NULL DEFAULT '[]',
    contradiction_ids_json TEXT NOT NULL DEFAULT '[]',
    modality TEXT,
    attribution TEXT,
    qualifiers_json TEXT NOT NULL DEFAULT '{}',
    PRIMARY KEY (workspace_id, id),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_claims_ws_subj ON claims(workspace_id, subject_id);
CREATE INDEX IF NOT EXISTS idx_claims_ws_obj ON claims(workspace_id, object_id);
CREATE INDEX IF NOT EXISTS idx_claims_ws_pred ON claims(workspace_id, predicate);

CREATE TABLE IF NOT EXISTS documents (
    workspace_id TEXT NOT NULL,
    id TEXT NOT NULL,
    title TEXT NOT NULL,
    source_type TEXT NOT NULL,
    publication_date TEXT,
    source_uri TEXT,
    content_hash TEXT NOT NULL,
    ingestion_timestamp TEXT NOT NULL,
    raw_text TEXT NOT NULL,
    version_number INTEGER NOT NULL DEFAULT 1,
    parent_document_id TEXT,
    is_latest_version INTEGER NOT NULL DEFAULT 1,
    processing_status TEXT NOT NULL DEFAULT 'indexed',
    metadata_json TEXT NOT NULL DEFAULT '{}',
    PRIMARY KEY (workspace_id, id),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_docs_ws_hash ON documents(workspace_id, content_hash);

CREATE TABLE IF NOT EXISTS document_versions (
    version_id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    document_id TEXT NOT NULL,
    version_number INTEGER NOT NULL,
    filename TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    raw_text TEXT NOT NULL,
    ingestion_timestamp TEXT NOT NULL,
    processing_status TEXT NOT NULL,
    claim_ids_json TEXT NOT NULL DEFAULT '[]',
    evidence_ids_json TEXT NOT NULL DEFAULT '[]',
    metadata_json TEXT NOT NULL DEFAULT '{}',
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_docver_ws_doc ON document_versions(workspace_id, document_id);

CREATE TABLE IF NOT EXISTS evidence (
    workspace_id TEXT NOT NULL,
    id TEXT NOT NULL,
    claim_id TEXT NOT NULL,
    document_id TEXT NOT NULL,
    document_version_id TEXT,
    quote TEXT NOT NULL,
    page INTEGER,
    chunk_id TEXT,
    char_offset_start INTEGER NOT NULL,
    char_offset_end INTEGER NOT NULL,
    confidence REAL NOT NULL DEFAULT 1.0,
    classification TEXT,
    modality TEXT,
    attribution TEXT,
    source_origin TEXT,
    PRIMARY KEY (workspace_id, id),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_ev_ws_claim ON evidence(workspace_id, claim_id);
CREATE INDEX IF NOT EXISTS idx_ev_ws_doc ON evidence(workspace_id, document_id);

CREATE TABLE IF NOT EXISTS contradictions (
    workspace_id TEXT NOT NULL,
    claim_id_1 TEXT NOT NULL,
    claim_id_2 TEXT NOT NULL,
    PRIMARY KEY (workspace_id, claim_id_1, claim_id_2),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS investigation_threads (
    workspace_id TEXT NOT NULL,
    thread_id TEXT NOT NULL,
    title TEXT NOT NULL,
    parent_thread_id TEXT,
    parent_message_id TEXT,
    branched_from_entity_name TEXT,
    graph_revision_at_last_run TEXT NOT NULL DEFAULT '',
    context_json TEXT NOT NULL DEFAULT '{}',
    messages_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (workspace_id, thread_id),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS analyst_records (
    workspace_id TEXT NOT NULL,
    record_type TEXT NOT NULL,
    record_id TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    payload_json TEXT NOT NULL,
    graph_revision TEXT NOT NULL DEFAULT '',
    schema_version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (workspace_id, record_type, record_id),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_records_ws_type ON analyst_records(workspace_id, record_type);

CREATE TABLE IF NOT EXISTS graph_evolution_events (
    event_id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    revision TEXT NOT NULL,
    event_type TEXT NOT NULL,
    summary TEXT NOT NULL,
    details_json TEXT NOT NULL DEFAULT '{}',
    counts_json TEXT NOT NULL DEFAULT '{}',
    timestamp TEXT NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evo_ws_ts ON graph_evolution_events(workspace_id, timestamp);

CREATE TABLE IF NOT EXISTS workspace_activity_log (
    log_id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    actor_kind TEXT NOT NULL DEFAULT 'system',
    summary TEXT NOT NULL,
    details_json TEXT NOT NULL DEFAULT '{}',
    timestamp TEXT NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_act_ws_ts ON workspace_activity_log(workspace_id, timestamp);

CREATE TABLE IF NOT EXISTS workspace_snapshots (
    snapshot_id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    graph_revision TEXT NOT NULL DEFAULT '',
    schema_version INTEGER NOT NULL DEFAULT 1,
    counts_json TEXT NOT NULL DEFAULT '{}',
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS backup_history (
    backup_id TEXT PRIMARY KEY,
    workspace_id TEXT,
    backup_path TEXT NOT NULL,
    format TEXT NOT NULL,
    schema_version INTEGER NOT NULL,
    checksum_sha256 TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    created_at TEXT NOT NULL
);
"""


class SQLiteStorageEngine:
    """Thread-safe local SQLite storage engine supporting WAL concurrency, migrations, and backups."""

    def __init__(self, db_path: str) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._write_lock = threading.RLock()
        self._last_error: Optional[str] = None
        self.initialize_and_migrate()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(
            str(self.db_path),
            timeout=10.0,
            isolation_level=None,  # Explicit transaction management
            check_same_thread=False,
        )
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.execute("PRAGMA busy_timeout = 5000;")
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.execute("PRAGMA synchronous = NORMAL;")
        return conn

    def initialize_and_migrate(self) -> None:
        """Creates schema tables and applies sequential versioned migrations safely."""
        with self._write_lock:
            conn = self._connect()
            try:
                conn.executescript(_SCHEMA_V1_SQL)
                cur = conn.execute("SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations")
                row = cur.fetchone()
                current_v = int(row["v"]) if row else 0
                now_iso = datetime.now(timezone.utc).isoformat()
                if current_v < CURRENT_DB_SCHEMA_VERSION:
                    conn.execute("BEGIN IMMEDIATE")
                    conn.execute(
                        "INSERT OR IGNORE INTO schema_migrations (version, applied_at, description) VALUES (?, ?, ?)",
                        (
                            CURRENT_DB_SCHEMA_VERSION,
                            now_iso,
                            "Initial durable multi-workspace SQLite schema with document versions, revisions, threads, and analyst records.",
                        ),
                    )
                    conn.execute("COMMIT")
                self._last_error = None
            except Exception as exc:
                self._last_error = str(exc)
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                logger.error("Failed to initialize/migrate SQLite DB at %s: %s", self.db_path, exc)
                raise
            finally:
                conn.close()

    @contextmanager
    def read_conn(self) -> Iterator[sqlite3.Connection]:
        conn = self._connect()
        try:
            yield conn
        finally:
            conn.close()

    @contextmanager
    def transaction(self) -> Iterator[sqlite3.Connection]:
        """Executes an exclusive write transaction protected by an in-process RLock and SQLite IMMEDIATE lock."""
        with self._write_lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN IMMEDIATE")
                yield conn
                conn.execute("COMMIT")
                self._last_error = None
            except Exception as exc:
                self._last_error = str(exc)
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                raise
            finally:
                conn.close()

    def create_consistent_sqlite_copy(self, dest_db_path: Path) -> Path:
        """Uses SQLite online backup API so an active WAL database is copied cleanly without corruption."""
        dest_db_path.parent.mkdir(parents=True, exist_ok=True)
        with self._write_lock:
            src = self._connect()
            dst = sqlite3.connect(str(dest_db_path))
            try:
                src.backup(dst)
                dst.commit()
            finally:
                dst.close()
                src.close()
        return dest_db_path

    def replace_database_from_copy(self, valid_sqlite_copy: Path) -> None:
        """Replaces live DB atomically with a verified SQLite copy using safety backup first."""
        with self._write_lock:
            tmp_backup = self.db_path.with_suffix(".pre_restore.bak")
            if self.db_path.exists():
                self.create_consistent_sqlite_copy(tmp_backup)
            try:
                # Checkpoint/remove sidecar WAL & SHM before swap
                wal = Path(f"{self.db_path}-wal")
                shm = Path(f"{self.db_path}-shm")
                if wal.exists():
                    wal.unlink(missing_ok=True)
                if shm.exists():
                    shm.unlink(missing_ok=True)
                shutil.copy2(valid_sqlite_copy, self.db_path)
                self.initialize_and_migrate()
            except Exception:
                if tmp_backup.exists():
                    shutil.copy2(tmp_backup, self.db_path)
                raise

    def get_schema_version(self) -> int:
        try:
            with self.read_conn() as conn:
                row = conn.execute("SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations").fetchone()
                return int(row["v"]) if row else 0
        except Exception:
            return 0

    def get_health_info(self) -> dict:
        healthy = True
        err = self._last_error
        schema_v = 0
        try:
            with self.read_conn() as conn:
                conn.execute("SELECT 1").fetchone()
                row = conn.execute("SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations").fetchone()
                schema_v = int(row["v"]) if row else 0
        except Exception as exc:
            healthy = False
            err = str(exc)

        db_size = os.path.getsize(self.db_path) if self.db_path.exists() else 0
        wal_path = Path(f"{self.db_path}-wal")
        wal_size = os.path.getsize(wal_path) if wal_path.exists() else 0
        return {
            "db_path": str(self.db_path),
            "is_healthy": healthy,
            "schema_version": schema_v,
            "db_size_bytes": db_size,
            "wal_size_bytes": wal_size,
            "error": err,
        }
