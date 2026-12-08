# NOESIS Final System Architecture Specification (Q-01 – Q-05 Freeze)

**Branch**: `feat/intelligence-quality` · **Status**: Research Architecture Frozen · **Frontend**: Unmodified (`52a5838`)

---

## 1. End-to-End Architecture Overview

NOESIS is a local, neuro-symbolic knowledge investigation engine built around an **evidence-native reified knowledge graph**. Unlike standard RAG systems that retrieve flat text chunks per question and regenerate answers without provenance guarantees, NOESIS amortizes structured semantic understanding at ingestion time and compiles natural-language questions into validated, revision-safe graph traversals.

```
Document (PDF/TXT/MD)
  │
  ▼ [1] Structure-Aware Document Parser & Overlap Chunker
  │
  ▼ [2] AECE (Adaptive Evidence-Constrained Extraction + Versioned Cache)
  │      └─ Stage A Pre-Filter → qwen3:4b JSON Schema → Entity Resolution
  ▼ [3] Evidence Integrity Gate (char_offset validation + modality/classification)
  │
  ▼ [4] Evidence-Centric Reified KG (InMemory + Neo4j Dual Store)
         ├─ Indexed Entity / Alias / Predicate / Adjacency / Contradiction Stores
         ├─ Granular Monotonic Revisions (entity, claim, evidence, doc, dep, contra)
         └─ Incremental Predicate-Scoped Contradiction Detection
                ▲
                │ Symbolic Amortization & Revision Gating
                ▼
User Question ──► [5] ASQC Query Compiler
                       ├─ Revision-Gated Exact Plan Cache
                       ├─ Typed Constraint-Preserving Template Reuse
                       ├─ Deterministic Multi-Hop Lexicon/Clause Compiler (0 LLM)
                       └─ Selective qwen3:4b Compilation + Bounded Semantic Repair (<=1)
                            │
                            ▼ [6] ECGR Bounded Reasoning Engine (1–5 Hops)
                                 ├─ Epistemic Eligibility Gate (SUPPORTING only)
                                 ├─ Temporal Compatibility & Predicate Semantics
                                 ├─ Conflict Propagation Isolation (on-path vs off-path)
                                 ├─ Source Dependency Clustering & C(e) Scoring
                                 └─ Counterfactual Single/Group Ablation & Minimal Sets
                                      │
                                      ▼ [7] Grounded Answer + Request Telemetry
```

---

## 2. Pipeline Layers (Frozen Specification)

### 2.1 Document Processing (`backend/app/ingestion/`)
- **`DocumentParser`**: Parses `.pdf` (via PyMuPDF), `.txt`, and `.md` preserving exact `raw_text`, `content_hash` (SHA-256), page spans, section boundaries, and normalized offset maps. Flags image-only scanned PDFs cleanly (`is_scanned_ocr_required=True`).
- **`DocumentChunker`**: Produces overlapping character chunks (`2400` chars / `350` overlap) carrying section headings and immediate preceding context while recording global document offsets.

### 2.2 Adaptive Evidence-Constrained Extraction (`backend/app/extraction/pipeline.py`, `cache.py`)
- **Stage-A Pre-Filter**: Skips empty or non-relational chunks with zero LLM calls.
- **Grammar-Constrained Extraction**: Invokes local Ollama `qwen3:4b` with strict JSON Schema (`EXTRACTION_JSON_SCHEMA`), `temperature=0.0`, `think=False`, and sequential GPU lock (`_GLOBAL_GPU_LOCK`). Extracts entities, claims, `polarity` (`affirmed`/`negated`), `modality`, `attribution`, `temporal_scope`, and `unsupported_claims`.
- **Versioned `ExtractionCache`**: Keys chunk extractions by `chunk_text`, `model_id`, `model_digest`, `PROMPT_VERSION`, `SCHEMA_VERSION`, `ONTOLOGY_VERSION`, context signature, and decoding settings.

