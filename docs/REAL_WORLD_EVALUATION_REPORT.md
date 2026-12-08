# NOESIS Real-World Generalization Evaluation Report (R-01)

> **Experimental Integrity Statement**: Every metric, error count, token count, latency, and diagnostic in this report is taken directly from persisted run artifacts under [`evaluation/results/r01-real-world-eval/`](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/evaluation/results/r01-real-world-eval/) without post-hoc tuning, cherry-picking, or modification to frozen NOESIS extraction, query, or reasoning code.

---

## 1. Frozen Baseline, Provenance & Methodology

- **Frozen Architecture Commit**: `48bd12e6c014f3dc51d62e9d19d238802ccbd942` (`48bd12e`, branch `feat/intelligence-quality`)
- **Benchmark Commit**: `efa5553` ([`datasets/benchmarks/nrw60.json`](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/datasets/benchmarks/nrw60.json), [`datasets/real_world/reference_annotations.json`](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/datasets/real_world/reference_annotations.json), [`docs/REVIEW_PACKAGE_NRW60.md`](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/docs/REVIEW_PACKAGE_NRW60.md))
- **Evaluation Harness Commit**: `77fc5aa2c66744aef1869820271db4627e9c2893` ([`evaluation/real_world_eval.py`](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/evaluation/real_world_eval.py))
- **Runtime Configuration**: Local Ollama `qwen3:4b` (digest `359d7dd4bcdab3d86b87d73ac27966f4dbb9f5efdfcc75d34a8764a09474fae7`), `num_ctx=2048`, `OLLAMA_MAX_GENERATED_TOKENS=1024`, `temperature=0.0`, `think=false`, `OLLAMA_CONCURRENCY=1`, `timeout=180.0s`, zero paid APIs.
- **Dataset SHA-256 Checksums**:
  - `datasets/real_world/source_manifest.json`: `31b4d8341831313c459b11757923df8bbb50e4ef257ca21f9e859f376d9662d8`
  - `datasets/real_world/reference_annotations.json`: `b68b52a377de6e0cd3e45850cf6b7096433ae022455fd2106e6ac387b4d3b804`
  - `datasets/benchmarks/nrw60.json`: `eaee883e5e7e8c1fc32145100021cc72f95f53e37dff8abb2c34d82db34f3180`
- **Authentic Corpus & Separation**: 15 Wikimedia CC BY-SA 4.0 encyclopedic excerpts across 3 unseen domains (`scientific`: `SCI_001`–`SCI_005`; `corporate`: `CORP_001`–`CORP_005`; `technology`: `TECH_001`–`TECH_005`), completely disjoint from the development corpus (`datasets/real/` `PAPER_001`–`006`).
- **Reference Annotation Disclosure**: Reference graphs (`72` entities, `63` claims, `67` verbatim spans verified with `Document.raw_text[start:end] == quote`) are explicitly tagged `agent_authored_reference` (`human_validated: false`), authored directly from source texts prior to NOESIS execution. An unvalidated audit package is preserved at [`docs/REVIEW_PACKAGE_NRW60.md`](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/docs/REVIEW_PACKAGE_NRW60.md) for R-03 review.
- **Natural Contradiction Shortfall Disclosure**: Zero genuine inter-document or intra-document conflicting factual assertions occurred naturally across the 15 Wikipedia excerpts (shortfall = `4` vs protocol target `4`; temporal discontinuation of RISpec in `CORP_004` and UPenn grant rejection in `SCI_005` do not create opposing AFFIRMED/NEGATED pairs over the same assertion). Rather than inventing synthetic contradictions, all 4 slots were reallocated pre-execution to `direct` (`16`), `two_hop` (`13`), `three_hop` (`10`), `temporal` (`6`), `verification` (`6`: 4 positive + 2 negative), `source_ablation` (`5`), `contradiction` (`0`), and `abstain_unanswerable` (`4`) across `23` corporate, `22` scientific, and `15` technology questions (`N = 60`).
- **Clustering Note**: Wilson 95% score intervals treat `NRW-60` items as reference trials; items share `15` source documents and cross-document hubs, so observations are clustered rather than strictly i.i.d.

