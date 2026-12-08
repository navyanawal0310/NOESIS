# NOESIS Q-01 Post-Correction Verification Report

- **Branch**: `feat/intelligence-quality`
- **Verification Commit Baseline**: All 96 tests pass (`python -m pytest backend/tests -v` -> `96 passed, 1 warning`) and `ruff check backend evaluation scripts` reports `All checks passed!`.
- **Historical & Pre-Q01 Baseline Preservation**: `evaluation/results/nvs100-*` and `evaluation/results/baseline-pre-q01-structured` remain untouched.

## Independent Fresh Challenge Set (`CHALLENGE-Q01`)

- `datasets/benchmarks/challenge_q01.json` (30 cases, frozen before evaluation): SHA-256 `ce29487688e6cd13ff6fc05c4477dc78aa861e9972ba5780669b1a0b6449021d`
- `datasets/synthetic/challenge_corpus.py` (8 documents, 17 brand-new entities): SHA-256 `12dc2ae6640ffed7786ba36e2ecdba64b27bb29e03fd54727ce28fde45ae4131`

## Controlled Benchmark Comparison

| Experiment ID | System | Benchmark | Exact Match | Entity F1 | Abstention Acc | Contra Prec | Contra Rec |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `baseline-pre-q01-structured` | Original NOESIS | `NVS-100` (`N=100`) | `0.7400` (`74/100`) | `0.8511` | `0.7600` | `0.5714` | `0.8571` |
| `post-q01-noesis-structured` | Corrected NOESIS | `NVS-100` (`N=100`) | `0.9700` (`97/100`; dev `58/60`, test `39/40`) | `0.9794` | `0.9700` | `0.5455` | `0.8571` |
| `post-q01-standard-kg-structured` | Standard KG | `NVS-100` (`N=100`) | `0.7500` (`75/100`) | `0.8571` | `0.7700` | `1.0000` (0/0) | `0.0000` |
| `post-q01-noesis-challenge` | Corrected NOESIS | `CHALLENGE-Q01` (`N=30`) | `1.0000` (`30/30`) | `1.0000` | `1.0000` | `1.0000` | `1.0000` |
| `post-q01-standard-kg-challenge` | Standard KG | `CHALLENGE-Q01` (`N=30`) | `0.5667` (`17/30`) | `0.7273` | `0.6333` | `1.0000` (0/0) | `0.0000` |

### Remaining 3 `NVS-100` Misses (Preserved Unaltered)
- `NVS-048` (`dev`): Expected `['Bengaluru Tech Corridor', 'Zurich Innovation Center']`, predicted `[]`. As documented in `INTELLIGENCE_QUALITY_BASELINE.md`, `ent_nexus_institute` has no `LOCATED_IN` claim in `SYNTHETIC-CORPUS-V2`.
- `NVS-097` (`dev`): Identical `StructuredQueryPlan` to `NVS-060` (`temporal_constraint="1850"`), while `DOC_015` asserts `1850` with `affirmed` polarity; `NVS-060` passes while `NVS-097` conflicts in ground truth.
- `NVS-099` (`test`): Frozen `nvs100.json` SQP lacks `target_entity_id='ent_tech_qubitsync'` for `"Did Apex Robotics Systems develop QubitSync Protocol..."`.
