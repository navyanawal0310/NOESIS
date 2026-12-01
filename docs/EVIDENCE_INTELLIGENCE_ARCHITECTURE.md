# NOESIS Evidence Intelligence Architecture (Q-04)

## 1. Design Goals
Q-04 strengthens NOESIS from basic quotation verification into a typed, predicate-aware, dependency-aware evidence reasoning engine while preserving:
- Reified `Claim` nodes with SHA-256 deterministic claim fingerprints (`compute_claim_fingerprint`)
- Exact verbatim offset validation (`raw_text[start:end] == quote`)
- Dual-store compatibility (`InMemoryGraphRepository` and `Neo4jGraphRepository`)
- Existing frontend interfaces and API backward compatibility

---

## 2. Core Components

### 2.1 Explicit Evidence Classification & Eligibility Gate ([classification.py](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/backend/app/evidence/classification.py))
`classify_evidence_record` assigns each `Evidence` record one of six explicit categories (`EvidenceClassification`):
1. **`SUPPORTING`**: Valid verbatim quotation with subject/object grounding (including document-context anaphora resolution) and relational predicate cues substantiating an affirmed assertion.
2. **`OPPOSING`**: Valid quotation explicitly refuting/negating a positive claim (eligible only under explicit negated queries, never for positive traversal).
3. **`UNCERTAIN`**: Modal/speculative/hypothetical/planned statements (*"may have"*, *"reportedly"*, *"unconfirmed"*, `modality="uncertain"`). Excluded from ordinary positive reasoning.
4. **`ATTRIBUTED`**: Third-party hearsay/allegations (*"it was alleged by..."*, explicit `attribution` field). Excluded as settled primary proof.
5. **`INSUFFICIENT`**: Valid verbatim substring lacking relational assertion cues or missing entity grounding (e.g., topical co-mentions *"X and Y were discussed together"*). Excluded under strict eligibility (`enforce_evidence_eligibility=True`).
6. **`INVALID`**: Failing character offset/quotation integrity (`validate_evidence_quotation`).

### 2.2 Deterministic Source Dependency Analysis ([dependency.py](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/backend/app/evidence/dependency.py))
`SourceDependencyAnalyzer` clusters supporting documents into `SourceDependencyGroup`s without expensive embedding calls:
- **Exact Duplicate**: Identical SHA-256 `content_hash` or normalized raw text (`similarity_score=1.0`).
- **Duplicate Passage**: Shared normalized supporting quotes inside differing wrapper texts or embedded complete passages across documents.
- **Near-Duplicate**: Deterministic character 5-gram Jaccard similarity `>= 0.78` (explicitly guarded against merging differing-year factual reports or distinct declared `source_origin` metadata on short claims).
- **Attributed Secondary Reporting**: Document citation links (`cites_document_id`, `parent_document_id`, or explicit textual *"According to <DOC_ID>"*).
- **Repeated Known Origin**: Shared `source_origin`, `syndicate_id`, or non-generic `source_uri`.
- **Unknown Independence**: Short (`<20` chars), unhashed, externally unindexed-citing, or `independence_unknown`-flagged documents are explicitly labeled `independence_status="unknown"` rather than falsely claimed independent.

`SourceDependencySummary` distinguishes `total_supporting_documents`, `unique_supporting_evidence`, `estimated_independent_source_groups`, and `independence_status`.

### 2.3 Interpretable Claim Support Profiles ([profiles.py](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/backend/app/evidence/profiles.py), [confidence.py](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/backend/app/reasoning/confidence.py))
`ClaimSupportProfile` exposes:
- `supporting_evidence_count`, `opposing_evidence_count`, `uncertain_evidence_count`, `attributed_evidence_count`, `insufficient_evidence_count`, `invalid_evidence_count`
- `total_supporting_documents`, `unique_supporting_evidence`, `estimated_independent_source_groups`, `independence_status`, `source_dependency_groups`
- `modality`, `temporal_scope`, `temporal_compatibility`, `evidence_eligibility`, `provenance_completeness`, `unresolved_conflicts`
- Structural support heuristic `C(e) = 0.35Q + 0.30S_grp + 0.20A + 0.15V`, where `S_grp = min(1.0, estimated_independent_source_groups / 2.0)` prevents copied sources from inflating `S`. Documented explicitly as a structural support heuristic rather than a truth probability.

