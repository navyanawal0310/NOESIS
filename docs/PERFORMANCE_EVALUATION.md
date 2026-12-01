# NOESIS Performance & Intelligence Amortization Evaluation (Q-05 / Q-05.1)

## 1. Environment, Dataset & Reproducibility Metadata

- **Target Hardware (Verified via OS & `nvidia-smi` Telemetry)**:
  - **CPU**: `13th Gen Intel(R) Core(TM) i5-13420H` (`Intel64 Family 6 Model 186 Stepping 2`)
  - **GPU**: `NVIDIA GeForce RTX 2050` (`4096.0 MiB` VRAM total; `2321.0 MiB` VRAM allocated during `qwen3:4b` inference)
  - **OS / Runtime**: Windows 11 (`Windows-10-10.0.26200-SP0`), `Python 3.11.0`
- **Local LLM Configuration**:
  - Model: `qwen3:4b` (digest: `359d7dd4bcdab3d86b87d73ac27966f4dbb9f5efdfcc75d34a8764a09474fae7`)
  - Settings: `num_ctx=2048`, `temperature=0.0`, `think=false`, `timeout_seconds=180.0`, sequential GPU lock (`OLLAMA_CONCURRENCY=1`).
- **Benchmark Workload**: `datasets/benchmarks/nap60.json` (`NAP-60`, 60 distinct questions over the shared 15-document, 34-entity, 59-claim corpus):
  - Frozen SHA-256: `8170a0952526bfff96b8ac6cf2b1a2d5b6f2e990d4b44d84ba276092242787a6`
  - Composition: `15` `direct`, `15` `multi_hop`, `10` `paraphrased_template`, `5` `temporal`, `5` `contradiction`, `5` `source_restricted`, `5` `counterfactual`.
- **Run IDs & Persisted Artifacts**:
  - Offline experiments: `evaluation/results/q05-offline-eval/{results.json, results.csv, summary.json, metadata.json}`
  - Live Ollama experiments: `evaluation/results/q05-live-eval/{results.json, results.csv, summary.json, metadata.json}`

---

## 2. Identical-Workload Profiling Comparison (Pre-Q-05 vs. Post-Q-05.1)

To ensure an apples-to-apples comparison, the **identical pre-Q-05 workload** (`populate_repository`, `NQC-50` first 20 `success` queries x 5 = `100` deterministic queries, `100` warm plan-cache queries, `20` ablation calls) was re-executed under **both** identical `cProfile + tracemalloc` instrumentation and clean unprofiled 5-trial timing:

### 2.1 Matched `cProfile` + `tracemalloc` Instrumentation Comparison

| Identical `cProfile + tracemalloc` Metric | Pre-Q-05 Baseline | Post-Q-05.1 (`af1677b`) | Observed Change |
| --- | --- | --- | --- |
| `populate_repository` | `23.832 ms` | `52.471 ms` *(with index maintenance)* | `+28.6 ms` upfront build |
| `100` deterministic queries (`cache_policy='disabled'`) | `1115.637 ms` (`11.156 ms/q`) | **`387.755 ms`** (`3.878 ms/q`) | **`2.88x` faster** |
| Python function calls (`100` deterministic queries) | `801,044` calls | **`171,874` calls** | **`4.66x` fewer calls** |
| `EntityAnchorResolver.resolve_all` (`100` calls cumtime) | `553 ms` | **`134 ms`** | **`4.13x` faster** |
| `BoundedReasoningEngine.execute_query` (`60` calls cumtime) | `452 ms` | **`111 ms`** | **`4.07x` faster** |
| `100` warm plan-cache queries | `1473.092 ms` (`14.731 ms/q`) | **`64.899 ms`** (`0.649 ms/q`) | **`22.7x` faster** |
| `20` counterfactual ablation calls | `285.368 ms` | **`28.802 ms`** | **`9.91x` faster** |
| `tracemalloc` current / peak traced Python memory | `813.5 / 1166.6 KB` | `1053.4 / 1308.4 KB` | `+141.8 KB` peak for indexes |

### 2.2 Unprofiled 5-Trial Execution Timings (Separated from Profiler Overhead)
Measured on the identical 100-query `NQC-50` workload **without** `cProfile` or `tracemalloc` active (`5` repeated trials):
- **`100` deterministic queries (`cache_policy='disabled'`)**: median **`71.890 ms`** (`0.719 ms/q`), mean `76.141 ms`
- **`100` warm plan-cache queries**: median **`32.138 ms`** (`0.321 ms/q`), mean `41.876 ms`
- **`20` counterfactual ablation calls**: median **`8.833 ms`** (`0.442 ms/ablation`), mean `11.897 ms`

---

## 3. Distinct-Query Knowledge Reuse (`NAP-60` Offline Experiment, `q05-offline-eval`)

All 60 **distinct** questions in `NAP-60` executed with answer caching OFF (`55` NL questions + `5` symbolic counterfactual questions). Two paraphrased questions (`NAP-038`, `NAP-039`) intentionally lie outside deterministic grammar (`requires_llm_count=2`) and require ASQC LLM compilation (`0` offline LLM calls reported):

