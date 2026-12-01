# NOESIS Performance & Intelligence Amortization Evaluation (Q-05)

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

## 2. Pre- vs. Post-Optimization Profiling Comparison

Targeted optimizations driven by `cProfile` (see [INTELLIGENCE_AMORTIZATION.md](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/docs/INTELLIGENCE_AMORTIZATION.md)):

| Microbenchmark | Pre-Q-05 Baseline | Post-Q-05 Optimized | Observed Change |
| --- | --- | --- | --- |
| `100` deterministic NL queries (`cProfile` un-cached workload / `NVS` 20x5) | `1115.637 ms` (`11.156 ms/q`) | `296.244 ms` (`2.962 ms/q`) | **3.77x faster** |
| `20` full counterfactual + minimal-set ablations | `285.368 ms` | `108.833 ms` | **2.62x faster** |
| `10,000`-claim synthetic `1-hop` traversal (before vs. after lazy path-scoped dependency clustering) | `13,874.835 ms` | `21.596 ms` | **642.5x faster** |

Key optimizations applied strictly from profiling evidence:
1. Pre-compiled revision-keyed index + substring prefiltering in `EntityAnchorResolver` (eliminating `56,530` redundant `re.sub` calls per 100 queries).
2. `O(1)` canonical/alias/normalized entity indexes, `(entity, predicate)` directional adjacency sets, `predicate_to_claims`, `document_to_claims`, and `contradiction_adjacency` in `InMemoryGraphRepository`.
3. Path-scoped dependency analysis + revision-cached `classify_evidence_record` assessments in `BoundedReasoningEngine` (eliminating whole-corpus $O(|D|^2)$ scans on unrelated queries).
4. Predicate-indexed incremental contradiction detection in `EvidenceConstrainedExtractor` (checking only newly touched claims against same-predicate neighbors).

---

## 3. Distinct-Query Knowledge Reuse (`NAP-60` Offline Experiment, `q05-offline-eval`)

All 60 **distinct** questions in `NAP-60` executed without answer caching (`55` NL questions + `5` symbolic counterfactual questions). Two paraphrased questions (`NAP-038`, `NAP-039`) intentionally lie outside deterministic grammar (`requires_llm_count=2`) and require ASQC LLM compilation (`0` offline LLM calls reported):

| Condition | Exact Match (NL `n=55`) | Overall Acc (`n=60`) | Det. 0-LLM Cov. | Template Reuse Hits | Plan Cache Hits | LLM Calls | Median (ms) | Mean (ms) | P95 (ms) | Throughput (qps) | ms / Correct |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `D_noesis_no_plan_cache` (Symbolic KG only) | `0.9636` (`53/55`) | `0.9667` (`58/60`) | `0.9636` (`53/55`) | `0` (`0.0%`) | `0` (`0.0%`) | `0` | `5.056` | `6.400` | `18.299` | `156.24` | `6.621` |
| `E_noesis_template_reuse` (Exact cache OFF) | `0.9636` (`53/55`) | `0.9667` (`58/60`) | `0.9636` (`53/55`) | **`17`** (`30.91%`) | `0` (`0.0%`) | `0` | `4.764` | `10.305` | `19.292` | `97.04` | `10.660` |
| `E_noesis_warm_caches` (Exact + Template ON) | `0.9636` (`53/55`) | `0.9667` (`58/60`) | `0.0000` (`0/55`) | `0` (`0.0%`) | **`53`** (`96.36%`) | `0` | `6.321` | `13.380` | `46.888` | `74.74` | `13.842` |

**Interpretation**: Even with **both** exact query-plan caching and answer caching disabled (`D_noesis_no_plan_cache`), NOESIS resolves `53/55` distinct NL questions and `5/5` counterfactual questions (`58/60 = 96.67%`) deterministically using zero LLM calls in `5.056 ms` median (`384.029 ms` cumulative for 60 investigations). Adding structural template reuse (`E_noesis_template_reuse`) captures `17/55` (`30.91%`) distinct-entity question rebindings separately from exact cache hits.

---

## 4. Bounded Live Comparison: Fair BM25 RAG vs. NOESIS (`q05-live-eval`, `qwen3:4b`)

Using 10 matched distinct questions from `NAP-60` on identical source documents (`DOC_001`..`DOC_015`), equal `num_ctx=2048`, `temperature=0.0`, and structured JSON entity extraction (`{"entities": [...]}`) for BM25 RAG (Okapi `k1=1.5, b=0.75`, top-4 docs):

