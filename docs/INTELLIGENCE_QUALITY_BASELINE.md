# NOESIS Intelligence Quality Baseline (`Q-01`)

**Recorded before any Q-01 reasoning engine or benchmark changes.**

## 1. Environment & Reproducibility Snapshot

- **Branch**: `feat/intelligence-quality`
- **Baseline Git Commit**: `52a5838cbbb889b79f7feb05ba8680d3d4cdd70c`
- **Automated Regression Suite (`python -m pytest backend/tests -v`)**: `84 passed, 1 warning in 3.91s`

### Dataset SHA-256 Checksums (Immutable Baseline)

| Artifact | SHA-256 |
| --- | --- |
| `datasets/benchmarks/nvs100.json` | `aedb5839cc46f9f532b1291e860ecc3efce8bc654e78fa78badade815deda883` |
| `datasets/ground_truth/ground_truth.json` | `785eaefab760b6bd1bd3deba18da08325c00a13c9f0b9afdbb058f614756c492` |
| `datasets/synthetic/corpus.py` | `a69c0f013b6d608fbb862c195183e19e35de4b8d403079b58dd380e27cf2469b` |
| `datasets/synthetic/builder.py` | `3381af1281e4aa0b0f331b7b6ef190cf2ab19916830a92518d84bea393d55d71` |

---

## 2. Historical vs. Reproduced Baseline Metrics

Original experiment directories under `evaluation/results/` (`nvs100-noesis-structured`, `nvs100-standard-kg-structured`, `nvs100-noesis-natural`, `pilot-*`) are preserved unmodified. A fresh pre-Q01 baseline run was executed under experiment ID `baseline-pre-q01-structured` (`python evaluation/run_benchmark.py --system noesis --mode structured --split all --experiment-id baseline-pre-q01-structured`).

| Metric | Historical `nvs100-noesis-structured` | Historical `nvs100-standard-kg-structured` | Reproduced `baseline-pre-q01-structured` |
| --- | --- | --- | --- |
| **Answer Exact Match (`N=100`)** | `0.7400` (`74 / 100`) | `0.7500` (`75 / 100`) | `0.7400` (`74 / 100`) |
| — Dev Split (`N=60`) | — | — | `0.7500` (`45 / 60`) |
| — Held-Out Test Split (`N=40`) | — | — | `0.7250` (`29 / 40`) |
| **Entity Set Precision** | `0.8791` (`80 / 91`) | `0.8804` (`81 / 92`) | `0.8791` (`80 / 91`) |
| **Entity Set Recall** | `0.8247` (`80 / 97`) | `0.8351` (`81 / 97`) | `0.8247` (`80 / 97`) |
| **Entity Set F1** | `0.8511` (`160 / 188`) | `0.8571` (`162 / 189`) | `0.8511` (`160 / 188`) |
| **Reasoning Path Validity** | `0.4100` (`41 / 100`) | reported in summary | `0.4100` (`41 / 100`) |
| **Abstention Accuracy** | `0.7600` (`76 / 100`) | reported in summary | `0.7600` (`76 / 100`) |
| **Contradiction Precision** | `0.5714` (`12 / 21`) | `1.0000` (`0 / 0`, N/A) | `0.5714` (`12 / 21`) |
| **Contradiction Recall** | `0.8571` (`12 / 14`) | `0.0000` (`0 / 14`, N/A) | `0.8571` (`12 / 14`) |
| **Unsupported Constraint Handling** | `0.0000` (`0 / 2`) | `0.0000` (`0 / 2`) | `0.0000` (`0 / 2`) |
| **Mean End-to-End Latency** | `0.5631 ms` | reported in summary | `0.4541 ms` |
| **Mean Graph Traversal Latency** | `0.3301 ms` | reported in summary | `0.2779 ms` |

