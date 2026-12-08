# NOESIS Extraction Quality Audit (`Q-02`)

**Pre-modification audit of ingestion, parsing, chunking, extraction, entity resolution, validation, caching, and cross-document integration.**

## 1. Audited Modules & Baseline Behavior

Inspected modules:
- `backend/app/ingestion/parser.py` (`DocumentParser`, `ParsedDocument`, `PageSpan`)
- `backend/app/ingestion/chunking.py` (`DocumentChunker`, `DocumentChunk`)
- `backend/app/extraction/pipeline.py` (`EvidenceConstrainedExtractor`, `EXTRACTION_JSON_SCHEMA`, `EXTRACTION_SYSTEM_PROMPT`)
- `backend/app/extraction/schema.py` (`ExtractedEntity`, `ExtractedClaim`, `ExtractionOutput`, `VerifiedClaimRecord`, `ExtractionResult`)
- `backend/app/extraction/resolution.py` (`EntityResolver`, `normalize_entity_name`, `slugify_name`)
- `backend/app/extraction/validator.py` (`validate_evidence_quotation`)
- `backend/app/extraction/fingerprint.py` (`compute_claim_fingerprint`)
- `backend/app/extraction/cache.py` (`ExtractionCache`)
- `backend/app/api/v1/router.py` & `backend/app/llm/ollama.py`

Current pre-Q02 test baseline: `96 passed, 1 warning` (`backend/tests`), `ruff check` passing cleanly, and local Ollama (`http://127.0.0.1:11434`) online with `qwen3:4b`.

---

## 2. Identified Weaknesses by Subsystem

### 2.1 Document Parsing (`backend/app/ingestion/parser.py`)
1. **No Structural Section Awareness**: `_parse_pdf` and `_parse_text` concatenate raw text without detecting document title, Markdown/numbered section headings, paragraph spans, bulleted/numbered lists, tabular rows, or reference/bibliography sections.
2. **Raw vs. Normalized Text Separation Missing**: Only `\r\n -> \n` is applied directly onto `raw_text`. Any future whitespace or hyphenation cleanup would corrupt `raw_text[start:end]` evidence quotation offsets unless a separate normalized view and offset map are maintained.
3. **Scanned/Empty Handling Gaps**: Empty TXT/MD files raise `UnsupportedDocumentError`, whereas blank PDFs return `ParsedDocument(..., raw_text="", is_scanned_ocr_required=True)` cleanly, which downstream chunking converts into `[]` without halting pipeline ingestion cleanly with a structured limitation report.

### 2.2 Chunking (`backend/app/ingestion/chunking.py`)
1. **Character-Step Overlap Mid-Sentence Splits**: `current_start += (actual_end - current_start - self.chunk_overlap)` rewinds `current_start` by an arbitrary character count (`350`), frequently starting chunks mid-word or mid-sentence rather than aligning overlap to complete prior sentences or paragraphs.
2. **No Section Header or Anaphora Context Carrying**: Long multi-paragraph documents lose section titles and antecedent entity mentions when a chunk starts on a sentence containing pronouns (e.g., `"She later developed..."`).
3. **Overlap Duplicate Extraction**: Identical sentences appearing in overlap windows between adjacent chunks can produce duplicate `VerifiedClaimRecord` entries and duplicate `Evidence` nodes for the same quotation and offset range.
4. **No Token-Budget Adaptation**: `CHUNK_SIZE_CHARS = 2400` ignores prompt overhead (`SYSTEM_PROMPT`, candidate entity context, schema) relative to `OLLAMA_CONTEXT_LENGTH = 2048` and `OLLAMA_MAX_GENERATED_TOKENS = 1024`.

