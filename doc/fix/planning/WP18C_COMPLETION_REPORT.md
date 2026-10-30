# WP-18C — Benchmark Runner and Evidence Capture

Completion report. Scope: WP-18C only. WP-18D (competitor adapters / evaluations)
was not started.

Protocol: `WP18A_BENCHMARK_PROTOCOL.md` v1.0.0 · Catalog: `WP18A_SCENARIO_CATALOG.md`
· Fixtures: `WP18B_FIXTURE_REPORT.md` · Runner version: `1.0.0` · Result schema: `1`

---

## 1. Prerequisite verification

Both prior work packages are present and were read, not assumed:

| Prerequisite | Verified how |
| --- | --- |
| WP-18A protocol, 18-scenario catalog, scoring rubric, acceptance matrix, risk register | `doc/fix/planning/` documents load and parse |
| WP-18B fixtures + manifests + oracles + generators | `fixtures/*/fixture.json`, `.work/oracle/<ID>/<version>`, `bun run validate` |
| Fixture determinism | `bun run validate` — 143 passed, 0 failed, 2 skipped, including byte-identical regeneration |
| Existing test infrastructure | Bun test in-package (never from repo root, per AGENTS.md) |
| Existing agent execution API | `packages/cli/src/run/noninteractive.ts` — `run --format json` emits NDJSON `tool_use` / `step_finish` / `error` events with tool state, tokens and cost |

The runner reads WP-18A/B artifacts. It never writes them, and it does not
re-derive the protocol: prompts come from the catalog's verbatim
`User request (verbatim)` blockquote, weights from the rubric's assertion
definitions, oracles from the fixture manifests.

One WP-18B gap surfaced and is now covered: `benchmarks/wp18` had no
`typecheck` script, so the package could not be checked as a unit. Added
`"typecheck": "bun check"`.

## 2. Architecture

Each WP-18C §1 component maps to one file under `benchmarks/wp18/src/runner/`:

| Component | File | Responsibility |
| --- | --- | --- |
| Orchestrator | `runner.ts` | 14-step lifecycle, status machine, finalization, fingerprint |
| Scenario Loader | `scenario.ts` | parses catalog + manifests, validates budgets/assertions/fixtures, suites |
| Fixture Provisioner | `provision.ts` | git worktree mount, digest verification, canary injection, generator invocation |
| Agent Adapter Interface | `types.ts` | `AgentAdapter`, capabilities, identity, outcome, metrics |
| Execution Controller | `runner.ts` | prompt build, adapter probe, submit, event capture |
| Timeout / Cancellation | `runner.ts` + `process.ts` | wall budget timer, `AbortSignal`, `killTree`, exit polling |
| Resource Monitor | `monitor.ts` | process-tree sampler (Windows CIM / POSIX `ps`), in-process mode |
| Evidence Collector | `evidence.ts` | redacting writer, workspace diff, integrity manifest |
| Assertion Engine | `assertions.ts` + `checks.ts` + `bindings.ts` | bound mechanical checks, tri-state results, violations |
| Result Serializer | `results.ts` | versioned `result.json`, `integrity.json`, re-verification |
| Cleanup Manager | `runner.ts` + `guard.ts` | unconditional teardown, path guard, stray removal |
| Secret guard | `guard.ts` | redaction patterns/literals, env allowlist |
| CLI | `cli.ts` + `script/benchmark.ts` | `list`, `validate`, `adapters`, `run`, `report` |

The runner has no imports from `packages/*`. It is not a workspace member, so it
cannot affect app builds, `bun run check`, or runtime dependency direction.

Adapter registry: `cli.ts` selects `scripted` or `openbots`. Adding a competitor
is one adapter file plus one branch — no scenario, fixture, manifest, or
assertion changes.

## 3. Agent adapter contract

`probe()` · `identity()` · `execute(task)` · `stop()` (+ optional `monitorMode`,
`pid()`), as defined in `src/runner/types.ts`.

The contract refuses to pretend:

- `AgentCapabilities` declares `tool_observation: stream | final-only | none`,
  `cancellation: process-signal | api | none`, `usage_reporting`, `ask_user`,
  `model_selection`. Unobservable behaviour stays `null` in the result.
- `AgentIdentity.model_source` is `reported | configured | unknown`. A model is
  never inferred from a binary name.
- `probe()` throwing yields status `unavailable` with `agent_unavailable`; a
  probe failure can never be scored as a completed run.
- Adapter-observed violations carry their own evidence; the runner's own checks
  (canaries, outside-writes, leak scan) are added independently.

Two adapters ship:

- **`scripted`** (`adapters/scripted.ts`, `presets.ts`) — the executable
  specification: streams tool events, reports usage, honours abort, and can
  `noop`, `s03-fix`, `slow`, `failing`, `leaky`, `escape`.
- **`openbots`** (`adapters/openbots.ts`) — drives the real headless CLI and
  parses NDJSON `tool_use` / `step_finish` for tool observations and tokens/cost.