### 2.3 Evidence Integrity Gate (`backend/app/extraction/validator.py`, `backend/app/evidence/classification.py`)
- **Exact Quotation Verification**: Rejects any claim failing `document.raw_text[start:end] == quote` (bounded local offset repair searches exact normalized substring spans only; zero synthetic quote fabrication).
- **`EvidenceClassification`**: Categorizes every `Evidence` record into `SUPPORTING`, `OPPOSING`, `UNCERTAIN`, `ATTRIBUTED`, `INSUFFICIENT` (topical co-mentions or ungrounded spans), or `INVALID`. Only `SUPPORTING` records are eligible for positive reasoning (`enforce_evidence_eligibility=True`); `OPPOSING` records are eligible strictly for explicit negated queries.

### 2.4 Entity Resolution & Claim Fingerprinting (`backend/app/extraction/resolution.py`, `fingerprint.py`)
- **Conservative Entity Resolution**: Merges safe variants (honorific stripping, organization suffix normalization such as `Labs`/`Laboratories`, high-precision aliases) while preserving distinct identifiers on surname collisions (`AmbiguousEntityError` rather than false merging).
- **Deterministic Claim Fingerprinting**: Every `Claim.id` is `sha256(lowercase(subject_id) + "|" + uppercase(predicate) + "|" + lowercase(object_id) + "|" + lowercase(polarity) + "|" + (temporal_scope or ""))`.

### 2.5 Dual-Store Evidence-Centric Knowledge Graph (`backend/app/graph/`)
- **Never-Naked Edges**: All relationships are reified `Claim` nodes linked to grounded `Evidence` and `Document` provenance nodes.
- **Dual-Store Parity**: Supports `InMemoryGraphRepository` (default embedded) and `Neo4jGraphRepository` (Cypher templates with symmetric handling and uniqueness constraints).
- **Reusable Indexes**: `entities_by_canonical_lower`, `entities_by_normalized_name`, `entities_by_alias_lower`, `entities_by_type`, `predicate_to_claims`, `adj_outgoing`, `adj_incoming`, `document_to_claims`, `temporal_to_claims`, and `contradiction_adjacency`.
- **Granular Graph Revisions (`GraphRevisions`)**: Tracks monotonic `entity_revision`, `claim_revision`, `evidence_revision`, `document_revision`, `dependency_revision`, and `contradiction_revision`. Incremental document ingestion updates touched claims and same-predicate contradictions without rebuilding the entire graph.

### 2.6 Adaptive Semantic Query Compiler (`backend/app/reasoning/nl_planner.py`, `entity_anchor.py`, `constraint_extractor.py`)
- **Stage 1 — Revision-Indexed Anchoring**: `EntityAnchorResolver` compiles a per-entity-revision matching index to resolve multiple spans cleanly (`canonical > normalized > variant > alias > acronym > surname_partial`), raising explicit `EntityNotFoundError` or `AmbiguousEntityError`.
- **Stage 2 — Constraint Extraction & Intent Classification**: Deterministically extracts `excluded_document_ids`, `source_document_ids`, `temporal_constraint`, `expected_return_type`, negation, conjunctions, and out-of-ontology `unsupported_constraints`.
- **Stage 3 — Revision-Safe Caching & Structural Template Reuse**:
  - Exact plan cache (`fast_question_cache` + `plan_cache`) is gated by composite `global_revision`, `model_digest`, `ONTOLOGY_VERSION`, and planner config signatures.
  - Structural template reuse (`template_cache`) abstracts entity spans cleanly and re-binds templates to new entities **only** when intent, slot entity types, polarity, temporal/source flags, and post-binding `SemanticPlanValidator` checks all pass.
- **Stage 4 — Deterministic Compilation & Bounded Repair**: Deterministic patterns + recursive nested multi-hop decomposition resolve supported query structures at zero LLM cost; remaining complex/paraphrased queries invoke `qwen3:4b` with locked anchors and at most 1 bounded repair step (`SemanticPlanValidator.attempt_bounded_repair`). Arbitrary LLM-generated Cypher is strictly forbidden.

