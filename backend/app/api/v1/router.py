"""FastAPI REST API Routers - v1."""

import json
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, Response, UploadFile, status
from pydantic import BaseModel, Field

from backend.app.api.deps import (
    get_analyst_workspace_service,
    get_answer_generator,
    get_atlas_service,
    get_discovery_engine,
    get_extractor,
    get_gap_detector,
    get_llm,
    get_query_planner,
    get_reasoning_engine,
    get_repository,
    get_stress_conflict_service,
    get_workspace_manager_dep,
)
from backend.app.atlas.models import (
    AtlasPathResponse,
    EntityComparisonResponse,
    EntityProfileResponse,
    EvidenceCoverageResponse,
    EvolutionResponse,
    MatrixResponse,
    TimelineResponse,
)
from backend.app.atlas.service import AtlasAnalyticsService
from backend.app.config import settings
from backend.app.discovery.engine import DeterministicDiscoveryEngine
from backend.app.discovery.models import DiscoveriesResponse, DiscoveryType
from backend.app.evidence.contradictions import evaluate_claim_pair_conflict
from backend.app.extraction.pipeline import EvidenceConstrainedExtractor
from backend.app.graph.base import BaseGraphRepository
from backend.app.ingestion.chunking import DocumentChunker
from backend.app.ingestion.jobs import (
    IngestionJob,
    get_job,
    get_job_by_document,
    submit_ingestion_job,
)
from backend.app.ingestion.parser import (
    DocumentParser,
    PageSpan,
    ParsedDocument,
    UnsupportedDocumentError,
)
from backend.app.llm.base import BaseLLMProvider, LLMInferenceError, LLMUnavailableError
from backend.app.ontology.models import Claim, Document, Entity, Evidence
from backend.app.reasoning.ablation import evaluate_evidence_ablation
from backend.app.reasoning.answer_generator import GroundedAnswer, GroundedAnswerGenerator
from backend.app.reasoning.conversation import (
    ConversationContextInput,
    apply_conversation_constraints_to_plan,
    resolve_conversational_question,
    serialize_reasoning_details,
)
from backend.app.reasoning.engine import BoundedReasoningEngine
from backend.app.reasoning.gap_detector import KnowledgeGapDetector
from backend.app.reasoning.models import ReasoningResult, StructuredQueryPlan
from backend.app.reasoning.nl_planner import (
    AmbiguousEntityError,
    EntityNotFoundError,
    NLQueryPlanner,
    QueryPlanningError,
)
from backend.app.reasoning.stress_service import (
    ConflictCounterfactualRequest,
    StressConflictAnalyticsService,
    StressExperimentRequest,
)
from backend.app.storage import portability
from backend.app.storage.models import (
    CURRENT_DB_SCHEMA_VERSION,
    AnalystRecordEnvelope,
    AnalystRecordUpsert,
    BrowserMigrationRequest,
    BrowserMigrationResponse,
    PersistentThreadPayload,
    SnapshotCreateRequest,
    SnapshotMetadata,
    SnapshotRestoreRequest,
    StorageStatusResponse,
    WorkspaceCreateRequest,
    WorkspaceDuplicateRequest,
    WorkspaceMetadata,
    WorkspaceUpdateRequest,
)
from backend.app.storage.workspace_manager import (
    VersionConflictError,
    WorkspaceManager,
    WorkspaceNotFoundError,
)
from backend.app.telemetry.metrics import telemetry_scope
from backend.app.workspace.models import (
    CanvasImportValidationResponse,
    HypothesisEvaluateRequest,
    HypothesisEvaluationResponse,
)
from backend.app.workspace.service import AnalystWorkspaceService

router = APIRouter(prefix="/api/v1", tags=["NOESIS API v1"])


class HealthResponse(BaseModel):
    status: str
    app_name: str
    version: str
    storage_mode: str
    is_database_healthy: bool
    total_entities: int
    total_claims: int
    total_documents: int
    total_evidence: int = 0
    total_contradictions: int = 0
    graph_revision: str = ""
    is_seeded_demo: bool = False
    workspace_id: str = ""
    workspace_name: str = ""
    is_demo: bool = False
    schema_version: int = CURRENT_DB_SCHEMA_VERSION


class CounterfactualRequest(BaseModel):
    query_plan: StructuredQueryPlan
    target_entity_id: str
    compute_minimal_sets: bool = True
    max_single_tests: int = Field(default=100, ge=1, le=500)
    max_group_tests: int = Field(default=100, ge=1, le=500)


class NaturalQueryRequest(BaseModel):
    question: str = Field(..., description="Natural language question to query against the graph")
    max_hops: Optional[int] = Field(default=3, ge=1, le=5, description="Maximum traversal hops")
    use_llm_synthesis: Optional[bool] = Field(
        default=False,
        description="Whether to use local LLM to summarize verified results into prose",
    )
    context: Optional[ConversationContextInput] = Field(
        default=None,
        description="Optional conversational thread context and active constraints for follow-up resolution",
    )
    allow_deterministic_when_offline: bool = Field(
        default=False,
        description="Allow deterministic/cached compilation when Ollama is offline before requiring LLM fallback",
    )


# 1. GET /api/v1/health
@router.get("/health", response_model=HealthResponse)
def get_health(repo: BaseGraphRepository = Depends(get_repository)):
    """Returns application health, version, and the active graph storage mode."""
    stats = repo.get_full_graph().get("stats", {})
    docs = repo.list_documents()
    is_seeded_demo = bool(docs) and all(
        d.source_type == "synthetic" or bool(d.metadata.get("benchmark"))
        for d in docs
    )
    ws_id = getattr(repo, "workspace_id", "") or ""
    ws_name = ""
    is_demo = is_seeded_demo
    if ws_id and repo.get_storage_mode() == "sqlite":
        try:
            ws_meta = get_workspace_manager_dep().get_workspace(ws_id)
            if ws_meta is not None:
                ws_name = ws_meta.name
                is_demo = ws_meta.is_demo
        except Exception:
            pass
    return HealthResponse(
        status="healthy",
        app_name=settings.APP_NAME,
        version=settings.APP_VERSION,
        storage_mode=repo.get_storage_mode(),
        is_database_healthy=repo.is_healthy(),
        total_entities=stats.get("entities", 0),
        total_claims=stats.get("claims", 0),
        total_documents=stats.get("documents", 0),
        total_evidence=stats.get("evidence", 0),
        total_contradictions=stats.get("contradictions", 0),
        graph_revision=repo.get_revisions().global_revision,
        is_seeded_demo=is_seeded_demo,
        workspace_id=ws_id,
        workspace_name=ws_name,
        is_demo=is_demo,
        schema_version=CURRENT_DB_SCHEMA_VERSION,
    )


# 2. GET /api/v1/graph
@router.get("/graph")
def get_graph(repo: BaseGraphRepository = Depends(get_repository)):
    """Retrieves the full Cytoscape-compatible knowledge graph payload."""
    return repo.get_full_graph()


# 3. GET /api/v1/documents
@router.get("/documents", response_model=List[Document])
def list_documents(repo: BaseGraphRepository = Depends(get_repository)):
    """Lists all ingested documents with provenance metadata."""
    return repo.list_documents()


