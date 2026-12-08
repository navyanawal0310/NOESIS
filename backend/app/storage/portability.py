"""Snapshots, consistent SQLite backups, and .noesis workspace package portability."""

from __future__ import annotations

import hashlib
import io
import json
import sqlite3
import tempfile
import uuid
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from backend.app.config import settings
from backend.app.storage.models import (
    CURRENT_DB_SCHEMA_VERSION,
    PACKAGE_FORMAT_VERSION,
    SnapshotMetadata,
    WorkspaceCreateRequest,
    WorkspaceMetadata,
    WorkspaceType,
)
from backend.app.storage.workspace_manager import WorkspaceManager, WorkspaceNotFoundError

MAX_PACKAGE_ZIP_BYTES = 50 * 1024 * 1024  # 50 MB
MAX_BACKUP_ZIP_BYTES = 200 * 1024 * 1024  # 200 MB
MAX_ZIP_ENTRIES = 5000


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _validate_zip_members(zf: zipfile.ZipFile, max_entries: int = MAX_ZIP_ENTRIES) -> None:
    infos = zf.infolist()
    if len(infos) > max_entries:
        raise ValueError(f"Archive exceeds maximum allowed entry count ({len(infos)} > {max_entries}).")
    total_uncompressed = 0
    for info in infos:
        name = info.filename
        if name.startswith("/") or name.startswith("\\") or ".." in Path(name).parts or ":" in name:
            raise ValueError(f"Unsafe archive entry path rejected: '{name}'.")
        total_uncompressed += info.file_size
        if total_uncompressed > MAX_BACKUP_ZIP_BYTES:
            raise ValueError("Archive uncompressed payload exceeds safety limit.")


def _serialize_workspace_bundle(conn: sqlite3.Connection, workspace_id: str) -> Dict[str, Any]:
    ws_row = conn.execute("SELECT * FROM workspaces WHERE workspace_id = ?", (workspace_id,)).fetchone()
    if ws_row is None:
        raise WorkspaceNotFoundError(f"Workspace '{workspace_id}' not found.")

    def _fetch_all(table: str) -> List[Dict[str, Any]]:
        rows = conn.execute(f"SELECT * FROM {table} WHERE workspace_id = ?", (workspace_id,)).fetchall()
        return [dict(r) for r in rows]

    return {
        "schema_version": CURRENT_DB_SCHEMA_VERSION,
        "workspace": dict(ws_row),
        "documents": _fetch_all("documents"),
        "document_versions": _fetch_all("document_versions"),
        "entities": _fetch_all("entities"),
        "claims": _fetch_all("claims"),
        "evidence": _fetch_all("evidence"),
        "contradictions": _fetch_all("contradictions"),
        "investigation_threads": _fetch_all("investigation_threads"),
        "analyst_records": _fetch_all("analyst_records"),
        "graph_evolution_events": _fetch_all("graph_evolution_events"),
    }


