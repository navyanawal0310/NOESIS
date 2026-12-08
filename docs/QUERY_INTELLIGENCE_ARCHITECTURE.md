# NOESIS Query Intelligence Architecture — Adaptive Semantic Query Compiler (ASQC)

## 1. Overview
The **Adaptive Semantic Query Compiler (ASQC)** extends NOESIS's Entity-Anchored Query Compilation (EAQC) to translate natural-language questions into typed, validated, constraint-preserving `StructuredQueryPlan` objects without ever executing LLM-generated Cypher/SQL strings. It pairs deterministic linguistic and ontological stages with selective local `qwen3:4b` inference and bounded semantic validation/repair.

---

## 2. Six-Stage Compilation Pipeline

```
Natural Question
  │
  ▼  1. Conservative Normalization (`semantic_lexicon.py`)
  │     Lowercase clean copy + WH/boolean/passive/count markers; preserves raw text
  ▼  2. Multi-Entity Deterministic Anchoring (`entity_anchor.py`)
  │     Canonical -> Normalized -> Org-Suffix -> Alias -> Acronym -> Ambiguous Surname
  │     Detects unindexed named entities; separates `.resolve()` vs `.resolve_all()`
  ▼  3. Explicit Constraint Extraction & Intent Classification (`constraint_extractor.py`)
  │     Temporal scopes, excluded docs (`without/excluding DOC_*`), source locks,
  │     polarity negation (`did not` / `not found` / `never`), unsupported ops, QueryIntent
  ▼  4. Adaptive Compilation Routing (`nl_planner.py`)
  │     ├─ UNSUPPORTED_QUERY / COMPARATIVE_QUERY ──► Fast Fail-Closed (0 LLM calls)
  │     ├─ DETERMINISTIC (1-hop, passive, nested right-to-left, 2-entity verify, INTERSECTION/UNION/COUNT)
  │     └─ HYBRID / LLM (`qwen3:4b` with compact entity+predicate context, temp=0.0)
  ▼  5. Semantic Plan Validation & Bounded Repair (`plan_validator.py`)
  │     Checks anchor lock, predicate validity, domain/range/direction chain, target entity,
  │     temporal & source constraints. Stage A: deterministic repair; Stage B: max 1 LLM repair.
  ▼  6. Bounded Reasoning & Grounded Answer Provenance (`engine.py`, `answer_generator.py`)
        Executes DFS/BFS or compound set ops; attaches claim_ids, paths, and ASQC telemetry.
```

---

## 3. Core Architectural Components

### 3.1 Semantic Predicate Lexicon & Question Normalization (`backend/app/reasoning/semantic_lexicon.py`)
- Maps natural-language verb paraphrases (e.g., *established / set up* → `FOUNDED`, *engineered / originated* → `DEVELOPED`, *financed / backed* → `FUNDED`) to canonical ontology predicates.
- Disambiguates overloaded verbs such as *"created"* via expected domain/range `EntityType` (`TECHNOLOGY` → `DEVELOPED`, `ORGANIZATION` → `FOUNDED`).
- Classifies questions into `QueryIntent` (`RELATIONSHIP_LOOKUP`, `MULTI_HOP_REASONING`, `CLAIM_VERIFICATION`, `CONTRADICTION_QUERY`, `TEMPORAL_QUERY`, `SOURCE_RESTRICTED_QUERY`, `EVIDENCE_ABLATION`, `CONJUNCTIVE_QUERY`, `COMPARATIVE_QUERY`, `AGGREGATION_QUERY`, `UNSUPPORTED_QUERY`, `ENTITY_LOOKUP`).

### 3.2 Multi-Entity Anchoring (`backend/app/reasoning/entity_anchor.py`)
- `resolve_all(question)` returns all non-overlapping entity mentions in appearance order (`all_matched_entities`), supporting 2-entity boolean verification and binary compound queries (`INTERSECTION`, `UNION`).
- Supports organizational suffix normalization (*QuantumBridge Laboratories* → *QuantumBridge Labs*), uppercase acronyms (*QBL*), and ambiguous partial honorific/surname detection (*Dr. Mercer*).
- Preserves backward-compatible tie-based ambiguity in `.resolve()` for single-anchor callers while allowing `resolve_all()` to retain distinct multi-entity spans.

### 3.3 Explicit Constraint Extraction & Preservation (`backend/app/reasoning/constraint_extractor.py`)
Extracts and locks explicit user constraints into `ExtractedConstraints`:
- `excluded_document_ids` (e.g., *"excluding DOC_003"*, *"without CH_DOC_04"*)
- `source_document_ids` (e.g., *"according to CH_DOC_04"*)
- `temporal_constraint` (point years, intervals *"between 2022 and 2023"* → `"2022-2023"`, *"nineteenth century"* → `"1850"`)
- `polarity_constraint` / `negation_requested` (*"did not"*, *"never"*, *"not found"*)
- `expected_return_type` (`PERSON`, `ORGANIZATION`, `TECHNOLOGY`, `PROJECT`, `LOCATION`, `PUBLICATION`)
- `unsupported_constraints` (`superlative_ranking`, `comparative_arithmetic`, `unsupported_aggregation`, `unsupported_hypothetical`, `mixed_conjunction_disjunction`)

### 3.4 Extended `StructuredQueryPlan` & Bounded Compound Execution (`models.py`, `engine.py`)
- `StructuredQueryPlan` supports `intent`, `source_document_ids`, `polarity_constraint`, `compound: CompoundPlanSpec`, `aggregation`, `unsupported_constraints`.
- `BoundedReasoningEngine` enforces `source_document_ids` alongside `excluded_document_ids` (including contradiction checks), enforces `polarity_constraint` when verifying negated claims, and executes bounded binary/unary compound operations (`INTERSECTION`, `UNION`, `EXISTS`, `FILTER`, `COUNT`) without arbitrary graph-query loops.
- `INTERSECTION` combines branch confidence conservatively using minimum confidence across satisfying branches.

### 3.5 Semantic Plan Validation & Bounded Repair (`backend/app/reasoning/plan_validator.py`)
- Validates 10 structural and ontological invariants before execution.
- Repair is strictly bounded:
  1. **Deterministic Repair (0 LLM calls)**: restores locked `start_entity`, maps valid predicate synonyms, flips inverted directions where both source type and target type match the flipped predicate semantics, and restores missing temporal, source, target, or unsupported constraints.
  2. **Bounded LLM Repair (max 1 call)**: if deterministic repair cannot resolve a structural/semantic defect, sends only the defective plan + explicit violation diagnostics + anchored schema hints to local `qwen3:4b`. Re-validates the candidate plan and **rejects** it with `QueryPlanningError` if any violation remains or constraints drifted.

### 3.6 Versioned Query-Plan Caching & Telemetry (`nl_planner.py`, `answer_generator.py`, `router.py`)
- Cache key hashes `(normalized_question, anchor_ids, constraints, compiler_version, ontology_hash, graph_revision)` so graph mutations automatically invalidate stale cached plans.
- `GroundedAnswer` surfaces `intent`, `planning_route`, `compilation_route`, `cache_hit`, `cache_status`, `llm_calls`, `model_id`, `repair_attempted`, `repair_successful`, `plan_validation_status`, `claim_ids`, `reasoning_paths`, `inference_mode`, `search_limit_reached`, and `clarification_candidates`.