# 4. POST /api/v1/documents/upload
@router.post("/documents/upload", status_code=status.HTTP_201_CREATED)
async def upload_document(
    file: UploadFile = File(...),
    repo: BaseGraphRepository = Depends(get_repository),
):
    """Uploads, validates, and stores a PDF, TXT, or Markdown document without executing extraction."""
    filename = file.filename or "upload.txt"
    content_bytes = await file.read()

    # File size limit check
    max_bytes = settings.MAX_DOCUMENT_SIZE_MB * 1024 * 1024
    if len(content_bytes) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds maximum allowed size of {settings.MAX_DOCUMENT_SIZE_MB}MB.",
        )

    # Parse and validate file format
    try:
        parsed = DocumentParser.parse_file(
            filename=filename,
            content_bytes=content_bytes,
            corpus="uploaded",
        )
    except UnsupportedDocumentError as ude:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(ude),
        )

    # Check for empty or scanned OCR-required documents
    if parsed.is_scanned_ocr_required:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Unsupported document: Scanned PDF without extractable text requires OCR, which is currently unavailable.",
        )
    if not parsed.raw_text.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Document contains no extractable text.",
        )

    # Duplicate content check via SHA-256 and version lineage detection
    version_number = 1
    parent_document_id: Optional[str] = None
    if hasattr(repo, "check_document_ingest_status"):
        v_check = repo.check_document_ingest_status(parsed.filename, parsed.content_hash)
        if v_check["status"] == "duplicate":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Duplicate document detected. Content matches existing document "
                    f"'{v_check['existing_document_id']}' ({v_check['existing_title']}, v{v_check['version_number']})."
                ),
            )
        if v_check["status"] == "new_version":
            version_number = int(v_check["next_version_number"])
            parent_document_id = v_check["parent_document_id"]
    else:
        existing_docs = repo.list_documents()
        for d in existing_docs:
            if d.content_hash == parsed.content_hash:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Duplicate document detected. Content matches existing document '{d.id}' ({d.title}).",
                )

    doc_node = Document(
        id=parsed.document_id,
        title=parsed.filename,
        source_type=parsed.source_type,
        publication_date=None,
        source_uri=parsed.filename,
        content_hash=parsed.content_hash,
        ingestion_timestamp=parsed.ingestion_timestamp,
        raw_text=parsed.raw_text,
        metadata={
            **parsed.metadata,
            "detected_title": parsed.title,
            "sections_count": len(parsed.sections),
            "extraction_limitations": parsed.extraction_limitations,
            "is_scanned_ocr_required": parsed.is_scanned_ocr_required,
            "total_pages": parsed.total_pages,
            "total_chars": parsed.total_chars,
            "page_spans": [ps.model_dump() for ps in parsed.page_spans],
            "ingestion_status": "uploaded",
            "version_number": version_number,
            "parent_document_id": parent_document_id,
            "is_latest_version": True,
            "processing_status": "uploaded",
        },
    )
    repo.add_document(doc_node)
    if hasattr(repo, "record_document_version"):
        repo.record_document_version(
            doc_node,
            version_number=version_number,
            parent_document_id=parent_document_id,
            processing_status="uploaded",
        )
    if hasattr(repo, "append_evolution_event"):
        repo.append_evolution_event(
            "document_uploaded",
            f"Uploaded document '{doc_node.title}' (v{version_number}).",
            details={"document_id": doc_node.id, "version_number": version_number},
        )
    if hasattr(repo, "append_activity"):
        repo.append_activity(
            "document_uploaded",
            f"Uploaded '{doc_node.title}' (v{version_number}, {parsed.total_chars} chars).",
            actor_kind="user",
            details={"document_id": doc_node.id, "version_number": version_number},
        )

    return {
        "document_id": doc_node.id,
        "title": doc_node.title,
        "source_type": doc_node.source_type,
        "content_hash": doc_node.content_hash,
        "total_pages": parsed.total_pages,
        "total_chars": parsed.total_chars,
        "version_number": version_number,
        "parent_document_id": parent_document_id,
        "status": "uploaded",
        "message": "Document uploaded and parsed successfully. Ready for claim extraction.",
    }


# 5. POST /api/v1/documents/{id}/ingest
@router.post("/documents/{doc_id}/ingest", status_code=status.HTTP_202_ACCEPTED)
def ingest_document_claims(
    doc_id: str,
    sync: bool = Query(default=False, description="Run synchronously instead of queuing background worker"),
    repo: BaseGraphRepository = Depends(get_repository),
    extractor: EvidenceConstrainedExtractor = Depends(get_extractor),
):
    """Executes evidence-constrained extraction and graph integration via background worker or sync mode."""
    doc = repo.get_document(doc_id)
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document with ID '{doc_id}' not found.",
        )

    # Prevent duplicate ingestion
    if doc.metadata.get("ingestion_status") == "ingested":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Document '{doc_id}' has already been processed and ingested.",
        )

    if doc.metadata.get("is_scanned_ocr_required") or not doc.raw_text.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Document contains no extractable text (scanned PDF or empty file); OCR required before extraction.",
        )

    if not extractor.llm or not extractor.llm.is_available():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                f"Local LLM service (Ollama) is required for claim extraction but is currently unavailable. "
                f"Please ensure Ollama is running at {settings.OLLAMA_BASE_URL} with model '{settings.OLLAMA_MODEL}'."
            ),
        )

    page_spans_data = doc.metadata.get("page_spans", [])
    page_spans = [PageSpan(**ps) for ps in page_spans_data]
    parsed_doc = ParsedDocument(
        document_id=doc.id,
        filename=doc.title,
        source_type=doc.source_type,
        content_hash=doc.content_hash,
        raw_text=doc.raw_text,
        page_spans=page_spans,
        total_pages=doc.metadata.get("total_pages", 1),
        total_chars=len(doc.raw_text),
        ingestion_timestamp=doc.ingestion_timestamp,
        metadata=doc.metadata,
    )

    chunker = DocumentChunker()
    chunks = chunker.chunk_document(parsed_doc)

    def _worker(job: Optional[IngestionJob] = None) -> Dict[str, Any]:
        if job:
            job.status = "PARSING"
            job.progress_percent = 5.0

        page_spans_data = doc.metadata.get("page_spans", [])
        page_spans = [PageSpan(**ps) for ps in page_spans_data]
        parsed_doc = ParsedDocument(
            document_id=doc.id,
            filename=doc.title,
            source_type=doc.source_type,
            content_hash=doc.content_hash,
            raw_text=doc.raw_text,
            page_spans=page_spans,
            total_pages=doc.metadata.get("total_pages", 1),
            total_chars=len(doc.raw_text),
            ingestion_timestamp=doc.ingestion_timestamp,
            metadata=doc.metadata,
        )

        if job:
            job.status = "CHUNKING"
            job.progress_percent = 10.0

        chunker = DocumentChunker()
        chunks = chunker.chunk_document(parsed_doc)

        if job:
            job.total_chunks = len(chunks)
            job.status = "EXTRACTING"
            job.progress_percent = 15.0

        def _on_progress(processed: int, total: int, accepted: int, rejected: int, stage: str = "EXTRACTING"):
            if job:
                job.processed_chunks = processed
                job.total_chunks = total
                job.accepted_claims = accepted
                job.rejected_claims = rejected
                job.status = stage
                if total > 0:
                    job.progress_percent = round(15.0 + (processed / total) * 75.0, 1)

        try:
            ingest_result = extractor.ingest_document_into_graph(parsed_doc, chunks, progress_callback=_on_progress)

            if job:
                job.status = "INDEXING"
                job.progress_percent = 95.0
                job.accepted_claims = ingest_result.get("claims_accepted", 0)
                job.rejected_claims = ingest_result.get("claims_rejected", 0)
                job.evidence_records = ingest_result.get("evidence_records", 0)

            # Persist and synchronize metadata back to repository
            doc_to_save = repo.get_document(doc_id) or doc
            final_proc_status = str(ingest_result.get("processing_status") or "indexed")
            doc_to_save.metadata["ingestion_status"] = "partial" if final_proc_status == "partial" else "ingested"
            doc_to_save.metadata["chunks_count"] = len(chunks)
            doc_to_save.metadata["accepted_claims_count"] = ingest_result.get("claims_accepted", 0)
            doc_to_save.metadata["rejected_claims_count"] = ingest_result.get("claims_rejected", 0)
            doc_to_save.metadata["evidence_records_count"] = ingest_result.get("evidence_records", 0)
            doc_to_save.metadata["new_entities_count"] = ingest_result.get("new_entities", 0)
            doc_to_save.metadata["contradictions_flagged"] = ingest_result.get("newly_detected_contradictions", 0)
            doc_to_save.metadata["total_corpus_contradictions"] = ingest_result.get("total_corpus_contradictions", 0)
            doc_to_save.metadata["last_ingested_at"] = datetime.now(timezone.utc).isoformat()
            doc_to_save.metadata["processing_status"] = final_proc_status
            doc_to_save.metadata["failed_chunks_count"] = ingest_result.get("failed_chunks_count", 0)
            doc_to_save.metadata["extraction_warnings"] = ingest_result.get("extraction_warnings", [])
            doc_to_save.metadata.pop("error_message", None)
            repo.add_document(doc_to_save)
            if hasattr(repo, "record_document_version"):
                doc_claims = [c.id for c in repo.get_claims_for_document(doc_id)]
                doc_evs = list(repo.document_to_evidence.get(doc_id, set()))
                repo.record_document_version(
                    doc_to_save,
                    version_number=int(doc_to_save.metadata.get("version_number", 1)),
                    parent_document_id=doc_to_save.metadata.get("parent_document_id"),
                    processing_status=final_proc_status,
                    claim_ids=doc_claims,
                    evidence_ids=doc_evs,
                )
            if hasattr(repo, "append_evolution_event"):
                repo.append_evolution_event(
                    "document_ingested",
                    f"Indexed '{doc_to_save.title}' (+{ingest_result.get('claims_accepted', 0)} claims).",
                    details={"document_id": doc_id, "claims_accepted": ingest_result.get("claims_accepted", 0)},
                )
            if hasattr(repo, "append_activity"):
                repo.append_activity(
                    "document_ingested",
                    f"Extracted {ingest_result.get('claims_accepted', 0)} grounded claims from '{doc_to_save.title}'.",
                    actor_kind="system",
                    details={"document_id": doc_id},
                )

            return ingest_result
        except Exception as e:
            doc_to_save = repo.get_document(doc_id) or doc
            doc_to_save.metadata["ingestion_status"] = "failed"
            doc_to_save.metadata["error_message"] = str(e)
            repo.add_document(doc_to_save)
            raise e

    if sync:
        try:
            res = _worker()
            return {
                "document_id": doc_id,
                "status": "ingested",
                "chunks_processed": len(chunks),
                "results": res,
            }
        except Exception as e:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Extraction pipeline failed: {str(e)}",
            )

    # Asynchronous single-worker queue
    job = submit_ingestion_job(doc_id, _worker)
    return {
        "job_id": job.job_id,
        "document_id": doc_id,
        "status": job.status,
        "progress_percent": job.progress_percent,
        "message": "Document ingestion job submitted to sequential worker.",
    }


