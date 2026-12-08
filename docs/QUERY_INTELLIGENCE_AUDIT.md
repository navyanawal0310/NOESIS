# NOESIS Query Intelligence Audit (`Q-03`)

**Pre-modification audit of entity anchoring, query compilation, validation, caching, answer synthesis, and historical NL benchmark failures.**

## 1. Audited Modules & Historical Benchmark Analysis

Inspected components:
- `backend/app/reasoning/entity_anchor.py` (`EntityAnchorResolver`, `normalize_entity_name`)
- `backend/app/reasoning/nl_planner.py` (`NLQueryPlanner`, `SYSTEM_PLANNER_PROMPT`)
- `backend/app/reasoning/models.py` (`StructuredQueryPlan`, `TraversalStep`, `ReasoningResult`)
- `backend/app/reasoning/engine.py` (`BoundedReasoningEngine`)
- `backend/app/reasoning/answer_generator.py` (`GroundedAnswer`, `GroundedAnswerGenerator`)
- `backend/app/api/v1/router.py` (`execute_natural_query`)
- `evaluation/results/pilot-noesis-nl-test10/results.json` and `evaluation/baselines/noesis_no_eaqc.py`

### Taxonomy of Previous NL Benchmark Failures (`pilot-noesis-nl-test10`, `nvs100-noesis-natural`)
1. **Inference Infrastructure Failures (10 / 10 in `pilot-noesis-nl-test10`)**:
   Every case failed with `"Natural language query compilation failed: Local LLM provider 'qwen3:4b' is offline."` Because `NLQueryPlanner._match_relational_patterns` only handled 5 narrow regex patterns (`Who worked on`, `Who founded`, `What technology did X develop`, and one 3-hop phrasing), even straightforward 1-hop questions such as `NVS-010`, `NVS-011`, `NVS-012`, and `NVS-013` fell through to Ollama instead of compiling deterministically. `nvs100-noesis-natural` remained incomplete (`0/100`) due to local inference runtime overhead.
2. **Entity-Resolution Limitations**:
   - `EntityAnchorResolver.resolve` returns at most a single `matched_entity`, dropping secondary named entities required for claim verification (`"Did X develop Y?"`), intersections (`"worked on A and collaborated with B"`), and target constraints.
   - `EntityAnchorResolver` lacks corporate suffix variant matching (`Laboratories <-> Labs`), acronym resolution (`QBL`), and ambiguous honorific/surname candidate surfacing (e.g., `"Dr. Mercer"` when both `"Dr. Elena Mercer"` and `"Dr. Julian Mercer"` exist triggers `ENTITY_NOT_FOUND` instead of `AMBIGUOUS_ENTITY` with candidates).
3. **Semantic Parsing & Constraint Extraction Gaps**:
   - No intent classification (`CLAIM_VERIFICATION`, `CONTRADICTION_QUERY`, `TEMPORAL_QUERY`, `EVIDENCE_ABLATION`, `CONJUNCTIVE_QUERY`, `UNSUPPORTED_QUERY`, etc.) and no explicit routing taxonomy (`DETERMINISTIC`, `HYBRID`, `LLM`, `CLARIFICATION_REQUIRED`, `UNSUPPORTED`).
   - Only temporal regex `in/during/before/after/since YYYY` is extracted; natural-language expressions of `target_entity_id`, `excluded_document_ids` (`"if DOC_003 is excluded"`), `source_document_ids` (`"according to DOC_006"`), explicit polarity/negation, passive voice, compound set operations (`AND` / `OR`), and unsupported aggregations/comparisons (`how many`, `most`, `compare`, `rank`) are neither extracted nor flagged as `unsupported_constraints`.
4. **Missing Semantic Plan Validation & Bounded Repair**:
   - `_generate_plan_with_llm` validates JSON syntax, Cypher injection keys, and predicate enum names, but never checks `PREDICATE_REGISTRY` domain/range types, entity existence of target anchors, direction plausibility from `start_entity.type`, or retention of extracted constraints (`target_entity_id`, `excluded_document_ids`, `temporal_constraint`, `unsupported_constraints`).
   - Invalid LLM outputs raise `QueryPlanningError` immediately without targeted deterministic correction or a 1-call bounded repair budget.
5. **Unversioned Plan Caching**:
   - `NLQueryPlanner.plan_cache` keys only on `question.strip().lower()`, ignoring graph updates (new entities/aliases), compiler version, ontology version, prompt version, model ID/digest, and query settings.
6. **Answer Rendering Gaps**:
   - `GroundedAnswerGenerator` does not explicitly list disambiguation candidates on `AMBIGUOUS_ENTITY`, incomplete traversal notices on `search_limit_reached`, or distinguish direct 1-hop facts from multi-hop inferred conclusions.