def _insert_bundle_into_workspace_tx(
    conn: sqlite3.Connection,
    target_workspace_id: str,
    bundle: Dict[str, Any],
    overwrite_workspace_row: bool = False,
) -> None:
    ws_data = dict(bundle.get("workspace") or {})
    if overwrite_workspace_row:
        conn.execute(
            """
            UPDATE workspaces
            SET entity_rev = ?, claim_rev = ?, evidence_rev = ?, document_rev = ?,
                dependency_rev = ?, contradiction_rev = ?, updated_at = ?
            WHERE workspace_id = ?
            """,
            (
                int(ws_data.get("entity_rev", 0)),
                int(ws_data.get("claim_rev", 0)),
                int(ws_data.get("evidence_rev", 0)),
                int(ws_data.get("document_rev", 0)),
                int(ws_data.get("dependency_rev", 0)),
                int(ws_data.get("contradiction_rev", 0)),
                _utc_now_iso(),
                target_workspace_id,
            ),
        )

    for doc in bundle.get("documents", []):
        conn.execute(
            """
            INSERT INTO documents (
                workspace_id, id, title, source_type, publication_date, source_uri,
                content_hash, ingestion_timestamp, raw_text, version_number,
                parent_document_id, is_latest_version, processing_status, metadata_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                target_workspace_id,
                doc["id"],
                doc["title"],
                doc.get("source_type", "txt"),
                doc.get("publication_date"),
                doc.get("source_uri"),
                doc["content_hash"],
                doc["ingestion_timestamp"],
                doc["raw_text"],
                int(doc.get("version_number", 1)),
                doc.get("parent_document_id"),
                int(doc.get("is_latest_version", 1)),
                doc.get("processing_status", "indexed"),
                doc.get("metadata_json", "{}"),
            ),
        )

    for dv in bundle.get("document_versions", []):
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
                target_workspace_id,
                dv["document_id"],
                int(dv.get("version_number", 1)),
                dv["filename"],
                dv["content_hash"],
                dv["raw_text"],
                dv["ingestion_timestamp"],
                dv.get("processing_status", "indexed"),
                dv.get("claim_ids_json", "[]"),
                dv.get("evidence_ids_json", "[]"),
                dv.get("metadata_json", "{}"),
            ),
        )

    for ent in bundle.get("entities", []):
        conn.execute(
            """
            INSERT INTO entities (
                workspace_id, id, canonical_name, entity_type, description,
                aliases_json, metadata_json, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                target_workspace_id,
                ent["id"],
                ent["canonical_name"],
                ent["entity_type"],
                ent.get("description"),
                ent.get("aliases_json", "[]"),
                ent.get("metadata_json", "{}"),
                ent.get("updated_at") or _utc_now_iso(),
            ),
        )

    for clm in bundle.get("claims", []):
        conn.execute(
            """
            INSERT INTO claims (
                workspace_id, id, subject_id, predicate, object_id, polarity,
                temporal_scope, confidence, evidence_ids_json, contradiction_ids_json,
                modality, attribution, qualifiers_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                target_workspace_id,
                clm["id"],
                clm["subject_id"],
                clm["predicate"],
                clm["object_id"],
                clm["polarity"],
                clm.get("temporal_scope"),
                float(clm.get("confidence", 1.0)),
                clm.get("evidence_ids_json", "[]"),
                clm.get("contradiction_ids_json", "[]"),
                clm.get("modality"),
                clm.get("attribution"),
                clm.get("qualifiers_json", "{}"),
            ),
        )

    for ev in bundle.get("evidence", []):
        conn.execute(
            """
            INSERT INTO evidence (
                workspace_id, id, claim_id, document_id, document_version_id,
                quote, page, chunk_id, char_offset_start, char_offset_end,
                confidence, classification, modality, attribution, source_origin
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                target_workspace_id,
                ev["id"],
                ev["claim_id"],
                ev["document_id"],
                ev.get("document_version_id"),
                ev["quote"],
                ev.get("page"),
                ev.get("chunk_id"),
                int(ev["char_offset_start"]),
                int(ev["char_offset_end"]),
                float(ev.get("confidence", 1.0)),
                ev.get("classification"),
                ev.get("modality"),
                ev.get("attribution"),
                ev.get("source_origin"),
            ),
        )

    for ct in bundle.get("contradictions", []):
        conn.execute(
            "INSERT OR IGNORE INTO contradictions (workspace_id, claim_id_1, claim_id_2) VALUES (?, ?, ?)",
            (target_workspace_id, ct["claim_id_1"], ct["claim_id_2"]),
        )

    for th in bundle.get("investigation_threads", []):
        conn.execute(
            """
            INSERT INTO investigation_threads (
                workspace_id, thread_id, title, parent_thread_id, parent_message_id,
                branched_from_entity_name, graph_revision_at_last_run, context_json,
                messages_json, created_at, updated_at, version
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                target_workspace_id,
                th["thread_id"],
                th["title"],
                th.get("parent_thread_id"),
                th.get("parent_message_id"),
                th.get("branched_from_entity_name"),
                th.get("graph_revision_at_last_run", ""),
                th.get("context_json", "{}"),
                th.get("messages_json", "[]"),
                th.get("created_at") or _utc_now_iso(),
                th.get("updated_at") or _utc_now_iso(),
                int(th.get("version", 1)),
            ),
        )

    for rec in bundle.get("analyst_records", []):
        conn.execute(
            """
            INSERT INTO analyst_records (
                workspace_id, record_type, record_id, title, payload_json,
                graph_revision, schema_version, created_at, updated_at, version
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                target_workspace_id,
                rec["record_type"],
                rec["record_id"],
                rec.get("title", ""),
                rec.get("payload_json", "{}"),
                rec.get("graph_revision", ""),
                int(rec.get("schema_version", CURRENT_DB_SCHEMA_VERSION)),
                rec.get("created_at") or _utc_now_iso(),
                rec.get("updated_at") or _utc_now_iso(),
                int(rec.get("version", 1)),
            ),
        )

    for evo in bundle.get("graph_evolution_events", []):
        conn.execute(
            """
            INSERT INTO graph_evolution_events (
                event_id, workspace_id, revision, event_type, summary,
                details_json, counts_json, timestamp
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                f"evo_{uuid.uuid4().hex[:12]}",
                target_workspace_id,
                evo.get("revision", ""),
                evo.get("event_type", "imported"),
                evo.get("summary", ""),
                evo.get("details_json", "{}"),
                evo.get("counts_json", "{}"),
                evo.get("timestamp") or _utc_now_iso(),
            ),
        )


# ------------------------------------------------------------------
# Snapshots
# ------------------------------------------------------------------


def create_snapshot(
    manager: WorkspaceManager,
    workspace_id: str,
    description: str = "",
) -> SnapshotMetadata:
    manager.resolve_workspace_id(workspace_id)
    now_iso = _utc_now_iso()
    snap_id = f"snap_{uuid.uuid4().hex[:12]}"

    with manager.db_engine.transaction() as conn:
        bundle = _serialize_workspace_bundle(conn, workspace_id)
        ws = bundle["workspace"]
        counts = {
            "documents": len(bundle["documents"]),
            "entities": len(bundle["entities"]),
            "claims": len(bundle["claims"]),
            "evidence": len(bundle["evidence"]),
            "contradictions": len(bundle["contradictions"]),
            "threads": len(bundle["investigation_threads"]),
            "records": len(bundle["analyst_records"]),
        }
        rev = (
            f"{workspace_id}:e{ws.get('entity_rev', 0)}_c{ws.get('claim_rev', 0)}_"
            f"ev{ws.get('evidence_rev', 0)}_d{ws.get('document_rev', 0)}_"
            f"dep{ws.get('dependency_rev', 0)}_ct{ws.get('contradiction_rev', 0)}"
        )
        conn.execute(
            """
            INSERT INTO workspace_snapshots (
                snapshot_id, workspace_id, description, graph_revision,
                schema_version, counts_json, payload_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                snap_id,
                workspace_id,
                description.strip() or f"Snapshot at {now_iso[:19]}",
                rev,
                CURRENT_DB_SCHEMA_VERSION,
                json.dumps(counts),
                json.dumps(bundle),
                now_iso,
            ),
        )
    manager.get_repository(workspace_id).append_activity(
        "snapshot_created",
        f"Created workspace snapshot '{description or snap_id}'.",
        actor_kind="user",
        details={"snapshot_id": snap_id, "counts": counts},
    )
    return SnapshotMetadata(
        snapshot_id=snap_id,
        workspace_id=workspace_id,
        description=description.strip() or f"Snapshot at {now_iso[:19]}",
        graph_revision=rev,
        schema_version=CURRENT_DB_SCHEMA_VERSION,
        counts=counts,
        created_at=now_iso,
    )