### 4.1 Cold vs. Warm Extraction & RAG Indexing Cost
- **BM25 Index Construction ($I_R$, 15 docs)**: `4.489 ms`
- **NOESIS Cold Live Extraction (3 core docs `DOC_001`–`DOC_003`, isolated `ExtractionCache`)**: `166,834.44 ms` (`55,611.48 ms/doc` mean, including `24,774.42 ms` initial `qwen3:4b` model load into `2,319 MiB` VRAM, `3` LLM calls, `2,185` prompt tokens, `2,039` completion tokens)
- **NOESIS Warm `ExtractionCache` Re-Ingestion (same 3 docs into fresh graph)**: `535.13 ms` (**311.8x faster**, `0` LLM calls)
- **Extrapolated 15-doc Cold Ingestion ($I_N$)**: `834,172.20 ms` (`15 × 55,611.48 ms/doc`, projected)

### 4.2 Query Execution Quality & Latency Comparison

| System Condition | Eval Scope | Exact Match | Unsupported Capabilities (Reported Separately) | Total LLM Calls | Template Reuse Hits | Mean Latency (ms) | Median Latency (ms) | ms / Correct Answer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `A_bm25_rag` (`qwen3:4b` JSON + BM25 top-4) | `8` supported (`2` unsupported) | **`1.0000`** (`8/8`) | **`2`** (`NAP-051` doc exclusion, `NAP-056` counterfactual) | `8` | `0` | `2,310.02` | `2,332.70` | `2,310.02` |
| `B_noesis_asqc` (on same `8` RAG-supported) | `8` matched | **`1.0000`** (`8/8`) | `0` | **`1`** | **`1`** (`NAP-039` from `NAP-038`) | `862.96` | **`28.71`** | **`862.96`** |
| `B_noesis_asqc` (all `10` matched queries) | `10` total | **`1.0000`** (`10/10`) | `0` | **`1`** | `1` | — | — | — |
| `C_noesis_no_det_routing` (3 NL queries) | `3` subset | `1.0000` (`3/3`) | `0` | `3` | `0` | `6,999.18` | — | `6,999.18` |

Notice on `NAP-038` (`"Which researchers were involved in Project Aegis?"`) -> `NAP-039` (`"Which researchers were involved in Project Orion?"`): ASQC invoked `qwen3:4b` once on `NAP-038`, validated the plan, stored the typed structural template, and **reused it on `NAP-039` with 0 LLM calls** while returning `100%` exact match (`['Dr. Valeria Moretti']`).

---

## 5. Break-Even Analysis ($T_N(Q)$ vs. $T_R(Q)$)

Let $T_N(Q) = I_N + \sum_{i=1}^{Q} q_{N,i}$ and $T_R(Q) = I_R + \sum_{i=1}^{Q} q_{R,i}$:

| Checkpoint | $T_R(Q)$ BM25 RAG (ms) | $T_N(Q)$ Pre-Built / Warm Cache 3-Doc (ms) | $T_N(Q)$ Measured 3-Doc Cold $I_N$ (ms) | $T_N(Q)$ Extrapolated 15-Doc Cold $I_N$ (ms) |
| --- | --- | --- | --- | --- |
| $Q = 1$ | `2,443.88` | `750.6` (`535 + 215`) | `167,049.94` | `834,387.70` |
| $Q = 5$ | `11,651.25` | `6,660.3` (`535 + 6,125`) | `172,959.63` | `840,297.39` |
| $Q = 8$ (end of observed live RAG budget) | `18,484.62` | `7,438.8` | `173,738.12` | `841,075.88` |
| **Observed Break-Even ($Q \le 8$)** | — | **Reached at $Q = 1$** | **Not reached** ($Q > 8$) | **Not reached** ($Q > 8$) |
| **Projected Break-Even ($Q^*$)** *(under constant per-query rates `862.96` vs `2,310.02 ms/q`)* | — | — | **$Q^* = 116$** queries *(projected)* | **$Q^* = 577$** queries *(projected)* |

**Scientific Honesty Note**: Because cold neural document extraction costs `~55.6s/doc` on `qwen3:4b` (`4 GB` RTX 2050 VRAM), NOESIS **does not** break even on total wall-clock time within 8 live cold-corpus queries. Amortization pays off cleanly either (a) beyond **~116–577 investigations** over a persistent corpus, or (b) **immediately ($Q = 1\text{–}5$)** when querying a pre-constructed KG, re-ingesting via `ExtractionCache` (`535 ms`), or executing capability classes impossible in BM25 RAG (deterministic multi-hop provenance, exclusion filtering, and counterfactual ablation).

---

## 6. Incremental Update & Cache Invalidation Experiment