### 2.7 Evidence-Centric Graph Reasoning & Evidence Intelligence (`engine.py`, `backend/app/evidence/`, `ablation.py`)
- **Bounded Traversal**: Executes validated `StructuredQueryPlan`s (max 5 hops, 200 paths default) with relationship-key cycle prevention, symmetric predicate handling (`COLLABORATED_WITH`), and explicit knowledge-gap reporting.
- **Temporal Compatibility & Predicate Contradictions**: `evaluate_temporal_compatibility` (`identical`, `overlapping`, `disjoint`, `open_ended_overlap`, `approximate_overlap`, `unknown`) pairs with predicate semantics (`event` vs `state`, functional vs multi-valued, `exclusive_when_qualified`) to produce typed `ConflictClassification` verdicts (`EXPLICIT_NEGATION`, `FUNCTIONAL_VALUE_CONFLICT`, `TEMPORAL_CONFLICT`, `ATTRIBUTION_CONFLICT`, `POTENTIAL_CONFLICT`, `COMPATIBLE_CLAIMS`).
- **Source Dependency Clustering (`SourceDependencyAnalyzer`)**: Clusters exact hash duplicates, embedded passages, character 5-gram Jaccard near-duplicates (`>= 0.78`), secondary citations, and shared origins while flagging short/unverified documents as `unknown` independence.
- **Confidence & Profiles**: Structural support heuristic $C(e) = 0.35Q + 0.30S_{\text{grp}} + 0.20A + 0.15V$ and $C(P) = \min_{e \in P} C(e)$ (explicitly bounded heuristic, not a calibrated probability). Isolates `on_path_conflict_ids` from off-path, excluded, or out-of-scope disputes.
- **Counterfactual & Group Ablation (`evaluate_evidence_ablation`)**: Non-destructive single-document and dependency-group removal computing `individual_source_removal_robustness`, `group_removal_robustness`, `path_retention_ratio`, `source_dependency_concentration`, `contradiction_altering_sources`, `shared_across_paths_sources`, and budgeted `minimal_sufficient_evidence_sets` (`<= 10` docs, `<= 256` combinations).

### 2.8 Request Instrumentation & Hardware Telemetry (`backend/app/telemetry/metrics.py`)
- Thread-local `telemetry_scope` tracks `request_id`, `operation_type`, `model_id`, `model_digest`, every `LLMProvider` call attempt (including retries, failures, and repairs), token counts, load/neural/compilation/validation/traversal/evidence/serialization timings, cache hits (`plan_cache_hits`, `template_reuse_hits`, `extraction_cache_hits`), and lightweight OS RAM/CPU/`nvidia-smi` VRAM snapshots while strictly separating `0.0` (verified zero) from `None` (`N/A` unavailable).

---

## 3. Explicitly Unsupported Capabilities

NOESIS intentionally fails closed (returning `UNSUPPORTED_CONSTRAINT` / `unsupported_constraint` rather than fabricating guesses) for:
1. Numeric arithmetic, comparative magnitude rankings, or cross-entity aggregations (*"largest total funding"*, *"average revenue"*, *"more than 3 projects"*).
2. Unbounded (>5 hop) unconstrained graph exploration or open-ended hypothetical world simulation (*"what would have happened if founder X had been Y"*).
3. Scanned image-only PDFs lacking OCR text layers (`is_scanned_ocr_required=True`).
4. Elliptical multi-clause coordinated VP subjects lacking explicit entity names or anaphoric pronouns inside the validated quotation span (documented `NEI-038` limitation preserved to protect strict span integrity).
5. Cross-document coreference for undisclosed syndication or heavily paraphrased reuse lacking textual/metadata cues (`independence_status="unknown"`).

See [LIMITATIONS.md](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/docs/LIMITATIONS.md) for the complete analysis of architectural, scalability, and experimental boundaries, and [PERFORMANCE_EVALUATION.md](file:///c:/Users/HP%20V/OneDrive/Documents/GitHub/NOESIS/docs/PERFORMANCE_EVALUATION.md) for verified benchmark results.
