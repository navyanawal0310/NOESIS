"""Pydantic Models for Knowledge Atlas 2.0 & Intelligence Timeline."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class EntityCoverageMetrics(BaseModel):
    """Measurable evidence availability metrics without arbitrary truth percentages."""

    entity_id: str
    supporting_claim_count: int = 0
    eligible_evidence_count: int = 0
    unique_supporting_documents: int = 0
    estimated_independent_source_groups: int = 0
    conflicting_evidence_count: int = 0
    uncertain_claims_count: int = 0
    coverage_category: str  # 'Multiple supporting sources' | 'Single-source support' | 'Conflicting evidence' | 'Insufficient evidence'


class EntityProfileResponse(BaseModel):
    """Comprehensive provenance-backed entity intelligence profile."""

    entity: Dict[str, Any]
    aliases: List[str] = Field(default_factory=list)
    connected_by_type: Dict[str, List[Dict[str, Any]]] = Field(default_factory=dict)
    relationships: List[Dict[str, Any]] = Field(default_factory=list)
    supporting_documents: List[Dict[str, Any]] = Field(default_factory=list)
    evidence_records: List[Dict[str, Any]] = Field(default_factory=list)
    temporal_history: List[Dict[str, Any]] = Field(default_factory=list)
    conflicting_claims: List[Dict[str, Any]] = Field(default_factory=list)
    relevant_discoveries: List[Dict[str, Any]] = Field(default_factory=list)
    community: Optional[Dict[str, Any]] = None
    coverage: EntityCoverageMetrics
    limitations: List[str] = Field(default_factory=list)
    graph_revision: str = ""


class AtlasPathSegment(BaseModel):
    """Single hop inside an explored or evidence-supported connection path."""

    from_entity_id: str
    from_entity_name: str
    from_entity_type: str
    to_entity_id: str
    to_entity_name: str
    to_entity_type: str
    claim_id: str
    predicate: str
    direction: str  # 'outgoing' | 'incoming'
    polarity: str
    temporal_scope: Optional[str] = None
    is_eligible_positive: bool = False
    is_disputed: bool = False
    evidence_records: List[Dict[str, Any]] = Field(default_factory=list)
    document_ids: List[str] = Field(default_factory=list)


class AtlasPathResult(BaseModel):
    """Supported or exploratory path connecting two entities."""

    path_index: int
    hop_count: int
    is_supported_conclusion: bool
    is_directed_valid: bool
    epistemic_label: str  # 'Supported Directed Conclusion' | 'Supported Undirected Path' | 'Exploratory Link (Contains Ineligible/Uncertain Claims)'
    entity_sequence: List[Dict[str, str]] = Field(default_factory=list)
    segments: List[AtlasPathSegment] = Field(default_factory=list)
    supporting_document_ids: List[str] = Field(default_factory=list)
    conflict_claim_ids: List[str] = Field(default_factory=list)
    source_dependency_summary: Dict[str, Any] = Field(default_factory=dict)
    structured_plan: Optional[Dict[str, Any]] = None


class AtlasPathResponse(BaseModel):
    """Bounded path discovery output distinguishing supported conclusions from exploratory paths."""

    start_entity: Dict[str, Any]
    end_entity: Dict[str, Any]
    shortest_supported_path: Optional[AtlasPathResult] = None
    paths: List[AtlasPathResult] = Field(default_factory=list)
    analysis_completeness: str = "complete"
    limitations: List[str] = Field(default_factory=list)
    graph_revision: str = ""


class EntityComparisonResponse(BaseModel):
    """Deterministic side-by-side and shared-neighbourhood comparison of two entities."""

    entity_a: Dict[str, Any]
    entity_b: Dict[str, Any]
    shared_neighbors: List[Dict[str, Any]] = Field(default_factory=list)
    unique_to_a: List[Dict[str, Any]] = Field(default_factory=list)
    unique_to_b: List[Dict[str, Any]] = Field(default_factory=list)
    direct_links_between: List[Dict[str, Any]] = Field(default_factory=list)
    common_sources: List[Dict[str, Any]] = Field(default_factory=list)
    distinct_sources_a: List[Dict[str, Any]] = Field(default_factory=list)
    distinct_sources_b: List[Dict[str, Any]] = Field(default_factory=list)
    shared_predicates: List[str] = Field(default_factory=list)
    temporal_comparison: Dict[str, Any] = Field(default_factory=dict)
    conflicts_a: List[Dict[str, Any]] = Field(default_factory=list)
    conflicts_b: List[Dict[str, Any]] = Field(default_factory=list)
    coverage_a: EntityCoverageMetrics
    coverage_b: EntityCoverageMetrics
    shared_neighbourhood_graph: Dict[str, Any] = Field(default_factory=dict)
    limitations: List[str] = Field(default_factory=list)
    graph_revision: str = ""


class EvidenceCoverageResponse(BaseModel):
    """Workspace-wide measurable evidence availability overlay."""

    entity_coverage: Dict[str, EntityCoverageMetrics] = Field(default_factory=dict)
    claim_coverage: Dict[str, Dict[str, Any]] = Field(default_factory=dict)
    category_counts: Dict[str, int] = Field(default_factory=dict)
    limitations: List[str] = Field(default_factory=list)
    graph_revision: str = ""


class TimelineEventItem(BaseModel):
    """Chronological or undated claim/document record with explicit date semantics."""

    event_id: str
    event_source: str  # 'claim' | 'document_publication'
    category: str  # 'founding' | 'development' | 'employment' | 'acquisition' | 'publication' | 'funding' | 'collaboration' | 'general'
    date_kind: str  # 'year' | 'exact_date' | 'interval' | 'ongoing' | 'end_date' | 'publication_date' | 'undated' | 'approximate'
    raw_date: Optional[str] = None
    start_year: Optional[int] = None
    end_year: Optional[int] = None
    is_ongoing: bool = False
    is_disputed: bool = False
    is_eligible_positive: bool = False
    title: str
    predicate: Optional[str] = None
    entity_ids: List[str] = Field(default_factory=list)
    entities: List[Dict[str, str]] = Field(default_factory=list)
    claim_id: Optional[str] = None
    document_ids: List[str] = Field(default_factory=list)
    quotes: List[str] = Field(default_factory=list)


class TimelineResponse(BaseModel):
    """Dated timeline events separated cleanly from undated assertions."""

    events: List[TimelineEventItem] = Field(default_factory=list)
    undated_events: List[TimelineEventItem] = Field(default_factory=list)
    min_year: Optional[int] = None
    max_year: Optional[int] = None
    available_years: List[int] = Field(default_factory=list)
    limitations: List[str] = Field(default_factory=list)
    graph_revision: str = ""


class MatrixResponse(BaseModel):
    """Adjacency relationship matrix across filtered entities."""

    entities: List[Dict[str, Any]] = Field(default_factory=list)
    cells: Dict[str, Dict[str, Any]] = Field(default_factory=dict)  # key: f"{row_id}::{col_id}"
    truncated: bool = False
    total_entity_count: int = 0
    limitations: List[str] = Field(default_factory=list)
    graph_revision: str = ""


class EvolutionResponse(BaseModel):
    """In-session graph evolution deltas without fabricated pre-session snapshots."""

    current_revision: str
    baseline_revision: Optional[str] = None
    is_initial_baseline: bool = True
    history_snapshots: List[Dict[str, Any]] = Field(default_factory=list)
    latest_delta: Dict[str, Any] = Field(default_factory=dict)
    limitations: List[str] = Field(default_factory=list)