Adding `INC_DOC_3` (supporting evidence + new `EMPLOYED_BY`/`DEVELOPED` chain + opposing `FOUNDED` negation + `2024` temporal claim) to an existing 2-document KG:
- **Initial Ingestion (2 docs)**: `75.569 ms`
- **Incremental Update (`INC_DOC_3`)**: **`18.671 ms`** (`reused_entities=5`, `new_entities=2`, `new_claims=3`, `updated_claims=1`, `evidence_added=4`, `contradictions_flagged=1`)
- **Revision Advancement**: `e5_c4_ev4_d2_dep6_ct0` -> `e7_c8_ev8_d3_dep11_ct1`
- **Stale Cache Prevention & Answer Update**:
  - Pre-update exact plan cache hit verified (`pre_update_cache_hit_confirmed=True`).
  - Post-update query immediately invalidated stale plan (`post_update_stale_cache_invalidated=True`).
  - Query conclusions updated automatically: `q1` (`success` -> `contradiction_detected`), `q2` (`[]` -> `['Hyperion Kernel']`), `q3` (`[]` -> `['Northern AI Labs']`), `all_conclusions_updated_correctly=True`.

---

## 7. Controlled Synthetic Scalability (`100` to `10,000` Claims, `~3.0` Branching Factor)

Measured over isolated synthetic oracle graphs (excluding LLM extraction cost):

| Claims | Entities | Docs | Init (ms) | Graph Mem (KB) | Process RSS (MB) | Cold Entity Index (ms) | Warm Indexed ER (ms) | 1-Hop (ms) | 3-Hop (ms) | 5-Hop (ms) | Contradictions (ms) | Ablation (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `100` | `33` | `5` | `22.05` | `333.12` | `46.277` | `7.097` | `0.189` | `6.129` | `17.212` | `68.153` | `0.006` | `8.963` |
| `500` | `166` | `20` | `364.37` | `1,608.67` | `49.867` | `45.909` | `1.929` | `9.068` | `44.755` | `64.160` | `0.020` | `12.095` |
| `1,000` | `333` | `40` | `197.02` | `3,265.29` | `55.352` | `269.830` | `5.541` | `22.194` | `83.465` | `204.152` | `0.031` | `33.608` |
| `5,000` | `1,666` | `60` | `1,987.32` | `16,181.77` | `81.188` | `487.554` | `8.852` | `19.176` | `96.214` | `188.698` | `0.094` | `15.027` |
| `10,000` | `3,333` | `60` | `2,472.81` | `30,980.89` | `129.805` | `841.112` | `8.841` | `21.596` | `187.921` | `500.731` | `0.794` | `25.578` |

---

## 8. Post-Q-05 Regression & Compatibility Summary

| Verification Suite | Outcome | Key Metrics |
| --- | --- | --- |
| `pytest backend/tests -v` | **`141 passed`** (`0` failed, `0` skipped) | Includes 8 Q-05 regression tests in `test_performance_q05.py` |
| `ruff check backend evaluation scripts` | **`All checks passed!`** | Zero lint or import issues |
| `NVS-100` structured (`post-q05-nvs100-regression`) | `100/100` completed | EM `0.97` (`97/100`), Entity F1 `0.9794`, Abstention `0.97` |
| `NQC-50` offline (`post-q05-nqc50-regression`) | `50/50` completed | `B_asqc_det_and_llm_repair` EM `0.98`, Det routing `0.94`, False Gap `0.0` |
| `NEI-40` (`post-q05-nei40-regression`) | `40/40` completed | Contradiction F1 `1.0`, Eligibility `40/40`, Group ablation `4/4`, Critical source `20/21`, Median latency `1.747 ms` |
| Frontend compatibility (`npm.cmd run build`) | **`tsc && vite build` exited 0** | `git diff --name-only 52a5838 -- frontend/` empty |

---

## 9. Limitations & Threats to Validity
1. **Bounded Live Sample Size**: Live `qwen3:4b` comparisons executed `n=10` matched queries and `3` cold document extractions to respect hardware compute limits (`RTX 2050 4 GB`); break-even beyond $Q=8$ is explicitly **projected**, not measured.
2. **Neo4j Runtime**: `Neo4jGraphRepository` revision tracking and query contracts are unit-tested offline; live Neo4j Bolt runtime execution was not executed in this environment.
3. **Energy & Offline GPU Fallback**: CPU process time and `nvidia-smi` VRAM are measured where available (`N/A` reported on unavailable hosts); energy is never estimated from wall-clock latency.

## 10. Reproduction Commands

```powershell
python -m pytest backend/tests -v --tb=short
python -m ruff check backend evaluation scripts
python evaluation/performance_eval.py --mode offline --output q05-offline-eval
python evaluation/performance_eval.py --mode live --live-budget 10 --output q05-live-eval
python evaluation/run_benchmark.py --system noesis --mode structured --split all --experiment-id post-q05-nvs100-regression
python evaluation/query_eval.py --mode offline --output post-q05-nqc50-regression
python evaluation/evidence_eval.py --output post-q05-nei40-regression
```