# 6. GET /api/v1/jobs/{job_id}
@router.get("/jobs/{job_id}", response_model=IngestionJob)
def get_ingestion_job_status(job_id: str):
    """Retrieves real-time processing progress of a background ingestion job."""
    job = get_job(job_id)
    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Ingestion job '{job_id}' not found.",
        )
    return job


# 7. GET /api/v1/documents/{id}/status
@router.get("/documents/{doc_id}/status")
def get_document_status(
    doc_id: str,
    repo: BaseGraphRepository = Depends(get_repository),
):
    """Retrieves processing and evidentiary status for a document."""
    doc = repo.get_document(doc_id)
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document with ID '{doc_id}' not found.",
        )

    all_claims = repo.list_claims()
    doc_evidence: List[Evidence] = []
    for clm in all_claims:
        for ev in repo.get_evidence_for_claim(clm.id):
            if ev.document_id == doc_id:
                doc_evidence.append(ev)

    active_job = get_job_by_document(doc_id)

    # Determine unified source-of-truth status
    if active_job:
        job_status_upper = active_job.status.upper()
        if job_status_upper == "COMPLETED":
            doc_status = "ingested"
        elif job_status_upper == "FAILED":
            doc_status = "failed"
        else:
            doc_status = active_job.status
    else:
        doc_status = doc.metadata.get(
            "ingestion_status",
            "ingested" if doc.source_type == "synthetic" else "uploaded",
        )

    chunks_count = (
        doc.metadata.get("chunks_count")
        or (active_job.total_chunks if active_job else 0)
    )
    accepted_claims = (
        doc.metadata.get("accepted_claims_count")
        if doc.metadata.get("accepted_claims_count") is not None
        else (active_job.accepted_claims if active_job else len(doc_evidence))
    )
    rejected_claims = (
        doc.metadata.get("rejected_claims_count")
        if doc.metadata.get("rejected_claims_count") is not None
        else (active_job.rejected_claims if active_job else 0)
    )
    evidence_records = (
        doc.metadata.get("evidence_records_count")
        if doc.metadata.get("evidence_records_count") is not None
        else (active_job.evidence_records if active_job else len(doc_evidence))
    )

    return {
        "document_id": doc.id,
        "title": doc.title,
        "source_type": doc.source_type,
        "content_hash": doc.content_hash,
        "status": doc_status,
        "total_pages": doc.metadata.get("total_pages", 1),
        "total_chars": len(doc.raw_text),
        "chunks_count": chunks_count,
        "accepted_claims": accepted_claims,
        "rejected_claims": rejected_claims,
        "evidence_records": evidence_records,
        "job": active_job.model_dump() if active_job else None,
    }


# 7. GET /api/v1/documents/{id}
@router.get("/documents/{doc_id}", response_model=Document)
def get_document(doc_id: str, repo: BaseGraphRepository = Depends(get_repository)):
    """Retrieves a specific document by its unique ID."""
    doc = repo.get_document(doc_id)
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document with ID '{doc_id}' not found",
        )
    return doc


# 8. GET /api/v1/entities
@router.get("/entities", response_model=List[Entity])
def list_entities(
    type: Optional[str] = Query(default=None, description="Optional entity type filter"),
    repo: BaseGraphRepository = Depends(get_repository),
):
    """Lists all entities, optionally filtered by type."""
    type_filter = type if isinstance(type, str) else None
    return repo.list_entities(type_filter=type_filter)


# 9. GET /api/v1/entities/{id}
@router.get("/entities/{entity_id}", response_model=Entity)
def get_entity(entity_id: str, repo: BaseGraphRepository = Depends(get_repository)):
    """Retrieves an entity and its metadata by ID."""
    ent = repo.get_entity(entity_id)
    if not ent:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Entity with ID '{entity_id}' not found",
        )
    return ent


# 10. GET /api/v1/claims
@router.get("/claims", response_model=List[Claim])
def list_claims(
    subject_id: Optional[str] = Query(default=None, description="Optional subject entity ID filter"),
    predicate: Optional[str] = Query(default=None, description="Optional predicate filter"),
    object_id: Optional[str] = Query(default=None, description="Optional object entity ID filter"),
    repo: BaseGraphRepository = Depends(get_repository),
):
    """Lists all claims in the knowledge graph with optional filters."""
    return repo.list_claims(
        subject_id=subject_id if isinstance(subject_id, str) else None,
        predicate=predicate if isinstance(predicate, str) else None,
        object_id=object_id if isinstance(object_id, str) else None,
    )


# 10b. GET /api/v1/claims/{id}
@router.get("/claims/{claim_id}", response_model=Claim)
def get_claim(claim_id: str, repo: BaseGraphRepository = Depends(get_repository)):
    """Retrieves a claim node by its deterministic fingerprint ID."""
    claim = repo.get_claim(claim_id)
    if not claim:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Claim with ID '{claim_id}' not found",
        )
    return claim


# 11. GET /api/v1/evidence
@router.get("/evidence", response_model=List[Evidence])
def list_evidence(repo: BaseGraphRepository = Depends(get_repository)):
    """Lists all evidence records grounding claims in the active repository."""
    if hasattr(repo, "evidence") and isinstance(getattr(repo, "evidence"), dict):
        return list(getattr(repo, "evidence").values())
    seen: Dict[str, Evidence] = {}
    for clm in repo.list_claims():
        for ev in repo.get_evidence_for_claim(clm.id):
            seen[ev.id] = ev
    return list(seen.values())


# 11b. GET /api/v1/claims/{id}/evidence
@router.get("/claims/{claim_id}/evidence", response_model=List[Evidence])
def get_claim_evidence(claim_id: str, repo: BaseGraphRepository = Depends(get_repository)):
    """Retrieves all supporting evidence records for a given claim."""
    claim = repo.get_claim(claim_id)
    if not claim:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Claim with ID '{claim_id}' not found",
        )
    return repo.get_evidence_for_claim(claim_id)


# 12. POST /api/v1/query/structured
@router.post("/query/structured", response_model=ReasoningResult)
def execute_structured_query(
    plan: StructuredQueryPlan,
    engine: BoundedReasoningEngine = Depends(get_reasoning_engine),
):
    """Executes a bounded multi-hop graph reasoning query (1 to 5 hops) without LLM Cypher execution."""
    with telemetry_scope(operation_type="structured_query", repo=engine.repo) as tel_ctx:
        tel_ctx.telemetry.compilation_duration_ms = 0.0
        tel_ctx.telemetry.retrieval_duration_ms = None
        result = engine.execute_query(plan)
    result.metadata["request_telemetry"] = tel_ctx.telemetry.summary_dict()
    return result


