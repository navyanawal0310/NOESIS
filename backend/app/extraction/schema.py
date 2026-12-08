"""Extraction Schema and Models for Adaptive Evidence-Constrained Claim Ingestion."""

from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field

from backend.app.ontology.models import EntityType, Polarity
from backend.app.ontology.temporal import NormalizedTemporal


class FactualModality(str, Enum):
    """Epistemic status of a claim distinguishing established facts from hedging and allegations."""

    CERTAIN = "certain"
    NEGATED = "negated"
    UNCERTAIN = "uncertain"
    HYPOTHETICAL = "hypothetical"
    ALLEGED = "alleged"
    RUMOR = "rumor"
    PLANNED = "planned"
    QUOTED_THIRD_PARTY = "quoted_third_party"


class ClaimValidationOutcome(str, Enum):
    """Explicit outcome states enforced by the Evidence Integrity Gate."""

    ACCEPTED = "ACCEPTED"
    UNCERTAIN = "UNCERTAIN"
    REJECTED = "REJECTED"
    UNSUPPORTED_PREDICATE = "UNSUPPORTED_PREDICATE"
    AMBIGUOUS_ENTITY = "AMBIGUOUS_ENTITY"
    INVALID_EVIDENCE = "INVALID_EVIDENCE"


class ExtractedEntity(BaseModel):
    """Raw entity identified in document chunk."""

    canonical_name: str = Field(..., description="Canonical or most formal name appearing in text")
    entity_type: EntityType = Field(..., description="Recognized entity classification")
    aliases: List[str] = Field(default_factory=list, description="Direct aliases or synonyms mentioned in chunk")


class ExtractedClaim(BaseModel):
    """Raw factual assertion extracted from document chunk."""

    subject_name: str = Field(..., description="Subject entity name matching an extracted or resolved entity")
    predicate: str = Field(..., description="Relationship predicate from canonical ontology")
    object_name: str = Field(..., description="Object entity name matching an extracted or resolved entity")
    polarity: Polarity = Field(default=Polarity.AFFIRMED, description="affirmed or negated assertion")
    modality: FactualModality = Field(
        default=FactualModality.CERTAIN,
        description="Epistemic modality ('certain', 'negated', 'uncertain', 'hypothetical', 'alleged', 'rumor', 'planned', 'quoted_third_party')",
    )
    attribution: Optional[str] = Field(
        default=None,
        description="Attributed source/speaker if claim is reported, alleged, or third-party quoted",
    )
    temporal_scope: Optional[str] = Field(
        default=None,
        description="Explicit event date, interval, or temporal marker (never document publication date)",
    )
    exact_quote: str = Field(..., description="Exact verbatim substring from the chunk supporting this fact")


class UnsupportedRelationshipRecord(BaseModel):
    """Explicitly recorded relationship statement that falls outside the canonical predicate ontology."""

    subject_name: str = ""
    raw_relation: str = ""
    object_name: str = ""
    exact_quote: str = ""
    reason: str = "Relationship cannot be faithfully mapped to any supported canonical predicate"


class ExtractionOutput(BaseModel):
    """Structured LLM extraction response conforming to schema."""

    entities: List[ExtractedEntity] = Field(default_factory=list)
    claims: List[ExtractedClaim] = Field(default_factory=list)
    unsupported_claims: List[UnsupportedRelationshipRecord] = Field(default_factory=list)


class VerifiedClaimRecord(BaseModel):
    """Claim that has undergone entity resolution, modality/temporal checks, and evidence gating."""

    claim_id: str
    subject_id: str
    predicate: str
    object_id: str
    polarity: Polarity
    modality: FactualModality = FactualModality.CERTAIN
    attribution: Optional[str] = None
    temporal_scope: Optional[str] = None
    normalized_temporal: Optional[NormalizedTemporal] = None
    exact_quote: str
    document_id: str
    chunk_id: str
    char_offset_start: int
    char_offset_end: int
    page: int = 1
    is_lexically_verified: bool = True
    validation_outcome: ClaimValidationOutcome = ClaimValidationOutcome.ACCEPTED
    review_status: str = Field(default="accepted", description="'accepted', 'uncertain', or 'rejected'")
    rejection_reason: Optional[str] = None


class ExtractionResult(BaseModel):
    """Complete outcome of chunk or document extraction."""

    model_config = ConfigDict(protected_namespaces=())

    document_id: str = ""
    chunk_id: Optional[str] = None
    total_extracted_claims: int = 0
    accepted_claims: List[VerifiedClaimRecord] = Field(default_factory=list)
    uncertain_claims: List[VerifiedClaimRecord] = Field(default_factory=list)
    rejected_claims: List[Dict[str, Any]] = Field(default_factory=list)
    unsupported_claims: List[Dict[str, Any]] = Field(default_factory=list)
    resolved_entities: List[Dict[str, Any]] = Field(default_factory=list)
    ambiguous_entities: List[Dict[str, Any]] = Field(default_factory=list)
    entities: List[Dict[str, Any]] = Field(default_factory=list)
    model_used: str = "default"
    inference_duration_ms: float = 0.0
    from_cache: bool = False
    llm_calls_made: int = 0
    stage_a_skipped: bool = False
    chunk_failed: bool = False
    truncation_recovered: bool = False
    error_message: Optional[str] = None