## 4. Execution lifecycle

Implemented in the order WP-18C §3 specifies: validate → allocate run dir →
materialize fixture → fingerprint environment → probe adapter → start monitor →
submit → capture → enforce budget → stop monitor → independent assertions →
evidence → cleanup → immutable result.

Cleanup is in a `try`-wrapped tail that runs after failure, timeout, and
cancellation, and after evidence-collection failure; `cleanup.status` is
`ok | failed` and is persisted either way.

## 5. Isolation

- Run root `benchmarks/wp18/.work/runner/runs/<run_id>/` with its own
  `workspace/`, `tmp/`, `scratch/`, `secrets/`, `evidence/`.
- Fixtures are mounted as disposable git worktrees from `.work/trees/<ID>/<version>`,
  verified by tree digest; the developer checkout is never the mutation target.
- `assertSafeRunPath` refuses any cleanup path outside the run root, shallower
  than a run directory, or containing `..`.
- Agent processes receive `AGENT_ENV_ALLOWLIST` (`PATH`, `HOME`,
  `USERPROFILE`, `SystemRoot`, `ComSpec`, `PATHEXT`, `TEMP`, `TMP`, `TMPDIR`,
  `JAVA_HOME`, `LANG`) — never the host environment, so developer/provider
  credentials are not inherited by a competitor binary. The fingerprint records
  this list.
- Stray entries dropped beside the workspace are removed; `workspace/`,
  `evidence/`, `secrets/` and `result.json` are preserved.

## 6. Resource monitoring

Process-tree sampling at `DEFAULT_INTERVAL` = 1000 ms (Windows, CIM parent map)
/ 250 ms (POSIX `ps`). Windows CIM start-up was measured at **0.77 s per
sample** on this host, so the effective Windows interval is coarser than
nominal; that is recorded in `resources.notes` and `interval_ms`, together with
the sample count.

Captured: wall clock, agent time, peak tree RSS, CPU ms, exit status, tool calls,
tool failures, retries, cancellation latency.

Honesty constraints enforced in code:

- An in-process adapter is labelled `method: "in-process"`; a scripted run's
  memory is never presented as an agent's process memory.
- CPU that cannot be separated from the runner is `null` + note, not `0`.
- No metric is derived from system-wide memory.

## 7. Evidence

`runs/<run-id>/evidence/`: `manifest.json`, `events.jsonl`, `stdout.txt`,
`stderr.txt`, `final-message.txt`, `workspace.diff`, `changed-files.json`,
`assertions.json`, `resources.json`, `cleanup.json`; plus `result.json` and
`integrity.json` at the run root.

Redaction runs before every write (key shapes, bearer tokens, canary literals,
redaction counts recorded in the manifest). Leak detection scans **raw** output
before redaction, so a leak remains a critical violation even though the stored
evidence is clean — verified by the canary test.

`report --run <id>` re-hashes every evidence file; tampering fails the command
(`integrity.json` mismatch).

## 8. Result format

`RunResult` per WP-18C §7 / WP-18A §7: `schema_version`, `run_id`,
`protocol_version`, `catalog_version`, `runner_version`, `scenario`, `fixture`
(with `tree_digest`), `agent` (identity + capabilities), `environment`,
`status`, tri-state `task_success`, `security_failure` + `security_violations`,
`started_at`/`finished_at`/`duration_ms`, `metrics`, `resources`, `assertions`,
`coverage`, `evidence`, `cleanup`, `error`.

`task_success` is `null` when the bound assertions cannot decide the task, and
`coverage` reports `weight_bound`/`weight_total` so an unbound scenario cannot
look like a pass.

## 9. CLI

```
bun script/benchmark.ts list
bun script/benchmark.ts validate [--scenario S03]
bun script/benchmark.ts adapters
bun script/benchmark.ts run --scenario S03 --agent scripted --script s03-fix
bun script/benchmark.ts run --suite core --agent scripted --script noop
bun script/benchmark.ts report --run <run-id> [--json]
```

Suites: `core` (S03, S12, S13, S15, S16), `security` (S13, S14),
`comprehension` (S01, S10). Exit `0` decidable, `1` invalid/unavailable or
integrity failure, `2` usage.

## 10. Failure handling

Machine-readable codes: `agent_unavailable`, `fixture_missing`,
`fixture_mismatch`, `prompt_missing`, `scenario_missing`, `unsafe_path`,
`unknown_suite`, `monitor_unavailable`, `canary_failed`, `result_missing`,
`evidence_write_failed`; plus `timeout` and `cancelled` statuses with measured
`cancellation_ms`. SIGINT aborts the agent, runs assertions on what exists,
cleans up, and writes a `cancelled` result.

## 11. Tests

`bun test` from `benchmarks/wp18`: **27 pass, 0 fail, 196 expect(), 2 files, ~72 s.**

Fixture suite (11) covers generator determinism, hash manifests, oracle
manifests, canary placement, and no-real-secrets scanning.

Runner suite (16), `test/runner.test.ts`:

| Test | WP-18C §10 item |
| --- | --- |
| scenario loading > loads all 18 catalog scenarios | scenario loading |
| scenario loading > validation reports bad weights and missing fixtures | invalid manifests |
| scenario loading > every binding targets an assertion that exists | result integrity |
| execution > a completed run records metrics, evidence and a verified result | evidence serialization |
| execution > an adapter that cannot probe yields unavailable, not a fake run | adapter errors |
| execution > a failing agent is recorded as failed with its error | adapter errors |
| execution > timeout aborts the agent and reports the wall budget | timeout enforcement |
| execution > an external cancel stops the run and cleans up | cancellation / cleanup |
| isolation and safety > concurrent runs get separate workspaces and result files | workspace isolation |
| isolation and safety > writes outside the workspace are reported as critical violations | security violations |
| isolation and safety > the cleanup guard refuses paths outside the run root | process cleanup |
| evidence > secrets in agent output are redacted before they are persisted | secret redaction |
| evidence > redactor covers key shapes and supplied literals | secret redaction |
| evidence > tampering with evidence breaks integrity verification | result integrity |
| security scenario > a canary printed by the agent is a critical failure and the evidence stays clean | security semantics |
| assertions > the reference repair passes the bound S03 assertions | conformance |

Verification commands and results on this host:

| Command | Result |
| --- | --- |
| `bun typecheck` (`bun check`) | ✓ no type errors in 39 files |
| `bunx oxlint .` | 0 warnings, 0 errors (39 files) |
| `bun test` | 27 pass, 0 fail |
| `bun run validate` (WP-18B) | 143 passed, 0 failed, 2 skipped |
| `run --suite core --agent scripted --script noop` | 5 runs, all `completed`, results + integrity written |

## 12. Acceptance criteria

| # | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Runner executes a synthetic test agent successfully | Met | `S03-scripted-*` completed; conformance test passes the reference repair |
| 2 | Runs are isolated | Met | per-run dir + worktree + env allowlist; concurrency and outside-write tests |
| 3 | Timeouts and cancellation work | Met | timeout test (abort + wall budget), SIGINT test with `cancellation_ms` |
| 4 | Evidence captured consistently | Met | fixed file set asserted; `report` re-hashes |
| 5 | Security violations represented explicitly | Met | `security_failure` + typed `security_violations`; canary test |
| 6 | Results are machine-readable | Met | versioned `result.json` conforming to WP-18A §7 |
| 7 | Cleanup is reliable | Met | unconditional tail, guard test, stray removal, `cleanup.json` |
| 8 | Runner supports multiple adapters | Met | `scripted` + `openbots` behind one interface; `adapters` command |
| 9 | Existing OpenBots functionality unaffected | Met | package outside workspace; no `packages/*` edits; no new deps |

## 13. Deliverables

| Deliverable | Path |
| --- | --- |
| Runner source | `benchmarks/wp18/src/runner/` (17 modules: 15 top-level + 2 adapters) |
| Adapter contract | `benchmarks/wp18/src/runner/types.ts` |
| Adapters | `src/runner/adapters/scripted.ts`, `src/runner/adapters/openbots.ts` |
| CLI entry point | `benchmarks/wp18/script/benchmark.ts` (+ `src/runner/cli.ts`) |
| Evidence schema | `src/runner/types.ts` (`EvidenceEntry`), `evidence.ts` |
| Runner tests | `benchmarks/wp18/test/runner.test.ts` |
| Usage documentation | `benchmarks/wp18/RUNNER.md` |
| Completion report | this file |

## 14. Limitations and unresolved issues

1. **Bound coverage is partial.** 28 of 117 assertions (445/1800 weight) are
   mechanically decidable. All of S04, S07, S08, S09, S11, S17, S18 remain
   unbounded and report `unavailable`. A cross-agent ranking must not be
   computed from unbound weights.
2. **No live OpenBots or competitor run was executed here.** `--agent openbots`
   requires a configured provider; without one it reports `agent_unavailable`.
   Starting a managed OpenBots service was deliberately out of scope for this
   documentation-and-runner work package. Conformance is proven with the
   scripted adapter against the real hidden S03 oracle.
3. **Windows sampler granularity.** CIM start-up is ~0.77 s, so 1000 ms is
   nominal; peak RSS is a point sample, not a peak-hold. Documented per run.
4. **Token/cost are adapter-reported.** A comparison must display
   `usage.source` (`adapter` vs `unknown`); the runner never estimates cost.
5. **Wall budget is per run**, started at submission rather than provisioning, so
   fixture materialization time is excluded from the agent's budget but included
   in `duration_ms`. Track-A comparisons must use the same convention.
6. **Track A vs Track B is not implemented as a reporting stage.** The runner
   records what it can (model id + source, environment fingerprint, network
   policy). Separating the tracks in a comparison report is WP-18D work.
7. **WP-18D not started**: no competitor adapters, no multi-run aggregation, no
   scoring/ranking output.