def list_snapshots(manager: WorkspaceManager, workspace_id: str) -> List[SnapshotMetadata]:
    manager.resolve_workspace_id(workspace_id)
    with manager.db_engine.read_conn() as conn:
        rows = conn.execute(
            """
            SELECT snapshot_id, workspace_id, description, graph_revision,
                   schema_version, counts_json, created_at
            FROM workspace_snapshots
            WHERE workspace_id = ?
            ORDER BY created_at DESC
            """,
            (workspace_id,),
        ).fetchall()
        return [
            SnapshotMetadata(
                snapshot_id=r["snapshot_id"],
                workspace_id=r["workspace_id"],
                description=r["description"],
                graph_revision=r["graph_revision"],
                schema_version=int(r["schema_version"]),
                counts=json.loads(r["counts_json"] or "{}"),
                created_at=r["created_at"],
            )
            for r in rows
        ]


def restore_snapshot(
    manager: WorkspaceManager,
    workspace_id: str,
    snapshot_id: str,
    restore_as_new_workspace: bool = True,
    new_workspace_name: Optional[str] = None,
) -> WorkspaceMetadata:
    manager.resolve_workspace_id(workspace_id)
    with manager.db_engine.read_conn() as conn:
        snap_row = conn.execute(
            "SELECT * FROM workspace_snapshots WHERE workspace_id = ? AND snapshot_id = ?",
            (workspace_id, snapshot_id),
        ).fetchone()
    if snap_row is None:
        raise KeyError(f"Snapshot '{snapshot_id}' not found in workspace '{workspace_id}'.")

    bundle = json.loads(snap_row["payload_json"])
    if restore_as_new_workspace:
        src_ws = manager.get_workspace(workspace_id)
        base_name = new_workspace_name or (f"{src_ws.name if src_ws else workspace_id} (Snapshot)")
        created = manager.create_workspace(
            WorkspaceCreateRequest(
                name=base_name,
                description=f"Restored from snapshot '{snap_row['description']}' ({snapshot_id}).",
                workspace_type=(
                    WorkspaceType.PERSONAL_INVESTIGATION
                    if (src_ws and src_ws.is_demo)
                    else (src_ws.workspace_type if src_ws else WorkspaceType.PERSONAL_INVESTIGATION)
                ),
            ),
            activate=True,
        )
        target_ws_id = created.workspace_id
        with manager.db_engine.transaction() as conn:
            _insert_bundle_into_workspace_tx(conn, target_ws_id, bundle, overwrite_workspace_row=True)
        manager.evict_cached_repository(target_ws_id)
        manager.get_repository(target_ws_id).append_activity(
            "snapshot_restored",
            f"Restored snapshot '{snapshot_id}' into new isolated workspace '{created.name}'.",
            actor_kind="user",
            details={"source_workspace_id": workspace_id, "snapshot_id": snapshot_id},
        )
        ws = manager.get_workspace(target_ws_id)
        assert ws is not None
        return ws

    # In-place restore inside transaction
    with manager.db_engine.transaction() as conn:
        for tbl in (
            "contradictions",
            "evidence",
            "claims",
            "entities",
            "document_versions",
            "documents",
            "investigation_threads",
            "analyst_records",
            "graph_evolution_events",
        ):
            conn.execute(f"DELETE FROM {tbl} WHERE workspace_id = ?", (workspace_id,))
        _insert_bundle_into_workspace_tx(conn, workspace_id, bundle, overwrite_workspace_row=True)
    manager.evict_cached_repository(workspace_id)
    manager.get_repository(workspace_id).append_activity(
        "snapshot_restored_in_place",
        f"Restored workspace '{workspace_id}' in-place from snapshot '{snapshot_id}'.",
        actor_kind="user",
        details={"snapshot_id": snapshot_id},
    )
    ws = manager.get_workspace(workspace_id)
    assert ws is not None
    return ws


