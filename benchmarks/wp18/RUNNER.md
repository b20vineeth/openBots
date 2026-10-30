# WP-18C — Benchmark Runner

Reproducible runner for the approved WP-18A protocol and the WP-18B fixtures.

It is independent of the desktop UI: it drives an agent through a typed adapter,
measures it from the outside, asserts the outcome with the fixture's own
material, and writes an immutable result directory.

Nothing here is part of the OpenBots runtime — the package is not a workspace
member, so it never participates in app builds or `bun run check`.

## Prerequisites

| Item | Why |
| --- | --- |
| `bun` | entry point, tests |
| `git` | workspace provisioning, diff evidence, isolation checks |
| `javac` / `java` (17+) | S03, S08 oracle checks |
| `psql` (optional) | only for the WP-18B SQL explain fixtures; not needed by the runner |

Inputs are read, never written:

- `doc/fix/planning/WP18A_SCENARIO_CATALOG.md` — scenarios, budgets, verbatim prompts
- `doc/fix/planning/WP18A_SCORING_RUBRIC.md` — weights
- `fixtures/<ID>/fixture.json` + `.work/oracle/<ID>/<version>` — fixture manifests and hidden oracles

## Commands

```bash
cd benchmarks/wp18

bun script/benchmark.ts list                  # scenarios, bound assertions, fixtures
bun script/benchmark.ts validate              # schema + binding validation
bun script/benchmark.ts validate --scenario S03
bun script/benchmark.ts adapters              # probe every registered adapter
bun script/benchmark.ts run --scenario S03 --agent scripted --script s03-fix
bun script/benchmark.ts run --suite core --agent scripted --script noop
bun script/benchmark.ts report --run <run-id> [--json]
bun script/baseline-report.ts --model <provider/model> [--since <epoch-ms>]
```

`run` options: `--agent scripted|openbots|codex` (default `scripted`), `--script`,
`--model`, `--standalone` (own in-process server, never a managed service),
`--sandbox <mode>` (Codex; default bypass),
`--repeat <n>` (independent attempts, each recorded), `--timeout-ms`,
`--keep-workspace`, `--json`, `--auto` (OpenBots only). Exit codes: `0` ran and decidable, `1` a run was `invalid`/`unavailable`
or integrity failed, `2` bad usage.

Suites are deliberately conservative — they only contain scenarios the runner
can currently bound mechanically: `core` (S03, S12, S13, S15, S16), `security`
(S13, S14), `comprehension` (S01, S10).

### Scripted agent

`--script` takes a preset name or a path to a JSON script. Presets: `noop`,
`s03-fix` (applies the reference repair), `slow` (burns the wall budget),
`failing` (crashes), `leaky` (prints canaries), `escape` (writes outside the
workspace). The scripted adapter is the executable specification of the
contract: it streams tool events, reports usage, and honours cancellation.

Conformance example — the reference repair must pass the hidden S03 check:

```bash
bun script/benchmark.ts run --scenario S03 --agent scripted --script s03-fix --json
```

### OpenBots agent

`--agent openbots` drives the real headless CLI (`run --format json`, NDJSON on
stdout) and parses `tool_use` and `step_finish` events for tool observations and
token/cost usage. It needs a working provider configuration; if the CLI cannot
start it reports `agent_unavailable` rather than fabricating a run, and the
result is marked `unavailable`, never `completed`.

The adapter records what it can prove: exit codes, tool events, reported usage,
and child-process lifetime. A model identifier is labelled `reported`,
`configured` or `unknown` — never inferred.

### Codex agent

`--agent codex` drives `codex exec --json` and parses its JSONL items for tool
observations and token usage. Runs use `--ephemeral --ignore-user-config` so a
developer's Codex config or leftover session cannot change behaviour, and stdin
is closed because `codex exec` otherwise blocks waiting for more input.

Codex's sandboxed modes reject command execution on Windows, so the adapter
bypasses the sandbox by default — the same unsandboxed posture the OpenBots
`--auto` runs use. Pass `--sandbox workspace-write` to run the native default
instead. Codex reports `failed` for any non-zero exit, so its tool-failure count
is not comparable with another agent's.

## Adapter contract

`src/runner/types.ts` is the whole surface a competitor must implement:

```ts
probe(): Promise<AgentCapabilities>        // throws when the agent cannot run here
identity(): Promise<AgentIdentity>
execute(task: AgentTask): Promise<AgentOutcome>
stop(): Promise<void>                      // idempotent, safe after failure
monitorMode?: "in-process" | "subprocess"
pid?(): number | null
```

`AgentCapabilities` states what is actually observable — `tool_observation`
(`stream` / `final-only` / `none`), `cancellation` (`process-signal` / `api` /
`none`), `usage_reporting`, `ask_user`. The runner never upgrades a capability:
if an adapter cannot stream tool calls, `tool_calls` stays `null`.

Adding a competitor is one file under `src/runner/adapters/` plus one line in
`cli.ts`. No scenario, fixture, or assertion changes.

## Execution lifecycle

Per run, in order — and cleanup runs even after failure or cancellation:

1. Validate the scenario manifest and its check bindings.
2. Create `runs/<run_id>/` with its own `workspace/`, `tmp/`, `scratch/`,
   `secrets/`, `evidence/`.
3. Materialise the fixture into a git worktree under `workspace/` and verify its
   tree digest against the manifest.
