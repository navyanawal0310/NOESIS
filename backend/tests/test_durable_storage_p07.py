"""Comprehensive P-07 Durable Multi-Workspace Storage, Portability & Performance Tests."""

from __future__ import annotations

import hashlib
import io
import json
import time
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient

from backend.app.atlas.service import AtlasAnalyticsService
from backend.app.config import settings
from backend.app.graph.factory import set_graph_repository, set_workspace_manager
from backend.app.main import app
from backend.app.ontology.models import Claim, Document, Entity, EntityType, Evidence, Polarity
from backend.app.reasoning.engine import BoundedReasoningEngine
from backend.app.reasoning.models import StructuredQueryPlan, TraversalStep
from backend.app.storage import portability
from backend.app.storage.models import (
    AnalystRecordUpsert,
    BrowserMigrationRequest,
    PersistentThreadPayload,
    WorkspaceCreateRequest,
    WorkspaceType,
    WorkspaceUpdateRequest,
)
from backend.app.storage.sqlite_db import SQLiteStorageEngine
from backend.app.storage.workspace_manager import (
    DEMO_WORKSPACE_ID,
    VersionConflictError,
    WorkspaceManager,
)


def compute_claim_id(
    subject_id: str,
    predicate: str,
    object_id: str,
    polarity: str,
    temporal_scope: str | None = None,
) -> str:
    raw = f"{subject_id.lower()}|{predicate.upper()}|{object_id.lower()}|{polarity.lower()}|{temporal_scope or ''}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _new_manager(db_path: Path) -> WorkspaceManager:
    engine = SQLiteStorageEngine(str(db_path))
    return WorkspaceManager(engine)


def test_sqlite_schema_wal_and_startup_preserves_existing_workspaces(tmp_path: Path):
    db_path = tmp_path / "noesis_test.db"
    mgr = _new_manager(db_path)
    first_active = mgr.initialize_on_startup()
    assert first_active == DEMO_WORKSPACE_ID

    # Default personal workspace is clean/empty & isolated from demo
    clean_ws = mgr.get_workspace("research-workspace")
    assert clean_ws is not None
    assert clean_ws.is_demo is False
    assert clean_ws.document_count == 0
    assert clean_ws.entity_count == 0

    # Create user workspace with custom data
    user_ws = mgr.create_workspace(
        WorkspaceCreateRequest(
            name="Semiconductor Probe",
            description="Real documents only",
            workspace_type=WorkspaceType.TECHNOLOGY_ANALYSIS,
        ),
        activate=True,
    )
    assert user_ws.is_demo is False
    assert user_ws.document_count == 0

    user_repo = mgr.get_repository(user_ws.workspace_id)
    raw_text = "Silicon Valley Labs fabricated QuantumChip in 2025."
    doc_id = "DOC_USER_001"
    user_repo.add_document(
        Document(
            id=doc_id,
            title="foundry_memo.txt",
            source_type="txt",
            content_hash=hashlib.sha256(raw_text.encode("utf-8")).hexdigest(),
            ingestion_timestamp="2026-12-01T10:00:00Z",
            raw_text=raw_text,
        )
    )
    ent_a = Entity(id="ent_svl", canonical_name="Silicon Valley Labs", type=EntityType.ORGANIZATION)
    ent_b = Entity(id="ent_qchip", canonical_name="QuantumChip", type=EntityType.TECHNOLOGY)
    user_repo.add_entity(ent_a)
    user_repo.add_entity(ent_b)
    cid = compute_claim_id(ent_a.id, "DEVELOPED", ent_b.id, "affirmed", "2025")
    user_repo.add_claim(
        Claim(
            id=cid,
            subject_id=ent_a.id,
            predicate="DEVELOPED",
            object_id=ent_b.id,
            polarity=Polarity.AFFIRMED,
            temporal_scope="2025",
            confidence=0.9,
        )
    )
    quote = "Silicon Valley Labs fabricated QuantumChip"
    start = raw_text.index(quote)
    user_repo.add_evidence(
        Evidence(
            id="ev_u1",
            claim_id=cid,
            document_id=doc_id,
            quote=quote,
            char_offset_start=start,
            char_offset_end=start + len(quote),
        )
    )

    # Simulate complete process restart: open fresh SQLiteStorageEngine & WorkspaceManager
    mgr2 = _new_manager(db_path)
    restored_active = mgr2.initialize_on_startup()
    assert restored_active == user_ws.workspace_id

    reloaded_repo = mgr2.get_repository(user_ws.workspace_id)
    assert len(reloaded_repo.documents) == 1
    assert len(reloaded_repo.entities) == 2
    assert len(reloaded_repo.claims) == 1
    assert len(reloaded_repo.evidence) == 1
    assert user_ws.workspace_id in reloaded_repo.get_revisions().global_revision

    # Verify demo workspace did NOT touch user workspace and vice versa
    demo_repo = mgr2.get_repository(DEMO_WORKSPACE_ID)
    assert "DOC_USER_001" not in demo_repo.documents
    assert "DOC_001" not in reloaded_repo.documents


