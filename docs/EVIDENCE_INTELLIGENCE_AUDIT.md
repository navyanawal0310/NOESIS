# NOESIS Evidence Intelligence Audit (Pre-Q-04)

## 1. Scope & Baseline Verified State
- **Branch**: `feat/intelligence-quality`
- **Verified Regression Baseline**: `124 passed` in `backend/tests/` (`ruff check backend evaluation scripts` clean; `git diff --name-only 52a5838 -- frontend/` empty).
- **Audited Modules**:
  - `backend/app/ontology/models.py`
  - `backend/app/ontology/predicates.py`
  - `backend/app/ontology/temporal.py`
  - `backend/app/extraction/fingerprint.py`
  - `backend/app/extraction/schema.py`
  - `backend/app/extraction/validator.py`
  - `backend/app/extraction/pipeline.py`
  - `backend/app/reasoning/confidence.py`
  - `backend/app/reasoning/engine.py`
  - `backend/app/reasoning/ablation.py`
  - `backend/app/api/v1/router.py`

---

## 2. Verified Findings Across the 10 Audit Dimensions

### 2.1 Flat Evidence Representation (`ontology/models.py`)
- `Evidence` stores only `quote`, `document_id`, `char_offset_start`, `char_offset_end`, and a generic float `confidence: float = 1.0`.
- **Limitation**: No evidence-level epistemic classification (`SUPPORTING`, `OPPOSING`, `UNCERTAIN`, `ATTRIBUTED`, `INSUFFICIENT`, `INVALID`), no claim/evidence `modality` persisted on `Claim` or `Evidence` after extraction, and no stored source-attribution tag (e.g., third-party allegation vs primary observation).

