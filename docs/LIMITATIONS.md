# NOESIS Known Limitations & Architectural Boundaries (Q-01 – Q-05.1)

This document explicitly records the verified scope, assumptions, unsupported capabilities, and methodological bounds of the frozen NOESIS research prototype prior to independent real-world end-to-end validation.

---

## 1. Evidence & Quotation Grounding Limits
1. **Span-Local Entity Grounding (`NEI-038`)**: Verbatim quotation validation requires evidence spans to name both subject and object entities (or contain a supported anaphoric reference resolved against document context). Coordinated verb-phrase ellipsis spanning across separate offset slices (e.g., `ev2 = "funded Project Photon in 2022."` in `NEI-038`) is intentionally classified `INSUFFICIENT` because regex-based lookbehind cannot safely disambiguate subjects in multi-entity sentences.
2. **Verbatim String Integrity vs. Semantic Truth**: `validate_evidence_quotation` verifies exact character presence (`document.raw_text[start:end] == quote`) and rejects fabricated quotes, but exact string presence does not guarantee that a human author's claim itself is factually true in the real world.
3. **Uncertain & Attributed Claims**: Statements flagged `UNCERTAIN` or `ATTRIBUTED` are intentionally quarantined from ordinary positive graph traversal so speculation and hearsay cannot silently establish conclusions.

---

## 2. Source Independence Limits
1. **Guaranteed Source Independence Is Not Claimed**: `SourceDependencyAnalyzer` provides *heuristic clustering* via SHA-256 hashes, verbatim/normalized passage overlap, character 5-gram Jaccard (`>= 0.78`), explicit citation strings (`"According to DOC_XXX"`), and shared origin metadata.
2. **Undisclosed Syndication & Deep Paraphrasing**: Independently re-worded summaries lacking shared lexical n-grams, hashes, or metadata cannot be deterministically detected as dependent and are tagged `unknown` independence (`independence_status="unknown"`) or clustered conservatively only when cues exist.
3. **Bounded Confidence Heuristic**: $C(e) = 0.35Q + 0.30S_{\text{grp}} + 0.20A + 0.15V$ is an interpretable structural ranking heuristic, **not** a calibrated Bayesian probability.

---

## 3. Query Compilation & Unsupported Query Classes
NOESIS explicitly does **not** execute arbitrary LLM-generated Cypher and fails closed (`UNSUPPORTED_CONSTRAINT` / `unsupported_constraint`) for:
1. Numeric arithmetic, sums, averages, medians, rankings, superlatives (*"largest total funding"*), and multi-entity numerical comparisons.
2. Unbounded graph exploration exceeding `MAX_TRAVERSAL_HOPS` (`5` hops) or `DEFAULT_MAX_PATHS` (`200` paths) — truncated traversals report `search_limit_reached=True` and `evidence_analysis_complete=False`.
3. Open-ended counterfactual world simulations outside source/group exclusion (e.g., *"what would have happened if..."*).
4. Non-all questions are **not** deterministic: novel phrasing or conjunctions outside ASQC deterministic patterns still invoke `qwen3:4b` (subject to local GPU latency) and bounded (`<= 1`) repair; fail-closed validation rejects unrepairable plans (`QueryPlanningError`).

---

## 4. Scalability & Storage Backend Limits
1. **No Unlimited Scalability Claims**: Scalability benchmarks (`100` to `10,000` claims at ~`3.0` branching factor) measure isolated synthetic oracle-graph traversal (`InMemoryGraphRepository`) only and assume bounded average node degree. Unbounded high-density hubs or multi-million-claim graphs exceed single-process in-memory capacity (~`31 MB` object footprint / `130 MB` process RSS at `10,000` claims).
2. **Cold Neural Extraction Bottleneck**: Cold document ingestion with `qwen3:4b` on `NVIDIA RTX 2050` (`4 GB` VRAM) costs ~`55.6 seconds/document` (including `24.8s` initial model load). Break-even over the evaluated Okapi BM25 RAG baseline was **not reached** within the 8-query cold-corpus live window (`Q* = 116–577` projected only under constant per-query rates).
3. **Neo4j Runtime Status**: `Neo4jGraphRepository` implements schema constraints, symmetric Cypher templates, and local `GraphRevisions` tracking; contract compliance is verified by offline unit tests, whereas live Neo4j Bolt runtime execution was **not** benchmarked in this Windows local sprint.
4. **In-Process Mutation Bypass Risk**: Direct in-place mutation of Python Pydantic models inside `repo.entities`/`repo.claims` (bypassing `repo.add_*` / `repo.clear()`) would bypass revision increments; callers must mutate graphs solely through repository APIs.

---

## 5. Experimental & Evaluation Scope Limits
1. **Baseline-Specific RAG Comparison**: The live comparison in [PERFORMANCE_EVALUATION.md](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/docs/PERFORMANCE_EVALUATION.md) applies strictly to our evaluated **Okapi BM25 top-4 + `qwen3:4b` JSON schema** baseline on the 15-document synthetic corpus and `n=10` matched queries. It must not be generalized as a universal claim against all vector RAG, hybrid reranked RAG, or cloud-hosted LLM systems.
2. **Small-Sample Live Pilots**: `NEX-30` (`n=5` live), `NQC-50` (`n=7` live), and `NAP-60` (`n=10` live) reflect bounded compute budgets on local hardware (`RTX 2050 4 GB`); real-world multi-document extraction and query generalization remain to be measured in the dedicated external validation sprint.
3. **Hardware & Energy Telemetry**: CPU utilization and `nvidia-smi` GPU VRAM are recorded when host drivers respond within timeout; energy consumption (Joules/Watts) is not measured and never estimated from latency.