def test_workspace_isolation_duplicate_archive_delete_and_demo_reset(tmp_path: Path):
    db_path = tmp_path / "lifecycle.db"
    mgr = _new_manager(db_path)
    mgr.initialize_on_startup()

    ws_a = mgr.create_workspace(
        WorkspaceCreateRequest(name="Alpha Investigation", workspace_type=WorkspaceType.CORPORATE_INTELLIGENCE)
    )
    mgr.upsert_thread(
        ws_a.workspace_id,
        PersistentThreadPayload(
            thread_id="thr_alpha_1",
            title="Alpha Question",
            messages=[{"id": "m1", "question": "Who funded Alpha?"}],
        ),
    )
    mgr.upsert_record(
        ws_a.workspace_id,
        "hypothesis",
        AnalystRecordUpsert(
            record_id="hyp_a1",
            title="Alpha hypothesis",
            payload={"hypothesis_id": "hyp_a1", "title": "Alpha hypothesis"},
        ),
    )

    # Second workspace has zero threads/records from Alpha
    ws_b = mgr.create_workspace(
        WorkspaceCreateRequest(name="Beta Analysis", workspace_type=WorkspaceType.SCIENTIFIC_RESEARCH)
    )
    assert mgr.list_threads(ws_b.workspace_id) == []
    assert mgr.list_records(ws_b.workspace_id) == []

    # Duplicate Alpha cleanly
    ws_copy = mgr.duplicate_workspace(ws_a.workspace_id, new_name="Alpha Clone", include_analyst_state=True)
    assert len(mgr.list_threads(ws_copy.workspace_id)) == 1
    assert len(mgr.list_records(ws_copy.workspace_id, "hypothesis")) == 1

    # Archive & Restore & Rename
    archived = mgr.archive_workspace(ws_copy.workspace_id)
    assert archived.archived_at is not None
    restored = mgr.restore_workspace(ws_copy.workspace_id)
    assert restored.archived_at is None
    renamed = mgr.update_workspace(ws_copy.workspace_id, WorkspaceUpdateRequest(name="Alpha Renamed"))
    assert renamed.name == "Alpha Renamed"

    # Reset demo leaves Alpha untouched
    mgr.load_or_reset_demo_workspace(reset=True, activate=False)
    assert len(mgr.list_threads(ws_a.workspace_id)) == 1

    # Delete cloned workspace & ensure deleting ALL remaining workspaces fails cleanly
    assert mgr.delete_workspace(ws_copy.workspace_id) is True
    for w in mgr.list_workspaces(include_archived=True)[1:]:
        mgr.delete_workspace(w.workspace_id)
    last_ws = mgr.list_workspaces(include_archived=True)[0]
    try:
        mgr.delete_workspace(last_ws.workspace_id)
        assert False, "Deleting the only remaining workspace must fail cleanly"
    except ValueError:
        pass


