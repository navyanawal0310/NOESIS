"""Pydantic Models for Deterministic Graph Discoveries and Knowledge Communities."""

from __future__ import annotations

from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class DiscoveryType(str, Enum):
    """Granular discovery classification taxonomy."""

    HIDDEN_CONNECTION = "hidden_connection"
    BRIDGE_ENTITY = "bridge_entity"
    KNOWLEDGE_COMMUNITY = "knowledge_community"
    CONFLICT = "conflict"
    CRITICAL_EVIDENCE = "critical_evidence"
    EVIDENCE_REDUNDANCY = "evidence_redundancy"
    KNOWLEDGE_GAP = "knowledge_gap"
    EMERGING_CONNECTION = "emerging_connection"
    UNCERTAIN_INTELLIGENCE = "uncertain_intelligence"


DISCOVERY_TYPE_TO_CATEGORY: Dict[DiscoveryType, str] = {
    DiscoveryType.HIDDEN_CONNECTION: "connections",
    DiscoveryType.BRIDGE_ENTITY: "important_entities",
    DiscoveryType.KNOWLEDGE_COMMUNITY: "important_entities",
    DiscoveryType.CONFLICT: "conflicts",
    DiscoveryType.CRITICAL_EVIDENCE: "evidence",
    DiscoveryType.EVIDENCE_REDUNDANCY: "evidence",
    DiscoveryType.KNOWLEDGE_GAP: "knowledge_gaps",
    DiscoveryType.EMERGING_CONNECTION: "recent_changes",
    DiscoveryType.UNCERTAIN_INTELLIGENCE: "uncertain_intelligence",
}


class DiscoveryBudgetConfig(BaseModel):
    """Bounded computational budget protecting responsiveness on consumer hardware."""

    max_entities_analyzed: int = Field(default=250, ge=10, le=2000)
    max_hops: int = Field(default=3, ge=2, le=4)
    max_candidate_pairs: int = Field(default=60, ge=5, le=250)
    max_per_category: int = Field(default=8, ge=1, le=25)
    max_critical_source_probes: int = Field(default=10, ge=1, le=30)
    max_communities: int = Field(default=10, ge=1, le=30)


class DiscoveryActionPayload(BaseModel):
    """Cross-module actionable handoff preserving verified graph identifiers."""

    action_id: str  # 'investigate' | 'open_atlas' | 'inspect_evidence' | 'open_source' | 'review_conflict' | 'challenge_conclusion'
    label: str
    target_tab: str
    discovery_id: str
    entity_id: Optional[str] = None
    claim_id: Optional[str] = None
    evidence_id: Optional[str] = None
    document_id: Optional[str] = None
    question: Optional[str] = None
    structured_plan: Optional[Dict[str, Any]] = None
    target_entity_id: Optional[str] = None
    target_entity_name: Optional[str] = None


class DiscoveryPreviewGraph(BaseModel):
    """Lightweight interactive subgraph preview bound to real entities and claims."""

    nodes: List[Dict[str, Any]] = Field(default_factory=list)
    edges: List[Dict[str, Any]] = Field(default_factory=list)


class DiscoveryRecord(BaseModel):
    """Deterministic discovery unit derived strictly from indexed graph records."""

    discovery_id: str
    discovery_type: DiscoveryType
    category: str
    title: str
    description: str
    why_it_matters: str
    entity_ids: List[str] = Field(default_factory=list)
    entities_summary: List[Dict[str, str]] = Field(default_factory=list)
    claim_ids: List[str] = Field(default_factory=list)
    evidence_ids: List[str] = Field(default_factory=list)
    source_document_ids: List[str] = Field(default_factory=list)
    opposing_document_ids: List[str] = Field(default_factory=list)
    reasoning_paths: List[Dict[str, Any]] = Field(default_factory=list)
    preview_graph: DiscoveryPreviewGraph = Field(default_factory=DiscoveryPreviewGraph)
    importance_factors: List[str] = Field(default_factory=list)
    priority_score: float = 0.0
    limitations: List[str] = Field(default_factory=list)
    graph_revision: str
    created_at: str
    is_demo_data: bool = False
    supported_actions: List[DiscoveryActionPayload] = Field(default_factory=list)
    metadata: Dict[str, Any] = Field(default_factory=dict)


class KnowledgeCommunityRecord(BaseModel):
    """Deterministic cluster of tightly interconnected graph entities."""

    community_id: str
    label: str
    member_entities: List[Dict[str, Any]] = Field(default_factory=list)
    internal_claims_count: int = 0
    connecting_entities: List[Dict[str, str]] = Field(default_factory=list)
    associated_documents: List[str] = Field(default_factory=list)
    relationship_categories: List[str] = Field(default_factory=list)
    representative_entities: List[Dict[str, str]] = Field(default_factory=list)
    is_truncated: bool = False


class DiscoveriesResponse(BaseModel):
    """Paginated/filtered discovery response including featured discovery and diagnostics."""

    discoveries: List[DiscoveryRecord] = Field(default_factory=list)
    featured_discovery: Optional[DiscoveryRecord] = None
    communities: List[KnowledgeCommunityRecord] = Field(default_factory=list)
    total_count: int = 0
    returned_count: int = 0
    category_counts: Dict[str, int] = Field(default_factory=dict)
    graph_revision: str = ""
    generated_at: str = ""
    analysis_complete: bool = True
    truncated_sections: List[str] = Field(default_factory=list)
    is_demo_data: bool = False
    limitations: List[str] = Field(default_factory=list)
    diagnostics: Dict[str, Any] = Field(default_factory=dict)