# 13. POST /api/v1/query/natural
@router.post("/query/natural", response_model=GroundedAnswer)
def execute_natural_query(
    request: NaturalQueryRequest,
    planner: NLQueryPlanner = Depends(get_query_planner),
    engine: BoundedReasoningEngine = Depends(get_reasoning_engine),
    answer_gen: GroundedAnswerGenerator = Depends(get_answer_generator),
    gap_detector: KnowledgeGapDetector = Depends(get_gap_detector),
):
    """Translates a natural-language question into a StructuredQueryPlan, executes bounded traversal,
    and returns a provenance-grounded answer with gap diagnostics. Returns 503 if Ollama is unavailable.
    """
    t_start = time.perf_counter()
    latencies: Dict[str, float] = {}

    if not request.allow_deterministic_when_offline and (
        not planner.llm_provider or not planner.llm_provider.is_available()
    ):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                f"Local LLM service (Ollama) is required for natural language query planning but is currently offline. "
                f"Please ensure Ollama is running at {settings.OLLAMA_BASE_URL} with model '{settings.OLLAMA_MODEL}', "
                "or execute bounded graph queries directly using POST /api/v1/query/structured."
            ),
        )

    planning_route = "DETERMINISTIC"
    cache_hit = False
    llm_calls = 0
    model_id: Optional[str] = None
    plan_telemetry: Dict[str, Any] = {}

    resolution = resolve_conversational_question(
        question=request.question,
        context=request.context,
        repo=engine.repo,
    )
    if resolution.needs_clarification:
        t_tot = round((time.perf_counter() - t_start) * 1000, 2)
        latencies["total_ms"] = t_tot
        return GroundedAnswer(
            answer=(
                f"{resolution.clarification_reason or 'Multiple entities from context match this reference.'} "
                f"Candidates: {', '.join(resolution.clarification_candidates)}."
            ),
            status="insufficient_evidence",
            status_code="AMBIGUOUS_ENTITY",
            confidence=0.0,
            hop_count=0,
            terminal_entities=[],
            supporting_document_ids=[],
            supporting_quotes=[],
            has_contradictions=False,
            contradiction_notes=[],
            gap_diagnostics=None,
            synthesized_by_llm=False,
            execution_time_ms=t_tot,
            executed_plan=None,
            latencies=latencies,
            planning_route="CLARIFICATION_REQUIRED",
            compilation_route="CLARIFICATION_REQUIRED",
            clarification_candidates=resolution.clarification_candidates,
            plan_validation_status="clarification_required",
            resolved_question=resolution.resolved_question,
            context_resolution=resolution.model_dump(),
        )

    effective_question = resolution.resolved_question

    with telemetry_scope(operation_type="nl_query", repo=engine.repo) as tel_ctx:
        try:
            plan, plan_status, plan_telemetry = planner.plan_query_with_telemetry(effective_question)
            latencies.update({k: v for k, v in plan_telemetry.items() if isinstance(v, (int, float))})
            planning_route = plan_telemetry.get("compilation_route") or plan_telemetry.get("planning_route", "DETERMINISTIC")
            cache_hit = plan_telemetry.get("cache_hit", False)
            llm_calls = plan_telemetry.get("llm_calls", 0)
            model_id = plan_telemetry.get("model_id")
        except EntityNotFoundError as enfe:
            t_tot = round((time.perf_counter() - t_start) * 1000, 2)
            latencies["total_ms"] = t_tot
            return GroundedAnswer(
                answer=(
                    f"The entity '{enfe.mention}' referenced in the query was not found in the knowledge graph. "
                    "A grounded reasoning path cannot be constructed."
                ),
                status="insufficient_evidence",
                status_code="ENTITY_NOT_FOUND",
                confidence=0.0,
                hop_count=0,
                terminal_entities=[],
                supporting_document_ids=[],
                supporting_quotes=[],
                has_contradictions=False,
                contradiction_notes=[],
                gap_diagnostics=None,
                synthesized_by_llm=False,
                execution_time_ms=t_tot,
                executed_plan=None,
                latencies=latencies,
                planning_route="DETERMINISTIC",
                compilation_route="DETERMINISTIC",
                plan_validation_status="unknown_entity",
            )
        except AmbiguousEntityError as aee:
            t_tot = round((time.perf_counter() - t_start) * 1000, 2)
            latencies["total_ms"] = t_tot
            names = [c.canonical_name for c in aee.candidates]
            return GroundedAnswer(
                answer=(
                    f"Multiple ambiguous candidate entities match the query mention: {', '.join(names)}. "
                    "Please specify the exact entity name."
                ),
                status="insufficient_evidence",
                status_code="AMBIGUOUS_ENTITY",
                confidence=0.0,
                hop_count=0,
                terminal_entities=[],
                supporting_document_ids=[],
                supporting_quotes=[],
                has_contradictions=False,
                contradiction_notes=[],
                gap_diagnostics=None,
                synthesized_by_llm=False,
                execution_time_ms=t_tot,
                executed_plan=None,
                latencies=latencies,
                planning_route="CLARIFICATION_REQUIRED",
                compilation_route="CLARIFICATION_REQUIRED",
                clarification_candidates=names,
                plan_validation_status="clarification_required",
            )
        except QueryPlanningError as qpe:
            t_tot = round((time.perf_counter() - t_start) * 1000, 2)
            latencies["total_ms"] = t_tot
            return GroundedAnswer(
                answer=f"Failed to generate a valid graph query plan for this question: {str(qpe)}",
                status="insufficient_evidence",
                status_code="QUERY_PLANNING_FAILED",
                confidence=0.0,
                hop_count=0,
                terminal_entities=[],
                supporting_document_ids=[],
                supporting_quotes=[],
                has_contradictions=False,
                contradiction_notes=[],
                gap_diagnostics=None,
                synthesized_by_llm=False,
                execution_time_ms=t_tot,
                executed_plan=None,
                latencies=latencies,
                planning_route="UNSUPPORTED",
                compilation_route="UNSUPPORTED",
                plan_validation_status="invalid",
            )
        except (LLMUnavailableError, LLMInferenceError) as lue:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(lue))
        except ValueError as ve:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(ve))

        plan = apply_conversation_constraints_to_plan(plan, resolution)

        if request.max_hops and 1 <= request.max_hops <= 5:
            plan.max_hops = request.max_hops

        t_trav_0 = time.perf_counter()
        result = engine.execute_query(plan)
        latencies["traversal_ms"] = round((time.perf_counter() - t_trav_0) * 1000, 2)

        status_code = "SUCCESS"
        if result.status == "insufficient_evidence":
            if (
                plan.unsupported_constraints
                or plan.temporal_constraint
                or result.gap_reason in ("unsupported_constraint", "temporal_unverified")
            ):
                status_code = "UNSUPPORTED_CONSTRAINT"
            else:
                status_code = "INSUFFICIENT_EVIDENCE"
        elif result.status == "contradiction_detected":
            status_code = "CONTRADICTION_DETECTED"

        t_ser_0 = time.perf_counter()
        grounded_ans = answer_gen.generate_answer(
            result=result,
            plan=plan,
            question=effective_question,
            use_llm=request.use_llm_synthesis or False,
            gap_detector=gap_detector,
            status_code=status_code,
            latencies=latencies,
            planning_route=planning_route,
            cache_hit=cache_hit,
            llm_calls=llm_calls,
            model_id=model_id,
            telemetry_extra=plan_telemetry,
        )
        paths_detail, ev_recs, opp_ev_recs = serialize_reasoning_details(result)
        grounded_ans.resolved_question = effective_question
        grounded_ans.context_resolution = resolution.model_dump()
        grounded_ans.paths_detail = paths_detail
        grounded_ans.evidence_records = ev_recs
        grounded_ans.opposing_evidence_records = opp_ev_recs
        grounded_ans.paths_truncated_count = result.paths_truncated_count
        if resolution.is_source_verification_followup and grounded_ans.supporting_document_ids:
            docs_list = ", ".join(grounded_ans.supporting_document_ids)
            grounded_ans.answer = (
                f"Supporting sources [{docs_list}] back the finding for \"{effective_question}\": "
                f"{grounded_ans.answer}"
            )
        ser_ms = round((time.perf_counter() - t_ser_0) * 1000, 3)
        tel_ctx.telemetry.serialization_duration_ms = ser_ms
    latencies["serialization_ms"] = ser_ms
    latencies["total_ms"] = round((time.perf_counter() - t_start) * 1000, 2)
    grounded_ans.latencies = latencies
    grounded_ans.request_telemetry = tel_ctx.telemetry.summary_dict()
    return grounded_ans


# 14. GET /api/v1/llm/status
@router.get("/llm/status")
def get_llm_status(llm: BaseLLMProvider = Depends(get_llm)):
    """Returns local LLM availability, configured model, and connectivity status."""
    status_info = llm.check_status()
    return status_info.to_dict()