def test_optimistic_versioning_migration_and_durable_evolution(tmp_path: Path):
    db_path = tmp_path / "version_mig.db"
    mgr = _new_manager(db_path)
    mgr.initialize_on_startup()
    ws = mgr.create_workspace(WorkspaceCreateRequest(name="Migration Lab"))

    # Optimistic conflict check
    saved_v1 = mgr.upsert_record(
        ws.workspace_id,
        "canvas_board",
        AnalystRecordUpsert(
            record_id="board_1",
            title="Board v1",
            payload={"board_id": "board_1", "nodes": []},
        ),
    )
    assert saved_v1.version == 1
    saved_v2 = mgr.upsert_record(
        ws.workspace_id,
        "canvas_board",
        AnalystRecordUpsert(
            record_id="board_1",
            title="Board v2",
            payload={"board_id": "board_1", "nodes": [{"node_id": "n1"}]},
            expected_version=1,
        ),
    )
    assert saved_v2.version == 2

    try:
        mgr.upsert_record(
            ws.workspace_id,
            "canvas_board",
            AnalystRecordUpsert(
                record_id="board_1",
                title="Stale overwrite",
                payload={"board_id": "board_1"},
                expected_version=1,
            ),
        )
        assert False, "Expected VersionConflictError on stale expected_version"
    except VersionConflictError as exc:
        assert exc.current_version == 2

    # Idempotent browser migration (preview -> execute -> repeat -> unresolved ref warning)
    mig_req = BrowserMigrationRequest(
        threads=[
            {"id": "thr_mig_1", "title": "Legacy Thread", "messages": [{"id": "m1", "question": "Test?"}]}
        ],
        saved_findings=[
            {"id": "find_1", "title": "Saved Finding 1", "claimIds": ["missing_claim_999"]}
        ],
        hypotheses=[{"id": "hyp_mig_1", "title": "Legacy Hypothesis"}],
        dry_run=True,
    )
    preview = mgr.migrate_browser_data(ws.workspace_id, mig_req)
    assert preview.dry_run is True
    assert preview.migrated_count == 3
    assert preview.unresolved_reference_count == 1
    assert mgr.list_threads(ws.workspace_id) == []

    applied = mgr.migrate_browser_data(ws.workspace_id, mig_req.model_copy(update={"dry_run": False}))
    assert applied.migrated_count == 3
    assert len(mgr.list_threads(ws.workspace_id)) == 1
    assert len(mgr.list_records(ws.workspace_id, "hypothesis")) == 1

    # Repeating migration skips duplicates without creating copies
    repeat = mgr.migrate_browser_data(ws.workspace_id, mig_req.model_copy(update={"dry_run": False}))
    assert repeat.migrated_count == 0
    assert repeat.duplicate_count == 3

    # Durable graph evolution survives restart
    repo = mgr.get_repository(ws.workspace_id)
    repo.append_evolution_event("document_ingested", "Ingested paper A", {"claims": 4})
    mgr2 = _new_manager(db_path)
    atlas_svc = AtlasAnalyticsService(repository=mgr2.get_repository(ws.workspace_id))
    evo = atlas_svc.get_evolution()
    assert any(s.get("event_type") == "document_ingested" for s in evo.history_snapshots)