### Natural-Language Pilot Status (`pilot-noesis-nl-test10`, `pilot-no-eaqc-nl-test10`, `nvs100-noesis-natural`)
- `nvs100-noesis-natural` is marked `"incomplete"` (`completed_cases: 0`) due to local LLM inference time constraints (`qwen3:4b` via Ollama).
- `pilot-noesis-nl-test10` and `pilot-no-eaqc-nl-test10` both recorded `answer_exact_match: 0.0` (`0 / 10`) because every query failed planning with: `"Natural language query compilation failed: Local LLM provider 'qwen3:4b' is offline. Natural language query planning requires an active local LLM."`
- Meanwhile `pilot-rag-nl-test10` recorded `answer_exact_match: 0.20` (`2 / 10`) without requiring LLM query compilation.

---

## 3. Root-Cause Summary Across Baseline Failures

The 26 exact-match failures, 11 contradiction mismatches, and 34 `EM=1 / PathValidity=0` discrepancies in `baseline-pre-q01-structured` trace back to seven distinct system and benchmark issues:

1. **Ontology Predicate Symmetry Not Enforced (`COLLABORATED_WITH`) — 12 Valid Multi-Hop Failures (`NVS-021, 024, 035, 037, 045, 046, 047, 050, 051, 052, 053, 055`) + 1 Blocked by Symmetry (`NVS-048`, which also has a ground-truth gap)**:
   `InMemoryGraphRepository.get_adjacent_claims` and `Neo4jGraphRepository.get_adjacent_claims` treat `COLLABORATED_WITH` as strictly directed (`outgoing` checks only `claim.subject_id == entity_id`), ignoring its ontological symmetry.
2. **Broken Evidence Ablation Propagation — 9 EM Failures (`NVS-066, 067, 069, 070, 071, 072, 073, 074, 075`) + 1 Coincidental Pass (`NVS-068`)**:
   `evaluation/runner.py` does not forward excluded document IDs from ablation test cases to `system.execute(...)`, and `evaluation/baselines/full_noesis.py` constructs `StructuredQueryPlan` without `excluded_document_ids`, `unsupported_constraints`, `predicate_filter`, or explicit target entity constraints. Additionally, `BoundedReasoningEngine` checks `if not active_evidence and evidence:` which would allow a zero-evidence claim (`evidence == []`) to traverse unblocked.
3. **Temporal Range Matching Substring Bug & Interval Disjointness (`NVS-064`, `NVS-059`)**:
   `BoundedReasoningEngine.execute_query` checks `t_req in seg.claim.temporal_scope.lower()`. For `NVS-064`, `t_req="2022"` fails substring lookup inside `"2019-2023"` (`ent_sarah_jenkins EMPLOYED_BY ent_deep_logic` in `DOC_004`), causing false abstention and a false-negative contradiction flag. Furthermore, `DOC_013` contains `"Dr. Sarah Jenkins was employed by DeepLogic Labs from 2012 to 2015"` (`temporal_scope="2012-2015"`, notes: *"Conflicting employment intervals: 2019-2023 (DOC_004) vs 2012-2015 (DOC_013)"*), which the extraction/seed contradiction detector fails to flag because both claims have `affirmed` polarity and distinct `temporal_scope` strings.
4. **Simple-Path Entity Cycle Guard Blocking Valid Multi-Relation Revisits (`NVS-043`)**:
   `NVS-043` traverses `ent_proj_prometheus <-FOUNDED- ent_nexus_institute -FUNDED-> {ent_proj_aegis, ent_proj_prometheus} <-WORKED_ON- PERSON`. Adding `ent_proj_prometheus` to `visited_entity_ids` at depth 0 blocks the `FUNDED` hop back to `Project Prometheus`, omitting `Dr. Alyssa Vance` and `Dr. Marcus Chen` and returning only `['Dr. Elena Rostova']`.
5. **Missing Explicit Target-Entity Verification (`NVS-099`)**:
   `NVS-099` asks `"Did Apex Robotics Systems develop QubitSync Protocol as claimed by unverified rumors?"`, but its `StructuredQueryPlan` only specifies `DEVELOPED -> TECHNOLOGY`, lacking a destination entity constraint for `QubitSync Protocol`. The engine therefore returns `['HoloVector Architecture']` instead of verifying whether `QubitSync Protocol` was developed and abstaining.