### 2.4 Temporal Compatibility & Predicate-Aware Contradictions ([temporal.py](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/backend/app/ontology/temporal.py), [predicates.py](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/backend/app/ontology/predicates.py), [contradictions.py](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/backend/app/evidence/contradictions.py))
- `evaluate_temporal_compatibility` classifies interval pairs into `identical`, `overlapping`, `disjoint`, `open_ended_overlap` (`2020-present`, `until YYYY`), `approximate_overlap` (`±1` year tolerance for `circa`/`approx`/`~`), and `unknown` (`compatible=None, is_uncertain=True`).
- `PredicateSemantics` distinguishes `temporal_behavior` (`"event"` vs `"state"`) and `exclusive_when_qualified`.
- `evaluate_claim_pair_conflict` produces six outcomes (`ConflictClassification`):
  - `EXPLICIT_NEGATION`: overlapping/unscoped affirmed vs negated assertion on identical/symmetric endpoints.
  - `FUNCTIONAL_VALUE_CONFLICT`: overlapping functional predicate (`LOCATED_IN` without `branch_office`/`multi_site`) or explicitly exclusive (`qualifiers={"exclusive": True}` / *"exclusively employed"*) differing values.
  - `TEMPORAL_CONFLICT`: differing disjoint timestamps on an identical `"event"` assertion (e.g., `"founded in 2018"` vs `"2022"`).
  - `ATTRIBUTION_CONFLICT`: conflicting claim backed purely by `ATTRIBUTED` or `UNCERTAIN` evidence.
  - `POTENTIAL_CONFLICT`: conflicting functional values with unknown/missing temporal scopes.
  - `COMPATIBLE_CLAIMS`: multi-valued non-exclusive claims (`DEVELOPED X` & `DEVELOPED Y`), concurrent non-exclusive `EMPLOYED_BY`, or disjoint temporal intervals (`2012-2015` vs `2019-2023`).

### 2.5 Path Evidence Profiles & Contradiction Propagation ([engine.py](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/backend/app/reasoning/engine.py), [models.py](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/backend/app/reasoning/models.py))
- Each returned `ReasoningPath` carries `PathEvidenceProfile` (`path_status`: `"supported"` vs `"disputed"`, ordered `claim_sequence`, per-hop supporting/opposing evidence IDs, `supporting_source_groups`, `critical_claims`, `temporal_compatibility`, `unresolved_conflicts`).
- `ConflictPropagationSummary` isolates `on_path_conflict_ids` from `off_path_graph_conflict_ids`, `excluded_conflict_ids`, `out_of_scope_conflict_ids`, and `irrelevant_conflict_ids` so unrelated or ablated disputes never taint clean answers.

### 2.6 Counterfactual, Source-Group Ablation, Robustness Metrics & Minimal Sets ([ablation.py](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/backend/app/reasoning/ablation.py))
`evaluate_evidence_ablation` executes non-destructive single-document and dependency-group exclusions and computes:
1. **Individual Source-Removal Robustness** ($R_{\text{ind}}$): fraction of tested single-document removals preserving the target entity (alias: `robustness_score`; `0.0` if unsupported baseline).
2. **Source-Group Removal Robustness** ($R_{\text{grp}}$): fraction of tested `SourceDependencyGroup` removals preserving the target entity (collapses duplicate clusters collectively).
3. **Path Retention Ratio** ($R_{\text{path}}$): mean fraction of original target reasoning paths retained across exclusions.
4. **Source Dependency Concentration** ($\text{HHI} = \sum_g (|D_g| / |D|)^2 \in [0, 1]$): `1.0` when all supporting documents share a single source group.
5. **Bounded Minimal Sufficient Evidence Sets**: iterative subset search ordered by size $|S| = 1, 2, \dots$ up to `max_minimal_set_docs=10` and `max_minimal_combos=256`, explicitly labeling output `exact`, `truncated`, or `skipped_budget`. Proposed engineering capability; non-exhaustive beyond configurable bounds.

---

## 3. Computational Complexity Notes
- Source dependency clustering runs in $O(|D|^2)$ lightweight text/metadata checks over active supporting documents per query or ablation run (typically $|D| \le 20$).
- Path enumeration obeys configured `max_hops <= 5` and `max_paths = 200`, surfacing `search_limit_reached` and `analysis_completeness = "truncated"` when capped.
- Minimal evidence set search is strictly budgeted (`<= 256` non-superset combinations over `<= 10` docs) to avoid combinatorial explosion on larger graphs.
