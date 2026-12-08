# NOESIS Query Intelligence Evaluation (Q-03)

## 1. Benchmark Artifact: `NQC-50`
- **Dataset Path**: `datasets/benchmarks/nqc50.json`
- **SHA-256 Digest (frozen prior to final runs)**: `d35d5eb318fb41f728dc42e03cc40fee37119413fbaa8587d91006957a559b84`
- **Composition (50 cases; `dev`: 24, `test`: 26, paraphrase pairs isolated to the same split)**:
  - `direct_single_hop`: 8
  - `nested_multi_hop`: 8
  - `paraphrased_inverse`: 8
  - `target_verification`: 6
  - `temporal_constrained`: 5
  - `negation_contradiction`: 5
  - `source_restriction_ablation`: 4
  - `compound`: 3 (`INTERSECTION`, `UNION`, `COUNT`)
  - `ambiguous_unindexed_unsupported`: 3 (`ENTITY_NOT_FOUND`, `AMBIGUOUS_ENTITY`, `UNSUPPORTED`)

---

## 2. Full Offline `NQC-50` Evaluation (Zero LLM Calls Permitted)
Command:
```powershell
python evaluation/query_eval.py --mode offline --output q03-nqc50-offline
```
Artifact: `evaluation/results/q03-nqc50-offline/query_eval_results.json`

| Metric | Condition A: Legacy EAQC | Condition B: ASQC + Repair | Condition C: ASQC No Repair |
| --- | ---: | ---: | ---: |
| Entity Anchoring Accuracy | 0.1915 | **0.9574** | 0.9574 |
| Intent Classification Accuracy | 0.1400 | **0.9600** | 0.9600 |
| Predicate Sequence Accuracy | 0.1915 | **0.9574** | 0.9574 |
| Traversal Direction Accuracy | 0.1915 | **0.9362** | 0.9362 |
| Constraint Preservation Accuracy | 0.1800 | **0.9000** | 0.9000 |
| Complete Query Plan Accuracy | 0.1800 | **0.8800** | 0.8800 |
| Answer Exact Match | 0.2000 | **0.9400** | 0.9400 |
| Abstention Accuracy | 0.4286 | **1.0000** | 1.0000 |
| False Knowledge Gap Rate | 0.0000 | 0.0233 | 0.0233 |
| Unsupported Constraint Handling | 0.0000 | **1.0000** | 1.0000 |
| Deterministic Routing Coverage | 0.1800 | **0.9200** | 0.9200 |
| Median Latency (ms) | 1.85 | 2.08 | 2.11 |
| Mean Latency (ms) | 2.37 | 2.45 | 2.45 |

### Offline Error Analysis (3 Non-Exact Answer Cases in Condition B)
1. **`NQC-016` (`false_knowledge_gap`, 1 case)**: *"What organization funded the foundry that employed the researcher who worked on Project Orion?"* — Deterministic clause matching interpreted *"foundry"* inside the outer clause as `FUNDED outgoing` instead of `FUNDED incoming`, yielding empty traversal (`insufficient_evidence`).
2. **`NQC-019` (`llm_required_offline`, 1 case)**: *"Which company employed Dr. Daniel Kim?"* — Routed selectively to local LLM (`LLMUnavailableError` under offline sentinel).
3. **`NQC-024` (`llm_required_offline`, 1 case)**: *"Which technology was created by the lab financed by Asterisk Ventures?"* — Routed selectively to local LLM (`LLMUnavailableError` under offline sentinel).

Note: `NQC-048` (`ENTITY_NOT_FOUND`), `NQC-049` (`AMBIGUOUS_ENTITY`), and `NQC-050` (`UNSUPPORTED`) abstained or rejected accurately with `0` LLM calls (`abstention_accuracy = 1.0`, `unsupported_constraint_handling = 1.0`).

---

## 3. Matched 7-Question Live Pilot on Local Ollama `qwen3:4b`
Command:
```powershell
python evaluation/query_eval.py --mode pilot --output q03-query-pilot-live --model qwen3:4b --case-ids "NQC-001,NQC-012,NQC-019,NQC-024,NQC-026,NQC-031,NQC-050"
```
Artifact: `evaluation/results/q03-query-pilot-live/query_eval_results.json`