6. **Intrinsic `NVS-060` vs. `NVS-097` Ground-Truth Conflict & Unfiltered `NEGATED` Claims / Duplicate Paths**:
   - `DOC_015` literally asserts `"Dr. Alyssa Vance founded Cognitive Dynamics in 1850"` with `polarity="affirmed"` and `temporal_scope="1850"`.
   - `NVS-060` (`contradiction`, `dev`) and `NVS-097` (`adversarial`, `dev`) share the **exact same `structured_query_plan`** (`ent_alyssa_vance`, `FOUNDED outgoing ORGANIZATION`, `temporal_constraint="1850"`), yet `NVS-060` expects `['Cognitive Dynamics'], contradicted=True, abstain=False` while `NVS-097` expects `[], contradicted=False, abstain=True`. Additionally, `evaluation/runner.py` includes both cases in `unsupported_constraint_handling` (`sample_size=2`).
   - Across `NVS-001, 016, 031, 034, 044, 068, 086, 088`, traversing `ent_alyssa_vance FOUNDED ent_cognitive_dyn` currently traverses all three claim nodes (`affirmed 2022`, `negated 2022`, `affirmed 1850`), emitting duplicate identical entity paths (3x on `NVS-016`, 6x on `NVS-018`) and setting `contradiction_detected=True` (`DOC_007` dispute), which collides with `NVS-100`'s `expected_contradiction_status=False` labels on non-`contradiction`-category queries (even though `test_reasoning.py::test_three_hop_traversal` explicitly asserts `result.status == "contradiction_detected"` for `Vance FOUNDED Cognitive Dynamics`).
