# NOESIS Real-World Research Validation Protocol (R-01)

## 1. Purpose, Scope & Frozen System Baseline

- **Frozen Codebase Commit**: `48bd12e6c014f3dc51d62e9d19d238802ccbd942` (`48bd12e`) on branch `feat/intelligence-quality`.
- **Architecture Constraints**:
  - Frontend unchanged (`52a5838`); zero new extraction/query/reasoning mechanisms introduced during R-01.
  - Zero tuning of deterministic patterns, predicates, entity-resolution rules, or prompts on `datasets/real_world/` or `datasets/benchmarks/nrw60.json`.
  - Pre-frozen `datasets/real/` (`PAPER_001`–`PAPER_006`) is reserved strictly for smoke testing and development verification — excluded from the evaluation corpus to prevent entity/document leakage.
- **Frozen Model Configuration**:
  - `qwen3:4b` (recorded digest `359d7dd4bcdab3d86b87d73ac27966f4dbb9f5efdfcc75d34a8764a09474fae7`)
  - `num_ctx=2048`, `temperature=0.0`, `think=false`, `OLLAMA_CONCURRENCY=1`, explicit request timeouts (`180s`), zero paid APIs.

---

## 2. Research Questions

- **RQ1 (Real-World Extraction Fidelity)**: How accurately does AECE extract entities, predicates, directions, polarities, modalities, temporal scopes, and verbatim quotations from unseen authentic documents containing passive prose, aliases, dates, and distractor context?
- **RQ2 (End-to-End Question Answering)**: How accurately does NOESIS answer direct, multi-hop, temporal, verification, ablation, contradiction, and unanswerable natural-language investigations over automatically extracted real-world knowledge compared with an independently annotated oracle graph?
- **RQ3 (Provenance & Quotation Integrity)**: For answered conclusions, how completely do reasoning hops map back to valid verbatim quotations, character offsets, and correct source documents without equating lexical string match with semantic entailment?
- **RQ4 (Epistemic Safety, Conflicts & Counterfactuals)**: How reliably does NOESIS abstain on unanswerable queries, handle natural conflicts, and recompute conclusions under non-destructive source removal?
- **RQ5 (Cross-Domain Amortization)**: How often do distinct real-world investigations execute without extra neural inference over the extracted KG?

---

## 3. Authentic Corpus Acquisition Rules

- **Three Unseen Domains**:
  - `datasets/real_world/scientific/` (4–6 documents)
  - `datasets/real_world/corporate/` (4–6 documents)
  - `datasets/real_world/technology/` (4–6 documents)
- **Authenticity & Licensing**:
  - Only genuine publicly accessible primary or openly licensed reference texts (e.g., open-access Wikimedia CC BY-SA 4.0 encyclopedic histories, arXiv API open abstracts, or official institutional public pages retrieved transparently over public HTTP APIs).
  - Never fabricate prose, never alter original wording silently, never bypass access/paywall restrictions.
  - Complete provenance metadata recorded in `datasets/real_world/source_manifest.json`: `document_id`, `domain`, `title`, `author_or_publisher`, `publication_date`, `source_url`, `retrieval_date`, `source_type`, `license`, `is_excerpt`, `excerpt_scope`, `sha256`, `local_path`, `inclusion_rationale`.

---

## 4. Independent Reference Annotations & Anti-Leakage Discipline

- **Strict Pre-Execution Ordering**:
  1. Acquire and inspect documents; log any relationships present in prose that fall outside NOESIS's fixed predicate vocabulary as `out_of_ontology_notes` without warping ontology semantics.
  2. Author reference entities, aliases, claims, temporal scopes, polarities, modalities, and exact document quotations (`[char_offset_start:char_offset_end]`) **strictly from source text prior to running NOESIS on `datasets/real_world/`**.
  3. Explicitly label all reference annotations created in this sprint as `agent_authored_reference` (not independently human-validated) and export a human-reviewable annotation package (`docs/REVIEW_PACKAGE_NRW60.md` + structured review fields) for independent audit during R-03.
- **Natural Contradictions Policy**:
  - Only annotate `contradiction` questions where genuine factual disputes, failed/retracted claims, or conflicting documented dates exist in the authentic texts. If fewer than 4 natural contradiction cases exist across the 15 documents, report the exact shortfall honestly and adjust `NRW-60`'s frozen category distribution before execution.

---

## 5. Experimental Conditions & Error Decomposition

- **Condition A (Oracle Graph Condition)**:
  - Populate `InMemoryGraphRepository` directly from independent reference annotations (entities, claims, verbatim evidence spans). Isolates ASQC query compilation, ECGR multi-hop reasoning, contradiction checks, and source ablation.
- **Condition B (Primary End-to-End Condition — Extracted Graph)**:
  - Initialize an empty `InMemoryGraphRepository` with an isolated clean `ExtractionCache`.
  - Ingest all raw real-world documents chronologically via live `DocumentParser -> DocumentChunker -> EvidenceConstrainedExtractor (qwen3:4b)`.
  - Never supplement Condition B with Condition A entities/claims.
  - Execute the exact frozen `NRW-60` query suite and counterfactual ablations over the Condition B graph.
- **Earliest-Contributor Error Taxonomy (15 Categories)**:
  `DOCUMENT_PARSING`, `ENTITY_EXTRACTION`, `ENTITY_RESOLUTION`, `RELATIONSHIP_EXTRACTION`, `EVIDENCE_VALIDATION`, `TEMPORAL_EXTRACTION`, `QUERY_ANCHORING`, `QUERY_COMPILATION`, `CONSTRAINT_LOSS`, `GRAPH_REASONING`, `CONTRADICTION_CLASSIFICATION`, `SOURCE_ABLATION`, `ANSWER_RENDERING`, `INFRASTRUCTURE_FAILURE`, `UNSUPPORTED_ONTOLOGY`.
- **Statistical Reporting**:
  - Report numerator, denominator, sample size, Wilson 95% score intervals (for reference proportions, explicitly noting clustering across shared source documents rather than claiming i.i.d. independence across all 60 questions), and domain/category breakdowns.
  - Preserve full per-document and per-question outputs (`results.json`, `results.csv`, `summary.json`, `metadata.json`, `error_analysis.json`) with incremental checkpointing for direct R-02 baseline comparisons (BM25 RAG, stronger retriever baseline, Standard KG, Full NOESIS).
