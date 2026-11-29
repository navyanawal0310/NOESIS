# NOESIS Adaptive Evidence-Constrained Extraction Architecture (`Q-02`)

**Engineering design for structure-aware parsing, adaptive contextual chunking, conservative entity resolution, polarity/modality gating, temporal normalization, and versioned extraction caching.**

> **Note**: Adaptive Evidence-Constrained Extraction is presented here as a proposed NOESIS engineering mechanism tuned for local small-model execution (`qwen3:4b` via Ollama on consumer 4 GB VRAM hardware), not as an externally benchmarked state-of-the-art academic claim.

---

## 1. Design Goals & Hardware Constraints

- **Factual Fidelity Over Recall**: Every accepted claim must be backed by verbatim character offsets, entity grounding, valid predicate domain/range types, consistent polarity/certainty modality, and verified event dates.
- **Consumer Local Inference Budget**: Designed for 16 GB RAM and RTX 2050 4 GB VRAM (`OLLAMA_CONTEXT_LENGTH=2048`, `OLLAMA_MAX_GENERATED_TOKENS=1024`, sequential GPU lock, single compact LLM request per suitable chunk by default).
- **Zero Paid/Cloud APIs**: All parsing, NLP heuristics, extraction, resolution, validation, and caching execute locally.
- **Frontend & Q-01 Preservation**: Backward-compatible schemas (`Document`, `Entity`, `Claim`, `Evidence`) preserve SHA-256 claim fingerprinting and Q-01 multi-hop reasoning invariants.

---

## 2. Pipeline Stages

```
Raw File (PDF / TXT / MD)
   │
   ▼
[1. Structure-Aware DocumentParser]
   ├── Detects scanned PDFs & extraction limitations
   ├── Recognizes title, headings, paragraphs, lists, tables, references
   └── Builds normalized_text + character offset map back to untouched raw_text
   │
   ▼
[2. Adaptive Contextual DocumentChunker]
   ├── Abbreviation-aware sentence segmentation ('Dr.', 'Prof.', 'Inc.', 'v2.')
   ├── Adapts chunk budget to OLLAMA_CONTEXT_LENGTH - OLLAMA_MAX_GENERATED_TOKENS
   ├── Preserves section titles & prior-sentence antecedent context for pronouns
   └── Strictly enforces raw_text[start:end] == chunk.text
   │
   ▼
[3. Stage A — Deterministic Pre-Analysis]
   ├── Selects compact existing entity candidates via EntityResolver
   ├── Detects named-entity / relation cues
   └── Skips barren boilerplate or bibliographic reference chunks (0 LLM calls)
   │
   ▼
[4. Stage B — Versioned Cache & Untrusted-Data Schema Extraction]
   ├── Cache key: chunk + model + digest + prompt/schema/ontology + settings + context + doc hash
   └── Wraps prose inside <SOURCE_TEXT> with explicit prompt-injection resistance instructions
   │
   ▼
[5. Stage C — Conservative Resolution & Evidence Integrity Gate]
   ├── 5-tier EntityResolver (honorifics, org suffixes, aliases, context acronyms, ambiguity isolation)
   ├── Domain/range predicate validation (PREDICATE_REGISTRY) & unsupported_claims logging
   ├── Modality gate: isolates uncertain/hypothetical/alleged/rumor/planned/quoted claims
   ├── Temporal gate: normalizes intervals/ongoing/approx dates; blocks publication-date substitution
   ├── Overlap deduplication + exact/near-duplicate source independence checks
   └── Only ACCEPTED claims enter the active knowledge graph
```

---

## 3. Key Subsystem Mechanisms & Limits

### 3.1 Structure-Aware Parsing & Offset Mapping
`DocumentParser` (`backend/app/ingestion/parser.py`) retains `raw_text` untouched for quotation slicing while computing `normalized_text` and a parallel character-index vector `normalized_to_raw_offsets`. Structural metadata (`DocumentSection`) classifies `title`, `heading`, `paragraph`, `list`, `table`, and `references`, explicitly recording `extraction_limitations` (e.g., `scanned_pdf_no_extractable_text`, `tabular_content_flattened`). Empty or scanned documents raise explicit limitations instead of silently emitting empty graphs.

### 3.2 Adaptive Contextual Chunking & Overlap Deduplication
`DocumentChunker` (`backend/app/ingestion/chunking.py`) segments sentences while protecting honorifics and corporate abbreviations. When a chunk begins with an unresolved third-person pronoun (`She`, `He`, `They`, `It`, `The institute`), it pulls back complete preceding sentence context cleanly within the context budget. Downstream ingestion deduplicates identical `(claim_id, char_offset_start, char_offset_end)` and `(claim_id, exact_quote)` pairs across adjacent chunk overlaps.

### 3.3 Conservative 5-Tier Entity Resolution
`EntityResolver` (`backend/app/extraction/resolution.py`) resolves mentions strictly through:
1. Exact canonical match
2. Normalized honorific (`Dr.`, `Prof.`) & corporate suffix (`Laboratories <-> Labs`, `Incorporated <-> Inc`) match constrained by entity type
3. Registered alias match
4. Contextual disambiguation (`Dr. Mercer` or `QBL`) only when uniquely grounded in chunk context
5. Ambiguity isolation (`AMBIGUOUS_ENTITY` when >=2 entities collide) rather than arbitrary merging.

### 3.4 Factual Modality & Temporal Separation
`ExtractedClaim` captures `polarity` (`affirmed`/`negated`), `modality` (`certain`, `negated`, `uncertain`, `hypothetical`, `alleged`, `rumor`, `planned`, `quoted_third_party`), and `attribution`. Deterministic validation downgrades hedged, speculative, planned, or third-party alleged quotes to `UNCERTAIN` and excludes them from active positive graph traversal. `temporal.py` parses intervals (`2019-2023`), ongoing spans (`since 2020 -> 2020-present`), approximate dates (`circa 2021 -> ~2021`), and blocks substituting `document.publication_date` as an event date when absent from text.

### 3.5 Source Independence & Cache Versioning Limits
- **Source Independence**: Exact SHA-256 `content_hash` duplicates and character 5-gram Jaccard >= `0.85` near-duplicates are flagged (`exact_duplicate` / `near_duplicate`) so repeated copies do not inflate multi-document evidence counts `S`. *Limitation*: Heavily paraphrased rewrites with low surface 5-gram overlap (<0.85 Jaccard) or cross-lingual translations are not detected as near-duplicates without semantic embedding comparison.
- **Versioned Extraction Cache**: `ExtractionCache` hashes chunk text, model ID/digest, `PROMPT_VERSION`, `SCHEMA_VERSION`, `ONTOLOGY_VERSION`, extraction strategy mode, compact candidate signature, document hash, and inference parameters (`temperature`, `context_length`, `max_tokens`, `think`).