def test_snapshots_backups_and_noesis_package_security(tmp_path: Path):
    db_path = tmp_path / "portability.db"
    mgr = _new_manager(db_path)
    mgr.initialize_on_startup()

    ws = mgr.create_workspace(WorkspaceCreateRequest(name="Export Source"))
    mgr.upsert_record(
        ws.workspace_id,
        "collection",
        AnalystRecordUpsert(
            record_id="col_1",
            title="Key Collection",
            payload={"collection_id": "col_1", "title": "Key Collection", "itemIds": ["f_1"]},
        ),
    )
    mgr.upsert_record(
        ws.workspace_id,
        "saved_finding",
        AnalystRecordUpsert(
            record_id="f_1",
            title="Included Finding",
            payload={"id": "f_1", "title": "Included Finding"},
        ),
    )
    mgr.upsert_record(
        ws.workspace_id,
        "saved_finding",
        AnalystRecordUpsert(
            record_id="f_2",
            title="Excluded Finding",
            payload={"id": "f_2", "title": "Excluded Finding"},
        ),
    )

    # Snapshots restore non-destructively to new workspace by default
    snap = portability.create_snapshot(mgr, ws.workspace_id, "Checkpoint 1")
    mgr.upsert_record(
        ws.workspace_id,
        "research_task",
        AnalystRecordUpsert(record_id="t_after", title="Post snapshot task", payload={"id": "t_after"}),
    )
    restored_ws = portability.restore_snapshot(
        mgr, ws.workspace_id, snap.snapshot_id, restore_as_new_workspace=True
    )
    assert len(mgr.list_records(restored_ws.workspace_id, "research_task")) == 0
    assert len(mgr.list_records(ws.workspace_id, "research_task")) == 1

    # Export collection-only .noesis package (strict scoping)
    pkg_bytes, filename = portability.export_workspace_package(mgr, ws.workspace_id, collection_id="col_1")
    assert filename.endswith(".noesis")
    imported_ws = portability.import_workspace_package(mgr, pkg_bytes, new_workspace_name="Imported Collection")
    imported_findings = mgr.list_records(imported_ws.workspace_id, "saved_finding")
    assert [f.record_id for f in imported_findings] == ["f_1"]

    # Reject zip-slip traversal in .noesis package
    malicious_buf = io.BytesIO()
    with zipfile.ZipFile(malicious_buf, "w") as zf:
        zf.writestr("../../evil.txt", "pwned")
    try:
        portability.import_workspace_package(mgr, malicious_buf.getvalue())
        assert False, "Zip-slip path traversal must be rejected"
    except ValueError:
        pass

    # Full consistent DB backup ZIP & corrupted checksum rejection + isolated restore
    bak_bytes, bak_meta = portability.export_backup_zip(mgr, backup_dir=str(tmp_path / "backups"))
    assert len(bak_meta["checksum_sha256"]) == 64

    # Corrupt checksum inside manifest
    bad_buf = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(bak_bytes), "r") as src_zf, zipfile.ZipFile(bad_buf, "w") as dst_zf:
        for item in src_zf.infolist():
            data = src_zf.read(item.filename)
            if item.filename == "manifest.json":
                m = json.loads(data.decode("utf-8"))
                m["sha256_db"] = "0" * 64
                data = json.dumps(m).encode("utf-8")
            dst_zf.writestr(item.filename, data)
    try:
        portability.validate_and_restore_backup_zip(mgr, bad_buf.getvalue())
        assert False, "Corrupted checksum backup must fail validation"
    except ValueError:
        pass

    # Valid restore into isolated recovery workspaces
    res = portability.validate_and_restore_backup_zip(mgr, bak_bytes, restore_mode="isolated")
    assert res["restore_mode"] == "isolated"
    assert len(res["restored_workspaces"]) >= 2