def delete_snapshot(manager: WorkspaceManager, workspace_id: str, snapshot_id: str) -> bool:
    manager.resolve_workspace_id(workspace_id)
    with manager.db_engine.transaction() as conn:
        cur = conn.execute(
            "DELETE FROM workspace_snapshots WHERE workspace_id = ? AND snapshot_id = ?",
            (workspace_id, snapshot_id),
        )
        return cur.rowcount > 0


# ------------------------------------------------------------------
# Consistent Full Database Backups & Validated Restore
# ------------------------------------------------------------------


def export_backup_zip(
    manager: WorkspaceManager,
    backup_dir: Optional[str] = None,
) -> Tuple[bytes, Dict[str, Any]]:
    """Creates a consistent ZIP backup of the SQLite database using online sqlite3 backup."""
    out_dir = Path(backup_dir or settings.BACKUP_DIR)
    out_dir.mkdir(parents=True, exist_ok=True)
    now_iso = _utc_now_iso()
    backup_id = f"bak_{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}_{uuid.uuid4().hex[:6]}"
    zip_filename = f"noesis_backup_{backup_id}.zip"
    zip_path = out_dir / zip_filename

    with tempfile.TemporaryDirectory() as tmp_dir:
        consistent_db = Path(tmp_dir) / "noesis_workspaces.db"
        manager.db_engine.create_consistent_sqlite_copy(consistent_db)
        db_bytes = consistent_db.read_bytes()
        sha_db = _sha256_bytes(db_bytes)

        manifest = {
            "format": "noesis_full_backup",
            "package_format_version": PACKAGE_FORMAT_VERSION,
            "schema_version": manager.db_engine.get_schema_version(),
            "app_version": settings.APP_VERSION,
            "backup_id": backup_id,
            "created_at": now_iso,
            "sha256_db": sha_db,
            "workspace_count": len(manager.list_workspaces(include_archived=True)),
        }
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("manifest.json", json.dumps(manifest, indent=2))
            zf.writestr("noesis_workspaces.db", db_bytes)
        zip_bytes = buf.getvalue()

    zip_path.write_bytes(zip_bytes)
    zip_sha = _sha256_bytes(zip_bytes)

    with manager.db_engine.transaction() as conn:
        conn.execute(
            """
            INSERT INTO backup_history (
                backup_id, workspace_id, backup_path, format, schema_version,
                checksum_sha256, size_bytes, created_at
            ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?)
            """,
            (
                backup_id,
                str(zip_path),
                "zip_sqlite_online_backup",
                CURRENT_DB_SCHEMA_VERSION,
                zip_sha,
                len(zip_bytes),
                now_iso,
            ),
        )

    return zip_bytes, {
        "backup_id": backup_id,
        "filename": zip_filename,
        "backup_path": str(zip_path),
        "checksum_sha256": zip_sha,
        "size_bytes": len(zip_bytes),
        "schema_version": CURRENT_DB_SCHEMA_VERSION,
        "created_at": now_iso,
    }


