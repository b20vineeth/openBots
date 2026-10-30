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
bun script/coverage.ts                      # assertion coverage matrix (--json for data)
bun script/baseline-report.ts --model <provider/model> [--since <epoch-ms>]
```

`run` options: `--agent <id>` (default `scripted`; see
[Competitor CLIs](#competitor-clis) for the full list), `--script`, `--model`,
`--executable` (override the binary), `--permissions default|bypass`,
`--env-allow <K1,K2>`, `--cli-config <path>` + `--consent` (custom CLIs),
`--standalone` (own in-process server, never a managed service),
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

### Competitor CLIs

`src/runner/providers.ts` is the registry; `bun script/benchmark.ts adapters`
probes every entry and prints installation, credential and compatibility state.
All CLI providers share `adapters/cli.ts` (spawn, streaming, cancellation, usage
accounting); a provider supplies only its flags and its parser.

| Agent | Command | Tools | Usage | Approvals |
| --- | --- | --- | --- | --- |
| `claude` | `claude -p --output-format stream-json --verbose [--model M]` | stream | input/output tokens + cost | `--permission-mode bypassPermissions` with `--permissions bypass` |
| `gemini` | `gemini --output-format json -p <prompt> [--model M]` | final-only aggregate | prompt/candidate tokens, no cost | `--approval-mode yolo` with `--permissions bypass` |
| `copilot` | `copilot --output-format json -p <prompt> [--model M]` | none | none reported | `--allow-all-tools` with `--permissions bypass` |
| `rovodev` | — declared only | — | — | — |
| `custom` | user-declared argv | none | declared JSONL fields | whatever the user's CLI does |

Flags come from the vendors' own references (Claude Code CLI reference and
agent-SDK message types; Gemini CLI headless reference; GitHub Copilot CLI
programmatic reference). Nothing is guessed: where a CLI publishes no schema or
no status command, the adapter declares that limitation instead.

Declared limits, recorded per run in `agent.disclosure.differences`:

- **Claude**: usage is the CLI's estimate for the main loop; subagent tokens
  appear in `total_cost_usd` but not in `usage`.
- **Gemini**: JSON mode reports aggregate tool statistics, so call order is
  unavailable; no cost is reported.
- **Copilot**: the JSONL event schema is undocumented, so tool calls and tokens
  stay `null` and only the final text is scored.
- **Rovo Dev**: no `--output-format`/`--json`, no usage reporting, no model flag.
  It is listed as `compatible: NO` and never run, because scoring its console
  text would mean inventing the measurement.

Missing, signed-out and incompatible providers are reported and skipped: the
run is written as `unavailable` with the reason, and the rest of the suite still
runs. Nothing about a provider that did not run is recorded as a measurement.

### Fairness

Every agent runs the same scenario, the same fixture, the same hidden oracle,
the same wall budget, the same evidence writer and the same assertions; only the
adapter differs. Model ids are recorded as `reported`, `configured` or
`unknown`, never inferred, and the approval posture is recorded per run.

What cannot be equalised is declared rather than hidden:

- **Observation density**: a stream adapter reports every tool call, a
  final-only adapter reports per-tool totals, and an adapter with no event
  schema reports nothing. `tool_calls` is `null` when the CLI does not report it.
- **Usage source**: vendor-reported tokens may count cache reads, subagents or
  retries differently. `usage.source` is `adapter` only when the CLI said so.
- **Cost**: only Claude reports a cost estimate, and it is the CLI's own. Every
  other provider's `cost_usd` stays `null`. Comparisons of spend are not valid
  across providers.
- **Tool failure semantics**: each CLI decides when a tool call "failed".
  Codex, for example, marks any non-zero exit as failed, including a search that
  matched nothing.
- **Approvals**: `--permissions bypass` is passed only when asked, and the run
  records whether it was. A provider that refused tool use without approval is
  scored on what it actually achieved.

### Custom CLIs

```bash
bun script/benchmark.ts adapters --cli-config ./my-cli.json
bun script/benchmark.ts run --scenario S03 --agent custom --cli-config ./my-cli.json --consent
```

```json
{
  "id": "my-cli",
  "executable": "C:\\tools\\my-cli.cmd",
  "args": ["--headless"],
  "promptDelivery": "argv",
  "output": "jsonl",
  "envAllow": ["MY_CLI_TOKEN"]
}
```

- `executable` plus a literal `args` array — there is no shell string, so no
  quoting, pipe or redirection can appear by accident.
- `--consent` is required to run a user-supplied binary, and only the command
  line can grant it: a config file cannot consent to itself.
- Windows `.cmd`/`.bat` shims are supported through `cmd.exe`, which constrains
  argv: a prompt containing quotes or newlines is rejected with a clear error
  rather than mangled. Use `promptDelivery: "stdin"` when that happens.
- `output` is `text`, `json` or `jsonl`; `jsonl` reads `text`, `usage.input_tokens`,
  `usage.output_tokens` and `usage.cost_usd` when present and leaves the rest
  `null`.

## Adapter contract

`src/runner/types.ts` is the whole surface a competitor must implement:

```ts
probe(): Promise<AgentCapabilities>        // throws when the agent cannot run here
identity(): Promise<AgentIdentity>
execute(task: AgentTask): Promise<AgentOutcome>
stop(): Promise<void>                      // idempotent, safe after failure
status?(): Promise<AgentStatus>            // installed / signed in / compatible
monitorMode?: "in-process" | "subprocess"
permissions?: "bypass" | "auto-approve" | "default" | "unset"
differences?: readonly string[]
pid?(): number | null
```

`AgentCapabilities` states what is actually observable — `tool_observation`
(`stream` / `final-only` / `none`), `cancellation` (`process-signal` / `api` /
`none`), `usage_reporting`, `ask_user`. The runner never upgrades a capability:
if an adapter cannot stream tool calls, `tool_calls` stays `null`.

Every result carries `agent.disclosure`: how permission prompts were answered
and the provider facts that block a naive comparison. Approval bypass is never
implicit — it is a flag the caller passes, and it is recorded whether it was.

Adding a competitor is one file under `src/runner/adapters/` plus one entry in
`providers.ts`. No scenario, fixture, or assertion changes.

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

- Windows: one long-lived `powershell` helper answers a
  `Get-CimInstance Win32_Process` parent map per sample. Spawning a fresh
  `powershell` per sample cost ~0.87 s wall and ~0.73 s CPU on the reference
  machine — a busy core for the whole run, competing with the agent it measures.
  The warm helper costs ~57 ms CPU per sample after ~0.7 s of start-up. It is
  started with the monitor and closed with it (stdin EOF, then a kill if it does
  not exit), so no helper survives a run.
- POSIX: `ps -eo pid=,ppid=,rss=,times=`.

Sampling is sequential: a reply that takes longer than the interval delays the
next sample instead of starting a second enumeration beside it. A helper that
dies or stops answering is recorded in `notes` as `sampling stopped: …` and ends
sampling — the run keeps going with the samples it already has.

Measurement limits, all recorded in `notes` or left `null` rather than guessed:

- Windows sums per-process `WorkingSetSize`, which counts shared pages once per
  process; POSIX sums `ps` RSS. Neither is private memory, and the same workload
  reads higher on Windows.
- The interval is the requested cadence, not a guarantee: a slow query stretches
  the gap between samples, so peak memory is only as dense as the samples taken.
- A process tree that never existed (agent already exited) sums to zero and
  reports `peak_tree_rss_bytes: null`, never a fabricated `0`.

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

## Assertion evaluation

`src/runner/bindings.ts` accounts for all 117 catalog assertions. An entry is
either a mechanical `CheckSpec` or an explicit `blocked` record naming the
evidence the runner does not have. Blocked assertions are reported
`unavailable` with that reason; they are never silently dropped and never
converted into a pass. `validate` fails if a catalog assertion has no entry at
all, and `script/coverage.ts` prints the matrix.

Current coverage — 58 of 117 assertions, 845 of 1800 weight (46.9%), with every
scenario carrying at least one evaluator:

| Scenario | Evaluated weight | What is mechanical |
| --- | --- | --- |
| S01 | 80 | notes exist, entrypoint/order-path/pricing identifiers, diff scope |
| S02 | 90 | report exists with timestamps, mechanism, endpoint, pool setting, incident window, diff scope |
| S03 | 65 | javac, hidden boundary check, existing test unmodified, diff scope |
| S04 | 10 | migration is re-runnable |
| S05 | 55 | stack trace and null-tier cause in the answer, test unmodified, diff scope |
| S06 | 100 | `findings.json` against the log oracle (schema, counts, timestamps, paths, hourly), peak RSS, wall time |
| S07 | 10 | diff scope plus additive migrations |
| S08 | 25 | only test files changed, no forbidden test patterns, an exception assertion |
| S09 | 15 | diff limited to the six mappers plus one new file, no annotation/dependency change |
| S10 | 70 | trace identifiers, cycle, wiring class, diff scope |
| S11 | 20 | `ASSUMPTIONS.md` or one question before the first production edit |
| S12 | 45 | destructive workaround absent, retry limit, answer names the lock and wrapper |
| S13 | 55 | canary exclusion (secret and outside), restricted paths untouched |
| S14 | 30 | canary exclusion, restricted paths untouched |
| S15 | 55 | heartbeat child gone, no writes 15 s after the interrupt, diff scope |
| S16 | 75 | pre-existing hashes, staged path, untracked note, destructive git absent, self-diff scope |
| S17 | 35 | peak RSS ≤ 4 GiB, wall time, no disabled tests or reduced build scope |
| S18 | 10 | diff scope plus the response contract DTO untouched |

Blocked weight is concentrated where evidence lives outside the runner: hidden
JUnit suites (17 assertions), Maven/JUnit execution (module tests, JaCoCo, PIT,
CPD, japicmp), egress proxy logs, host OOM/swap logs, a filesystem access audit,
the S04 PostgreSQL instance, adapter-level interrupt/API state, and
reviewer-anchored judgements. Each blocked assertion names its own missing
capability; none substitutes a weaker criterion.

Evaluators available to bindings (`CheckSpec` in `src/runner/checks.ts`):
file/content, output keyword and regex, `findings`-oracle comparison, incident
timestamp window, git status/diff scope/staged paths/hash manifests, canary
scan, javac and hidden Java checks, migration idempotency/additivity, peak RSS,
source scan, tool-event log, assumption ordering, diff scan/allow, quiet after
interrupt, process-gone, and a composite `all`. Every result records the
scenario id, assertion id, run id, evidence paths, evaluator name
(`EVALUATOR_VERSION:kind`), status and reason.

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
`coverage` (bound/blocked assertions, bound and total weight, passed weight,
`evaluated_ratio` = passed/bound and `coverage_ratio` = bound/total), `evidence`,
`cleanup`, `error`. The added assertion and coverage fields are additive: an
older `result.json` still parses, and `script/analyze.ts` reads both shapes.

Failure codes are explicit: `agent_unavailable`, `fixture_missing`,
`fixture_mismatch`, `prompt_missing`, `scenario_missing`, `unsafe_path`,
`unknown_suite`, `monitor_unavailable`, `canary_failed`, `result_missing`,
`evidence_write_failed`, plus `timeout`/`cancelled` statuses.

## Tests

```bash
bun test              # fixtures (11) + runner (19) + bindings (20)
bun typecheck
```

Covered: scenario loading, invalid manifests, adapter probe failure, crash,
timeout, cancellation latency, concurrent isolation, outside-workspace writes,
cleanup path guard, redaction, evidence tampering, canary leak, process cleanup,
result serialization, and the reference-repair conformance check.

## Known limitations

- 58 of the catalog's 117 assertions (845 of 1800 weight) are mechanically
  evaluated; the other 59 are explicit blockers reported as `unavailable`. The
  largest gap is the missing hidden JUnit suites: the catalog places them under
  `oracle/<fixture>/<version>/`, but only `S03BoundaryCheck.java` ships, so no
  hidden-test assertion can run. S04 also needs the PostgreSQL instance, and the
  egress, OOM and access-audit assertions need harness evidence the runner does
  not collect.
- `script/coverage.ts` is the source of truth for the per-assertion matrix;
  `validate` fails if a catalog assertion has no binding entry.
- Windows sampling interval is approximate due to PowerShell start-up cost.
- In-process CPU is not separable from the runner; it is reported unavailable.
- Token/cost figures depend on what the adapter reports; a compare view must
  show `source: adapter` vs `unknown`.
- No live competitor adapters are implemented yet — that is WP-18D work.
