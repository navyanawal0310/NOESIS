# NOESIS Evidence Intelligence Evaluation (Q-04)

## 1. Benchmark & Experimental Setup

- **Benchmark**: `datasets/benchmarks/nei40.json` (`NEI-40`, 40 deterministic oracle-graph cases).
- **Frozen SHA-256**: `221b24f8b029b11c61b71c160fe3473afc9594195ca7905b914cbca76263edae`
- **Category Breakdown (40 cases)**:
  - `explicit_negation`: 6
  - `temporal_compatibility`: 6
  - `predicate_specific_contradiction`: 6
  - `duplicate_dependent_sources`: 6
  - `single_source_ablation`: 6
  - `multi_source_group_ablation`: 4
  - `alternative_reasoning_paths`: 4
  - `uncertain_attributed_claims`: 2
- **Evaluation Harness**: `evaluation/evidence_eval.py`
- **Primary Run ID**: `q04-nei40-eval` (`evaluation/results/q04-nei40-eval/evidence_eval_results.json`)
- **System Conditions Evaluated**:
  - `A_q03_baseline`: Pre-Q-04 baseline configuration (no source-dependency analysis, no predicate-aware temporal contradiction semantics, no eligibility gate enforcement).
  - `B_q04_improved`: Full Q-04 evidence intelligence pipeline (evidence classification + eligibility gate, source-dependency clustering, predicate-aware temporal compatibility, critical-source isolation, and dependency-group ablation).
  - `C_q04_no_dependency`: Q-04 pipeline with `use_source_dependency` disabled.
  - `D_q04_no_pred_temporal`: Q-04 pipeline with `use_predicate_temporal_contradiction` disabled.

## 2. Controlled A/B/C/D Comparison on NEI-40

| Metric | A (`A_q03_baseline`) | B (`B_q04_improved`) | C (`C_q04_no_dependency`) | D (`D_q04_no_pred_temporal`) |
| --- | --- | --- | --- | --- |
| Contradiction Precision | `0.8333` (`5/6`) | `1.0000` (`8/8`) | `1.0000` (`8/8`) | `0.8333` (`5/6`) |
| Contradiction Recall | `0.6250` (`5/8`) | `1.0000` (`8/8`) | `1.0000` (`8/8`) | `0.6250` (`5/8`) |
| Contradiction F1 | `0.7143` (`tp=5, fp=1, fn=3`) | `1.0000` (`tp=8, fp=0, fn=0`) | `1.0000` (`tp=8, fp=0, fn=0`) | `0.7143` (`tp=5, fp=1, fn=3`) |
| False Contradiction Rate | `0.0312` (`1/32`) | `0.0000` (`0/32`) | `0.0000` (`0/32`) | `0.0312` (`1/32`) |
| Temporal Compatibility Accuracy | `0.6667` (`4/6`) | `1.0000` (`6/6`) | `1.0000` (`6/6`) | `0.6667` (`4/6`) |
| Source Dependency Precision | `0.0000` (`tp=0, fp=0`) | `1.0000` (`tp=10, fp=0`) | `0.0000` (`tp=0, fp=0`) | `1.0000` (`tp=10, fp=0`) |
| Source Dependency Recall | `0.0000` (`0/10`) | `1.0000` (`10/10`) | `0.0000` (`0/10`) | `1.0000` (`10/10`) |
| Evidence Eligibility Accuracy | `0.9500` (`38/40`) | `1.0000` (`40/40`) | `0.9500` (`38/40`) | `1.0000` (`40/40`) |
| Critical Source Accuracy | `0.9524` (`20/21`) | `0.9524` (`20/21`) | `0.9524` (`20/21`) | `0.9524` (`20/21`) |
| Single-Source Ablation Correctness | `1.0000` (`6/6`) | `1.0000` (`6/6`) | `1.0000` (`6/6`) | `1.0000` (`6/6`) |
| Group Ablation Correctness | `0.5000` (`2/4`) | `1.0000` (`4/4`) | `0.5000` (`2/4`) | `1.0000` (`4/4`) |
| Alternative Path Correctness | `1.0000` (`4/4`) | `1.0000` (`4/4`) | `1.0000` (`4/4`) | `1.0000` (`4/4`) |
| Unsupported Conclusion Rate | `0.0000` (`0/5`) | `0.0000` (`0/5`) | `0.0000` (`0/5`) | `0.0000` (`0/5`) |
| Evidence Provenance Completeness | `1.0000` (`40/40`) | `1.0000` (`40/40`) | `1.0000` (`40/40`) | `1.0000` (`40/40`) |
| Median Latency (ms) | `1.658` | `2.665` | `4.074` | `2.837` |
| Mean Latency (ms) | `5.770` | `8.209` | `10.267` | `5.164` |

