"""Explicit Evidence Classification and Epistemic Eligibility Gate."""

from __future__ import annotations

import re
from typing import Dict, List, Optional

from pydantic import BaseModel

from backend.app.extraction.resolution import normalize_entity_name, normalize_variant_key
from backend.app.extraction.validator import validate_evidence_quotation
from backend.app.ontology.models import Claim, Document, Evidence, EvidenceClassification, Polarity

_UNCERTAIN_CUE_RE = re.compile(
    r"\b(?:may\s+have|might\s+have|could\s+have|possibly|perhaps|reportedly|unverified|"
    r"speculat(?:e[sd]?|ing|ion)|hypothe(?:sis|tical)|plans?\s+to|planned\s+to|proposed\s+to|"
    r"expected\s+to|supposedly|unconfirmed|rumou?r(?:ed|s)?|uncertain)\b",
    re.IGNORECASE,
)

_ATTRIBUTED_HEARSAY_RE = re.compile(
    r"\b(?:alleged(?:ly)?|alleges?|claimed\s+by|cited\s+by|according\s+to\s+(?:anonymous|unconfirmed|third[- ]party|rumors?)|"
    r"second[- ]hand|attributed\s+to|hearsay|uncorroborated\s+claim\s+by)\b|"
    r"\b(?:allegedly|reported\s+by)\b",
    re.IGNORECASE,
)

_EXPLICIT_NEGATION_RE = re.compile(
    r"\b(?:did\s+not|didn't|was\s+not|wasn't|were\s+not|weren't|never|"
    r"not\s+(?:founded|developed|employed|funded|located|worked|authored|published|acquired))\b",
    re.IGNORECASE,
)

_RELATIONAL_EVIDENCE_CUE_RE = re.compile(
    r"\b(?:found(?:ed|s|ing|er)?|establish(?:ed|es)?|started|start|incorporated|set\s+up|launch(?:ed|es)?|"
    r"work(?:ed|s|ing)?|research(?:ed|es|er)?|contribut(?:e[sd]?|ing)|involved\s+in|investigator|"
    r"develop(?:ed|s|ing)?|engineer(?:ed|s)?|built|build|creat(?:e|ed|es)|originat(?:e|ed|es)|design(?:ed|s)?|"
    r"employ(?:ed|s|ing)?|staff|director|fellow|architect|"
    r"collaborat(?:e[sd]?|ing)?|partner(?:ed|s)?|alongside|co-author(?:ed|s)?|"
    r"author(?:ed|s)?|wrote|written\s+by|publish(?:ed|es)?|releas(?:e[sd]?)|"
    r"acquir(?:e[sd]?|ing)|bought|buy|purchas(?:e[sd]?)|fund(?:ed|s|ing)?|financ(?:e[sd]?|ing)|sponsor(?:ed|s)?|back(?:ed|s)?|"
    r"locat(?:e[sd]?)|based\s+in|headquartered|situated|resides?|"
    r"uses?|used|utiliz(?:es?|ed)|adopt(?:s|ed)?|rel(?:y|ies)\s+on|"
    r"disput(?:es?|ed)|challeng(?:es?|ed)|refut(?:es?|ed)|contradict(?:s|ed)?|retract(?:ed|s)?)\b",
    re.IGNORECASE,
)


class EvidenceAssessment(BaseModel):
    """Structured classification and eligibility verdict for an individual Evidence record."""

    evidence_id: str
    document_id: str
    classification: EvidenceClassification
    eligible_for_positive_reasoning: bool
    eligible_for_negated_reasoning: bool
    quotation_valid: bool
    entity_mentions_present: bool
    relation_cue_present: bool
    modality: str = "certain"
    attribution: Optional[str] = None
    reason: str


