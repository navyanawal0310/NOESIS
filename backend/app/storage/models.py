"""Pydantic models for Durable Workspaces, Analyst Records, Snapshots, Backups, and Portability."""

from __future__ import annotations

from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field

CURRENT_DB_SCHEMA_VERSION = 1
PACKAGE_FORMAT_VERSION = 1


class WorkspaceType(str, Enum):
    PERSONAL_INVESTIGATION = "personal_investigation"
    TECHNOLOGY_ANALYSIS = "technology_analysis"
    CORPORATE_INTELLIGENCE = "corporate_intelligence"
    SCIENTIFIC_RESEARCH = "scientific_research"
    DOCUMENT_ANALYSIS = "document_analysis"
    SYNTHETIC_DEMONSTRATION = "synthetic_demonstration"


class WorkspaceMetadata(BaseModel):
    """Persistent metadata & stats for a single isolated NOESIS workspace."""

    workspace_id: str
    name: str
    description: str = ""
    workspace_type: WorkspaceType = WorkspaceType.PERSONAL_INVESTIGATION
    created_at: str
    updated_at: str
    last_opened_at: str
    graph_revision: str = ""
    storage_schema_version: int = CURRENT_DB_SCHEMA_VERSION
    archived_at: Optional[str] = None
    is_demo: bool = False
    settings: Dict[str, Any] = Field(default_factory=dict)
    document_count: int = 0
    entity_count: int = 0
    claim_count: int = 0
    evidence_count: int = 0
    contradiction_count: int = 0
    analyst_record_count: int = 0
    thread_count: int = 0


class WorkspaceCreateRequest(BaseModel):
    workspace_id: Optional[str] = None
    name: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=2000)
    workspace_type: WorkspaceType = WorkspaceType.PERSONAL_INVESTIGATION
    settings: Dict[str, Any] = Field(default_factory=dict)


class WorkspaceUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    description: Optional[str] = Field(default=None, max_length=2000)
    workspace_type: Optional[WorkspaceType] = None
    settings: Optional[Dict[str, Any]] = None


class WorkspaceDuplicateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: Optional[str] = Field(default=None, max_length=2000)
    include_analyst_state: bool = True


class PersistentThreadPayload(BaseModel):
    """Durable conversational investigation thread tied strictly to a workspace."""

    thread_id: str = Field(min_length=1, max_length=128)
    title: str = Field(min_length=1, max_length=400)
    parent_thread_id: Optional[str] = None
    parent_message_id: Optional[str] = None
    branched_from_entity_name: Optional[str] = None
    graph_revision_at_last_run: str = ""
    context: Dict[str, Any] = Field(default_factory=dict)
    messages: List[Dict[str, Any]] = Field(default_factory=list)
    created_at: str = ""
    updated_at: str = ""
    version: int = 1
    expected_version: Optional[int] = None


ANALYST_RECORD_TYPES = {
    "saved_finding",
    "saved_discovery",
    "canvas_board",
    "hypothesis",
    "evidence_assignment",
    "evidence_board_item",
    "atlas_bookmark",
    "collection",
    "research_task",
    "journal_entry",
    "stress_experiment",
    "conflict_review",
    "conflict_annotation",
    "user_annotation",
}


class AnalystRecordUpsert(BaseModel):
    """Unified typed durable record payload shared across all P-01..P-06 analyst modules."""

    record_id: str = Field(min_length=1, max_length=160)
    record_type: str = ""
    title: str = Field(default="", max_length=500)
    payload: Dict[str, Any]
    graph_revision: str = ""
    schema_version: int = 1
    expected_version: Optional[int] = None


class AnalystRecordEnvelope(BaseModel):
    record_id: str
    workspace_id: str
    record_type: str
    title: str
    payload: Dict[str, Any]
    graph_revision: str
    schema_version: int
    created_at: str
    updated_at: str
    version: int


class BrowserMigrationItemSummary(BaseModel):
    record_id: str
    record_type: str
    title: str
    status: str  # 'new' | 'duplicate' | 'unresolved_refs' | 'incompatible'
    warnings: List[str] = Field(default_factory=list)


class BrowserMigrationRequest(BaseModel):
    """Payload uploaded from browser localStorage for idempotent migration."""

    threads: List[Dict[str, Any]] = Field(default_factory=list)
    saved_findings: List[Dict[str, Any]] = Field(default_factory=list)
    saved_discoveries: List[Dict[str, Any]] = Field(default_factory=list)
    bookmarks: List[Dict[str, Any]] = Field(default_factory=list)
    canvas_boards: List[Dict[str, Any]] = Field(default_factory=list)
    hypotheses: List[Dict[str, Any]] = Field(default_factory=list)
    evidence_assignments: List[Dict[str, Any]] = Field(default_factory=list)
    collections: List[Dict[str, Any]] = Field(default_factory=list)
    tasks: List[Dict[str, Any]] = Field(default_factory=list)
    experiments: List[Dict[str, Any]] = Field(default_factory=list)
    conflict_reviews: List[Dict[str, Any]] = Field(default_factory=list)
    journal_entries: List[Dict[str, Any]] = Field(default_factory=list)
    dry_run: bool = False


class BrowserMigrationResponse(BaseModel):
    dry_run: bool
    workspace_id: str
    migrated_count: int
    duplicate_count: int
    incompatible_count: int
    unresolved_reference_count: int
    items: List[BrowserMigrationItemSummary] = Field(default_factory=list)
    errors: List[str] = Field(default_factory=list)


class SnapshotCreateRequest(BaseModel):
    description: str = Field(default="", max_length=1000)


class SnapshotRestoreRequest(BaseModel):
    target_workspace_name: Optional[str] = None
    overwrite_existing_workspace: bool = False


class SnapshotMetadata(BaseModel):
    snapshot_id: str
    workspace_id: str
    description: str
    graph_revision: str
    schema_version: int
    counts: Dict[str, int]
    created_at: str


class StorageStatusResponse(BaseModel):
    storage_mode: str
    db_path: str
    is_healthy: bool
    schema_version: int
    workspace_count: int
    total_documents: int
    total_analyst_records: int
    total_threads: int
    db_size_bytes: int
    wal_size_bytes: int
    last_backup_at: Optional[str] = None
    last_backup_checksum: Optional[str] = None
    error: Optional[str] = None