| Condition | Exact Match (NL `n=55`) | Overall Acc (`n=60`) | Det. 0-LLM Cov. | Template Reuse Hits | Plan Cache Hits | LLM Calls | Median (ms) | Mean (ms) | P95 (ms) | Total (ms) | Throughput (qps) | ms / Correct |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `D_noesis_no_plan_cache` (Symbolic KG only) | `0.9636` (`53/55`) | `0.9667` (`58/60`) | `0.9636` (`53/55`) | `0` (`0.0%`) | `0` (`0.0%`) | `0` | `1.058` | `1.650` | `3.667` | `98.970` | `606.24` | `1.706` |
| `E_noesis_template_reuse` (Exact cache OFF) | `0.9636` (`53/55`) | `0.9667` (`58/60`) | `0.9636` (`53/55`) | **`17`** (`30.91%`) | `0` (`0.0%`) | `0` | `0.700` | `1.487` | `4.316` | `89.241` | `672.34` | `1.539` |
| `E_noesis_warm_caches` (Exact + Template ON) | `0.9636` (`53/55`) | `0.9667` (`58/60`) | `0.0000` (`0/55`) | `0` (`0.0%`) | **`53`** (`96.36%`) | `0` | `1.432` | `2.138` | `5.494` | `128.283` | `467.72` | `2.212` |

**Interpretation**: Without answer caching or exact-question caching (`D_noesis_no_plan_cache`), NOESIS resolves `53/55` distinct NL questions and `5/5` counterfactual questions (`58/60 = 96.67%`) deterministically using `0` LLM calls in `98.970 ms` total (`606.24 qps`). Structural template reuse (`E_noesis_template_reuse`) safely rebinds `17/55` (`30.91%`) distinct-entity questions while verifying intent, entity types, polarity, temporal, and source constraints.

---

## 4. Bounded Live Comparison: Evaluated BM25 RAG vs. NOESIS (`q05-live-eval`, `qwen3:4b`)

*Scope Note*: Findings below compare NOESIS against our evaluated **Okapi BM25 (`k1=1.5, b=0.75`, top-4 documents) + `qwen3:4b` JSON schema baseline** on identical corpus texts (`DOC_001`..`DOC_015`); they do not generalize to all possible RAG architectures (such as specialized graph-RAG, agentic multi-step RAG, or frontier cloud models).

### 4.1 Cold vs. Warm Extraction & BM25 Indexing Cost
- **BM25 Index Construction ($I_R$, 15 docs)**: `4.489 ms`
- **NOESIS Cold Live Extraction (3 core docs `DOC_001`–`DOC_003`, isolated `ExtractionCache`)**: `166,834.44 ms` (`55,611.48 ms/doc` mean, including `24,774.42 ms` initial `qwen3:4b` model load into `2,319 MiB` VRAM, `3` LLM calls, `2,185` prompt tokens, `2,039` completion tokens)
- **NOESIS Warm `ExtractionCache` Re-Ingestion (same 3 docs into fresh graph)**: `535.13 ms` (**311.8x faster**, `0` LLM calls)
- **Extrapolated 15-doc Cold Ingestion ($I_N$)**: `834,172.20 ms` (`15 × 55,611.48 ms/doc`, projected)

### 4.2 Query Execution Quality & Latency Comparison

| System Condition | Eval Scope | Exact Match | Unsupported Capabilities (Reported Separately) | Total LLM Calls | Template Reuse Hits | Mean Latency (ms) | Median Latency (ms) | ms / Correct Answer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `A_bm25_rag` (Okapi BM25 top-4 + `qwen3:4b` JSON) | `8` supported (`2` unsupported) | **`1.0000`** (`8/8`) | **`2`** (`NAP-051` doc exclusion, `NAP-056` counterfactual) | `8` | `0` | `2,310.02` | `2,332.70` | `2,310.02` |
| `B_noesis_asqc` (on same `8` RAG-supported) | `8` matched | **`1.0000`** (`8/8`) | `0` | **`1`** | **`1`** (`NAP-039` from `NAP-038`) | **`862.96`** | **`28.71`** | **`862.96`** |
| `B_noesis_asqc` (all `10` matched queries) | `10` total | **`1.0000`** (`10/10`) | `0` | **`1`** | `1` | — | — | — |
| `C_noesis_no_det_routing` (3 NL queries) | `3` subset | `1.0000` (`3/3`) | `0` | `3` | `0` | `6,999.18` | — | `6,999.18` |

---

## 5. Break-Even Analysis ($T_N(Q)$ vs. $T_R(Q)$)

Let $T_N(Q) = I_N + \sum_{i=1}^{Q} q_{N,i}$ and $T_R(Q) = I_R + \sum_{i=1}^{Q} q_{R,i}$:

| Checkpoint | $T_R(Q)$ BM25 RAG (ms) | $T_N(Q)$ Pre-Built / Warm Cache 3-Doc (ms) | $T_N(Q)$ Measured 3-Doc Cold $I_N$ (ms) | $T_N(Q)$ Extrapolated 15-Doc Cold $I_N$ (ms) |
| --- | --- | --- | --- | --- |
| $Q = 1$ | `2,443.88` | `750.6` (`535 + 215`) | `167,049.94` | `834,387.70` |
| $Q = 5$ | `11,651.25` | `6,660.3` (`535 + 6,125`) | `172,959.63` | `840,297.39` |
| $Q = 8$ (end of observed live RAG budget) | `18,484.62` | `7,438.8` | `173,738.12` | `841,075.88` |
| **Observed Break-Even ($Q \le 8$)** | — | **Observed at $Q = 1$** | **Not observed** ($Q > 8$) | **Not observed** ($Q > 8$) |
| **Projected Estimate ($Q^*$)** *(assumes constant `862.96` vs `2,310.02 ms/q`)* | — | — | **$Q^* = 116$** queries *(projected estimate)* | **$Q^* = 577$** queries *(projected estimate)* |

---

## 6. Incremental Update & Cache Invalidation Experiment (`q05-offline-eval`)

Adding `INC_DOC_3` (supporting evidence + new `EMPLOYED_BY`/`DEVELOPED` chain + opposing `FOUNDED` negation + `2024` temporal claim) to an existing 2-document KG:
- **Initial Ingestion (2 docs)**: `25.056 ms`
- **Incremental Update (`INC_DOC_3`)**: **`11.151 ms`** (`reused_entities=5`, `new_entities=2`, `new_claims=3`, `updated_claims=1`, `evidence_added=4`, `contradictions_flagged=1`)
- **Revision Transition**: `e5_c4_ev4_d2_dep6_ct0` -> `e7_c8_ev8_d3_dep11_ct1`
- **Stale Cache & Answer Integrity**: `pre_update_cache_hit_confirmed=True`, `post_update_stale_cache_invalidated=True`, `q1` (`success` -> `contradiction_detected`), `q2` (`[]` -> `['Hyperion Kernel']`), `q3` (`[]` -> `['Northern AI Labs']`), `all_conclusions_updated_correctly=True`.

---

## 7. Controlled Synthetic Scalability (`100` to `10,000` Claims, `~3.0` Branching Factor)

Measured over isolated synthetic oracle graphs (excluding LLM extraction cost):

| Claims | Entities | Docs | Init (ms) | Graph Mem (KB) | Process RSS (MB) | Cold ER Index (ms) | Warm Indexed ER (ms) | 1-Hop (ms) | 3-Hop (ms) | 5-Hop (ms) | Contradictions (ms) | Ablation (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `100` | `33` | `5` | `13.61` | `333.12` | `46.988` | `3.551` | `0.153` | `3.750` | `6.290` | `20.296` | `0.004` | `1.908` |
| `500` | `166` | `20` | `49.63` | `1,608.67` | `50.582` | `18.451` | `0.218` | `3.878` | `15.969` | `34.519` | `0.009` | `2.343` |
| `1,000` | `333` | `40` | `104.35` | `3,265.29` | `56.191` | `31.996` | `0.422` | `3.730` | `16.665` | `55.503` | `0.021` | `2.385` |
| `5,000` | `1,666` | `60` | `552.45` | `16,181.77` | `81.617` | `252.440` | `3.365` | `7.876` | `52.075` | `122.709` | `0.088` | `6.527` |
| `10,000` | `3,333` | `60` | `1,507.61` | `30,980.89` | `129.801` | `400.852` | `7.187` | `10.967` | `93.980` | `273.490` | `0.225` | `11.471` |

---

## 8. Post-Q-05.1 Regression Gate

| Verification Suite | Outcome | Exact Metrics |
| --- | --- | --- |
| `pytest backend/tests -v` | **`142 passed`** (`0` failed, `0` skipped) | Includes all 9 tests in `backend/tests/test_performance_q05.py` |
| `ruff check backend evaluation scripts` | **`All checks passed!`** | Clean |
| `NVS-100` structured (`post-q05-nvs100-regression`) | `100/100` completed | EM `0.97` (`97/100`), Entity F1 `0.9794`, Abstention `0.97`, Mean latency `1.6476 ms` |
| `NQC-50` offline (`post-q05-nqc50-regression`) | `50/50` completed | `B_asqc_det_and_llm_repair` EM `0.98`, Det routing `0.94`, False Gap `0.0` |
| `NEI-40` (`post-q05-nei40-regression`) | `40/40` completed | Contradiction F1 `1.0`, Eligibility `40/40`, Group ablation `4/4`, Critical source `20/21`, Median latency `0.971 ms` |
| Frontend compatibility (`npm.cmd run build`) | **`tsc && vite build` exited `0`** | `git diff --name-only 52a5838 -- frontend/` empty |

---

## 9. Reproduction Commands

```powershell
python -m pytest backend/tests -v --tb=short
python -m ruff check backend evaluation scripts
python evaluation/performance_eval.py --mode offline --output q05-offline-eval
python evaluation/performance_eval.py --mode live --live-budget 10 --output q05-live-eval
python evaluation/run_benchmark.py --system noesis --mode structured --split all --experiment-id post-q05-nvs100-regression
python evaluation/query_eval.py --mode offline --output post-q05-nqc50-regression
python evaluation/evidence_eval.py --output post-q05-nei40-regression
```