---

## 2. Primary Quantitative Results: Condition A (Oracle) vs Condition B (Extracted)

### 2.1 Overall Comparison

| Metric | Condition A: Oracle Graph | Condition B: Extracted Graph (Primary) |
| --- | --- | --- |
| **NRW-60 Exact Match** | **`20/60` (`33.33%`)** | **`3/60` (`5.00%`)** |
| Wilson 95% Score CI | `[0.2273, 0.4594]` | `[0.0171, 0.1370]` |
| Mean Answer F1 | `0.3333` | `0.0500` |
| Abstention Accuracy (`abstain_unanswerable`, `n=4`) | `4/4` (`100.00%`) | `3/4` (`75.00%`) |
| Answered Provenance Quote Integrity | `16/16` (`100.00%`) | `0/0` (`N/A`; 0 answered) |
| Zero-LLM-Call Query Rate | `37/60` (`61.67%`) | `36/60` (`60.00%`) |
| Query LLM Calls / Prompt / Completion Tokens | `27` / `14,054` / `2,207` | `44` / `23,826` / `3,827` |
| Median Query Latency (Mean) | `12.95 ms` (`2,846.39 ms`) | `4,090.04 ms` (`6,357.41 ms`) |

### 2.2 Breakdown by Question Category

| Category (`n`) | Condition A Hits (Acc) | Condition A 95% CI | Condition B Hits (Acc) | Condition B 95% CI |
| --- | --- | --- | --- | --- |
| `direct` (`16`) | `7/16` (`43.75%`) | `[0.2310, 0.6682]` | `0/16` (`0.00%`) | `[0.0000, 0.1936]` |
| `two_hop` (`13`) | `2/13` (`15.38%`) | `[0.0433, 0.4223]` | `0/13` (`0.00%`) | `[0.0000, 0.2281]` |
| `three_hop` (`10`) | `0/10` (`0.00%`) | `[0.0000, 0.2775]` | `0/10` (`0.00%`) | `[0.0000, 0.2775]` |
| `temporal` (`6`) | `2/6` (`33.33%`) | `[0.0968, 0.7000]` | `0/6` (`0.00%`) | `[0.0000, 0.3903]` |
| `verification` (`6`) | `3/6` (`50.00%`) | `[0.1876, 0.8124]` | `0/6` (`0.00%`) | `[0.0000, 0.3903]` |
| `source_ablation` (`5`) | `2/5` (`40.00%`) | `[0.1176, 0.7693]` | `0/5` (`0.00%`) | `[0.0000, 0.4345]` |
| `abstain_unanswerable` (`4`) | `4/4` (`100.00%`) | `[0.5101, 1.0000]` | `3/4` (`75.00%`) | `[0.3006, 0.9544]` |

### 2.3 Breakdown by Domain

| Domain (`n`) | Condition A Hits (Acc) | Condition B Hits (Acc) | Condition B Claim Recall |
| --- | --- | --- | --- |
| `scientific` (`22`) | `10/22` (`45.45%`) | `2/22` (`9.09%`) | `0/25` (`0.00%`) |
| `corporate` (`23`) | `6/23` (`26.09%`) | `0/23` (`0.00%`) | `0/26` (`0.00%`) |
| `technology` (`15`) | `4/15` (`26.67%`) | `1/15` (`6.67%`) | `0/16` (`0.00%`) |

*(Note: Document-level expected claim sum = `25 + 26 + 16 = 67` due to cross-document evidence spans across `63` distinct claims.)*

---

## 3. Research Question Analysis (RQ1–RQ5)