# 15. GET /api/v1/contradictions
@router.get("/contradictions")
def get_contradictions(repo: BaseGraphRepository = Depends(get_repository)):
    """Returns detected pairs of contradictory claims with predicate-aware temporal conflict classification."""
    pairs = repo.get_contradictions()
    docs_by_id = {d.id: d for d in repo.list_documents()}
    entity_names_map = {e.id: [e.canonical_name, *e.aliases] for e in repo.list_entities()}
    results = []
    for c1, c2 in pairs:
        ev1 = repo.get_evidence_for_claim(c1.id)
        ev2 = repo.get_evidence_for_claim(c2.id)
        assessment = evaluate_claim_pair_conflict(
            c1=c1,
            c2=c2,
            ev1_list=ev1,
            ev2_list=ev2,
            docs_by_id=docs_by_id,
            entity_names_map=entity_names_map,
        )
        results.append(
            {
                "claim_1": c1,
                "claim_2": c2,
                "subject_id": c1.subject_id,
                "predicate": c1.predicate,
                "conflict_type": "polarity_inversion" if c1.object_id == c2.object_id else "attribute_dispute",
                "conflict_classification": assessment.classification.value,
                "is_active_conflict": assessment.is_active_conflict,
                "temporal_compatibility": assessment.temporal_verdict.status,
                "reason": assessment.reason,
            }
        )
    return {"total_contradictions": len(results), "contradictions": results}


# 16. POST /api/v1/counterfactual
@router.post("/counterfactual")
def run_counterfactual_ablation(
    request: CounterfactualRequest,
    engine: BoundedReasoningEngine = Depends(get_reasoning_engine),
):
    """Executes single-source, source-group, critical-source, and bounded minimal evidence set ablation."""
    return evaluate_evidence_ablation(
        plan=request.query_plan,
        target_entity_id=request.target_entity_id,
        engine=engine,
        max_single_tests=request.max_single_tests,
        max_group_tests=request.max_group_tests,
        compute_minimal_sets=request.compute_minimal_sets,
    )


# 17. GET /api/v1/evaluation/benchmark
@router.get("/evaluation/benchmark")
def get_benchmark_overview():
    """Returns overview, statistics, and category distribution of the NVS-100 benchmark."""
    bench_file = Path(__file__).resolve().parents[4] / "datasets" / "benchmarks" / "nvs100.json"
    if not bench_file.exists():
        raise HTTPException(status_code=404, detail="Benchmark dataset not found")
    with open(bench_file, "r", encoding="utf-8") as f:
        cases = json.load(f)

    categories: Dict[str, int] = {}
    splits: Dict[str, int] = {"dev": 0, "test": 0}
    for c in cases:
        cat = c.get("category", "unknown")
        categories[cat] = categories.get(cat, 0) + 1
        sp = c.get("split", "dev")
        splits[sp] = splits.get(sp, 0) + 1

    return {
        "benchmark_id": "NVS-100",
        "total_cases": len(cases),
        "split_distribution": splits,
        "category_distribution": categories,
    }


# 18. GET /api/v1/evaluation/experiments
@router.get("/evaluation/experiments")
def list_experiments():
    """Lists all executed, incomplete, and failed scientific evaluation experiments."""
    results_dir = Path(__file__).resolve().parents[4] / "evaluation" / "results"
    if not results_dir.exists():
        return {"experiments": []}

    experiments = []
    for exp_dir in results_dir.iterdir():
        if exp_dir.is_dir():
            summary_file = exp_dir / "summary.json"
            meta_file = exp_dir / "metadata.json"
            summary_data: Dict[str, Any] = {}

            if summary_file.exists():
                try:
                    with open(summary_file, "r", encoding="utf-8") as sf:
                        summary_data = json.load(sf)
                except Exception:
                    pass
            elif meta_file.exists():
                try:
                    with open(meta_file, "r", encoding="utf-8") as mf:
                        summary_data = json.load(mf)
                except Exception:
                    pass

            if summary_data:
                config = summary_data.get("config", {})
                status = (
                    summary_data.get("status")
                    or summary_data.get("execution_status")
                    or ("completed" if summary_data.get("completed_at") else "incomplete")
                )
                experiments.append(
                    {
                        "experiment_id": exp_dir.name,
                        "status": status,
                        "system_name": config.get("system_name"),
                        "mode": config.get("mode"),
                        "split": config.get("split"),
                        "total_cases": summary_data.get("total_cases", 0),
                        "completed_cases": summary_data.get("completed_cases", 0),
                        "failed_cases": summary_data.get("failed_cases", 0),
                        "duration_seconds": summary_data.get("duration_seconds", 0.0),
                        "reason": summary_data.get("reason"),
                        "completed_at": summary_data.get("completed_at"),
                        "resumption_instructions": summary_data.get("resumption_instructions"),
                    }
                )
    return {"experiments": sorted(experiments, key=lambda x: x.get("completed_at") or "", reverse=True)}


# 19. GET /api/v1/evaluation/experiments/{experiment_id}
@router.get("/evaluation/experiments/{experiment_id}")
def get_experiment_details(experiment_id: str):
    """Retrieves detailed results, summary metrics, and metadata for an experiment ID."""
    results_dir = Path(__file__).resolve().parents[4] / "evaluation" / "results"
    exp_dir = results_dir / experiment_id
    if not exp_dir.exists() or not exp_dir.is_dir():
        raise HTTPException(status_code=404, detail=f"Experiment '{experiment_id}' not found")

    summary_file = exp_dir / "summary.json"
    results_file = exp_dir / "results.json"
    meta_file = exp_dir / "metadata.json"

    summary: Dict[str, Any] = {}
    if summary_file.exists():
        with open(summary_file, "r", encoding="utf-8") as sf:
            summary = json.load(sf)

    records: List[Dict[str, Any]] = []
    if results_file.exists():
        with open(results_file, "r", encoding="utf-8") as rf:
            records = json.load(rf)

    metadata: Dict[str, Any] = {}
    if meta_file.exists():
        with open(meta_file, "r", encoding="utf-8") as mf:
            metadata = json.load(mf)

    status = (
        summary.get("status")
        or summary.get("execution_status")
        or metadata.get("status")
        or ("completed" if summary.get("completed_at") else "incomplete")
    )

    return {
        "experiment_id": experiment_id,
        "status": status,
        "reason": summary.get("reason") or metadata.get("reason"),
        "resumption_instructions": summary.get("resumption_instructions") or metadata.get("resume_command"),
        "summary": summary,
        "metadata": metadata,
        "cases_evaluated": len(records),
        "results": records,
    }


# 20. GET /api/v1/evaluation/summary
@router.get("/evaluation/summary")
def get_evaluation_summary():
    """Aggregated comparative benchmark summary across available experimental systems."""
    results_dir = Path(__file__).resolve().parents[4] / "evaluation" / "results"
    system_summaries: Dict[str, Any] = {}
    incomplete_experiments: List[Dict[str, Any]] = []
    infrastructure_failures: List[Dict[str, Any]] = []

    if results_dir.exists():
        for exp_dir in results_dir.iterdir():
            if exp_dir.is_dir():
                sf = exp_dir / "summary.json"
                if sf.exists():
                    try:
                        with open(sf, "r", encoding="utf-8") as f:
                            data = json.load(f)
                        status = data.get("status") or ("completed" if data.get("completed_at") else "incomplete")
                        sys_name = data.get("config", {}).get("system_name", "unknown")

                        if status == "incomplete":
                            incomplete_experiments.append({
                                "experiment_id": exp_dir.name,
                                "system_name": sys_name,
                                "reason": data.get("reason"),
                                "resumption_instructions": data.get("resumption_instructions"),
                            })
                        elif status == "infrastructure_failed":
                            infrastructure_failures.append({
                                "experiment_id": exp_dir.name,
                                "system_name": sys_name,
                                "reason": data.get("reason"),
                            })
                        else:
                            if (
                                sys_name not in system_summaries
                                or data.get("completed_cases", 0) > system_summaries[sys_name].get("completed_cases", 0)
                            ):
                                system_summaries[sys_name] = data
                    except Exception:
                        pass

    # Human validation status check
    human_summary_file = Path(__file__).resolve().parents[4] / "evaluation" / "human_study" / "summary.json"
    human_study_status = "pending"
    if human_summary_file.exists():
        try:
            with open(human_summary_file, "r", encoding="utf-8") as hf:
                hdata = json.load(hf)
                human_study_status = hdata.get("status", "pending")
        except Exception:
            pass

    return {
        "status": "ready" if system_summaries else "pending_execution",
        "human_study_status": human_study_status,
        "systems_evaluated": list(system_summaries.keys()),
        "summaries": system_summaries,
        "incomplete_experiments": incomplete_experiments,
        "infrastructure_failures": infrastructure_failures,
    }