7. **Benchmark Annotation Anomalies (`NVS-048`, `reasoning_path_validity = 0.41`)**:
   - In `NVS-048`, the reachable 3-hop organization `ent_nexus_institute` has **no `LOCATED_IN` claim** anywhere in `SYNTHETIC-CORPUS-V2` (confirmed by `NVS-080`, which expects abstention for Nexus's location). Expecting `['Bengaluru Tech Corridor', 'Zurich Innovation Center']` in `NVS-048` is therefore unsupported by the source corpus.
   - Across 34 EM-passing cases, `reasoning_path_validity` scores `0.0` solely because `nvs100.json`'s `expected_reasoning_paths` either omit intermediate hop entities on 2+/3+/multi-hop paths (e.g., `['ent_alyssa_vance', 'Axiom Semantic Reasoner']` vs actual `['Dr. Alyssa Vance', 'Cognitive Dynamics', 'Axiom Semantic Reasoner']`) or concatenate multiple 1-hop answers into a single array (`['ent_proj_prometheus', 'Dr. Alyssa Vance', 'Dr. Marcus Chen']`).

---

## 4. Exhaustive Per-Case Failure Classification (All 26 EM Failures)

| Case ID | Split / Cat | Original Question | Expected | Actual | Executed Plan | Actual Graph Path | Failure Class | Root Cause & Proposed Correction |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `NVS-021` | `dev` / `two_hop` | Who collaborated with the researcher who worked on Project Aegis? | `['Dr. Tariq Al-Mansoor']` | `[]` (`Abstained`) | `ent_proj_aegis -> WORKED_ON(in,PERSON) -> COLLABORATED_WITH(out,PERSON)` | `[]` | Predicate asymmetry / traversal direction mismatch | `DOC_009` stores `Al-Mansoor COLLABORATED_WITH Rostova`. Enforce `COLLABORATED_WITH` symmetry in repository adjacency queries. |
| `NVS-024` | `dev` / `two_hop` | What technology was developed by the collaborator of Dr. Vikram Patel? | `['Apex Robotics Systems']` | `[]` (`Abstained`) | `ent_vikram_patel -> COLLABORATED_WITH(out,PERSON) -> EMPLOYED_BY(out,ORG)` | `[]` | Predicate asymmetry (`COLLABORATED_WITH`) | `DOC_010` stores `Kim COLLABORATED_WITH Patel`. Enforce `COLLABORATED_WITH` symmetry. *(Note: question prose says technology while SQP & expected answer target `ORGANIZATION` `Apex Robotics Systems`.)* |
| `NVS-035` | `dev` / `three_hop` | Where is the employer of the collaborator of Dr. Elena Rostova located? | `['Zurich Innovation Center']` | `[]` (`Abstained`) | `ent_elena_rostova -> COLLABORATED_WITH(out) -> EMPLOYED_BY(out) -> LOCATED_IN(out)` | `[]` | Predicate asymmetry (`COLLABORATED_WITH`) | Reverse `COLLABORATED_WITH` direction (`Al-Mansoor -> Rostova`). Enforce symmetric lookup. |
| `NVS-037` | `dev` / `three_hop` | What technology was developed by the employer of the collaborator of Dr. Vikram Patel? | `['HoloVector Architecture']` | `[]` (`Abstained`) | `ent_vikram_patel -> COLLABORATED_WITH(out) -> EMPLOYED_BY(out) -> DEVELOPED(out)` | `[]` | Predicate asymmetry (`COLLABORATED_WITH`) | Reverse `COLLABORATED_WITH` direction (`Kim -> Patel`). Enforce symmetric lookup. |
| `NVS-043` | `test` / `three_hop` | What project was funded by the organization that launched Project Prometheus? | `['Dr. Alyssa Vance', 'Dr. Marcus Chen', 'Dr. Elena Rostova']` | `['Dr. Elena Rostova']` | `ent_proj_prometheus -> FOUNDED(in,ORG) -> FUNDED(out,PROJECT) -> WORKED_ON(in,PERSON)` | `[['Project Prometheus', 'Nexus Advanced Research Institute', 'Project Aegis', 'Dr. Elena Rostova']]` | Cycle guard blocking heterogeneous revisit | `visited_entity_ids` blocked `Nexus -FUNDED-> Project Prometheus` revisit to start entity, dropping Vance & Chen. Allow non-duplicate-claim revisit across distinct predicates/claims while preventing claim/edge cycles. *(Note: question prose says project while SQP & expected answer ask for researchers.)* |
| `NVS-045` | `test` / `three_hop` | What technology was developed by the organization that collaborated with Turing Institute of Bengaluru? | `['Neural Mesh v2']` | `[]` (`Abstained`) | `ent_turing_bengaluru -> COLLABORATED_WITH(out,ORG) -> FUNDED(out,PROJECT) -> USES(out,TECH)` | `[]` | Predicate asymmetry (`COLLABORATED_WITH`) | `DOC_012` stores `Nexus COLLABORATED_WITH Turing`. Enforce symmetric lookup. |
| `NVS-046` | `dev` / `multi_hop` | What technology was developed by the employer of the collaborator of the researcher who worked on Project Chronos? | `['QuantumMesh Engine']` | `[]` (`Abstained`) | `ent_proj_chronos -> WORKED_ON(in) -> COLLABORATED_WITH(out) -> EMPLOYED_BY(out) -> DEVELOPED(out)` | `[]` | Predicate asymmetry (`COLLABORATED_WITH`) | `DOC_011` stores `Moretti COLLABORATED_WITH Jenkins`. Enforce symmetric lookup. |
| `NVS-047` | `dev` / `multi_hop` | What technology was developed by the employer of the collaborator of the collaborator of Dr. Alyssa Vance? | `['QuantumMesh Engine']` | `[]` (`Abstained`) | `ent_alyssa_vance -> COLLABORATED_WITH(out) -> COLLABORATED_WITH(out) -> EMPLOYED_BY(out) -> DEVELOPED(out)` | `[]` | Predicate asymmetry (`COLLABORATED_WITH`) | Hop 2 `Jenkins -> Moretti` is stored as `Moretti -> Jenkins`. Enforce symmetric lookup + claim-level cycle prevention. |
| `NVS-048` | `dev` / `multi_hop` | Where is the employer of the collaborator of the collaborator of Dr. Daniel Kim located? | `['Bengaluru Tech Corridor', 'Zurich Innovation Center']` | `[]` (`Abstained`) | `ent_daniel_kim -> COLLABORATED_WITH(out,PERSON) -> EMPLOYED_BY(out,ORG) -> COLLABORATED_WITH(out,ORG) -> LOCATED_IN(out,LOC)` | `[]` | Predicate asymmetry + Incorrect ground-truth annotation | Hop 3 `Turing -> Nexus` fails without `COLLABORATED_WITH` symmetry; additionally, `ent_nexus_institute` has zero `LOCATED_IN` claims in corpus (`NVS-080` confirms missing). |
| `NVS-050` | `dev` / `multi_hop` | What technology was developed by the employer of the collaborator of the researcher funded by DeepLogic Labs? | `['QuantumMesh Engine']` | `[]` (`Abstained`) | `ent_deep_logic -> FUNDED(out) -> WORKED_ON(in) -> COLLABORATED_WITH(out) -> EMPLOYED_BY(out) -> DEVELOPED(out)` | `[]` | Predicate asymmetry (`COLLABORATED_WITH`) | Hop 3 `Jenkins -> Moretti` requires symmetric `COLLABORATED_WITH`. |
| `NVS-051` | `dev` / `multi_hop` | What technology was developed by the ultimate hardware partner reachable from Project Prometheus through academic and industrial collaborations? | `['QuantumMesh Engine']` | `[]` (`Abstained`) | `ent_proj_prometheus -> WORKED_ON(in) -> COLLABORATED_WITH(out) -> COLLABORATED_WITH(out) -> EMPLOYED_BY(out) -> DEVELOPED(out)` | `[]` | Predicate asymmetry (`COLLABORATED_WITH`) | Hop 3 `Jenkins -> Moretti` requires symmetric `COLLABORATED_WITH`. |
| `NVS-052` | `test` / `multi_hop` | What organization funded the hardware foundry reachable from Project Chronos? | `['Cygnus Systems']` | `[]` (`Abstained`) | `ent_proj_chronos -> WORKED_ON(in) -> COLLABORATED_WITH(out) -> EMPLOYED_BY(out) -> FUNDED(in)` | `[]` | Predicate asymmetry (`COLLABORATED_WITH`) | Hop 2 `Jenkins -> Moretti` requires symmetric `COLLABORATED_WITH`. |
| `NVS-053` | `test` / `multi_hop` | Where is the foundry reachable from Project Chronos through research collaboration located? | `['Zurich Innovation Center']` | `[]` (`Abstained`) | `ent_proj_chronos -> WORKED_ON(in) -> COLLABORATED_WITH(out) -> EMPLOYED_BY(out) -> LOCATED_IN(out)` | `[]` | Predicate asymmetry (`COLLABORATED_WITH`) | Hop 2 `Jenkins -> Moretti` requires symmetric `COLLABORATED_WITH`. |
| `NVS-055` | `test` / `multi_hop` | Trace from Cygnus Systems through its funded foundry and collaborator network to find technologies developed by downstream laboratories. | `['Cognitive Dynamics']` | `[]` (`Abstained`) | `ent_cygnus_systems -> FUNDED(out) -> COLLABORATED_WITH(out) -> EMPLOYED_BY(in) -> COLLABORATED_WITH(out) -> FOUNDED(out)` | `[]` | Predicate asymmetry (`COLLABORATED_WITH`) | Hop 4 `Jenkins -> Vance` (`DOC_012`: `Vance -> Jenkins`) requires symmetric `COLLABORATED_WITH`. |
| `NVS-064` | `test` / `contradiction` | Does any evidence dispute that Dr. Sarah Jenkins was employed by DeepLogic Labs in 2022? | `['DeepLogic Labs']` (`Contra=True`) | `[]` (`Abstained`, `Contra=False`) | `ent_sarah_jenkins -> EMPLOYED_BY(out,ORG)`, `temporal="2022"` | `[]` | Temporal constraint failure + contradiction detection gap | Substring check `"2022" in "2019-2023"` fails; plus conflicting employment interval (`2012-2015` in `DOC_013` vs `2019-2023` in `DOC_004`) is not flagged. Implement interval parsing & temporal overlap contradiction detection. |
| `NVS-066` | `dev` / `ablation` | What organization was founded by Dr. Marcus Chen when DOC_003 is excluded? | `['Nexus Bio Innovations']` | `['Synapse Bio', 'Nexus Bio Innovations']` | `ent_marcus_chen -> FOUNDED(out,ORG)` (excluded docs dropped) | `[['Dr. Marcus Chen', 'Synapse Bio'], ['Dr. Marcus Chen', 'Nexus Bio Innovations']]` | Incorrect evidence exclusion | `runner.py` & `full_noesis.py` failed to extract/pass `excluded_document_ids=['DOC_003']`. Propagate `excluded_document_ids`. |
| `NVS-067` | `dev` / `ablation` | What technology was developed by Synapse Bio when DOC_003 is ablated? | `[]` (`Abstain=True`) | `['Synaptic Core Engine']` | `ent_synapse_bio -> DEVELOPED(out,TECH)` | `[['Synapse Bio', 'Synaptic Core Engine']]` | Incorrect evidence exclusion | `excluded_document_ids=['DOC_003']` omitted by runner/adapter. |
| `NVS-069` | `dev` / `ablation` | What technology was developed by Helix Compute Foundry if DOC_011 is ablated? | `[]` (`Abstain=True`) | `['QuantumMesh Engine']` | `ent_helix_foundry -> DEVELOPED(out,TECH)` | `[['Helix Compute Foundry', 'QuantumMesh Engine']]` | Incorrect evidence exclusion | `excluded_document_ids=['DOC_011']` omitted by runner/adapter. |
| `NVS-070` | `dev` / `ablation` | Who funded Helix Compute Foundry if DOC_011 is ablated? | `[]` (`Abstain=True`) | `['Cygnus Systems']` | `ent_helix_foundry -> FUNDED(in,ORG)` | `[['Helix Compute Foundry', 'Cygnus Systems']]` | Incorrect evidence exclusion | `excluded_document_ids=['DOC_011']` omitted by runner/adapter. |
| `NVS-071` | `dev` / `ablation` | Can Neural Mesh v2 development be established without DOC_005? | `[]` (`Abstain=True`) | `['Neural Mesh v2']` | `ent_elena_rostova -> DEVELOPED(out,TECH)` | `[['Dr. Elena Rostova', 'Neural Mesh v2']]` | Incorrect evidence exclusion | `excluded_document_ids=['DOC_005']` omitted by runner/adapter. |
| `NVS-072` | `test` / `ablation` | Does Qubit Dynamics Group have verified technology without DOC_009? | `[]` (`Abstain=True`) | `['QubitSync Protocol']` | `ent_qubit_dynamics -> DEVELOPED(out,TECH)` | `[['Qubit Dynamics Group', 'QubitSync Protocol']]` | Incorrect evidence exclusion | `excluded_document_ids=['DOC_009']` omitted by runner/adapter. |
| `NVS-073` | `test` / `ablation` | Can Dr. Daniel Kim's work on Project Hyperion be proven if DOC_010 is excluded? | `[]` (`Abstain=True`) | `['Project Hyperion']` | `ent_daniel_kim -> WORKED_ON(out,PROJECT)` | `[['Dr. Daniel Kim', 'Project Hyperion']]` | Incorrect evidence exclusion | `excluded_document_ids=['DOC_010']` omitted by runner/adapter. |
| `NVS-074` | `test` / `ablation` | Can the founding of Nexus Bio Innovations be verified if DOC_014 is ablated? | `[]` (`Abstain=True`) | `['Dr. Marcus Chen']` | `ent_nexus_bio -> FOUNDED(in,PERSON)` | `[['Nexus Bio Innovations', 'Dr. Marcus Chen']]` | Incorrect evidence exclusion | `excluded_document_ids=['DOC_014']` omitted by runner/adapter. |
| `NVS-075` | `test` / `ablation` | What multi-hop technology path survives from Dr. Marcus Chen if DOC_003 is ablated? | `[]` (`Abstain=True`) | `['Synaptic Core Engine']` | `ent_marcus_chen -> FOUNDED(out,ORG) -> DEVELOPED(out,TECH)` | `[['Dr. Marcus Chen', 'Synapse Bio', 'Synaptic Core Engine']]` | Incorrect evidence exclusion | `excluded_document_ids=['DOC_003']` omitted by runner/adapter. |
| `NVS-097` | `dev` / `adversarial` | Did Dr. Alyssa Vance establish Cognitive Dynamics in the year 1850? | `[]` (`Abstain=True`, `Contra=False`) | `['Cognitive Dynamics']` (`Contra=True`) | `ent_alyssa_vance -> FOUNDED(out,ORG)`, `temporal="1850"` | `[['Dr. Alyssa Vance', 'Cognitive Dynamics']]` | Incorrect ground-truth annotation / ingested rumor polarity | `DOC_015` ingested the apocryphal 1850 pamphlet as `affirmed`, matching `NVS-060`'s identical SQP (`Cognitive Dynamics`, `Contra=True`), directly conflicting with `NVS-097`'s expectation of abstention. |
| `NVS-099` | `test` / `adversarial` | Did Apex Robotics Systems develop QubitSync Protocol as claimed by unverified rumors? | `[]` (`Abstain=True`) | `['HoloVector Architecture']` | `ent_apex_robotics -> DEVELOPED(out,TECH)` (no target constraint) | `[['Apex Robotics Systems', 'HoloVector Architecture']]` | Target entity constraint failure | Plan omits destination constraint (`target_entity_id='ent_tech_qubitsync'`), returning unrelated technology `HoloVector Architecture`. Enforce explicit destination entity filtering when specified. |

---

## 5. Contradiction Classification Mismatches (11 Cases)

| Case ID | Split / Category | Expected `contradiction_detected` | Actual `contradiction_detected` | Analysis |
| --- | --- | --- | --- | --- |
| `NVS-001` | `dev` / `single_hop` | `False` | `True` | Query traverses `ent_alyssa_vance FOUNDED ent_cognitive_dyn`, which has an active `CONTRADICTS` link from `DOC_007` (negated claim). `NVS-056` runs the identical plan expecting `True`. Engine behavior matches `test_reasoning.py::test_three_hop_traversal`. |
| `NVS-016` | `dev` / `two_hop` | `False` | `True` | Same `Vance FOUNDED Cognitive Dynamics` hop (disputed by `DOC_007`). |
| `NVS-031` | `dev` / `three_hop` | `False` | `True` | Same `Vance FOUNDED Cognitive Dynamics` hop (disputed by `DOC_007`). |
| `NVS-034` | `dev` / `three_hop` | `False` | `True` | Same `Vance FOUNDED Cognitive Dynamics` hop (disputed by `DOC_007`). |
| `NVS-044` | `test` / `three_hop` | `False` | `True` | Hop 3 traverses `ent_cognitive_dyn LOCATED_IN {Zurich, Bengaluru}`, which has an active single-valued `LOCATED_IN` contradiction (`DOC_002` vs `DOC_008`). |
| `NVS-068` | `dev` / `ablation` | `False` | `True` | Ablating `DOC_001` leaves `DOC_006` (affirmed) and `DOC_007` (negated) both active, so contradiction remains genuine. *(Also, pre-Q01 didn't propagate `DOC_001` exclusion anyway.)* |
| `NVS-086` | `dev` / `paraphrased` | `False` | `True` | Same `Vance FOUNDED Cognitive Dynamics` hop (disputed by `DOC_007`). |
| `NVS-088` | `dev` / `paraphrased` | `False` | `True` | Same `Vance FOUNDED Cognitive Dynamics` hop (disputed by `DOC_007`). |
| `NVS-097` | `dev` / `adversarial` | `False` | `True` | `DOC_015`'s `1850` claim has a registered `CONTRADICTS` edge against `DOC_007` (`negated 2022`). |
| `NVS-059` | `dev` / `contradiction` | `True` | `False` | False negative: `DOC_004` (`2019-2023`) vs `DOC_013` (`2012-2015`) disjoint employment audit conflict not linked in `builder.py` / engine contradiction detector. |
| `NVS-064` | `test` / `contradiction` | `True` | `False` | False negative: temporal interval failure (`"2022"` in `"2019-2023"`) + unlinked disjoint employment interval conflict (`DOC_004` vs `DOC_013`). |