| Metric | Condition A: Legacy EAQC | Condition B: ASQC + Repair | Condition C: ASQC No LLM Repair |
| --- | ---: | ---: | ---: |
| Cases Evaluated | 7 | 7 | 7 |
| Entity Anchoring Accuracy | 1.0000 | **1.0000** | 0.8333 |
| Intent Classification Accuracy | 0.2857 | **0.8571** | 0.8571 |
| Predicate Sequence Accuracy | 1.0000 | **1.0000** | 0.8333 |
| Traversal Direction Accuracy | 0.6667 | **1.0000** | 0.8333 |
| Constraint Preservation Accuracy | 0.7143 | **1.0000** | 0.8571 |
| Complete Query Plan Accuracy | 0.4286 | **1.0000** | 0.8571 |
| **Answer Exact Match** | **0.7143** | **1.0000** | **0.8571** |
| Abstention Accuracy | 1.0000 | 1.0000 | 1.0000 |
| False Knowledge Gap Rate | 0.4000 | **0.0000** | 0.0000 |
| Repair Success Rate | 0.0000 | **1.0000** | 1.0000 |
| Incorrect Repair Rate | 0.0000 | **0.0000** | 0.0000 |
| Deterministic Routing Coverage | 0.2857 | **0.7143** | 0.7143 |
| LLM Calls / Question | 0.7143 | 0.4286 | **0.1429** |
| Median Latency (ms) | 5,928.33 | 190.31 | **50.36** |
| Mean Latency (ms) | 6,957.89 | 3,021.34 | **1,848.56** |

### Live Pilot Behavioral Breakdown
- **Condition A (Legacy EAQC)** compiled incorrect directions/plans via `qwen3:4b` on `NQC-019` (`insufficient_evidence`, false gap) and `NQC-024` (`insufficient_evidence`, false gap), incurred a 23.77s 3-hop LLM latency on `NQC-012`, and reached `71.43%` EM (`5/7`).
- **Condition C (ASQC without LLM Repair)** solved `5/7` deterministically with `0` LLM calls (`50.36ms` median), applied zero-cost Stage-1 deterministic repair to recover `qwen3:4b`'s output on `NQC-019`, and rejected `qwen3:4b`'s invalid `Step 0 target_type 'PROJECT'` plan on `NQC-024` (`planning_error`), reaching `85.71%` EM (`6/7`).
- **Condition B (ASQC with Bounded Repair)** additionally invoked a single bounded `qwen3:4b` repair call on `NQC-024` after `SemanticPlanValidator` detected the domain/target-type mismatch, recovering `FluxGate Router` and reaching **`100.00%` EM (`7/7`)** with **`0.00%` incorrect repair rate**, **40% fewer LLM calls per question** than Condition A (`0.4286` vs `0.7143`), and **31x faster median latency** (`190.31ms` vs `5,928.33ms`).

---

## 4. Scope Limitations & Unsupported Query Classes
- `NQC-50` and the 7-question live pilot evaluate controlled synthetic and challenge corpora rather than open-domain web questions.
- Comparative rankings (*"largest"*, *"most"*), arithmetic aggregations (*"average"*, *"sum of funding"*), and ungrounded counterfactual hypotheticals fail closed as `UNSUPPORTED_QUERY` / `UNSUPPORTED_CONSTRAINT`.
- Free-form 4+ hop questions phrased outside structured relative clauses still depend on `qwen3:4b` compilation and bounded repair.

---

## 5. Q-03 Integrity Audit Addendum (Post-Q-03 Inspection)
Following Q-03 completion, three failure modes and telemetry ambiguities were audited while preserving original `evaluation/results/q03-*` files:
1. **`NQC-016` Active Funder Clause Direction**: `_step_for_clause` mapped `"what organization funded the foundry"` to `FUNDED outgoing` because `"foundry"` appeared in the object noun phrase. Clarifying active WH-funder subjects (`"what/which <organization> funded ..."`) as `FUNDED incoming` resolves active funder chains without benchmark-specific templates.
2. **`NQC-019` Single-Clause Morphology**: `"Which company employed Dr. Daniel Kim?"` falsely triggered nested-clause detection via the substring `"company employed"`. Requiring either multiple clause markers, explicit relative pronouns, or passive `[noun] <participle> by` eliminates false nested classification.
3. **`NQC-024` Reduced Passive Multi-Hop & Hybrid Telemetry**: Reduced passive constructions (*"created by the lab financed by ..."*) intentionally exercise hybrid `qwen3:4b` compilation + validation/repair. During audit, two reporting nuances in Q-03 runs were clarified:
   - What Q-03 labeled `C_asqc_no_repair` (`enable_repair=False`) actually executed **ASQC with Stage-1 deterministic repair only** (`enable_llm_repair=False`); true repair-disabled ASQC requires disabling both `enable_deterministic_repair=False` and `enable_repair=False` (added cleanly as `D_asqc_no_repair`).
   - When `QueryPlanningError` raised after Stage-4 LLM generation in Q-03 (`NQC-024` under `C`), the unwound exception dropped the initial Stage-4 `llm_calls=1` count from `telemetry` (`QueryPlanningError.telemetry` now preserves LLM call counts across failed validation paths).

---

## 6. Reproduction Commands
```powershell
python -m pytest backend/tests -v
python -m ruff check backend evaluation scripts
python evaluation/query_eval.py --mode offline --output q03-nqc50-offline
python evaluation/query_eval.py --mode pilot --output q03-query-pilot-live --model qwen3:4b --case-ids "NQC-001,NQC-012,NQC-019,NQC-024,NQC-026,NQC-031,NQC-050"
```