# 17. Workspace Switching & Demo Management Endpoints
@router.post("/workspace/load-demo")
def load_demo_workspace(
    request: Request,
    repo: BaseGraphRepository = Depends(get_repository),
):
    """Activates & populates the dedicated synthetic demonstration workspace (preserving user workspaces)."""
    explicit_ws = request.headers.get("X-Noesis-Workspace")
    if repo.get_storage_mode() == "sqlite" and not explicit_ws:
        manager = get_workspace_manager_dep()
        demo_ws = manager.load_or_reset_demo_workspace(reset=True, activate=True)
        demo_repo = manager.get_repository(demo_ws.workspace_id)
        stats = demo_repo.get_full_graph().get("stats", {})
        return {
            "status": "loaded",
            "workspace_id": demo_ws.workspace_id,
            "workspace_mode": "demo_synthetic",
            "is_seeded_demo": True,
            "graph_revision": demo_repo.get_revisions().global_revision,
            "stats": stats,
        }

    from scripts.seed_graph import seed_database

    full_graph = seed_database(clear_existing=True, repo=repo)
    stats = full_graph.get("stats", {})
    if hasattr(repo, "append_evolution_event"):
        repo.append_evolution_event("demo_seeded", "Loaded synthetic demonstration corpus.")
    return {
        "status": "loaded",
        "workspace_id": getattr(repo, "workspace_id", ""),
        "workspace_mode": "demo_synthetic",
        "is_seeded_demo": True,
        "graph_revision": repo.get_revisions().global_revision,
        "stats": stats,
    }


@router.post("/workspace/clear")
def clear_workspace(repo: BaseGraphRepository = Depends(get_repository)):
    """Clears only the target workspace graph into an empty state ready for user uploads."""
    repo.clear()
    if hasattr(repo, "append_evolution_event"):
        repo.append_evolution_event("workspace_cleared", "Cleared workspace graph data.")
    if hasattr(repo, "append_activity"):
        repo.append_activity("workspace_cleared", "Cleared workspace graph data.", actor_kind="user")
    stats = repo.get_full_graph().get("stats", {})
    return {
        "status": "cleared",
        "workspace_id": getattr(repo, "workspace_id", ""),
        "workspace_mode": "clean",
        "is_seeded_demo": False,
        "graph_revision": repo.get_revisions().global_revision,
        "stats": stats,
    }


# 18. Proactive Graph Discovery Endpoints
@router.get("/discoveries", response_model=DiscoveriesResponse)
def list_discoveries(
    category: Optional[str] = Query(default=None, description="Comma-separated discovery categories"),
    discovery_type: Optional[DiscoveryType] = Query(default=None),
    entity_id: Optional[str] = Query(default=None, description="Optional entity focus filter"),
    sort_by: str = Query(default="relevance", pattern="^(relevance|type|recency)$"),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    engine: DeterministicDiscoveryEngine = Depends(get_discovery_engine),
):
    """Lists deterministic, revision-consistent proactive discoveries from the indexed graph."""
    cats = [c.strip() for c in category.split(",") if c.strip()] if category else None
    types = [discovery_type] if discovery_type else None
    return engine.discover(
        entity_id=entity_id,
        categories=cats,
        discovery_types=types,
        sort_by=sort_by,
        limit=limit,
        offset=offset,
    )


@router.post("/discoveries/refresh", response_model=DiscoveriesResponse)
def refresh_discoveries(
    entity_id: Optional[str] = Query(default=None),
    sort_by: str = Query(default="relevance", pattern="^(relevance|type|recency)$"),
    engine: DeterministicDiscoveryEngine = Depends(get_discovery_engine),
):
    """Invalidates cached discovery results and recomputes directly from current graph state."""
    return engine.discover(
        entity_id=entity_id,
        sort_by=sort_by,
        limit=50,
        force_refresh=True,
    )


@router.get("/discoveries/communities")
def list_knowledge_communities(
    engine: DeterministicDiscoveryEngine = Depends(get_discovery_engine),
):
    """Returns deterministic label-propagation communities detected in the indexed graph."""
    resp = engine.discover(limit=1)
    return {
        "communities": resp.communities,
        "total_communities": len(resp.communities),
        "graph_revision": resp.graph_revision,
        "is_demo_data": resp.is_demo_data,
        "analysis_complete": resp.analysis_complete,
    }


@router.get("/discoveries/{discovery_id}")
def get_discovery_detail(
    discovery_id: str,
    engine: DeterministicDiscoveryEngine = Depends(get_discovery_engine),
):
    """Retrieves full metadata, claims, and verified evidence records for a single discovery."""
    resp = engine.discover(limit=None)
    match = next((d for d in resp.discoveries if d.discovery_id == discovery_id), None)
    if match is None:
        raise HTTPException(
            status_code=404,
            detail=f"Discovery '{discovery_id}' was not found in active graph revision {resp.graph_revision}.",
        )
    repo = engine.repo
    claims = [c for cid in match.claim_ids if (c := repo.get_claim(cid)) is not None]
    evidence_items = [ev for eid in match.evidence_ids if (ev := repo.get_evidence(eid)) is not None]
    return {
        "discovery": match,
        "claims": claims,
        "evidence": evidence_items,
        "graph_revision": resp.graph_revision,
    }


@router.get("/discoveries/{discovery_id}/evidence")
def get_discovery_evidence(
    discovery_id: str,
    engine: DeterministicDiscoveryEngine = Depends(get_discovery_engine),
):
    """Returns supporting/opposing evidence records and source documents bound to a discovery."""
    resp = engine.discover(limit=None)
    match = next((d for d in resp.discoveries if d.discovery_id == discovery_id), None)
    if match is None:
        raise HTTPException(
            status_code=404,
            detail=f"Discovery '{discovery_id}' was not found in active graph revision {resp.graph_revision}.",
        )
    repo = engine.repo
    all_evs = [ev for eid in match.evidence_ids if (ev := repo.get_evidence(eid)) is not None]
    opp_set = set(match.opposing_document_ids)
    supporting = [ev for ev in all_evs if ev.document_id not in opp_set]
    opposing = [ev for ev in all_evs if ev.document_id in opp_set]
    doc_ids = sorted(set(match.source_document_ids) | opp_set)
    documents = [d for did in doc_ids if (d := repo.get_document(did)) is not None]
    return {
        "discovery_id": discovery_id,
        "supporting_evidence": supporting,
        "opposing_evidence": opposing,
        "documents": [
            {"id": d.id, "title": d.title, "source_type": d.source_type, "publication_date": d.publication_date}
            for d in documents
        ],
        "graph_revision": resp.graph_revision,
    }


# 19. Knowledge Atlas 2.0 & Intelligence Timeline Endpoints
@router.get("/atlas/entities/{entity_id}/profile", response_model=EntityProfileResponse)
def get_atlas_entity_profile(
    entity_id: str,
    svc: AtlasAnalyticsService = Depends(get_atlas_service),
):
    """Returns a comprehensive, provenance-backed entity intelligence profile."""
    profile = svc.get_entity_profile(entity_id)
    if profile is None:
        raise HTTPException(status_code=404, detail=f"Entity '{entity_id}' not found")
    return profile


@router.get("/atlas/paths", response_model=AtlasPathResponse)
def find_atlas_paths(
    start_id: str = Query(..., description="Starting entity ID"),
    end_id: str = Query(..., description="Target entity ID"),
    max_hops: int = Query(default=3, ge=1, le=4),
    require_eligible: bool = Query(default=True),
    excluded_document_ids: Optional[str] = Query(default=None, description="Comma-separated excluded document IDs"),
    temporal_constraint: Optional[str] = Query(default=None),
    svc: AtlasAnalyticsService = Depends(get_atlas_service),
):
    """Finds bounded supported and exploratory paths between any two indexed entities."""
    exc = [x.strip() for x in excluded_document_ids.split(",") if x.strip()] if excluded_document_ids else []
    res = svc.find_paths(
        start_id=start_id,
        end_id=end_id,
        max_hops=max_hops,
        require_eligible=require_eligible,
        excluded_document_ids=exc,
        temporal_constraint=temporal_constraint,
    )
    if res is None:
        raise HTTPException(status_code=404, detail="One or both entities were not found in the active graph.")
    return res


@router.get("/atlas/compare", response_model=EntityComparisonResponse)
def compare_atlas_entities(
    entity_a_id: str = Query(..., description="First entity ID"),
    entity_b_id: str = Query(..., description="Second entity ID"),
    svc: AtlasAnalyticsService = Depends(get_atlas_service),
):
    """Compares two indexed entities across shared neighbors, sources, temporal scopes, and evidence availability."""
    res = svc.compare_entities(entity_a_id=entity_a_id, entity_b_id=entity_b_id)
    if res is None:
        raise HTTPException(status_code=404, detail="One or both entities were not found.")
    return res