def validate_and_restore_backup_zip(
    manager: WorkspaceManager,
    zip_bytes: bytes,
    restore_mode: str = "isolated",
) -> Dict[str, Any]:
    """Validates backup archive integrity and restores either isolated workspaces or full DB safely."""
    if len(zip_bytes) > MAX_BACKUP_ZIP_BYTES:
        raise ValueError("Backup archive exceeds maximum supported size.")

    try:
        zf = zipfile.ZipFile(io.BytesIO(zip_bytes), "r")
    except zipfile.BadZipFile as exc:
        raise ValueError("Uploaded file is not a valid ZIP archive.") from exc

    with zf:
        _validate_zip_members(zf)
        names = set(zf.namelist())
        if "manifest.json" not in names or "noesis_workspaces.db" not in names:
            raise ValueError("Backup archive missing required manifest.json or noesis_workspaces.db.")

        manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
        if manifest.get("format") != "noesis_full_backup":
            raise ValueError(f"Unsupported backup format: '{manifest.get('format')}'.")
        schema_v = int(manifest.get("schema_version", 0))
        if schema_v <= 0 or schema_v > CURRENT_DB_SCHEMA_VERSION:
            raise ValueError(
                f"Incompatible backup schema version {schema_v} (supported <= {CURRENT_DB_SCHEMA_VERSION})."
            )

        db_bytes = zf.read("noesis_workspaces.db")
        if _sha256_bytes(db_bytes) != manifest.get("sha256_db"):
            raise ValueError("Backup DB checksum mismatch: archive may be corrupted or modified.")

    with tempfile.TemporaryDirectory() as tmp_dir:
        candidate_db = Path(tmp_dir) / "restored.db"
        candidate_db.write_bytes(db_bytes)

        # Verify SQLite integrity + schema tables before applying anything
        check_conn = sqlite3.connect(str(candidate_db))
        check_conn.row_factory = sqlite3.Row
        try:
            integ = check_conn.execute("PRAGMA integrity_check").fetchone()
            if not integ or str(integ[0]).lower() != "ok":
                raise ValueError("Backup SQLite integrity_check failed.")
            tables = {
                r[0]
                for r in check_conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table'"
                ).fetchall()
            }
            for req_t in ("workspaces", "entities", "claims", "documents", "evidence"):
                if req_t not in tables:
                    raise ValueError(f"Backup database missing required table '{req_t}'.")

            if restore_mode == "replace_all":
                check_conn.close()
                manager.db_engine.replace_database_from_copy(candidate_db)
                manager.evict_cached_repository(None)
                active = manager.initialize_on_startup()
                return {
                    "restore_mode": "replace_all",
                    "restored_workspaces": [w.workspace_id for w in manager.list_workspaces(include_archived=True)],
                    "active_workspace_id": active,
                    "schema_version": schema_v,
                }

            # Default safe isolated mode: import non-demo workspaces from backup into new IDs
            backup_ws_rows = check_conn.execute("SELECT workspace_id, name, is_demo FROM workspaces").fetchall()
            restored_ids: List[str] = []
            for ws_row in backup_ws_rows:
                src_ws_id = ws_row["workspace_id"]
                bundle = _serialize_workspace_bundle(check_conn, src_ws_id)
                ws_meta = bundle["workspace"]
                created = manager.create_workspace(
                    WorkspaceCreateRequest(
                        name=f"{ws_meta['name']} (Recovered)",
                        description=ws_meta.get("description") or "Recovered from backup archive.",
                        workspace_type=(
                            WorkspaceType.PERSONAL_INVESTIGATION
                            if ws_meta.get("is_demo")
                            else WorkspaceType(ws_meta.get("workspace_type", "personal_investigation"))
                        ),
                    ),
                    activate=False,
                )
                with manager.db_engine.transaction() as dest_conn:
                    _insert_bundle_into_workspace_tx(
                        dest_conn, created.workspace_id, bundle, overwrite_workspace_row=True
                    )
                manager.evict_cached_repository(created.workspace_id)
                restored_ids.append(created.workspace_id)

            return {
                "restore_mode": "isolated",
                "restored_workspaces": restored_ids,
                "active_workspace_id": manager.get_active_workspace_id(),
                "schema_version": schema_v,
            }
        finally:
            try:
                check_conn.close()
            except Exception:
                pass


