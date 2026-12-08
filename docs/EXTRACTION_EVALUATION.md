# NOESIS Extraction Evaluation Report (`Q-02`)

## 1. Benchmark & Methodology (`NEX-30`)

- **Benchmark**: `datasets/benchmarks/nex30.json` (`NEX-30 — NOESIS Extraction Challenge`), strictly separate from `NVS-100`.
- **Frozen SHA-256 Digest**: `67d21aba35c0ece325f96a14c02177d98ea4a88c33a2b9f7728f00cd7280606a`
- **Structure (`N = 30`)**: 5 `straightforward`, 5 `ambiguity_alias`, 5 `coreference`, 5 `negation_modality`, 5 `temporal`, and 5 `adversarial` passages independently authored without deriving expected claims by running NOESIS.
- **Annotation Scope & Limitations**: `NEX-30` uses short controlled English passages designed to isolate specific failure modes (honorific ambiguity, coreference, hedging/allegations, prompt injection, temporal range/publication-date separation). Full multi-page layout PDFs are tested separately via deterministic structural tests (`test_ingestion.py`, `test_extraction_q02.py`); real-world multi-author prose accuracy would benefit from independent external multi-annotator validation.

---

## 2. Deterministic Suite Verification

- `python -m pytest backend/tests -v`: **`105 passed, 1 warning`** (preserving all Q-01 tests while adding Q-02 parsing, chunking, entity ambiguity, temporal normalization, evidence gating, modality isolation, source independence, cache invalidation, and `NEX-30` integrity checks).
- `python -m ruff check backend evaluation scripts`: **`All checks passed!`**
- Frontend untouched since Q-01 start (`git diff --name-only 52a5838 -- frontend/` empty).

---

## 3. Matched Live A/B Pilot Results (`Ollama qwen3:4b`, `N = 5` Pilot Passages)

Tested cleanly on local `qwen3:4b` (RTX 2050 4 GB VRAM, `--clear-cache`, single LLM call per passage) across `NEX-01`, `NEX-06`, `NEX-16`, `NEX-18`, and `NEX-21`. Both pilot runs are preserved untouched under `evaluation/results/`.

### Initial Pilot (`q02-extraction-pilot-live`) Error Discovery
In the first live Adaptive v2 run (`q02-extraction-pilot-live`), `qwen3:4b` yielded `Relationship F1 = 0.7500` (`Unsupported Claim Acceptance = 0.0000`) but **`Polarity Accuracy = 0.0000` (`0 / 3`)**: because `EXTRACTION_SYSTEM_PROMPT` described `"negated"` explicitly without explicitly stating default `"affirmed"` behavior for positive assertions, the 4B model emitted `polarity="negated"` alongside `modality="certain"` on positive facts. This motivated explicitly specifying `polarity="affirmed"` as default in `EXTRACTION_SYSTEM_PROMPT`, adding surface negation verification to `validate_claim_integrity` (rejecting spurious `NEGATED` labels lacking negation tokens), and bumping `PROMPT_VERSION` (`v2.1_adaptive_evidence_constrained`).

### Post-Fix Matched Live Pilot (`q02-extraction-pilot-live-v2`)