@router.get("/atlas/coverage", response_model=EvidenceCoverageResponse)
def get_atlas_evidence_coverage(
    svc: AtlasAnalyticsService = Depends(get_atlas_service),
):
    """Returns measurable evidence availability categories per entity and claim."""
    return svc.get_evidence_coverage()


@router.get("/atlas/timeline", response_model=TimelineResponse)
def get_atlas_timeline(
    year_from: Optional[int] = Query(default=None),
    year_to: Optional[int] = Query(default=None),
    include_undated: bool = Query(default=True),
    predicate: Optional[str] = Query(default=None),
    document_id: Optional[str] = Query(default=None),
    entity_id: Optional[str] = Query(default=None),
    svc: AtlasAnalyticsService = Depends(get_atlas_service),
):
    """Returns chronological events separated cleanly into dated claims, document publications, and undated claims."""
    return svc.get_timeline_events(
        year_from=year_from,
        year_to=year_to,
        include_undated=include_undated,
        predicate=predicate,
        document_id=document_id,
        entity_id=entity_id,
    )


@router.get("/atlas/matrix", response_model=MatrixResponse)
def get_atlas_matrix(
    predicate: Optional[str] = Query(default=None),
    source_id: Optional[str] = Query(default=None),
    eligible_only: bool = Query(default=False),
    max_entities: int = Query(default=24, ge=4, le=60),
    svc: AtlasAnalyticsService = Depends(get_atlas_service),
):
    """Returns deterministic relationship adjacency matrix across filtered indexed entities."""
    return svc.get_relationship_matrix(
        predicate=predicate,
        source_id=source_id,
        eligible_only=eligible_only,
        max_entities=max_entities,
    )


@router.get("/atlas/evolution", response_model=EvolutionResponse)
def get_atlas_evolution(
    svc: AtlasAnalyticsService = Depends(get_atlas_service),
):
    """Returns in-session graph revision snapshots and measured structural deltas."""
    return svc.get_evolution()


# 20. Automated Product Experience Validation Artifacts
@router.get("/validation/automated")
def get_automated_product_validation():
    """Returns persisted automated Playwright product-journey validation results without fabricating participants."""
    summary_file = Path(__file__).resolve().parents[4] / "evaluation" / "product_validation" / "summary.json"
    if summary_file.exists():
        try:
            with open(summary_file, "r", encoding="utf-8") as f:
                data = json.load(f)
            return data
        except Exception:
            pass
    return {
        "status": "pending_execution",
        "kind": "automated_simulated_user_journeys",
        "disclaimer": (
            "Represents automated Playwright persona scenario executions against live UI and backend, "
            "not genuine human participant studies or satisfaction surveys."
        ),
        "methodology": (
            "Reusable Playwright user-journey definitions test end-to-end workflows for Students, Researchers, "
            "Business Analysts, Journalists, Technology Analysts, and First-Time Users, recording actual pass/fail, "
            "duration, observed DOM outcomes, and visual screenshot evidence."
        ),
        "target_journeys": 50,
        "executed_journeys": 0,
        "passed_journeys": 0,
        "failed_journeys": 0,
        "scenarios": [],
    }


# 21. Stress Lab 2.0 & Conflict Radar 2.0 Endpoints
@router.post("/stress-lab/evaluate")
def evaluate_stress_lab_experiment(
    request: StressExperimentRequest,
    svc: StressConflictAnalyticsService = Depends(get_stress_conflict_service),
):
    """Evaluates baseline vs counterfactual query plans with graph diffs, critical sources, and robustness assessment."""
    return svc.evaluate_experiment(request)


@router.get("/stress-lab/presets")
def get_stress_lab_presets(
    svc: StressConflictAnalyticsService = Depends(get_stress_conflict_service),
):
    """Discovers and returns verified counterfactual stress-test presets grounded in the active corpus."""
    return svc.get_verified_presets()


@router.get("/conflicts/intelligence")
def get_conflicts_intelligence(
    svc: StressConflictAnalyticsService = Depends(get_stress_conflict_service),
):
    """Returns enriched Conflict Radar 2.0 briefings, textual diffs, conflict timeline, graph, and Stress Lab handoffs."""
    return svc.get_conflict_intelligence()


@router.post("/conflicts/counterfactual")
def run_conflict_counterfactual(
    request: ConflictCounterfactualRequest,
    svc: StressConflictAnalyticsService = Depends(get_stress_conflict_service),
):
    """Tests removing selected sources, dependency groups, or temporal bounds on a conflict pair."""
    try:
        return svc.run_conflict_counterfactual(request)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


# 22. P-06 Analyst Workspace: Hypotheses Evaluation & Canvas Import Validation
@router.post("/hypotheses/evaluate", response_model=HypothesisEvaluationResponse)
def evaluate_hypothesis(
    request: HypothesisEvaluateRequest,
    svc: AnalystWorkspaceService = Depends(get_analyst_workspace_service),
):
    """Evaluates a user-formulated hypothesis strictly against indexed graph evidence without asserting truth."""
    return svc.evaluate_hypothesis(request)


@router.post("/canvas/validate-import", response_model=CanvasImportValidationResponse)
async def validate_canvas_import(
    request: Request,
    svc: AnalystWorkspaceService = Depends(get_analyst_workspace_service),
):
    """Validates an exported Investigation Canvas JSON payload and checks active graph references without mutating the graph."""
    raw = await request.body()
    try:
        parsed = json.loads(raw.decode("utf-8"))
    except Exception as exc:
        return CanvasImportValidationResponse(
            valid=False,
            errors=[f"Malformed JSON payload: {exc}"],
            current_graph_revision=svc.engine.repo.get_revisions().global_revision,
        )
    return svc.validate_canvas_import(parsed, payload_bytes=len(raw))


# 23. P-07 Durable Multi-Workspace Management, Analyst Persistence & Portability
class WorkspaceActivateRequest(BaseModel):
    workspace_id: str


