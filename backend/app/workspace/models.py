"""Pydantic models for Hypothesis Evaluation and Investigation Canvas Import Validation."""

from __future__ import annotations

from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field

from backend.app.reasoning.models import StructuredQueryPlan


class CanvasNodeType(str, Enum):
    ENTITY = "ENTITY"
    CLAIM = "CLAIM"
    DOCUMENT = "DOCUMENT"
    EVIDENCE = "EVIDENCE"
    FINDING = "FINDING"
    DISCOVERY = "DISCOVERY"
    HYPOTHESIS = "HYPOTHESIS"
    ANALYST_NOTE = "ANALYST_NOTE"
    RESEARCH_TASK = "RESEARCH_TASK"
    CONFLICT = "CONFLICT"
    EXPERIMENT = "EXPERIMENT"


class CanvasEdgeType(str, Enum):
    INDEXED_RELATIONSHIP = "indexed_relationship"
    EVIDENCE_SUPPORTS = "evidence_supports"
    EVIDENCE_OPPOSES = "evidence_opposes"
    USER_PROPOSED_CONNECTION = "user_proposed_connection"
    RELATED_FINDING = "related_finding"
    DEPENDS_ON = "depends_on"
    REQUIRES_INVESTIGATION = "requires_investigation"
    ANALYST_ANNOTATION = "analyst_annotation"


USER_CONNECTION_TYPES = {
    CanvasEdgeType.USER_PROPOSED_CONNECTION,
    CanvasEdgeType.RELATED_FINDING,
    CanvasEdgeType.DEPENDS_ON,
    CanvasEdgeType.REQUIRES_INVESTIGATION,
    CanvasEdgeType.ANALYST_ANNOTATION,
}


class CanvasNodePayload(BaseModel):
    """Serializable Investigation Canvas node item."""

    node_id: str = Field(min_length=1, max_length=128)
    node_type: CanvasNodeType
    title: str = Field(min_length=1, max_length=500)
    subtitle: Optional[str] = Field(default=None, max_length=500)
    reference_id: Optional[str] = Field(default=None, max_length=256)
    entity_ids: List[str] = Field(default_factory=list)
    claim_ids: List[str] = Field(default_factory=list)
    evidence_ids: List[str] = Field(default_factory=list)
    document_ids: List[str] = Field(default_factory=list)
    x: float = 0.0
    y: float = 0.0
    width: float = Field(default=240.0, ge=120.0, le=900.0)
    height: float = Field(default=132.0, ge=72.0, le=700.0)
    group_id: Optional[str] = None
    is_user_created: bool = False
    is_expanded: bool = False
    color: Optional[str] = None
    notes: str = Field(default="", max_length=4000)
    metadata: Dict[str, Any] = Field(default_factory=dict)


class CanvasEdgePayload(BaseModel):
    """Serializable Investigation Canvas connection preserving epistemic origin."""

    edge_id: str = Field(min_length=1, max_length=128)
    source_node_id: str = Field(min_length=1, max_length=128)
    target_node_id: str = Field(min_length=1, max_length=128)
    edge_type: CanvasEdgeType
    label: str = Field(default="", max_length=200)
    is_user_created: bool = True
    claim_id: Optional[str] = None
    notes: str = Field(default="", max_length=2000)


class CanvasGroupPayload(BaseModel):
    """Organizational visual container grouping board nodes."""

    group_id: str = Field(min_length=1, max_length=128)
    title: str = Field(min_length=1, max_length=200)
    category: Optional[str] = Field(default=None, max_length=120)
    color: str = Field(default="#D97757", max_length=32)
    x: float = 0.0
    y: float = 0.0
    width: float = Field(default=420.0, ge=180.0, le=2500.0)
    height: float = Field(default=280.0, ge=140.0, le=2000.0)
    collapsed: bool = False


class CanvasViewportPayload(BaseModel):
    """Persisted viewport transform state."""

    pan_x: float = 0.0
    pan_y: float = 0.0
    zoom: float = Field(default=1.0, ge=0.2, le=3.0)


class CanvasBoardSchema(BaseModel):
    """Versioned Investigation Board Schema supporting deterministic validation & P-07 backend storage."""

    schema_version: int = 1
    board_id: str = Field(min_length=1, max_length=128)
    workspace_id: str = Field(min_length=1, max_length=128)
    title: str = Field(min_length=1, max_length=300)
    description: str = Field(default="", max_length=2000)
    template_id: Optional[str] = None
    nodes: List[CanvasNodePayload] = Field(default_factory=list, max_length=500)
    edges: List[CanvasEdgePayload] = Field(default_factory=list, max_length=1500)
    groups: List[CanvasGroupPayload] = Field(default_factory=list, max_length=100)
    viewport_state: CanvasViewportPayload = Field(default_factory=CanvasViewportPayload)
    created_at: str
    updated_at: str
    graph_revision: str = ""


class CanvasImportValidationResponse(BaseModel):
    """Strict import validation result reporting structural errors & unresolved graph references."""

    valid: bool
    schema_version: Optional[int] = None
    board: Optional[CanvasBoardSchema] = None
    errors: List[str] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
    is_stale_revision: bool = False
    current_graph_revision: str = ""
    unresolved_references: Dict[str, List[str]] = Field(default_factory=dict)


class HypothesisEvaluateRequest(BaseModel):
    """Request to gather structured evidence & evaluate a user-formulated hypothesis against indexed knowledge."""

    hypothesis_id: str = Field(min_length=1, max_length=128)
    title: str = Field(min_length=1, max_length=400)
    description: str = Field(default="", max_length=2000)
    proposed_subject: Optional[str] = None
    proposed_predicate: Optional[str] = None
    proposed_object: Optional[str] = None
    structured_query_plan: Optional[StructuredQueryPlan] = None
    temporal_constraint: Optional[str] = None
    excluded_document_ids: List[str] = Field(default_factory=list)


class HypothesisEvidenceRow(BaseModel):
    evidence_id: str
    claim_id: str
    predicate: str
    document_id: str
    document_title: str
    publication_date: Optional[str] = None
    quote: str
    char_offset_start: int
    char_offset_end: int
    classification: str
    eligible_for_positive_reasoning: bool
    dependency_group_id: Optional[str] = None


class HypothesisEvaluationResponse(BaseModel):
    """Structured evidence synthesis for a hypothesis without claiming absolute truth."""

    hypothesis_id: str
    executed_at: str
    graph_revision: str
    machine_status: str
    explanation: str
    epistemic_note: str
    structured_query_plan_used: Optional[Dict[str, Any]] = None
    direct_claims: List[Dict[str, Any]] = Field(default_factory=list)
    alternative_paths: List[Dict[str, Any]] = Field(default_factory=list)
    supporting_evidence: List[HypothesisEvidenceRow] = Field(default_factory=list)
    opposing_evidence: List[HypothesisEvidenceRow] = Field(default_factory=list)
    temporal_records: List[Dict[str, Any]] = Field(default_factory=list)
    source_dependency_summary: Dict[str, Any] = Field(default_factory=dict)
    related_discoveries: List[Dict[str, Any]] = Field(default_factory=list)
    related_conflicts: List[Dict[str, Any]] = Field(default_factory=list)
    knowledge_gaps: List[str] = Field(default_factory=list)