# ------------------------------------------------------------------
# Portable .noesis Workspace / Collection Packages
# ------------------------------------------------------------------


def export_workspace_package(
    manager: WorkspaceManager,
    workspace_id: str,
    collection_id: Optional[str] = None,
) -> Tuple[bytes, str]:
    """Exports an isolated .noesis ZIP package containing only the chosen workspace (or collection)."""
    ws_meta = manager.get_workspace(workspace_id)
    if ws_meta is None:
        raise WorkspaceNotFoundError(f"Workspace '{workspace_id}' not found.")

    with manager.db_engine.read_conn() as conn:
        bundle = _serialize_workspace_bundle(conn, workspace_id)

    export_scope = "workspace"
    if collection_id:
        export_scope = "collection"
        col_rec = next(
            (r for r in bundle["analyst_records"] if r["record_type"] == "collection" and r["record_id"] == collection_id),
            None,
        )
        if col_rec is None:
            raise KeyError(f"Collection '{collection_id}' not found in workspace '{workspace_id}'.")
        col_payload = json.loads(col_rec.get("payload_json") or "{}")
        linked_ids = set(col_payload.get("itemIds") or []) | set(col_payload.get("recordIds") or [])
        linked_ids.add(collection_id)
        bundle["analyst_records"] = [
            r for r in bundle["analyst_records"] if r["record_id"] in linked_ids
        ]
        bundle["investigation_threads"] = [
            t for t in bundle["investigation_threads"] if t["thread_id"] in linked_ids
        ]
        bundle["workspace"]["name"] = f"{ws_meta.name} — {col_rec.get('title') or collection_id}"

    bundle_bytes = json.dumps(bundle, indent=2).encode("utf-8")
    payload_sha = _sha256_bytes(bundle_bytes)
    manifest = {
        "format": "noesis_workspace_package",
        "package_format_version": PACKAGE_FORMAT_VERSION,
        "schema_version": CURRENT_DB_SCHEMA_VERSION,
        "export_scope": export_scope,
        "collection_id": collection_id,
        "exported_at": _utc_now_iso(),
        "source_workspace_id": workspace_id,
        "workspace_name": bundle["workspace"]["name"],
        "workspace_type": ws_meta.workspace_type.value,
        "counts": {
            "documents": len(bundle["documents"]),
            "entities": len(bundle["entities"]),
            "claims": len(bundle["claims"]),
            "evidence": len(bundle["evidence"]),
            "threads": len(bundle["investigation_threads"]),
            "records": len(bundle["analyst_records"]),
        },
        "sha256_bundle": payload_sha,
    }

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("manifest.json", json.dumps(manifest, indent=2))
        zf.writestr("workspace_bundle.json", bundle_bytes)

    safe_slug = "".join(c if c.isalnum() or c in "-_" else "-" for c in ws_meta.name.lower()).strip("-") or workspace_id
    filename = f"{safe_slug}.noesis"
    manager.get_repository(workspace_id).append_activity(
        "workspace_exported",
        f"Exported portable package '{filename}' ({export_scope}).",
        actor_kind="user",
        details={"collection_id": collection_id, "counts": manifest["counts"]},
    )
    return buf.getvalue(), filename


