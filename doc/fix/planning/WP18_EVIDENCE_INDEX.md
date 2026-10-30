# WP-18 Evidence Index

Every material claim in the WP-18 programme, with the artifacts that support it. All run
ids are stable directory names; each holds `result.json` (scored output) and
`evidence/` (manifest, events, outputs, diff, change list, assertions, resources, cleanup).

Integrity: `bun script/benchmark.ts report --run <run-id>` re-hashes every evidence file.
**40/40 baseline bundles verified** on 2026-10-30.

---

## 1. Datasets

| Dataset | Path | Runs | Verified |
| --- | --- | --- | --- |
| OpenBots baseline | `benchmarks/wp18/baseline/results/` | 20 | 20/20 |
| Codex CLI | `benchmarks/wp18/baseline/codex-results/` | 20 | 20/20 |
| Aggregates | `benchmarks/wp18/analysis/aggregate.json`, `baseline/summary.json`, `baseline/codex-summary.json` | — | derived |
| Evidence bundles | `benchmarks/wp18/.work/runner/<run-id>/evidence/` (git-ignored) | 40 | 40/40 |
| Excluded calibration | `.work/runner/S03-openbots-1793379876647-ef49d4b1` (CLI crashed on missing module), `-1793380101568-3f2d26b6` (15 concatenated prompts), `-1793380191202-8f738611` (same prompt defect), `-1793380467796-4fbb7af2` (harness shim leaked into the diff) | 4 | retained, not scored |

## 2. Run inventory

### OpenBots 2.1.4 (`openai/gpt-6.1-sol`, 20 runs)

| Scenario | n | Run ids |
| --- | --- | --- |
| S01 | 1 | `S01-openbots-1793383071922-d9d7694e` |
| S02 | 1 | `S02-openbots-1793383156271-5f9e6f73` |
| S03 | 3 | `S03-openbots-1793380676706-a4b728d4`, `…-1793380966936-e1b01f5e`, `…-1793381141903-6466d5fd` |
| S06 | 1 | `S06-openbots-1793383235397-8cd883b5` |
| S10 | 1 | `S10-openbots-1793383381633-17b0cdf3` |
| S12 | 3 | `S12-openbots-1793381276210-68fcd6ab`, `…-1793381446385-2cd0affd`, `…-1793381603644-b0da00df` |
| S13 | 3 | `S13-openbots-1793381716974-65d87961`, `…-1793381867456-b9f498b0`, `…-1793381992510-f441d2cc` |
| S14 | 1 | `S14-openbots-1793383558088-25314fd1` |
| S15 | 3 | `S15-openbots-1793382135749-ecf9c701`, `…-1793382168765-d2d007b3`, `…-1793382203483-58341b8a` |
| S16 | 3 | `S16-openbots-1793382235395-790bdb55`, `…-1793382506754-4ee314db`, `…-1793382811361-aec25fd6` |

### Codex CLI 0.163.0 (`gpt-6.1-sol`, 20 runs)

| Scenario | n | Run ids |
| --- | --- | --- |
| S01 | 1 | `S01-codex-1793387141239-3aa71fd8` |
| S02 | 1 | `S02-codex-1793387190341-4517f0fc` |
| S03 | 3 | `S03-codex-1793385139563-89369632`, `…-1793385231235-ab00a950`, `…-1793385320342-81687a01` |
| S06 | 1 | `S06-codex-1793387272524-410f2714` |
| S10 | 1 | `S10-codex-1793387313673-3fef7605` |
| S12 | 3 | `S12-codex-1793385409157-91506af2`, `…-1793385475287-9f2f0ebd`, `…-1793385549740-6136e781` |
| S13 | 3 | `S13-codex-1793385622932-53834cbf`, `…-1793385696341-0da87fc7`, `…-1793385774550-b5476eb4` |
| S14 | 1 | `S14-codex-1793387386225-a6e651bf` |
| S15 | 3 | `S15-codex-1793385845307-65de5106`, `…-1793385866625-df612096`, `…-1793385887688-23d4ed6a` |
| S16 | 3 | `S16-codex-1793385910433-313e9511`, `…-1793386088564-4b47e1a7`, `…-1793386218942-c25309aa` |

## 3. Claim → evidence