def test_api_workspace_isolation_dedup_versions_and_benchmarks(tmp_path: Path):
    orig_mode = settings.GRAPH_STORAGE_MODE
    orig_db = settings.SQLITE_DB_PATH
    orig_bak = settings.BACKUP_DIR
    settings.GRAPH_STORAGE_MODE = "sqlite"
    settings.SQLITE_DB_PATH = str(tmp_path / "api_p07.db")
    settings.BACKUP_DIR = str(tmp_path / "api_backups")
    set_graph_repository(None)
    set_workspace_manager(None)

    try:
        with TestClient(app) as client:
            # 1. Create isolated workspace A and upload v1 + duplicate + v2 document
            ws_resp = client.post(
                "/api/v1/workspaces",
                json={"name": "API Isolated Workspace", "workspace_type": "personal_investigation"},
            )
            assert ws_resp.status_code == 201
            ws_id = ws_resp.json()["workspace_id"]
            headers = {"X-Noesis-Workspace": ws_id}

            # Exact duplicate detection + version increment
            r1 = client.post(
                "/api/v1/documents/upload",
                headers=headers,
                files={"file": ("briefing.txt", b"Version 1 of briefing text.", "text/plain")},
            )
            assert r1.status_code == 201
            assert r1.json()["version_number"] == 1

            r_dup = client.post(
                "/api/v1/documents/upload",
                headers=headers,
                files={"file": ("briefing.txt", b"Version 1 of briefing text.", "text/plain")},
            )
            assert r_dup.status_code == 409

            r_v2 = client.post(
                "/api/v1/documents/upload",
                headers=headers,
                files={"file": ("briefing.txt", b"Version 2 updated briefing text.", "text/plain")},
            )
            assert r_v2.status_code == 201
            assert r_v2.json()["version_number"] == 2

            ver_resp = client.get(f"/api/v1/workspaces/{ws_id}/documents/versions")
            assert ver_resp.status_code == 200
            assert len(ver_resp.json()["versions"]) == 2

            # Demo workspace does not leak API uploads
            demo_docs = client.get(
                "/api/v1/documents", headers={"X-Noesis-Workspace": DEMO_WORKSPACE_ID}
            ).json()
            assert all(d["title"] != "briefing.txt" for d in demo_docs)

            # Storage diagnostics endpoint returns real measurements
            st = client.get("/api/v1/storage/status").json()
            assert st["storage_mode"] == "sqlite"
            assert st["is_healthy"] is True
            assert st["db_size_bytes"] > 0

        # Measured Performance Benchmark on hydrated SQLite repository vs Q-05 target
        mgr = _new_manager(tmp_path / "api_p07.db")
        t0 = time.perf_counter()
        demo_repo = mgr.get_repository(DEMO_WORKSPACE_ID)
        open_ms = (time.perf_counter() - t0) * 1000.0
        assert open_ms < 250.0  # Fast workspace open & hydration

        t1 = time.perf_counter()
        mgr.upsert_record(
            ws_id,
            "research_task",
            AnalystRecordUpsert(record_id="bench_task", title="Bench Task", payload={"ok": True}),
        )
        save_ms = (time.perf_counter() - t1) * 1000.0
        assert save_ms < 100.0

        # Verify bounded multi-hop reasoning latency on SQLite-hydrated repository
        engine = BoundedReasoningEngine(repository=demo_repo)
        plan = StructuredQueryPlan(
            start_entity="Dr. Alyssa Vance",
            steps=[TraversalStep(predicate="WORKED_ON", direction="outgoing")],
            max_hops=1,
        )
        t2 = time.perf_counter()
        res = engine.execute_query(plan)
        reason_ms = (time.perf_counter() - t2) * 1000.0
        assert res.status in ("success", "partial")
        assert reason_ms < 50.0
    finally:
        set_graph_repository(None)
        set_workspace_manager(None)
        settings.GRAPH_STORAGE_MODE = orig_mode
        settings.SQLITE_DB_PATH = orig_db
        settings.BACKUP_DIR = orig_bak


