"""Interpretable Claim Support Profiles Replacing Opaque Confidence Summaries."""

from __future__ import annotations

from typing import Dict, List, Optional

from pydantic import BaseModel, Field

from backend.app.evidence.classification import EvidenceAssessment, classify_claim_evidence
from backend.app.evidence.dependency import SourceDependencyAnalyzer, SourceDependencyGroup
from backend.app.ontology.models import Claim, Document, Evidence, EvidenceClassification, Polarity


class ClaimSupportProfile(BaseModel):
    """Transparent, multi-dimensional evidence profile for a Claim node."""

    claim_id: str
    supporting_evidence_count: int = 0
    opposing_evidence_count: int = 0
    uncertain_evidence_count: int = 0
    attributed_evidence_count: int = 0
    insufficient_evidence_count: int = 0
    invalid_evidence_count: int = 0
    total_supporting_documents: int = 0
    unique_supporting_evidence: int = 0
    estimated_independent_source_groups: int = 0
    independence_status: str = "established"  # 'established', 'dependent_clusters', 'unknown'
    source_dependency_groups: List[SourceDependencyGroup] = Field(default_factory=list)
    modality: str = "certain"
    temporal_scope: Optional[str] = None
    temporal_compatibility: str = "unknown"  # 'verified', 'compatible', 'unknown', 'conflicting'
    evidence_eligibility: str = "eligible"
    provenance_completeness: float = 1.0
    unresolved_conflicts: int = 0
    support_heuristic_score: float = 0.0
    support_heuristic_note: str = (
        "Heuristic formula C(e)=0.35Q+0.30S_grp+0.20A+0.15V measuring structural provenance support; "
        "not a probability of factual truth."
    )
    assessments: List[EvidenceAssessment] = Field(default_factory=list)


def build_claim_support_profile(
    claim: Claim,
    evidence_list: List[Evidence],
    docs_by_id: Dict[str, Document],
    entity_names_map: Optional[Dict[str, List[str]]] = None,
    has_active_conflict: bool = False,
    temporal_compatibility: Optional[str] = None,
    opposing_claims_count: int = 0,
    analyzer: Optional[SourceDependencyAnalyzer] = None,
) -> ClaimSupportProfile:
    """Constructs an interpretable ClaimSupportProfile from classified evidence and source dependency clusters."""
    assessments = classify_claim_evidence(
        claim=claim,
        evidence_list=evidence_list,
        docs_by_id=docs_by_id,
        entity_names_map=entity_names_map,
    )
    assess_by_id = {a.evidence_id: a for a in assessments}

    sup_ev = [ev for ev in evidence_list if assess_by_id[ev.id].classification == EvidenceClassification.SUPPORTING]
    opp_ev = [ev for ev in evidence_list if assess_by_id[ev.id].classification == EvidenceClassification.OPPOSING]
    unc_ev = [ev for ev in evidence_list if assess_by_id[ev.id].classification == EvidenceClassification.UNCERTAIN]
    att_ev = [ev for ev in evidence_list if assess_by_id[ev.id].classification == EvidenceClassification.ATTRIBUTED]
    ins_ev = [ev for ev in evidence_list if assess_by_id[ev.id].classification == EvidenceClassification.INSUFFICIENT]
    inv_ev = [ev for ev in evidence_list if assess_by_id[ev.id].classification == EvidenceClassification.INVALID]

    dep_analyzer = analyzer or SourceDependencyAnalyzer()
    sup_docs = [docs_by_id[ev.document_id] for ev in sup_ev if ev.document_id in docs_by_id]
    dep_summary = dep_analyzer.analyze_documents(sup_docs, sup_ev)

    # Determine eligibility verdict
    if claim.polarity == Polarity.NEGATED and any(a.eligible_for_negated_reasoning for a in assessments):
        eligibility = "eligible_negated"
    elif sup_ev:
        eligibility = "eligible"
    elif att_ev:
        eligibility = "excluded_attributed"
    elif unc_ev:
        eligibility = "excluded_uncertain"
    elif ins_ev:
        eligibility = "excluded_insufficient"
    elif inv_ev:
        eligibility = "excluded_invalid"
    else:
        eligibility = "no_eligible_evidence"

    # Determine claim modality summary
    if claim.modality:
        mod_label = claim.modality
    elif sup_ev:
        mod_label = "certain"
    elif att_ev:
        mod_label = "attributed"
    elif unc_ev:
        mod_label = "uncertain"
    elif claim.polarity == Polarity.NEGATED:
        mod_label = "negated"
    else:
        mod_label = "unverified"

    # Provenance completeness: fraction of evidence records with valid offsets, valid quote, and existing document
    if assessments:
        complete_count = sum(
            1 for ev, a in zip(evidence_list, assessments) if a.quotation_valid and ev.document_id in docs_by_id
        )
        prov_comp = round(complete_count / len(assessments), 4)
    else:
        prov_comp = 0.0

    # Temporal compatibility status
    if temporal_compatibility:
        temp_status = temporal_compatibility
    elif has_active_conflict and not claim.temporal_scope:
        temp_status = "unknown"
    elif claim.temporal_scope:
        temp_status = "compatible" if not has_active_conflict else "conflicting"
    else:
        temp_status = "unknown"

    # Use estimated independent source groups (not raw duplicate document count) for S in heuristic support score
    from backend.app.reasoning.confidence import compute_claim_confidence

    all_quotes_valid = all(a.quotation_valid for a in assessments) if assessments else False
    eff_for_score = sup_ev if sup_ev else (opp_ev if claim.polarity == Polarity.NEGATED else [])
    eff_group_cnt = dep_summary.estimated_independent_source_groups if sup_ev else len({ev.document_id for ev in eff_for_score})
    heuristic = compute_claim_confidence(
        claim=claim,
        evidence_list=eff_for_score,
        has_contradiction=has_active_conflict,
        all_quotes_valid=all_quotes_valid,
        independent_source_count=eff_group_cnt,
    )

    unresolved_cnt = opposing_claims_count if opposing_claims_count > 0 else (1 if has_active_conflict else len(claim.contradiction_ids))

    return ClaimSupportProfile(
        claim_id=claim.id,
        supporting_evidence_count=len(sup_ev),
        opposing_evidence_count=len(opp_ev),
        uncertain_evidence_count=len(unc_ev),
        attributed_evidence_count=len(att_ev),
        insufficient_evidence_count=len(ins_ev),
        invalid_evidence_count=len(inv_ev),
        total_supporting_documents=dep_summary.total_supporting_documents,
        unique_supporting_evidence=dep_summary.unique_supporting_evidence,
        estimated_independent_source_groups=dep_summary.estimated_independent_source_groups,
        independence_status=dep_summary.independence_status,
        source_dependency_groups=dep_summary.dependency_groups,
        modality=mod_label,
        temporal_scope=claim.temporal_scope,
        temporal_compatibility=temp_status,
        evidence_eligibility=eligibility,
        provenance_completeness=prov_comp,
        unresolved_conflicts=unresolved_cnt,
        support_heuristic_score=heuristic,
        assessments=assessments,
    )
