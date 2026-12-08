"""Evidence Intelligence Package: Classification, Dependency Analysis, Support Profiles, Conflict & Temporal Reasoning."""

from backend.app.evidence.classification import (
    EvidenceAssessment,
    classify_claim_evidence,
    classify_evidence_record,
)
from backend.app.evidence.contradictions import (
    ConflictAssessment,
    ConflictClassification,
    evaluate_claim_pair_conflict,
)
from backend.app.evidence.dependency import (
    SourceDependencyAnalyzer,
    SourceDependencyGroup,
    SourceDependencySummary,
    compute_char_ngram_jaccard,
)
from backend.app.evidence.profiles import ClaimSupportProfile, build_claim_support_profile

__all__ = [
    "ClaimSupportProfile",
    "ConflictAssessment",
    "ConflictClassification",
    "EvidenceAssessment",
    "SourceDependencyAnalyzer",
    "SourceDependencyGroup",
    "SourceDependencySummary",
    "build_claim_support_profile",
    "classify_claim_evidence",
    "classify_evidence_record",
    "compute_char_ngram_jaccard",
    "evaluate_claim_pair_conflict",
]