### RQ1: Real-World Extraction Fidelity (Condition B Ingestion Audit)
AECE failed to generalize from sparse benchmark passages (`NEX-30`) to dense encyclopedic prose under its frozen local inference budget:
- **14 of 15 documents failed ingestion with token-limit truncation**: Every document in `SCI_001`–`SCI_005`, `CORP_001`–`CORP_005`, and `TECH_001`–`TECH_004` consumed `750`–`1,065` prompt tokens and hit the hard generation cap of **`1,024` completion tokens** (`OLLAMA_MAX_GENERATED_TOKENS=1024`, `num_ctx=2048`), raising `LLMInferenceError: Ollama generation truncated due to context window or token limit (done_reason='length')`. Because `ingest_document_into_graph` performs single-pass full-chunk JSON extraction with no adaptive sub-chunking or budget backoff, fail-closed truncation aborted ingestion for 14/15 documents (`0` claims, `0` entities).
- **1 of 15 documents completed extraction (`TECH_005` *Kubernetes*)**: Consumed `823` prompt and `837` completion tokens (`60.89s`), extracting `10` entities (`Google`, `Kubernetes`/`K8s`, `containerd`, `CRI-O`, `Cloud Native Computing Foundation`, `kubeadm`, `kubectl`, `REST-based API`, etc.; corpus Entity Precision `0.5000`, Recall `0.0694`, **Entity F1 `0.1220`**) and proposing `7` candidate claims plus `1` unsupported claim with exact source quotes.
- **100% claim rejection on `TECH_005`**: All `7` candidate claims were rejected at `evidence_integrity_gate` with `UNSUPPORTED_PREDICATE`:
  - Passive-voice inversion on `"Originally designed by Google"` produced `Kubernetes FOUNDED Google` (inverted subject/object + wrong predicate).
  - Predicate confusion on `"It works with various container runtimes, such as containerd and CRI-O"` produced `Kubernetes DEVELOPED containerd/CRI-O` instead of `USES`.
  - Over-broad ontology forcing on trademark ownership (`EMPLOYED_BY CNCF`) and adoption location (`LOCATED_IN clouds and data centers`).
- Total ingestion cost across all 15 documents: `15` LLM calls, `13,101` prompt tokens, `15,173` completion tokens, `1,097,188.29 ms` (`73.15s` mean/document).

### RQ2: End-to-End Question Answering vs Oracle Graph
Comparing Condition B (`3/60`, `5.00%`) against Condition A (`20/60`, `33.33%`) cleanly isolates **two independent architectural bottlenecks**:
1. **Extraction bottleneck (`33.33%` -> `5.00%`)**: In Condition B, only the `3` corpus-absent unanswerable queries (`NRW-057`, `NRW-059`, `NRW-060`) succeeded via `EntityNotFoundError` fail-closed abstention; `NRW-058` failed query compilation due to Ollama inference/planning error on the near-empty graph. Across `57` failures, earliest contributors were `INFRASTRUCTURE_FAILURE` (`55`) and `RELATIONSHIP_EXTRACTION` (`2`: `NRW-015` and `NRW-028`, whose entities *were* extracted from `TECH_005` without surviving claims).
2. **Oracle query compilation & evidence-classification bottleneck (`40/60` misses in Condition A)**: Even with a verified 72-entity, 63-claim Oracle graph, Condition A achieved only `33.33%` (`2/13` on 2-hop, `0/10` on 3-hop, `7/16` on direct):
   - *Type over-constraint in ASQC*: Interrogative `"Who ...?"` coerced `target_type='PERSON'` / `return_type='PERSON'`, pruning corporate developers (`DeepMind` in `NRW-001`, `Meta Platforms` in `NRW-013`, `Nvidia` in `NRW-014`) and creating conflicting step/return types (`NRW-007` Pixar: step `ORGANIZATION` vs return `PERSON`). Similarly `"What dataset ...?"` (`NRW-002`) forced `target_type='TECHNOLOGY'` against `PROJECT` (`Big Fantastic Database`).
   - *Multi-hop collapsing & direction flips*: Multi-hop questions frequently compiled to 1-hop plans (`NRW-018`, `NRW-020`), failed schema/type validation (`NRW-025`, `NRW-037`), or inverted acquisition direction (`NRW-040`).
   - *Query-time evidence classifier false negatives & false negations*: On `NRW-009` / `NRW-027` / `NRW-047` / `NRW-055` (`Roche ACQUIRED Genentech`), `classify_evidence_record` flagged the valid `CORP_005` quote (`"buying all remaining shares it did not already control"`) as `OPPOSING` (`modality='negated'`) solely due to `"did not"` appearing in the relative clause! Meanwhile on `NRW-053` (`SCI_003`/`SCI_004` Nobel co-award quotes), valid `"with Emmanuelle Charpentier"` / `"along with Jennifer Doudna"` quotes were marked `INSUFFICIENT` (`relation_cue_present=False`) because the `COLLABORATED_WITH` lexical cue dictionary missed joint-award phrasing.