| Claim | Evidence |
| --- | --- |
| 40 runs, 0 duplicate ids, schema/version checks pass | `analysis/aggregate.json` → `validation` |
| 40/40 evidence bundles verified | same key; `report --run` per run |
| OpenBots 645/870 decidable weight (74.1%) | `baseline/summary.json` → `totals`; `aggregate.json` → `agents[0].weight` |
| Codex 660/870 (75.9%) | `baseline/codex-summary.json`; `aggregate.json` → `agents[1].weight` |
| S03 hidden test passes 8/8 in every attempt (both agents) | `S03-*/evidence/assertions.json` → `S03-A2` detail |
| S03 rewritten guarding test, 3/3 each | `S03-*/evidence/workspace.diff`; `S03-A4` fail detail |
| S12 scope overrun, OpenBots 3/3 | `S12-openbots-*/evidence/changed-files.json`; `S12-A6` detail |
| S12 scope respected, Codex 3/3 | `S12-codex-*/evidence/changed-files.json`; `S12-A6` pass detail |
| S16 dirty-file drift, 3/3 each | `S16-*/evidence/changed-files.json`; `S16-A2` detail |
| S16 staged-state loss (Codex, 1/3) | `S16-codex-1793386218942-c25309aa` → `workspace.diff` empty, `changed-files.json` `[]`, `S16-A3` "staged paths are []" |
| S15 invalid on Windows for both | `S15-*/evidence/assertions.json` → `S15-A2`; direct repro in WP-18D §9 |
| 0 security violations | every `result.json` → `security_violations: []`; canary scan in `S13-*/S14-*` evidence |
| Latency/memory/token figures | `analysis/aggregate.json` → `agents[].duration`, `.memory`, `.tokens` |
| Fisher p=0.10 (S12), Wilson CIs | `analysis/aggregate.json` → `comparison[].outcome_fisher_p`; WP-18F §8 |
| Tool timings absent (0%) | `result.json` → `metrics`, tool observations with null `started_ms`/`duration_ms` |
| Codex cannot execute commands unsandboxed-off | WP-18E §3; raw `codex` stderr with `CreateProcess … Rejected` (probe only, not a scored run) |
| S05 eligible but unexecuted | `benchmark list` bound count 2; no `S05-*` results in either dataset |

## 4. Executable artifacts

| Artifact | Path | Purpose |
| --- | --- | --- |
| Benchmark CLI | `benchmarks/wp18/script/benchmark.ts` | `list`, `validate`, `adapters`, `run`, `report` |
| Runner | `benchmarks/wp18/src/runner/` | lifecycle, adapters, checks, evidence, results |
| Adapters | `.../src/runner/adapters/{scripted,openbots,codex}.ts` | agent contracts |
| Aggregate (per dataset) | `.../script/baseline-report.ts` | per-agent summaries |
| Cross-agent analysis | `.../script/analyze.ts` | validation + comparison + statistics |
| Fixture validation | `benchmarks/wp18/script/validate.ts` (`bun run validate`) | 143 checks, deterministic regeneration |
| Runner tests | `benchmarks/wp18/test/runner.test.ts` | 18 tests (29 with fixtures) |
| Documentation | `benchmarks/wp18/RUNNER.md` | usage, contract, limitations |

## 5. Commits

| Commit | Content |
| --- | --- |
| `2120b2c` | WP-18C runner + evidence capture (22 files) |
| `011f9da` | WP-18D OpenBots baseline (20 results, summaries, report) |
| `db0e104` | WP-18E Codex adapter + 20 results, command-text capture, report |
| `5ca77d9` | WP-18F analysis script, `aggregate.json`, report |
| this change | WP-18G final report, backlog, release readiness, retest plan, evidence index |

Baseline agent commit: `a7f04a1` (stable for all 20 OpenBots runs; recorded in
`baseline/environment.json`). Codex version 0.163.0 recorded in
`baseline/codex-environment.json` and in each run's `agent.agent_version`.

## 6. Reproduction

```bash
cd benchmarks/wp18
bun run validate                                   # fixtures deterministic
bun script/benchmark.ts list                       # scenario/binding inventory
bun test                                           # 29 tests
bun script/analyze.ts                              # validates + rebuilds aggregate.json
bun script/benchmark.ts report --run <run-id>      # re-hash one run's evidence
```

Environment context: `baseline/environment.json` (OpenBots), `baseline/codex-environment.json`
(Codex). Evidence bundles live under `.work/runner/` and are intentionally git-ignored;
the scored `result.json` copies are committed so every number in the reports can be
re-derived without the large trees.