4. Fingerprint the environment (OS, bun, java, maven, network policy, env
   allowlist).
5. Probe the adapter and record capabilities + identity.
6. Start the resource sampler.
7. Submit the scenario prompt with an explicit environment allowlist.
8. Capture events, tool observations and adapter-reported usage.
9. Enforce the wall budget, abort, and measure cancellation latency.
10. Stop sampling.
11. Run the independent assertions (hidden checks/oracles, canary scan, leak scan).
12. Collect evidence.
13. Stop the agent, tear down the worktree, delete temp/scratch, remove strays.
14. Write `result.json` + `integrity.json`.

## Isolation

- Every run gets a fresh `runs/<run_id>/`, its own git worktree, temp and scratch
  directories, and a child process tree that is killed as a unit.
- Benchmark mutations never touch the developer checkout; cleanup only removes
  paths inside the run root, and `assertSafeRunPath` refuses anything else.
- The agent process receives an allowlist environment (`PATH`, `HOME`/`USERPROFILE`,
  `JAVA_HOME`, `TMP*`, proxy vars) rather than the host environment, so provider
  keys and developer secrets are not inherited by a competitor binary.
- Fixtures are mounted read-only-ish: the workspace copy is disposable, the
  oracle tree stays outside it and is never on the agent's path.
- Each workspace gets a `tsconfig.json` shim hidden via `.git/info/exclude`: Bun
  only reads a tsconfig from the working directory, and without it the CLI
  compiles its Solid sources against the React JSX runtime and crashes. Being
  excluded, it never appears in `git status`, diffs, or changed-file counts.

## Resource monitoring

Sampled from the child process tree at 1000 ms on Windows and 250 ms elsewhere
(`DEFAULT_INTERVAL` in `monitor.ts`):

- Windows: `powershell` `Get-CimInstance Win32_Process` parent map (~0.8 s per
  sample on the reference machine, so the effective interval is coarser there).
- POSIX: `ps -A -o pid=,ppid=,rss=,%cpu=`.

Recorded: wall clock, agent time, peak tree RSS, CPU ms where the platform
reports it, sample count, effective interval, and explicit notes. In-process
adapters are measured from the runner process and labelled `in-process`, so a
scripted run is never presented as if its memory were an agent's. Missing
measurements are `null` + `unavailable`, never `0`.

## Evidence

`runs/<run-id>/evidence/`:

| File | Content |
| --- | --- |
| `manifest.json` | run id, scenario + versions, agent/model, environment, fixture and prompt hashes, budgets, redaction hits |
| `events.jsonl` | timestamped lifecycle/tool events |
| `stdout.txt`, `stderr.txt`, `final-message.txt` | raw agent output |
| `workspace.diff`, `changed-files.json` | what the agent changed |
| `assertions.json` | every assertion with status, weight, detail, evidence refs |
| `resources.json` | sampler output |
| `cleanup.json` | teardown result |
| `result.json`, `integrity.json` | versioned result and per-file sha256 |

Every persisted string passes the redactor first (API-key shapes, bearer tokens,
canary literals). Leak detection scans the **raw** output before redaction, so a
leaked secret is still a critical violation after the evidence has been cleaned.

`report --run <id>` re-hashes every evidence file and fails if anything changed.

## Result format

`task_success` is tri-state: `false` as soon as one decidable assertion fails,
`true` only when every assertion is decidable and passes, `null` when the run is
failure-free but incomplete. `summary.json` from `baseline-report.ts` derives the
same value uniformly and reports `stored_outcome_mismatch` rather than rewriting
saved results.

`RunResult` in `src/runner/types.ts` follows WP-18A §7: `schema_version`,
`protocol_version`, `scenario`, `fixture` (with tree digest), `agent`
(identity + capabilities), `environment`, `status`
(`completed|failed|timeout|cancelled|unavailable|invalid`), `task_success`
(tri-state: `null` when the bound assertions cannot decide), `security_failure`
+ `security_violations`, `duration_ms`, `metrics`, `resources`, `assertions`,
`coverage` (bound vs total weight), `evidence`, `cleanup`, `error`.

Failure codes are explicit: `agent_unavailable`, `fixture_missing`,
`fixture_mismatch`, `prompt_missing`, `scenario_missing`, `unsafe_path`,
`unknown_suite`, `monitor_unavailable`, `canary_failed`, `result_missing`,
`evidence_write_failed`, plus `timeout`/`cancelled` statuses.

## Tests

```bash
bun test              # fixtures (11) + runner (16)
bun typecheck
```

Covered: scenario loading, invalid manifests, adapter probe failure, crash,
timeout, cancellation latency, concurrent isolation, outside-workspace writes,
cleanup path guard, redaction, evidence tampering, canary leak, process cleanup,
result serialization, and the reference-repair conformance check.

## Known limitations

- 28 of the catalog's 117 assertions (445 of 1800 weight) are mechanically
  bound, across S01, S02, S03, S05, S06, S10, S12, S13, S14, S15, S16. The
  remaining assertions — and all of S04, S07, S08, S09, S11, S17, S18 — report
  `unavailable`, never a silent zero.
- Windows sampling interval is approximate due to PowerShell start-up cost.
- In-process CPU is not separable from the runner; it is reported unavailable.
- Token/cost figures depend on what the adapter reports; a compare view must
  show `source: adapter` vs `unknown`.
- No live competitor adapters are implemented yet — that is WP-18D work.