### 2.2 Claim Fingerprinting & Polarity (`extraction/fingerprint.py`, `ontology/models.py`)
- `compute_claim_fingerprint` hashes `(subject_id|predicate|object_id|polarity|temporal_scope)` deterministically (architecture non-negotiable #2 — preserve untouched).
- **Limitation**: Because modality and attribution are absent from `Claim`, an uncertain/attributed/hedged statement sharing `(subject, predicate, object, polarity, temporal_scope)` could collide or remain indistinguishable downstream if admitted.

### 2.3 Modality & Evidence Eligibility (`extraction/validator.py`, `extraction/pipeline.py`)
- The extraction gate detects `_UNCERTAINTY_CUE_RE`, `_ATTRIBUTION_CUE_RE`, `_NEGATION_CUE_RE`, and `_PRONOUN_REF_RE` only *during ingestion chunk validation*, and discards `UNCERTAIN` claims from the graph.
- **Limitation**: Any evidence inserted directly or corrupted post-ingestion (or attributed/hedged records without ingestion gate filtering) has no uniform runtime classification or eligibility gate during reasoning. Moreover, `validate_evidence_quotation` failures in `engine.py:277` merely lowered `V` from `1.0` to `0.2`, still yielding `C(e) = 0.73` and participating in positive answers!

### 2.4 Coarse Source Independence & Dependency (`extraction/pipeline.py:602-621`, `confidence.py:36`)
- `_check_source_independence` compares only whole-document `content_hash` or full-text token Jaccard (`>= 0.85`) against prior documents at ingestion time.
- **Limitations**:
  - Fails to detect identical/near-duplicate *passages* embedded inside distinct framing documents (reprints, syndicated excerpts).
  - Ignores shared origin metadata (`source_uri` / domain / syndicate source) and explicitly attributed secondary reporting (*"citing Report A"*).
  - Never constructs explicit `SourceDependencyGroup`s, nor distinguishes `total_supporting_documents` vs `unique_supporting_evidence` vs `estimated_independent_source_groups` vs `"unknown"` independence.
  - `confidence.py` computes `S = min(1.0, len(doc_ids) / 2.0)`, falsely crediting duplicate/near-duplicate `document_id`s as independent corroboration.

### 2.5 Opaque Confidence Heuristic (`reasoning/confidence.py`)
- Formula `C(e) = 0.35*Q + 0.30*S + 0.20*A + 0.15*V` is preserved per Architecture Non-Negotiable #6, with an observed doc/code discrepancy (`docstring` states `A = 0.5 if contradicted` whereas code implements `a = 0.4` on line 41).
- **Limitation**: Exposing only a single float risks misinterpretation as a probability of factual truth, without showing supporting vs opposing evidence counts, dependency groups, temporal compatibility, provenance completeness, or unresolved conflict counts.

### 2.6 Predicate-Unaware Contradiction Detection (`extraction/pipeline.py:762-819`, `api/v1/router.py:692`)
- Ingestion flags only two flat classes (`opposite_polarity` or `is_functional_conflict` across differing objects) whenever `temporal_scopes_overlap(..., treat_missing_as_overlap=True)` returns `True`.
- **Limitations**:
  - Missing or unknown `temporal_scope` is coerced into hard contradiction via `treat_missing_as_overlap=True` rather than `POTENTIAL_CONFLICT` / uncertain temporal compatibility.
  - `router.py:692` reduces all disputes to `"polarity_inversion"` or `"attribute_dispute"` without distinguishing `EXPLICIT_NEGATION`, `FUNCTIONAL_VALUE_CONFLICT`, `TEMPORAL_CONFLICT`, `ATTRIBUTION_CONFLICT`, `POTENTIAL_CONFLICT`, and `COMPATIBLE_CLAIMS`.
  - No distinction between **event predicates** (`FOUNDED`, `ACQUIRED`, `PUBLISHED`) and **persistent state predicates** (`EMPLOYED_BY`, `LOCATED_IN`) or explicit exclusivity qualifiers (*"exclusively employed by B during 2020-2022"*).

### 2.7 Temporal Scope Compatibility Gaps (`ontology/temporal.py`)
- `temporal_scopes_overlap` parses ISO dates, closed year intervals, ongoing spans, and end bounds cleanly, **but**:
  - Ignores `is_approximate` markers (`~`, `circa`, `approx.`) when computing compatibility boundaries.
  - Treats `None`/unknown temporal scopes symmetrically with exact hard overlap (`treat_missing_as_overlap=True`), obscuring temporal uncertainty.

### 2.8 Contradiction Propagation & Path Evidence Isolation (`reasoning/engine.py`)
- `engine.py` correctly excludes ablated sources from path segment conflict detection (`active_c_ev`), but:
  - Does not attach structured per-hop or path-level `PathEvidenceProfile`s separating supporting/opposing evidence, dependency groups, critical claims, temporal status, or path class (`supported`, `disputed`, `unsupported`, `uncertain`).
  - Does not explicitly differentiate an **on-path conflict**, an **off-path graph conflict**, an **excluded-source conflict**, an **out-of-scope temporal conflict**, and an **irrelevant conflict** in returned API diagnostics.

### 2.9 Counterfactual Ablation & Robustness Gaps (`reasoning/ablation.py`)
- `evaluate_evidence_ablation` removes one `document_id` at a time and computes a single scalar `robustness_score`.
- **Limitations**:
  - No **source-dependency-group ablation**: duplicated or near-duplicate documents yield `robustness_score = 1.0` under single-document removal even when only **1** independent source group supports the conclusion.
  - Does not detect whether removing a source flips **contradiction status** (e.g., removing an opposing dossier resolves a dispute).
  - Does not track **path retention ratio** or **source dependency concentration**.
  - Does not compute bounded **minimal sufficient evidence sets** or report explicit computational truncation bounds.

---

## 3. Remediation Plan for Q-04
1. Add explicit `EvidenceClassification` (`SUPPORTING`, `OPPOSING`, `UNCERTAIN`, `ATTRIBUTED`, `INSUFFICIENT`, `INVALID`) + `SourceDependencyAnalyzer` (`SourceDependencyGroup`) + `ClaimSupportProfile`.
2. Upgrade temporal & contradiction semantics (`TEMPORAL_CONFLICT`, `EXPLICIT_NEGATION`, `FUNCTIONAL_VALUE_CONFLICT`, `ATTRIBUTION_CONFLICT`, `POTENTIAL_CONFLICT`, `COMPATIBLE_CLAIMS`, event vs persistent state awareness, approximate/unknown date handling).
3. Propagate per-hop/path `PathEvidenceProfile`, distinguish on-path vs off-path/excluded/out-of-scope disputes, add bounded critical-source analysis, minimal sufficient evidence sets, 3 distinct robustness metrics, and source-group counterfactual ablation—all exposed cleanly behind backward-compatible API extensions without modifying the frontend.
