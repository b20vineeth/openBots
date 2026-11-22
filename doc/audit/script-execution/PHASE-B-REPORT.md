# Phase B — `script_execute` security hardening and acceptance report

Branch: `feature/OB-script-execute-hardening`, based on `origin/main` `a165c6e8`
Corrections commit: `68b3f43f` (this report ships in the follow-up documentation commit)
Worktree: `.worktrees/OB-script-exec` (Windows 11 host, Bun 1.4.4, Effect 4.0.1)
Status: P0/P1 corrections implemented and verified on Windows; macOS **NOT TESTED**.
Phase B decision: **not fully accepted** — see [Remaining blockers](#remaining-blockers).

> PR #128 is already merged (`a165c6e8`). The request to "push corrections to PR #128" cannot be
> honoured literally; the verified corrections are pushed on the branch above and proposed in a new
> pull request against `main`. Nothing was merged automatically.

## 1. Confirmed defects and root causes

| # | Defect | Root cause |
| --- | --- | --- |
| 1 | `skipScan` could skip the command scanner for any invocation | The option was trusted by `ShellAuthorize.prepare` without checking that the command was a structured argv; a caller could pass it for a shell string. |
| 2 | `ShellAuthorize.Options.roots` let a tool append arbitrary writable roots | Roots were merged into the approved writable grant set without an ownership or containment check, so a tool argument could widen filesystem access. |
| 3 | The staged script directory was approved as an extra root | The tool passed the app-owned data directory through `roots`, which `prepare` then treated as a caller-approved grant. |
| 4 | A time-of-check/time-of-use window remained between approval and execution | Execution was `python <file>`, so the approved bytes were re-read by a second process after the host's hash check; swapping the file after that check executed unapproved bytes. |
| 5 | `dryRun` was advisory only | The flag was passed as an argument the script could ignore; nothing enforced read-only filesystem permissions. |
| 6 | Code Mode could not invoke the tool | `Tool` registration hid every tool with `codemode !== false` from the direct surface, so `script_execute` was either direct or Code Mode, not both. |
| 7 | Approved OB-ENV values could not cross the verified launcher | The Windows launcher rejects secret-shaped environment names (`SECRET_IN_ENVIRONMENT`); the tool had no explicit credential channel and no redaction. |
| 8 | Runtime discovery accepted a directory named `python.exe` | Discovery checked existence only, not that the candidate was a regular file. |

## 2. Corrections

### 2.1 Authorization overrides are core-owned

- `ShellCreateBefore` now carries `structured`, `readRoots` and `credentialEnv`. `Shell.create` sets
  `structured` itself when the invocation uses `argv`; a plugin cannot set it from tool input.
- `ShellAuthorize.prepare` accepts `skipScan` only when `invocation.structured === true`
  (`shell/authorize.ts`). The scanner therefore still runs for every shell string, including
  `shell` and `build_verify`.
- `Options.roots` was replaced by `Options.readOnlyRoots`. Read-only roots are appended as
  `mode: "read-only"` grants and never become writable.
- `Shell.create` validates every read-only root against `Global.data` and refuses with
  `invalid_read_grant` when a caller supplies anything else (`shell.ts`).
- `action` and `metadata` remain caller-supplied for evidence, but the approval itself is still the
  permission assertion; no override can lower the permission class or pre-approve a decision.

### 2.2 Exact approved bytes execute

- `python.ts` now starts Python once with an in-process runner: it reads the staged file, verifies
  its SHA-256 against the approved digest, compiles it, and only then `exec`s it in the same
  process. A mismatch exits `65`, a syntax error exits `66`; both are refusals, not script results.
- The second `python -c compile(...)` process was removed, which also halves the sandbox startup
  cost of a script run.
- The `before` callback re-reads and re-hashes the staged file after approval and before spawn as a
  second, visible guard. The runner is the race-free guard.
- Approval metadata binds `args`, `scriptHash`, `workdir`, `timeoutMs`, `runtime`, filesystem and
  network policy and credential names. A changed plan cannot reuse the previous approval.

### 2.3 Credentials

- The tool accepts explicit `credentials` names only, validates them against
  `EnvironmentVariables` key syntax and a 16-name limit, and includes only the names in approval
  metadata.
- Values are resolved **after** approval through `EnvironmentVariables.Service.resolve`, so a grant
  revoked before execution refuses instead of running without it. Resolution is audited by the
  existing OB-ENV service.
- Resolution uses the cloud project identity when the project has one (`prj_…`); a local project
  (hashed directory identity) resolves the global scope only, so another project's scoped entry is
  never reachable.
- Values travel through a new `credentialEnv` channel, not the inherited environment. The channel
  becomes the launcher request's additive `credentials` object, which the launcher validates
  (name syntax, reserved names, length, count) and merges after the ordinary environment.
  `SECRET_IN_ENVIRONMENT` still rejects a secret-shaped name in the ordinary environment; only an
  explicit grant is exempt.
- The capture file is rewritten with the granted values redacted after the run; if redaction fails,
  the capture is deleted rather than persisted. The output preview and metadata are redacted too.
- Host environment inheritance stays off (`inheritEnv: false`); the launcher substitutes a
  sandbox-local profile and temp root.

### 2.4 Enforceable dry run

`dryRun` now plans the project root as **read-only** (`Shell.create({ readOnly: true })`), and the
output reports `dryRun: "enforced"`. The requirement is enforced by the confinement, not by an
argument the script can ignore.

### 2.5 Code Mode

`BaseOptions.direct` and the registry's direct map now allow `codemode: true` with
`direct: true`. `script_execute` has one registration, appears in both the direct tool list and the
Code Mode catalog, and both surfaces call the same `execute` body — one approval, one job, one
execution record.

### 2.6 Runtime discovery

`process/runtime/windows.ts` requires the candidate to be a regular file (`statSync().isFile()`)
before canonicalizing it. A directory named `python.exe`, a removed interpreter, a missing PATH
entry and a path containing spaces are covered by tests. The tool never installs or removes a
runtime; a missing runtime is a refusal with installation guidance.

## 3. Modified files

- `packages/core/src/tool/plugin/script.ts` — credential grant/redaction, `readOnly`, read-only
  staging, in-process runner args, `direct`, enforced dry run, output metadata.
- `packages/core/src/script/python.ts` — runner with digest + compile, exit codes 65/66, credential
  validation, `resolve(host)` for deterministic tests.
- `packages/core/src/shell.ts` — `readOnly`/`readOnlyRoots`, structured flag, credential channel,
  read-grant containment.
- `packages/core/src/shell/authorize.ts` — structured-only `skipScan`, `readOnlyRoots`,
  `action`/metadata passthrough.
- `packages/core/src/process/sandbox-request.ts` — additive `credentials` field with its own
  validation and duplicate check.
- `packages/core/native/windows-sandbox/launcher.cs` — explicit credential channel
  (`ReadCredentials`); the ordinary environment still rejects secret-shaped names.
- `packages/core/src/process/runtime/windows.ts` — regular-file check.
- `packages/core/src/plugin/internal.ts` — `EnvironmentVariables` service/node.
- `packages/core/src/sandbox/gateway.ts`, `packages/core/src/sandbox/launch.ts` — read-only grants.
- `packages/schema/src/tool.ts`, `packages/core/src/tool.ts` — `direct` option.
- `packages/plugin/src/effect/shell.ts` — invocation contract.
- Tests: `packages/core/test/tool-script-execute.test.ts`,
  `packages/core/test/shell-authorize-options.test.ts`,
  `packages/core/test/script-python.test.ts`.

## 4. Verification evidence (Windows)

### 4.1 Commands and exit codes

| Command | Result |
| --- | --- |
| `bun run check` (repo root) | **exit 0**, 34/34 tasks |
| `bun test --conditions=solid ./test/tool-script-execute.test.ts ./test/shell-authorize-options.test.ts ./test/script-python.test.ts ./test/script-store.test.ts` | **40 pass, 0 fail** (final run) |
| `bun test --conditions=solid ./test/sandbox-request.test.ts ./test/shell-authorization.test.ts ./test/codemode.test.ts` | **19 pass, 0 fail** |
| `bun test --conditions=solid ./test/build.test.ts ./test/builtin-agent-tools.test.ts` | **39 pass, 0 fail** |
| `bun run --cwd packages/core build:sandbox-launcher` | **exit 0**; new launcher `sha256 2a5a846a…`, source digest recorded in the manifest |

The first full suite run had 39 passes and one failure caused by a case-sensitive assertion
(`UNAVAILABLE` vs `unavailable`); the assertion was corrected and the affected test re-ran green
before the final full run above.

### 4.2 Security tests now executed

- **Approval mutation**: content modified after approval is refused; a plan/metadata mismatch
  cannot reuse the approval; args/digest/workdir/timeout are asserted from the actual approval.
- **Authorization overrides**: `skipScan` on a shell string fails before any permission assertion;
  a structured grant exposes the workdir as the only writable root and the staged directory as
  read-only.
- **Containment**: project read/write succeeds; an external file read is denied; a Windows junction
  inside the project that points outside is not followed.
- **Credential grant**: the approved synthetic value reaches Python, is rendered `[redacted]` in the
  preview, is absent from the capture file and approval metadata, and the host profile is not
  visible (`USERPROFILE` points into `ob-sbx-…`). An unapproved name fails before execution.
- **Enforced dry run**: a write inside the project is denied (`PermissionError`) and no marker file
  exists after the run.
- **Cancellation**: a cancelled job stops the process; the interrupt path also removes the shell.
- **Network and subprocess**: existing sandbox tests assert network denial and confinement of
  subprocesses; scripts run through the same `Shell.create` path.
- **Replay/retention**: two retained runs of the same script produce different execution ids and a
  fresh approval each time; the digest is stable; the store sweeps expired retained executions.

### 4.3 Sandbox evidence

The actual Windows AppContainer launcher was used: `SandboxShell.start` is only called after
`WindowsSandboxDriver.verify` succeeds (manifest hash, source digest, handshake and confinement
self-test), and the launcher was rebuilt for this branch. Every script test above ran through the
registered `script_execute` tool, not a mocked shell.

### 4.4 Code Mode evidence

The registration test asserts `script_execute` is in the direct definitions and in the Code Mode
catalog. A Code Mode execution test calls `tools.script_execute(...)` through the `execute` tool and
asserts one approval, one execution record and a completed status.

## 5. Windows sandbox resources (drive pool)

`subst` currently reports **14** mapped drives: `M:`–`P:` to `D:\`, and `W:`–`Z:` to four
`openbots-core-test-*` temp directories left by earlier test runs. The sandbox ledger
(`openbots-sandbox-drives.json`) is `[]`, so these mappings are **not** owned by the current
allocator and were not removed. The pool is therefore exhausted for PowerShell-style confined
commands, which need a mapped working directory. Python scripts use a structured argv and do not
consume a drive letter; their containment is unaffected. Full PowerShell sandbox allocation and
concurrent-allocation verification remain **blocked by this host state**.

The Gate 2 branch `origin/fix/OB-p0-gate2-runtime-security` contains two commits (transactional
allocation, ledger recovery, docs). It is **not merged into `main`** and this branch does not include
it; it was inspected but not merged, because it is a separate pending change. Its allocator fix does
not free the unowned mappings above.

## 6. Cancellation, crash recovery, retention

- Cancellation before execution and during execution is covered by the job cancellation test.
- Timeout is covered by the script timeout test (`timed_out`, exit reported).
- Interrupted staging/cleanup: staging writes atomically through `ScriptStore.write`; the execution
  directory is removed unless retention applies, and the `ensuring` cleanup runs on failure too.
- Abandoned directories are reclaimed by `ScriptStore.sweep` only after the retention window
  (7 days for retained, one hour for abandoned staging), which is older than the 10-minute maximum
  execution, so another active instance's run cannot be swept.
- **Not covered**: killing the application or worker mid-execution and observing the recovery sweep
  in a real process. No automated test or manual run was performed; this is reported as a gap, not
  a pass. The job/lease and sweep code paths are unchanged from the verified main implementation.

## 7. UI and evidence integration

The tool emits one `ChangeSet` command record per execution, plus metadata (`scriptID`, purpose,
hash, status, retained, dryRun, credentials, changed files, evidence). Verification is explicitly
`not_run` for a successful script, so a zero exit code is never reported as a verified task.
Execution ids are generated per run. The To-Do, File Activity, Execution history, Security audit,
Task Replay and Build/Test panels were **not exercised in the running application** in this pass;
there are no screenshots. This remains an acceptance gap.

## 8. Retry safety

The tool has no automatic retry. A failed or cancelled script returns its failure and the caller
must issue a new call, which produces a new execution id and a new approval. Retained replay is a new
execution, never a re-execution of the old approval. Partial file changes remain visible through the
ChangeSet reconciliation and are not rolled back automatically.

## 9. CI status

`main` runs `check` and `test` complete in ~2 seconds with conclusion `failure` and no runner
(`runner_name: ""`). This is the repository-wide GitHub Actions infrastructure block, not a result of
this branch; no required check was disabled and no billing setting was changed. The 24 earlier
blocked checks could not be re-run. Local `bun run check` is green.

## 10. Remaining blockers

1. **UI verification** — execution evidence in the running desktop/app was not exercised.
2. **Crash/worker termination** — real-process kill and restart recovery were not run.
3. **Drive pool** — 14 unowned mappings block PowerShell-style sandbox allocation; not removed.
4. **Gate 2 allocator branch** — pending separate merge; not included here.
5. **macOS** — NOT TESTED (no authorized host).
6. **GitHub Actions** — hosted runners unavailable; all CI conclusions are infrastructure failures.

## 11. Acceptance decision

The P0 corrections (authorization overrides, exact-byte execution, credential protection, enforced
dry run, runtime discovery) and the P1 Code Mode integration are implemented and verified through
the registered tool on Windows. Phase B is **not fully accepted** until the blockers in section 10
are closed, principally UI evidence and crash/restart recovery. Phase C language adapters must not
start before that acceptance.