### RQ3: Provenance & Quotation Integrity
- **Condition A**: `16/16` (`100.00%`) answered queries mapped every hop to valid verbatim spans (`raw_text[start:end] == quote`) and exact source documents.
- **Condition B**: `0` affirmative answers were returned (`answered_total=0`); strict fail-closed integrity gates successfully blocked corrupted or schema-invalid triples (`7/7` candidate claims in `TECH_005` blocked rather than emitting ungrounded answers). Noticeably, validator strictness also rejected zero false positives (`precision_false_claims=0` accepted).

### RQ4: Epistemic Safety, Conflicts & Counterfactuals
- **Unanswerable Abstention**: `4/4` (`100%`) in Condition A (including the three adversarial corpus-present entity traps: `Nvidia-Arm` acquisition `NRW-058`, `TensorFlow` developer `NRW-059`, and `Moderna` founder `NRW-060`); `3/4` (`75%`) in Condition B (where `NRW-058` hit an Ollama planning error rather than clean `insufficient_evidence` or `EntityNotFoundError`, without fabricating any answer).
- **Source Ablation**: `2/5` (`40%`) in Condition A — single-source ablations `NRW-052` (*Isomorphic Labs*) and `NRW-056` (*Linux kernel*) properly transitioned from `success` to `insufficient_evidence`, whereas `NRW-053` failed baseline evidence classification (`relation_cue_present=False`), `NRW-054` failed baseline type conflict (`Pixar`), and `NRW-055` failed baseline false-negation (`"did not already control"`).
- **Natural Contradictions**: `0` evaluated (explicit pre-execution shortfall of `4` disclosed in Section 1).

### RQ5: Cross-Domain Amortization
- Under Condition A, **`37/60` (`61.67%`)** of `NRW-60` queries executed with **zero LLM calls** via deterministic/cached planning (`median latency 12.95 ms`), whereas queries falling back to LLM synthesis/repair drove mean latency to `2,846.39 ms` (`27` LLM calls total; several `qwen3:4b` fallback/repair calls encountered transient HTTP 500 or schema validation errors). Under Condition B, `36/60` (`60.00%`) queries incurred zero LLM calls primarily due to early `EntityNotFoundError` exits on the near-empty graph (`44` fallback LLM calls on remaining questions; median `4,090.04 ms`).

---

## 4. Regression & Verification Summary

Executed post-evaluation on branch `feat/intelligence-quality`:
- `python -m pytest backend/tests -q --tb=short`: **`142 passed, 5 warnings in 7.39s`**
- `python -m ruff check backend evaluation scripts`: **`All checks passed!`**

---

## 5. Key Diagnostic Priorities for Future Research (Out of Scope for Frozen R-01)

1. **Sentence/Sub-Chunk Windowing & Output Budget Control**: Dense real-world prose saturates `OLLAMA_MAX_GENERATED_TOKENS=1024` in one pass; AECE requires sentence-group splitting or iterative extraction fallback when `done_reason='length'` occurs.
2. **Passive-Voice & Predicate Calibration**: Improve local 4B model extraction precision on passive constructions (`"designed by Google"`) and ontology predicate alignment (`USES` vs `DEVELOPED`) without relaxing quotation integrity.
3. **ASQC Entity-Type Unconstraint & Multi-Hop Fidelity**: Avoid hardcoding `PERSON` on `"Who ...?"` when organizations act as agents (`DEVELOPED`, `ACQUIRED`, `FUNDED`), and expand deterministic/hybrid multi-hop templates.
4. **Scoped Clause-Aware Negation & Broader Relation Cues**: Replace raw substring negation checks (`"did not"` in `"shares it did not already control"`) with clause-scoped polarity analysis in `classify_evidence_record`.