def _quote_mentions_entity(
    quote_lower: str,
    names: List[str],
    document_text_lower: Optional[str] = None,
) -> bool:
    for n in names:
        if not n or not n.strip():
            continue
        raw_n = n.strip().lower()
        stripped_n = normalize_entity_name(n, strip_honorifics=True)
        var_n = normalize_variant_key(n)
        for cand in (raw_n, stripped_n, var_n):
            if cand and cand in quote_lower:
                return True
        parts = [p for p in stripped_n.split() if len(p) >= 3]
        if parts and re.search(r"\b" + re.escape(parts[-1]) + r"\b", quote_lower):
            return True
    # Allow nominal/pronominal coreference inside verified quote if surrounding document names entity
    if document_text_lower and re.search(
        r"\b(?:he|she|they|it|its|their|this\s+(?:organization|company|lab|institute|project)|the\s+(?:organization|company|lab|institute|foundry|project))\b",
        quote_lower,
    ):
        for n in names:
            if not n or not n.strip():
                continue
            stripped_n = normalize_entity_name(n, strip_honorifics=True)
            if n.strip().lower() in document_text_lower or (stripped_n and stripped_n in document_text_lower):
                return True
    return False


def classify_evidence_record(
    evidence: Evidence,
    claim: Claim,
    document: Optional[Document] = None,
    entity_names_map: Optional[Dict[str, List[str]]] = None,
) -> EvidenceAssessment:
    """Classifies an evidence record strictly into SUPPORTING, OPPOSING, UNCERTAIN, ATTRIBUTED, INSUFFICIENT, or INVALID."""
    quote = (evidence.quote or "").strip()
    mod = (evidence.modality or claim.modality or "certain").strip().lower()
    attr = evidence.attribution or claim.attribution

    # 1. Invalid quote / offset integrity check
    quotation_valid = True
    if not quote:
        quotation_valid = False
        q_reason = "Empty quotation string."
    elif document is not None:
        v_res = validate_evidence_quotation(
            document.raw_text,
            evidence.quote,
            evidence.char_offset_start,
            evidence.char_offset_end,
        )
        quotation_valid = v_res.is_valid
        q_reason = v_res.reason
    else:
        q_reason = "No document text provided; span existence assumed from stored offsets."

    if not quotation_valid:
        return EvidenceAssessment(
            evidence_id=evidence.id,
            document_id=evidence.document_id,
            classification=EvidenceClassification.INVALID,
            eligible_for_positive_reasoning=False,
            eligible_for_negated_reasoning=False,
            quotation_valid=False,
            entity_mentions_present=False,
            relation_cue_present=False,
            modality=mod,
            attribution=attr,
            reason=f"Invalid evidence quotation/offset: {q_reason}",
        )

    # Respect explicit INVALID classification if stored directly
    if evidence.classification == EvidenceClassification.INVALID:
        return EvidenceAssessment(
            evidence_id=evidence.id,
            document_id=evidence.document_id,
            classification=EvidenceClassification.INVALID,
            eligible_for_positive_reasoning=False,
            eligible_for_negated_reasoning=False,
            quotation_valid=True,
            entity_mentions_present=False,
            relation_cue_present=False,
            modality=mod,
            attribution=attr,
            reason="Explicitly marked INVALID.",
        )

    # 2. Entity co-presence & relational cue check (guard against topical co-mentions without relation evidence)
    q_low = quote.lower()
    doc_low = (document.raw_text or "").lower() if document is not None else None
    entity_ok = True
    if entity_names_map is not None:
        s_names = entity_names_map.get(claim.subject_id, [])
        o_names = entity_names_map.get(claim.object_id, [])
        if s_names and not _quote_mentions_entity(q_low, s_names, doc_low):
            entity_ok = False
        if o_names and not _quote_mentions_entity(q_low, o_names, doc_low):
            entity_ok = False

    rel_cue = bool(_RELATIONAL_EVIDENCE_CUE_RE.search(quote))

    # 3. Attribution check (allegation / third-party hearsay before treating as primary support)
    if (
        evidence.classification == EvidenceClassification.ATTRIBUTED
        or mod in ("alleged", "rumor", "quoted_third_party")
        or bool(attr)
        or bool(_ATTRIBUTED_HEARSAY_RE.search(quote))
    ):
        return EvidenceAssessment(
            evidence_id=evidence.id,
            document_id=evidence.document_id,
            classification=EvidenceClassification.ATTRIBUTED,
            eligible_for_positive_reasoning=False,
            eligible_for_negated_reasoning=False,
            quotation_valid=True,
            entity_mentions_present=entity_ok,
            relation_cue_present=rel_cue,
            modality=mod if mod != "certain" else "alleged",
            attribution=attr or "third_party_report",
            reason="Evidence represents an attributed allegation or third-party report rather than confirmed primary observation.",
        )

    # 4. Uncertainty / hypothetical / speculative check
    if (
        evidence.classification == EvidenceClassification.UNCERTAIN
        or mod in ("uncertain", "hypothetical", "planned")
        or bool(_UNCERTAIN_CUE_RE.search(quote))
    ):
        return EvidenceAssessment(
            evidence_id=evidence.id,
            document_id=evidence.document_id,
            classification=EvidenceClassification.UNCERTAIN,
            eligible_for_positive_reasoning=False,
            eligible_for_negated_reasoning=False,
            quotation_valid=True,
            entity_mentions_present=entity_ok,
            relation_cue_present=rel_cue,
            modality=mod if mod != "certain" else "uncertain",
            attribution=attr,
            reason="Evidence expresses epistemic uncertainty, speculation, or unrealized plans.",
        )

    # 5. Topical co-mention / insufficient relational grounding check
    if evidence.classification == EvidenceClassification.INSUFFICIENT or not entity_ok or not rel_cue:
        missing_parts = []
        if not entity_ok:
            missing_parts.append("entity mention missing in quote")
        if not rel_cue:
            missing_parts.append("no relational verb/cue supporting predicate")
        reason = "; ".join(missing_parts) if missing_parts else "Topically related quote lacks relational assertion."
        return EvidenceAssessment(
            evidence_id=evidence.id,
            document_id=evidence.document_id,
            classification=EvidenceClassification.INSUFFICIENT,
            eligible_for_positive_reasoning=False,
            eligible_for_negated_reasoning=False,
            quotation_valid=True,
            entity_mentions_present=entity_ok,
            relation_cue_present=rel_cue,
            modality=mod,
            attribution=attr,
            reason=f"Insufficient evidence: {reason}",
        )

    # 6. Opposing (negated claim or explicit negation cue in quote opposing positive claim)
    has_neg_quote = bool(_EXPLICIT_NEGATION_RE.search(quote))
    if (
        evidence.classification == EvidenceClassification.OPPOSING
        or claim.polarity == Polarity.NEGATED
        or has_neg_quote
    ):
        # Note: if claim is AFFIRMED yet its own quote contains an explicit negation, it opposes rather than supports!
        return EvidenceAssessment(
            evidence_id=evidence.id,
            document_id=evidence.document_id,
            classification=EvidenceClassification.OPPOSING,
            eligible_for_positive_reasoning=False,
            eligible_for_negated_reasoning=(claim.polarity == Polarity.NEGATED),
            quotation_valid=True,
            entity_mentions_present=True,
            relation_cue_present=True,
            modality="negated",
            attribution=attr,
            reason="Evidence explicitly negates or opposes the positive relationship assertion.",
        )

    # 7. Valid supporting primary evidence
    return EvidenceAssessment(
        evidence_id=evidence.id,
        document_id=evidence.document_id,
        classification=EvidenceClassification.SUPPORTING,
        eligible_for_positive_reasoning=True,
        eligible_for_negated_reasoning=False,
        quotation_valid=True,
        entity_mentions_present=True,
        relation_cue_present=True,
        modality=mod,
        attribution=attr,
        reason="Verified primary quotation substantiating the claim.",
    )


def classify_claim_evidence(
    claim: Claim,
    evidence_list: List[Evidence],
    docs_by_id: Dict[str, Document],
    entity_names_map: Optional[Dict[str, List[str]]] = None,
) -> List[EvidenceAssessment]:
    """Classifies all Evidence records linked to a Claim."""
    return [
        classify_evidence_record(
            evidence=ev,
            claim=claim,
            document=docs_by_id.get(ev.document_id),
            entity_names_map=entity_names_map,
        )
        for ev in evidence_list
    ]
