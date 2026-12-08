# NOESIS Intelligence Amortization Framework (Q-05)

## 1. Research Integrity Audit (Pre-Optimization)

Before optimizing performance, Q-05 audited two open methodological questions from Q-01–Q-04 without modifying frozen ground-truth datasets:

### 1.1 Contradiction Metric Discrepancy: `NEI-40` (`100%`) vs. `NVS-100` (`55%` Precision / `78.57%` Recall)
Persisted artifact inspection (`evaluation/results/post-q04-structured-regression/results.json` vs. `datasets/benchmarks/nvs100.json` and `datasets/synthetic/builder.py`) shows that all discrepancy originates from fixture scope, temporal semantics, and annotation definitions rather than contradiction-classifier regressions:

1. **9 False Positives in `NVS-100` (`NVS-001`, `NVS-016`, `NVS-031`, `NVS-034`, `NVS-044`, `NVS-055`, `NVS-068`, `NVS-086`, `NVS-088`)**:
   - `NVS-100` runs all 100 queries against one shared 59-claim corpus containing 4 planted contradiction pairs, including `(clm_92a5a86ec6ca3083: Dr. Alyssa Vance FOUNDED Cognitive Dynamics, affirmed 2022)` vs. `(clm_791714881279d4b6, negated 2022)` and `(Zurich vs. Bengaluru LOCATED_IN, 2023)`.
   - Every query traversing that shared path accurately triggers `contradiction_detected=True` at runtime (`NVS-001` through `NVS-088`), whereas `nvs100.json` labeled `expected_contradiction_status: false` on non-`contradiction`-category tasks.
   - By contrast, each `NEI-40` case uses an isolated per-case graph whose `expected_conflict_status` reflects actual on-path graph contradictions.
2. **3 False Negatives in `NVS-100` (`NVS-059`, `NVS-060`, `NVS-064`)**:
   - `NVS-059` & `NVS-064` query `Dr. Sarah Jenkins --EMPLOYED_BY--> DeepLogic Labs`, which holds two **disjoint** tenures (`2012-2015` and `2019-2023`). Q-04 temporal compatibility treats sequential disjoint tenures as compatible (not contradictory in `repo.contradictions`), whereas legacy Q-01 `nvs100.json` labeled both `expected_contradiction_status: true`.
   - `NVS-060` enforces `temporal_constraint: "1850"` (`clm_8190dabb8f39050b`), and its opposing negated claim (`clm_791714881279d4b6`) is scoped to `2022`; under strict Q-04 temporal scope filtering, `2022` conflicts are separated as out-of-scope from `"1850"`.
- **Disposition**: Original `nvs100.json` and `NEI-40` ground truth remain unmodified.

### 1.2 `NEI-038` Quotation Grounding Audit
- In `NEI-038` (`D1`), `"Common grant manifest shows Vertex Ventures funded Project Quark in 2022 and funded Project Photon in 2022."`, evidence `ev2` quotes `"funded Project Photon in 2022."` (`[77:107]`) using coordinated VP ellipsis without repeating `"Vertex Ventures"` or an anaphoric pronoun.
- Resolving implicit subjects back across sentence coordination without dependency parsing risks false subject binding on multi-entity sentences (`"OrgA acquired OrgB and funded Project X"`).
- **Disposition**: To preserve strict evidence quotation integrity (`classify_evidence_record`), global entity-grounding checks are **not** weakened; `NEI-038` (`20/21` critical source accuracy) is preserved as a documented known limitation of span-local regex grounding.

---

## 2. Taxonomy of Reuse vs. Repeated Inference

NOESIS distinguishes six fundamentally different computational mechanisms that are often conflated in RAG benchmarks:

| Mechanism | Artifact Stored / Computed | Requires Repeated LLM? | Scope of Reuse | Risk Without Revision Control |
| --- | --- | --- | --- | --- |
| **Repeated Neural Inference** | Uncached prompt + model forward pass (`qwen3:4b`) | Yes, every query and every doc | Zero cross-query amortization | High latency (`~5–20s/call`), high GPU saturation |
| **Document Retrieval (BM25 / Vector RAG)** | Token/chunk postings index | Yes, per-query generation LLM call remains mandatory | Reuses lexical index, **not** extracted structured semantics | Context window limits, no multi-hop path guarantee |
| **Extraction Caching** (`ExtractionCache`) | Chunk-level validated JSON claims keyed by `chunk_text`, `model_id`, `model_digest`, `ontology_version`, settings | No on re-ingestion of unchanged chunks; 1 LLM call per novel relation chunk | Document/chunk re-ingestion | Stale if ontology or extraction schema changes (mitigated via keyed digests) |
| **Exact Query-Plan Caching** (`plan_cache`) | Full `StructuredQueryPlan` keyed by normalized question + anchors + constraints + graph revisions | Zero LLM calls on exact normalized question hit | Identical normalized question only | Stale plans if entities, claims, or constraints change |
| **Structural Query-Plan Template Reuse** (`template_cache`) | Parameterized `(skeleton, slot_types, predicate_steps)` bound safely to newly anchored entities + re-validated via `SemanticPlanValidator` | **Zero** LLM calls even for *unseen entities* sharing question structure | Novel entity substitutions with identical intent, types, polarity, source, & temporal constraints | Unsafe if constraints/types are not strictly verified |
| **Answer Caching** | Final natural-language answer payload | Zero traversal or LLM calls | Identical question + unchanged graph state only | **Dangerous if reused across graph updates or similar phrasing**; disabled by default in NOESIS reuse experiments |
| **Reusable Symbolic Knowledge (ECGR + Evidence Indexes)** | Evidence-linked entities, typed claims, SHA-256 fingerprints, adjacency/alias/temporal/contradiction/dependency indexes | **Zero** for all graph traversal, evidence gating, temporal conflict checking, and ablation | Amortized across **unlimited distinct multi-hop, temporal, counterfactual, and contradiction queries** | Stale conclusions if graph mutations bypass index/revision invalidation |