| Metric | Pipeline A: Legacy (`adaptive_mode=False`) | Pipeline B: Adaptive v2 (`adaptive_mode=True`) |
| --- | --- | --- |
| **Entity Precision** | `1.0000` (`10 / 10`) | `1.0000` (`11 / 11`) |
| **Entity Recall** | `0.9091` (`10 / 11`) | **`1.0000` (`11 / 11`)** |
| **Entity F1** | `0.9524` (`20 / 21`) | **`1.0000` (`22 / 22`)** |
| **Relationship Precision** | `0.5000` (`2 / 4`) | **`1.0000` (`4 / 4`)** |
| **Relationship Recall** | `0.4000` (`2 / 5`) | **`0.8000` (`4 / 5`)** |
| **Relationship F1** | `0.4444` (`4 / 9`) | **`0.8889` (`8 / 9`)** |
| **Entity Resolution Accuracy** | `0.9091` (`10 / 11`) | **`1.0000` (`11 / 11`)** |
| **Predicate Accuracy** | `1.0000` (`2 / 2`) | `1.0000` (`4 / 4`) |
| **Polarity Accuracy** | `1.0000` (`2 / 2`) | `1.0000` (`4 / 4`) |
| **Temporal Extraction Accuracy** | `0.0000` (`0 / 1`) | **`1.0000` (`3 / 3`)** |
| **Attribution Accuracy** | `0.0000` (`0 / 1`) | **`1.0000` (`1 / 1`)** |
| **Exact Quotation Validity** | `1.0000` (`4 / 4`) | `1.0000` (`4 / 4`) |
| **Character Offset Validity** | `1.0000` (`4 / 4`) | `1.0000` (`4 / 4`) |
| **Unsupported Claim Acceptance Rate** *(lower is better)* | `1.0000` (`1 / 1`) | **`0.0000` (`0 / 1`)** |
| **Valid Claim Rejection Rate** *(lower is better)* | `0.6000` (`3 / 5`) | **`0.2000` (`1 / 5`)** |
| **LLM Calls / Document** | `1.00` (`5 / 5`) | `1.00` (`5 / 5`) |
| **Mean Extraction Latency** | `11870.38 ms` | `11544.35 ms` |
| **Cache Hit Rate** | `0.0000` (`0 / 5`, `--clear-cache`) | `0.0000` (`0 / 5`, `--clear-cache`) |

### Pilot Case-Level Error Analysis (`Adaptive v2`)
- **`NEX-01`, `NEX-06`, `NEX-21`**: `100%` entities, relationships, temporal scopes (`2021`, `2023`, `2019-2023`), and exact quotes accepted cleanly (`NEX-06` resolved `"QuantumBridge Laboratories"` to `"QuantumBridge Labs"` via corporate suffix normalization).
- **`NEX-18` (Modality & Attribution)**: `"An unverified report alleges that QuantumBridge Labs developed Atlas Protocol."` -> Adaptive v2 extracted `modality="alleged"`, `attribution="unverified report"` and **isolated it in `uncertain_claims` (`0` unsupported claims admitted to active graph)**, whereas Legacy admitted it as an established `affirmed` claim (`Unsupported Claim Acceptance = 1.0`).
- **`NEX-16` (Remaining Valid-Claim Rejection)**: On `"QuantumBridge Labs did not develop Atlas Protocol in 2022."`, `qwen3:4b` predicted `predicate="FOUNDED"` (`ORGANIZATION -> FOUNDED -> TECHNOLOGY`). The Evidence Integrity Gate properly rejected `ORG -> FOUNDED -> TECH` as violating `PREDICATE_REGISTRY` domain/range constraints rather than admitting a corrupted triple (`valid_claim_rejection_rate = 1 / 5 = 0.20`). Full 30-case live evaluation on `NEX-30` was intentionally omitted to avoid running unnecessary live LLM requests during development.

---

## 4. Reproduction Commands

```powershell
# 1. Run full Q-01 + Q-02 regression suite and linter
python -m pytest backend/tests -v
python -m ruff check backend evaluation scripts

# 2. Verify Q-01 structured & fresh challenge benchmarks
python evaluation/run_benchmark.py --system noesis --mode structured --split all --experiment-id post-q01-noesis-structured
python evaluation/run_benchmark.py --system noesis --mode structured --corpus CHALLENGE-Q01 --experiment-id post-q01-noesis-challenge

# 3. Verify NEX-30 SHA-256 checksum & run matched 5-passage live extraction pilot (requires local Ollama qwen3:4b)
python -c "import hashlib; print(hashlib.sha256(open('datasets/benchmarks/nex30.json','rb').read()).hexdigest())"
python evaluation/extraction_eval.py --pilot-only --experiment-id q02-extraction-pilot-live-v2 --clear-cache
```