@router.get("/workspaces")
def list_workspaces(
    include_archived: bool = Query(default=True),
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    """Lists all isolated durable workspaces with counts, timestamps, and active selection."""
    return {
        "active_workspace_id": manager.get_active_workspace_id(),
        "workspaces": manager.list_workspaces(include_archived=include_archived),
    }


@router.post("/workspaces", response_model=WorkspaceMetadata, status_code=status.HTTP_201_CREATED)
def create_workspace(
    request: WorkspaceCreateRequest,
    activate: bool = Query(default=True),
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    """Creates a clean isolated workspace without ever injecting synthetic demo documents."""
    return manager.create_workspace(request, activate=activate)


@router.get("/workspaces/active")
def get_active_workspace(manager: WorkspaceManager = Depends(get_workspace_manager_dep)):
    active_id = manager.get_active_workspace_id()
    ws = manager.get_workspace(active_id)
    return {"active_workspace_id": active_id, "workspace": ws}


@router.post("/workspaces/active", response_model=WorkspaceMetadata)
def activate_workspace(
    request: WorkspaceActivateRequest,
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    """Switches the persisted default workspace and records last-opened timestamp."""
    try:
        return manager.set_active_workspace_id(request.workspace_id)
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/workspaces/demo/load", response_model=WorkspaceMetadata)
def demo_load_explicit(manager: WorkspaceManager = Depends(get_workspace_manager_dep)):
    """Loads or activates the isolated synthetic demonstration workspace without affecting user workspaces."""
    return manager.load_or_reset_demo_workspace(reset=False, activate=True)


@router.post("/workspaces/demo/reset", response_model=WorkspaceMetadata)
def demo_reset_explicit(manager: WorkspaceManager = Depends(get_workspace_manager_dep)):
    """Resets only the isolated synthetic demonstration workspace back to the canonical synthetic benchmark."""
    return manager.load_or_reset_demo_workspace(reset=True, activate=True)


@router.post("/workspaces/demo/duplicate", response_model=WorkspaceMetadata)
def demo_duplicate_explicit(
    request: Optional[WorkspaceDuplicateRequest] = None,
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    """Duplicates the synthetic demonstration corpus into an editable personal workspace."""
    name = request.name if request else "Demo Sandbox Copy"
    return manager.duplicate_demo_workspace(new_name=name)


@router.post("/workspaces/import", response_model=WorkspaceMetadata, status_code=status.HTTP_201_CREATED)
async def import_noesis_package(
    file: UploadFile = File(...),
    name: Optional[str] = Form(default=None),
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    """Validates and imports a portable .noesis package as a brand-new isolated workspace."""
    raw = await file.read()
    try:
        return portability.import_workspace_package(manager, raw, new_workspace_name=name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/workspaces/{workspace_id}", response_model=WorkspaceMetadata)
def get_workspace_detail(
    workspace_id: str,
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    ws = manager.get_workspace(workspace_id)
    if ws is None:
        raise HTTPException(status_code=404, detail=f"Workspace '{workspace_id}' not found.")
    return ws


@router.patch("/workspaces/{workspace_id}", response_model=WorkspaceMetadata)
def update_workspace_detail(
    workspace_id: str,
    request: WorkspaceUpdateRequest,
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    try:
        return manager.update_workspace(workspace_id, request)
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.delete("/workspaces/{workspace_id}")
def delete_workspace_endpoint(
    workspace_id: str,
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    try:
        deleted = manager.delete_workspace(workspace_id)
        return {"deleted": deleted, "workspace_id": workspace_id}
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/workspaces/{workspace_id}/duplicate", response_model=WorkspaceMetadata, status_code=status.HTTP_201_CREATED)
def duplicate_workspace_endpoint(
    workspace_id: str,
    request: WorkspaceDuplicateRequest,
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    try:
        return manager.duplicate_workspace(
            workspace_id,
            new_name=request.name,
            include_analyst_state=request.include_analyst_state,
        )
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/workspaces/{workspace_id}/archive", response_model=WorkspaceMetadata)
def archive_workspace_endpoint(
    workspace_id: str,
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    try:
        return manager.archive_workspace(workspace_id)
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/workspaces/{workspace_id}/restore", response_model=WorkspaceMetadata)
def restore_workspace_endpoint(
    workspace_id: str,
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    try:
        return manager.restore_workspace(workspace_id)
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/workspaces/{workspace_id}/threads", response_model=List[PersistentThreadPayload])
def list_workspace_threads(
    workspace_id: str,
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    try:
        return manager.list_threads(workspace_id)
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.put("/workspaces/{workspace_id}/threads/{thread_id}", response_model=PersistentThreadPayload)
def upsert_workspace_thread(
    workspace_id: str,
    thread_id: str,
    request: PersistentThreadPayload,
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    try:
        payload = request.model_copy(update={"thread_id": thread_id})
        return manager.upsert_thread(workspace_id, payload)
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except VersionConflictError as exc:
        raise HTTPException(
            status_code=409,
            detail={
                "message": str(exc),
                "current_version": exc.current_version,
                "expected_version": exc.expected_version,
                "entity_id": exc.entity_id,
            },
        )


@router.delete("/workspaces/{workspace_id}/threads/{thread_id}")
def delete_workspace_thread(
    workspace_id: str,
    thread_id: str,
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    try:
        return {"deleted": manager.delete_thread(workspace_id, thread_id), "thread_id": thread_id}
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/workspaces/{workspace_id}/records", response_model=List[AnalystRecordEnvelope])
def list_workspace_records(
    workspace_id: str,
    record_type: Optional[str] = Query(default=None),
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    try:
        return manager.list_records(workspace_id, record_type=record_type)
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.put("/workspaces/{workspace_id}/records/{record_type}/{record_id}", response_model=AnalystRecordEnvelope)
def upsert_workspace_record(
    workspace_id: str,
    record_type: str,
    record_id: str,
    request: AnalystRecordUpsert,
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    try:
        req = request.model_copy(update={"record_id": record_id, "record_type": record_type})
        return manager.upsert_record(workspace_id, record_type, req)
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except VersionConflictError as exc:
        raise HTTPException(
            status_code=409,
            detail={
                "message": str(exc),
                "current_version": exc.current_version,
                "expected_version": exc.expected_version,
                "entity_id": exc.entity_id,
            },
        )


@router.post("/workspaces/{workspace_id}/records/{record_type}/bulk", response_model=List[AnalystRecordEnvelope])
def bulk_upsert_workspace_records(
    workspace_id: str,
    record_type: str,
    items: List[AnalystRecordUpsert],
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    try:
        normalized = [item.model_copy(update={"record_type": record_type}) for item in items]
        return manager.bulk_upsert_records(workspace_id, record_type, normalized)
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except VersionConflictError as exc:
        raise HTTPException(
            status_code=409,
            detail={
                "message": str(exc),
                "current_version": exc.current_version,
                "expected_version": exc.expected_version,
                "entity_id": exc.entity_id,
            },
        )


@router.delete("/workspaces/{workspace_id}/records/{record_type}/{record_id}")
def delete_workspace_record(
    workspace_id: str,
    record_type: str,
    record_id: str,
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    try:
        deleted = manager.delete_record(workspace_id, record_type, record_id)
        return {"deleted": deleted, "record_id": record_id, "record_type": record_type}
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/workspaces/{workspace_id}/migrate-browser", response_model=BrowserMigrationResponse)
def migrate_browser_local_storage(
    workspace_id: str,
    request: BrowserMigrationRequest,
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    """Previews or idempotently imports browser localStorage records into durable SQLite storage."""
    try:
        return manager.migrate_browser_data(workspace_id, request)
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/workspaces/{workspace_id}/documents/versions")
def list_document_versions(
    workspace_id: str,
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    try:
        repo = manager.get_repository(workspace_id)
        return {"workspace_id": workspace_id, "versions": repo.list_document_versions()}
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/workspaces/{workspace_id}/snapshots", response_model=List[SnapshotMetadata])
def list_workspace_snapshots(
    workspace_id: str,
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    try:
        return portability.list_snapshots(manager, workspace_id)
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/workspaces/{workspace_id}/snapshots", response_model=SnapshotMetadata, status_code=status.HTTP_201_CREATED)
def create_workspace_snapshot(
    workspace_id: str,
    request: Optional[SnapshotCreateRequest] = None,
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    try:
        desc = request.description if request else ""
        return portability.create_snapshot(manager, workspace_id, description=desc)
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/workspaces/{workspace_id}/snapshots/{snapshot_id}/restore", response_model=WorkspaceMetadata)
def restore_workspace_snapshot(
    workspace_id: str,
    snapshot_id: str,
    request: Optional[SnapshotRestoreRequest] = None,
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    try:
        req = request or SnapshotRestoreRequest()
        return portability.restore_snapshot(
            manager,
            workspace_id,
            snapshot_id,
            restore_as_new_workspace=not req.overwrite_existing_workspace,
            new_workspace_name=req.target_workspace_name,
        )
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.delete("/workspaces/{workspace_id}/snapshots/{snapshot_id}")
def delete_workspace_snapshot(
    workspace_id: str,
    snapshot_id: str,
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    try:
        return {"deleted": portability.delete_snapshot(manager, workspace_id, snapshot_id)}
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/workspaces/{workspace_id}/export")
def export_noesis_package(
    workspace_id: str,
    collection_id: Optional[str] = Query(default=None),
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    """Exports the chosen workspace or collection as a portable verified .noesis ZIP archive."""
    try:
        pkg_bytes, filename = portability.export_workspace_package(
            manager, workspace_id, collection_id=collection_id
        )
        return Response(
            content=pkg_bytes,
            media_type="application/zip",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/workspaces/{workspace_id}/activity")
def get_workspace_activity(
    workspace_id: str,
    limit: int = Query(default=100, ge=1, le=500),
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    try:
        repo = manager.get_repository(workspace_id)
        return {"workspace_id": workspace_id, "events": repo.list_activity(limit=limit)}
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/storage/status", response_model=StorageStatusResponse)
def get_storage_status(manager: WorkspaceManager = Depends(get_workspace_manager_dep)):
    """Returns real local SQLite database metrics, schema version, and backup state."""
    return manager.get_storage_status()


@router.post("/storage/backup")
def create_full_backup(
    download: bool = Query(default=False),
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    """Creates a consistent online SQLite backup ZIP with SHA-256 verification."""
    zip_bytes, meta = portability.export_backup_zip(manager)
    if download:
        return Response(
            content=zip_bytes,
            media_type="application/zip",
            headers={"Content-Disposition": f'attachment; filename="{meta["filename"]}"'},
        )
    return meta


@router.post("/storage/restore")
async def restore_full_backup(
    file: UploadFile = File(...),
    restore_mode: str = Query(default="isolated", pattern="^(isolated|replace_all)$"),
    manager: WorkspaceManager = Depends(get_workspace_manager_dep),
):
    """Validates a backup archive checksum/schema and restores isolated workspaces or full DB safely."""
    raw = await file.read()
    try:
        return portability.validate_and_restore_backup_zip(manager, raw, restore_mode=restore_mode)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