def import_workspace_package(
    manager: WorkspaceManager,
    package_bytes: bytes,
    new_workspace_name: Optional[str] = None,
) -> WorkspaceMetadata:
    """Validates and imports a .noesis archive cleanly as a new isolated workspace."""
    if len(package_bytes) > MAX_PACKAGE_ZIP_BYTES:
        raise ValueError("Package archive exceeds 50 MB limit.")

    try:
        zf = zipfile.ZipFile(io.BytesIO(package_bytes), "r")
    except zipfile.BadZipFile as exc:
        raise ValueError("Invalid .noesis archive file.") from exc

    with zf:
        _validate_zip_members(zf)
        names = set(zf.namelist())
        if "manifest.json" not in names or "workspace_bundle.json" not in names:
            raise ValueError("Invalid .noesis package: missing manifest.json or workspace_bundle.json.")

        manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
        if manifest.get("format") != "noesis_workspace_package":
            raise ValueError(f"Unsupported package format '{manifest.get('format')}'.")
        pkg_v = int(manifest.get("package_format_version", 0))
        if pkg_v <= 0 or pkg_v > PACKAGE_FORMAT_VERSION:
            raise ValueError(f"Unsupported .noesis package version {pkg_v}.")
        schema_v = int(manifest.get("schema_version", 0))
        if schema_v <= 0 or schema_v > CURRENT_DB_SCHEMA_VERSION:
            raise ValueError(f"Incompatible schema version {schema_v}.")

        bundle_bytes = zf.read("workspace_bundle.json")
        if _sha256_bytes(bundle_bytes) != manifest.get("sha256_bundle"):
            raise ValueError("Package checksum verification failed.")
        bundle = json.loads(bundle_bytes.decode("utf-8"))

    ws_info = bundle.get("workspace") or {}
    raw_name = (new_workspace_name or ws_info.get("name") or manifest.get("workspace_name") or "Imported Workspace").strip()
    ws_type_val = ws_info.get("workspace_type") or manifest.get("workspace_type") or WorkspaceType.PERSONAL_INVESTIGATION.value
    try:
        ws_type = WorkspaceType(ws_type_val)
    except ValueError:
        ws_type = WorkspaceType.PERSONAL_INVESTIGATION
    if ws_type == WorkspaceType.SYNTHETIC_DEMONSTRATION:
        ws_type = WorkspaceType.PERSONAL_INVESTIGATION

    created = manager.create_workspace(
        WorkspaceCreateRequest(
            name=raw_name,
            description=ws_info.get("description") or f"Imported from .noesis package ({manifest.get('export_scope', 'workspace')}).",
            workspace_type=ws_type,
        ),
        activate=True,
    )
    try:
        with manager.db_engine.transaction() as conn:
            _insert_bundle_into_workspace_tx(conn, created.workspace_id, bundle, overwrite_workspace_row=True)
    except Exception:
        # Roll back workspace shell cleanly if bundle insertion fails
        try:
            manager.delete_workspace(created.workspace_id)
        except Exception:
            pass
        raise

    manager.evict_cached_repository(created.workspace_id)
    manager.get_repository(created.workspace_id).append_activity(
        "workspace_imported",
        f"Imported .noesis package into isolated workspace '{created.name}'.",
        actor_kind="user",
        details={"source_workspace_id": manifest.get("source_workspace_id"), "counts": manifest.get("counts")},
    )
    ws = manager.get_workspace(created.workspace_id)
    assert ws is not None
    return ws