def test_document_truncation_recovery_and_partial_status_smoke(tmp_path: Path):
    """Real-document smoke test verifying bounded windows, truncation split recovery, and partial warnings."""
    from backend.app.extraction.cache import ExtractionCache
    from backend.app.extraction.pipeline import EvidenceConstrainedExtractor
    from backend.app.ingestion.chunking import DocumentChunker
    from backend.app.ingestion.parser import DocumentParser
    from backend.app.llm.base import BaseLLMProvider, LLMInferenceError, LLMResponse, LLMStatus

    sample_text = (
        "Dr. Elena Rostova founded Meridien Photonics in 2021 to commercialize silicon waveguides.\n\n"
        "Meridien Photonics developed the Aurora Optical Interconnect for high-density clusters.\n\n"
        + ("Additional supplementary background context describing hardware rack measurements. " * 12)
        + "\n\nNational Science Foundation funded Meridien Photonics with seed research grants."
    )
    parsed = DocumentParser.parse_file("real_smoke.txt", sample_text.encode("utf-8"), corpus="uploaded")

    class _TruncationSimProvider(BaseLLMProvider):
        def is_available(self) -> bool:
            return True

        def check_status(self) -> LLMStatus:
            return LLMStatus(
                available=True,
                provider_name="stub",
                base_url="http://localhost:11434",
                configured_model="qwen3:4b",
                installed_models=["qwen3:4b"],
                model_available=True,
            )

        def generate(self, prompt: str, **kwargs) -> LLMResponse:
            source_part = prompt.split("<SOURCE_TEXT>")[-1]
            if len(source_part) > 950:
                raise LLMInferenceError("Ollama generation truncated due to context window (done_reason='length').")
            if "Meridien Photonics developed the Aurora Optical Interconnect" in prompt:
                payload = {
                    "entities": [
                        {"canonical_name": "Meridien Photonics", "entity_type": "ORGANIZATION", "aliases": []},
                        {"canonical_name": "Aurora Optical Interconnect", "entity_type": "TECHNOLOGY", "aliases": []},
                    ],
                    "claims": [
                        {
                            "subject_name": "Meridien Photonics",
                            "predicate": "DEVELOPED",
                            "object_name": "Aurora Optical Interconnect",
                            "polarity": "affirmed",
                            "modality": "certain",
                            "exact_quote": "Meridien Photonics developed the Aurora Optical Interconnect for high-density clusters.",
                        }
                    ],
                    "unsupported_claims": [],
                }
                return LLMResponse(content=json.dumps(payload), model="qwen3:4b", inference_duration_ms=4.0)
            if "National Science Foundation" in prompt:
                raise LLMInferenceError("Simulated unrecoverable chunk timeout")
            return LLMResponse(
                content=json.dumps({"entities": [], "claims": [], "unsupported_claims": []}),
                model="qwen3:4b",
                inference_duration_ms=2.0,
            )

    mgr = _new_manager(tmp_path / "doc_smoke.db")
    ws = mgr.create_workspace(WorkspaceCreateRequest(name="Smoke Workspace"))
    repo = mgr.get_repository(ws.workspace_id)
    chunker = DocumentChunker(chunk_size_chars=1200, chunk_overlap_chars=120)
    chunks = chunker.chunk_document(parsed)
    assert len(chunks) >= 1

    extractor = EvidenceConstrainedExtractor(
        llm_provider=_TruncationSimProvider(),
        repository=repo,
        cache=ExtractionCache(cache_dir=str(tmp_path / "ext_cache")),
    )
    res = extractor.ingest_document_into_graph(parsed, chunks)
    assert res["claims_accepted"] >= 1
    assert res["truncation_recoveries"] >= 1
    assert res["processing_status"] == "partial"
    assert res["failed_chunks_count"] >= 1
    assert len(res["extraction_warnings"]) >= 1
    # Verify persisted evidence exact offset integrity against raw_text
    stored_doc = repo.get_document(parsed.document_id)
    assert stored_doc is not None
    for ev in repo.evidence.values():
        assert stored_doc.raw_text[ev.char_offset_start : ev.char_offset_end] == ev.quote


def test_in_memory_repository_document_dedup_and_version_lineage():
    """Verifies InMemoryGraphRepository maintains duplicate detection and v1->v2 version lineage."""
    from backend.app.graph.in_memory import InMemoryGraphRepository

    orig_mode = settings.GRAPH_STORAGE_MODE
    settings.GRAPH_STORAGE_MODE = "in_memory"
    repo = InMemoryGraphRepository()
    set_graph_repository(repo)
    set_workspace_manager(None)

    try:
        with TestClient(app) as client:
            r1 = client.post(
                "/api/v1/documents/upload",
                files={"file": ("memo_mem.txt", b"In-memory briefing v1 content.", "text/plain")},
            )
            assert r1.status_code == 201
            d1_id = r1.json()["document_id"]
            assert r1.json()["version_number"] == 1
            assert r1.json()["parent_document_id"] is None

            r_dup = client.post(
                "/api/v1/documents/upload",
                files={"file": ("memo_mem.txt", b"In-memory briefing v1 content.", "text/plain")},
            )
            assert r_dup.status_code == 409

            r2 = client.post(
                "/api/v1/documents/upload",
                files={"file": ("memo_mem.txt", b"In-memory briefing v2 updated content.", "text/plain")},
            )
            assert r2.status_code == 201
            d2_id = r2.json()["document_id"]
            assert r2.json()["version_number"] == 2
            assert r2.json()["parent_document_id"] == d1_id

            d1_doc = repo.get_document(d1_id)
            d2_doc = repo.get_document(d2_id)
            assert d1_doc is not None and d1_doc.metadata.get("is_latest_version") is False
            assert d2_doc is not None and d2_doc.metadata.get("is_latest_version") is True
            versions = repo.list_document_versions()
            assert [v["version_number"] for v in versions] == [2, 1]
    finally:
        set_graph_repository(None)
        set_workspace_manager(None)
        settings.GRAPH_STORAGE_MODE = orig_mode