## 3. Ablation Component Analysis

- **Contribution of Predicate-Aware Temporal Contradiction Semantics (`B` vs. `D`)**:
  Disabling predicate/temporal semantics (`D_q04_no_pred_temporal`) drops contradiction F1 from `1.0000` (`8/8`) back to baseline `0.7143` (`tp=5, fp=1, fn=3`), increases false contradiction rate from `0.0000` to `0.0312` (`1/32`), and lowers temporal compatibility accuracy from `1.0000` (`6/6`) to `0.6667` (`4/6`).
- **Contribution of Source Dependency Clustering (`B` vs. `C`)**:
  Disabling source dependency analysis (`C_q04_no_dependency`) drops source dependency recall from `1.0000` (`10/10`) to `0.0000`, reduces group ablation correctness from `1.0000` (`4/4`) to `0.5000` (`2/4`), and reduces evidence eligibility accuracy from `1.0000` (`40/40`) to `0.9500` (`38/40`).
- **Critical Source Case Analysis (`NEI-038`, `20/21`)**:
  Across all four conditions, `NEI-038` was marked incorrect under strict grounding (`20/21` critical source accuracy). In `NEI-038`, the second path's evidence quote `"funded Project Photon in 2022."` omits the subject entity `"Vertex Ventures"`. Under `classify_evidence_record`, that evidence fails strict quotation entity grounding (`INSUFFICIENT`), leaving only path 1 (`D1 + D2`) eligible. Consequently, the engine identifies both `D1` and `D2` as critical rather than `D1` alone. `NEI-40` remained frozen without post-hoc edits to preserve benchmark integrity.

## 4. Structured Regression Check (`NVS-100`)

Regression verification run against the Q-01 structured benchmark (`NVS-100`, 100/100 completed cases, 0 failed cases) after all Q-04 implementation and post-eval fixes (`post-q04-structured-regression`):

- `answer_exact_match`: `0.9700` (`97.0 / 100.0`)
- `entity_set_f1`: `0.9794` (`190.0 / 194.0`)
- `abstention_accuracy`: `0.9700` (`97.0 / 100.0`)
- `contradiction_precision`: `0.5500` (`11.0 / 20.0`)
- `contradiction_recall`: `0.7857` (`11.0 / 14.0`)
- `end_to_end_latency`: `5.5244 ms`

Results match the post-Q-01 baseline (`0.9700` EM) with zero regression on existing structured multi-hop reasoning.

## 5. Threats to Validity & Known Limitations

1. **Oracle-Graph Boundary**: `NEI-40` evaluates deterministic graph reasoning, dependency detection, contradiction classification, and counterfactual ablation over curated oracle graphs (`0` Ollama calls). It isolates Q-04 reasoning/evidence fidelity rather than LLM extraction quality.
2. **No Separate Q-04 Live LLM Extraction Run**: No new end-to-end live Ollama extraction pass was executed during Q-04; end-to-end ingestion accuracy remains governed by the Q-02 pipeline (`q02-extraction-pilot-live-v2` prior extraction pilot).
3. **Rule-Based & Heuristic Bounds**: Source dependency clustering uses lexical overlap (`char 5-gram Jaccard >= 0.78` with year/origin guards), exact hashes, and embedded substring/citation cues; undisclosed syndication or heavily paraphrased secondary reuse without explicit markers remains `UNKNOWN_INDEPENDENCE`. Confidence scores remain bounded heuristics, not calibrated probabilities.

## 6. Reproduction Commands

Run from repository root (`NOESIS`):

```powershell
# 1. Automated backend unit & integration test suite (including Q-04 suite)
python -m pytest backend/tests -v --tb=short

# 2. Linting across backend, evaluation, and scripts
python -m ruff check backend evaluation scripts

# 3. NEI-40 controlled 4-condition evaluation
python evaluation/evidence_eval.py --output q04-nei40-eval

# 4. Structured NVS-100 regression verification
python evaluation/run_benchmark.py --system noesis --mode structured --split all --experiment-id post-q04-structured-regression
```
