"""Pydantic Models and Extended Intermediate Representation for Bounded Graph Reasoning."""

from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field

from backend.app.ontology.models import Claim, Entity, EntityType, Evidence, Polarity


class QueryIntent(str, Enum):
    """Lightweight intent classification taxonomy for ASQC."""

    ENTITY_LOOKUP = "ENTITY_LOOKUP"
    RELATIONSHIP_LOOKUP = "RELATIONSHIP_LOOKUP"
    MULTI_HOP_REASONING = "MULTI_HOP_REASONING"
    CLAIM_VERIFICATION = "CLAIM_VERIFICATION"
    CONTRADICTION_QUERY = "CONTRADICTION_QUERY"
    TEMPORAL_QUERY = "TEMPORAL_QUERY"
    SOURCE_RESTRICTED_QUERY = "SOURCE_RESTRICTED_QUERY"
    EVIDENCE_ABLATION = "EVIDENCE_ABLATION"
    CONJUNCTIVE_QUERY = "CONJUNCTIVE_QUERY"
    COMPARATIVE_QUERY = "COMPARATIVE_QUERY"
    AGGREGATION_QUERY = "AGGREGATION_QUERY"
    UNSUPPORTED_QUERY = "UNSUPPORTED_QUERY"


class CompilationRoute(str, Enum):
    """Explicit query compilation routing outcome."""

    DETERMINISTIC = "DETERMINISTIC"
    HYBRID = "HYBRID"
    LLM = "LLM"
    CLARIFICATION_REQUIRED = "CLARIFICATION_REQUIRED"
    UNSUPPORTED = "UNSUPPORTED"


class CompoundOperation(str, Enum):
    """Bounded set and scalar operations supported over verified reasoning paths."""

    INTERSECTION = "INTERSECTION"
    UNION = "UNION"
    EXISTS = "EXISTS"
    FILTER = "FILTER"
    COUNT = "COUNT"


class TraversalStep(BaseModel):
    """Single directional traversal step in a bounded query plan."""

    predicate: str = Field(..., description="Predicate relationship name to traverse")
    direction: str = Field(
        default="outgoing",
        description="Direction relative to current entity: 'outgoing', 'incoming', or 'both'",
    )
    target_type: Optional[EntityType] = Field(
        default=None,
        description="Optional entity type constraint for the step target",
    )


class CompoundPlanSpec(BaseModel):
    """Typed intermediate representation for bounded branching or aggregation queries."""

    operation: CompoundOperation
    branches: List["StructuredQueryPlan"] = Field(default_factory=list)
    filter_entity_ids: List[str] = Field(default_factory=list)


class StructuredQueryPlan(BaseModel):
    """Declarative, strongly typed query intermediate representation for bounded graph reasoning."""

    intent: Optional[QueryIntent] = Field(default=None, description="Classified query intent")
    start_entity: str = Field(..., description="Starting entity ID or canonical name")
    steps: List[TraversalStep] = Field(..., min_length=1, max_length=5, description="1 to 5 traversal steps")
    return_type: Optional[EntityType] = Field(default=None, description="Expected terminal entity type")
    target_entity_id: Optional[str] = Field(
        default=None,
        description="Optional explicit destination entity ID or canonical name to verify",
    )
    predicate_filter: Optional[str] = Field(default=None, description="Optional global predicate filter")
    max_hops: int = Field(default=3, ge=1, le=5, description="Maximum hop limit")
    max_paths: Optional[int] = Field(
        default=None,
        ge=1,
        le=500,
        description="Optional maximum number of valid paths to collect before flagging truncation",
    )
    include_negated: bool = Field(
        default=False,
        description="Whether to allow NEGATED polarity claims during traversal (default False for positive reasoning)",
    )
    polarity_constraint: Optional[Polarity] = Field(
        default=None,
        description="Explicit polarity constraint extracted from verification or negative question",
    )
    excluded_document_ids: List[str] = Field(
        default_factory=list,
        description="List of document IDs to ablate/exclude for counterfactual testing",
    )
    excluded_evidence_ids: List[str] = Field(
        default_factory=list,
        description="Optional individual evidence record IDs to exclude during counterfactual ablation",
    )
    excluded_source_groups: List[str] = Field(
        default_factory=list,
        description="Optional source dependency group IDs to exclude collectively",
    )
    source_document_ids: List[str] = Field(
        default_factory=list,
        description="Optional whitelist restricting reasoning to evidence from specific source documents",
    )
    enforce_evidence_eligibility: bool = Field(
        default=False,
        description="When True, strictly rejects INVALID and ungrounded INSUFFICIENT evidence classifications",
    )
    use_source_dependency: bool = Field(
        default=True,
        description="Whether to deduplicate dependent source groups when scoring support",
    )
    use_predicate_temporal_contradiction: bool = Field(
        default=True,
        description="Whether to apply predicate-aware temporal contradiction semantics during traversal",
    )
    temporal_constraint: Optional[str] = Field(
        default=None,
        description="Optional temporal constraint (e.g., '1995', '2021-2023')",
    )
    compound: Optional[CompoundPlanSpec] = Field(
        default=None,
        description="Optional bounded set/aggregation operation over typed sub-plans",
    )
    unsupported_constraints: List[str] = Field(
        default_factory=list,
        description="List of user constraints requested in natural language that cannot be represented safely",
    )