---

## 3. Query Classes & Determinism Boundaries

NOESIS **does not** claim that every natural-language question executes deterministically without LLM inference. Execution routing follows ASQC strict boundaries:

1. **Deterministic Zero-LLM Query Classes** (require 0 LLM calls once knowledge is ingested into the KG):
   - **Direct Single-Hop Relation Lookups** matching canonical grammar/lexicon (`FOUNDED`, `WORKED_ON`, `DEVELOPED`, `EMPLOYED_BY`, `FUNDED`, `LOCATED_IN`, `USES`, `AUTHORED`, `PUBLISHED`, `ACQUIRED`, symmetric `COLLABORATED_WITH`).
   - **Constrained Multi-Hop Investigations (2–3 hops)** whose relative-clause chains map cleanly to domain/range-validated predicate steps (`EntityAnchorResolver` + ASQC clause compiler).
   - **Target Verification & Temporal/Source-Restricted Queries** (`"in 2021"`, `"excluding DOC_001"`, `"only using DOC_002"`, counterfactual removal checks).
   - **Explicit Unsupported Detection** (out-of-ontology aggregations such as counts, superlatives, numerical sums — abstained deterministically via `UNSUPPORTED`).
2. **Selective Neural Compilation & Repair Classes** (`LLM` or `HYBRID` route, invoking `qwen3:4b`):
   - **Novel or Heavily Paraphrased Phrasing** not covered by deterministic syntactic templates.
   - **Conjunction / Multi-Intent / Complex Comparison Queries** requiring compound plan synthesis (`INTERSECTION`, `UNION`, `EXISTS`).
   - **Bounded Semantic Repair (`<= 1` call)** when an initial LLM-generated plan violates anchor lock, entity types, direction, or explicit constraints.

---

## 4. Measured Pre-Q-05 Profiling Baseline

Measured via `cProfile` and `tracemalloc` prior to Q-05 index/revision work (`InMemoryGraphRepository`, 34 entities, 59 claims, 64 evidence records, 15 documents; CPU `13th Gen Intel(R) Core(TM) i5-13420H`, GPU `NVIDIA GeForce RTX 2050 4096 MiB`):

- `populate_repository`: `23.832 ms` (`tracemalloc` current `813.5 KB`, peak `1166.6 KB`).
- **100 deterministic queries (`NQC-50` subset x 5)**: `1115.637 ms` (`11.156 ms/query` mean).
  - **Primary Planning Bottleneck**: `EntityAnchorResolver.resolve_all` accounted for `553 ms / 659 ms` (**83.9%** of planning time) due to repeated full-entity iteration (`4,400` `normalize_entity_name` calls, `56,530` `re.sub` calls, `76,995` `re._compile` calls).
  - **Warm Cache Bypass Gap**: 100 queries with `plan_cache` enabled actually took `1473.092 ms` (`14.731 ms/query`) because `_find_all_candidates` and `repo.list_entities()/list_claims()` ran *before* checking `plan_cache`, and `_compute_graph_revision` only counted `len(entities)` / `len(claims)` without hashing evidence, document, dependency, or contradiction state.
  - **Primary Reasoning Bottleneck**: Inside `BoundedReasoningEngine.execute_query` (`452 ms` over 60 graph executions), `SourceDependencyAnalyzer.analyze_documents` (`202 ms`, `370` calls), `classify_evidence_record` (`106 ms`, `510` calls), and `build_claim_support_profile` (`84 ms`, `120` calls) dominated (**86.7%** of query execution time) because static corpus evidence and dependency groups were recomputed on every traversal and every ablation step.
- **Contradiction Detection Bottleneck (`ExtractionPipeline.ingest_document`)**: Performed $O(|C|^2)$ all-pairs claim checks across the entire repository upon each incremental document ingestion instead of scoping checks to newly added/updated claims matching the affected predicate.