### 2.3 Extraction Pipeline, Schema, & Prompts (`pipeline.py`, `schema.py`)
1. **Always-On LLM Call Per Chunk**: Every chunk unconditionally triggers `self.llm.generate(...)`, even boilerplate/reference-only or relation-free chunks, wasting inference latency on 4 GB VRAM.
2. **Binary Polarity Only (`affirmed` vs. `negated`)**: `ExtractedClaim` and `EXTRACTION_JSON_SCHEMA` lack factual modality (`certain`, `uncertain`, `hypothetical`, `rumor`, `alleged`, `planned`, `quoted_third_party`) and `attribution`. Hedged rumors (`"An unverified report alleges..."`, `"may have developed..."`) are forced into unqualified `affirmed` claims.
3. **No Unsupported-Relationship Escape Hatch**: When a passage states a relationship outside the 12 canonical predicates, the model is instructed to extract claims matching the enum without an explicit unsupported/rejected predicate mechanism.
4. **No Domain/Range Check**: Claims accepted into the graph are not validated against `PREDICATE_REGISTRY` (`validate_domain_range`), allowing semantically invalid subject/object types.
5. **Adversarial Prompt-Injection Exposure**: `{chunk_text}` is interpolated cleanly into `EXTRACTION_USER_PROMPT_TEMPLATE`, but the system/user prompt lacks explicit untrusted-data framing instructing the model to ignore imperative instructions embedded inside document prose.
6. **Zero Cross-Document Entity Context**: `extract_from_chunk` passes `{chunk_text}` alone without providing a compact list of relevant candidate entities already present in the repository.

### 2.4 Entity Resolution (`backend/app/extraction/resolution.py`)
1. **Unimplemented Honorific & Suffix Normalization**: `normalize_entity_name` contains a placeholder comment `# Strip honorifics for matching purposes if beneficial` without stripping `Dr.`, `Prof.`, etc., or corporate suffixes (`Labs` vs. `Laboratories`, `Inc.`, `Corp.`). `"Dr. Elena Mercer"` and `"Elena Mercer"` create separate entity nodes unless explicitly listed in `aliases`.
2. **Silent Alias Collisions**: `self.alias_map[norm_alias] = ent` blindly overwrites earlier entities if two entities share an ambiguous alias (e.g., two `"Dr. Mercer"` individuals). Ambiguity is never flagged (`ambiguous_entities` in `ExtractionResult` is hardcoded to `[]`).
3. **Fallback Concept Creation**: Unlisted subjects/objects in `pipeline.py` default to `resolver.resolve(..., EntityType.CONCEPT)`, polluting the graph with mistyped nodes.

### 2.5 Temporal & Modality Representation (`schema.py`, `pipeline.py`)
1. `temporal_scope` is unparsed free text; extraction prompts do not separate event dates, date intervals (`2019-2023`), ongoing periods (`since 2020`), approximate dates (`circa 2021`), or document publication dates.

### 2.6 Evidence Validation Gate & Claim Outcomes (`validator.py`, `pipeline.py`, `schema.py`)
1. `validate_evidence_quotation` verifies lexical string presence (`raw_text[start:end] == quote`) but extraction performs zero deterministic semantic/consistency checks on whether `quote` actually mentions the subject/object (or contextual referent), whether negation/hedging cues (`did not`, `never`, `alleges`, `may have`) contradict `affirmed` unqualified status, or whether domain/range types match.
2. `VerifiedClaimRecord` hardcodes `review_status="accepted"`; `UNCERTAIN`, `UNSUPPORTED_PREDICATE`, `AMBIGUOUS_ENTITY`, `INVALID_EVIDENCE`, and `REJECTED` are not systematically populated or isolated from active graph insertion.

### 2.7 Source Independence & Extraction Cache (`cache.py`, `pipeline.py`)
1. **No Duplicate / Near-Duplicate Source Check**: Identical (`content_hash`) or near-duplicate documents ingested under different filenames/IDs inflate claim evidence counts as if they were independent sources.
2. **Underspecified Cache Keys**: `ExtractionCache._compute_key` hashes only `chunk_text|model_id|PROMPT_VERSION|SCHEMA_VERSION`, omitting `ONTOLOGY_VERSION`, extraction settings (`temperature`, `context_length`, `think`), strategy/pipeline version, candidate context signature, and source content hash, risking stale cache hits across upgrades.
3. **Cache Telemetry Gap**: `ExtractionResult` reports only boolean `from_cache`, not `cache_hit` / `fresh_inference` / `partial_cache_hit` counts at document level.