CompoundPlanSpec.model_rebuild()


class PathSegment(BaseModel):
    """An individual hop segment within a multi-hop reasoning path."""

    from_entity: Entity
    claim: Claim
    to_entity: Entity
    direction: str
    evidence: List[Evidence]
    segment_confidence: float
    is_disputed: bool = False
    contradictions: List[Claim] = Field(default_factory=list)


class HopEvidenceProfile(BaseModel):
    """Per-hop provenance and conflict profile inside a reasoning path."""

    claim_id: str
    predicate: str
    supporting_evidence_ids: List[str] = Field(default_factory=list)
    opposing_evidence_ids: List[str] = Field(default_factory=list)
    supporting_source_groups: List[str] = Field(default_factory=list)
    temporal_compatibility: str = "unknown"
    conflict_classifications: List[str] = Field(default_factory=list)
    unresolved_conflict_ids: List[str] = Field(default_factory=list)


class PathEvidenceProfile(BaseModel):
    """Comprehensive evidence profile for an entire multi-hop reasoning path."""

    path_index: int
    claim_sequence: List[str] = Field(default_factory=list)
    path_status: str = "supported"  # 'supported', 'disputed', 'unsupported', 'uncertain'
    supporting_evidence_per_hop: List[List[str]] = Field(default_factory=list)
    opposing_evidence_per_hop: List[List[str]] = Field(default_factory=list)
    supporting_source_groups: List[str] = Field(default_factory=list)
    critical_claims: List[str] = Field(default_factory=list)
    temporal_compatibility: str = "compatible"
    unresolved_conflicts: List[str] = Field(default_factory=list)
    hop_profiles: List[HopEvidenceProfile] = Field(default_factory=list)


class ConflictPropagationSummary(BaseModel):
    """Isolates on-path active conflicts from off-path, excluded, disjoint, or irrelevant conflicts."""

    on_path_conflict_ids: List[str] = Field(default_factory=list)
    off_path_graph_conflict_ids: List[str] = Field(default_factory=list)
    excluded_conflict_ids: List[str] = Field(default_factory=list)
    out_of_scope_conflict_ids: List[str] = Field(default_factory=list)
    irrelevant_conflict_ids: List[str] = Field(default_factory=list)
    active_conflict_assessments: List[Dict[str, Any]] = Field(default_factory=list)


class ReasoningPath(BaseModel):
    """A complete multi-hop reasoning path from start entity to target."""

    segments: List[PathSegment]
    terminal_entity: Entity
    hop_count: int
    path_confidence: float
    supporting_document_ids: List[str]
    path_profile: Optional[PathEvidenceProfile] = None


class ReasoningResult(BaseModel):
    """Comprehensive output of the multi-hop reasoning engine."""

    query_id: str
    status: str = Field(..., description="'success', 'insufficient_evidence', or 'contradiction_detected'")
    start_entity: Optional[Entity] = None
    matching_entities: List[Entity] = Field(default_factory=list)
    paths: List[ReasoningPath] = Field(default_factory=list)
    hop_count: int = 0
    conflicting_claims: List[Claim] = Field(default_factory=list)
    evidence_records: List[Evidence] = Field(default_factory=list)
    opposing_evidence_records: List[Evidence] = Field(default_factory=list)
    execution_time_ms: float
    confidence: float = 0.0
    robustness_score: Optional[float] = None
    critical_documents: List[str] = Field(default_factory=list)
    search_limit_reached: bool = False
    paths_truncated_count: int = 0
    gap_reason: Optional[str] = None
    path_profiles: List[PathEvidenceProfile] = Field(default_factory=list)
    claim_support_profiles: Dict[str, Any] = Field(default_factory=dict)
    conflict_propagation: Optional[ConflictPropagationSummary] = None
    source_dependency_summary: Optional[Dict[str, Any]] = None
    metadata: Dict[str, Any] = Field(default_factory=dict)
    explanation: str
