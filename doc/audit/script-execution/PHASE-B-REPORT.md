# Phase B — `script_execute` security hardening and acceptance report

Branch: `feature/OB-script-execute-hardening`, based on `origin/main` `a165c6e8`
Corrections commit: `68b3f43f` (this report ships in the follow-up documentation commit)
Worktree: `.worktrees/OB-script-exec` (Windows 11 host, Bun 1.4.4, Effect 4.0.1)
Status: P0/P1 corrections implemented and verified on Windows; macOS **NOT TESTED**.
Phase B decision: **not fully accepted** — see [Remaining blockers](#remaining-blockers).

> PR #128 is already merged (`a165c6e8`). The request to "push corrections to PR #128" cannot be
> honoured literally; the verified corrections are pushed on the branch above and proposed in
> PR #129 against `main`. Nothing was merged automatically.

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

## 12. Desktop acceptance (final pass)

Every result below comes from the **real desktop application**: Electron main from `out/main/index.js`,
the real backend CLI from `packages/cli` source with the real sandbox driver, the real Python runtime
resolved by runtime discovery, and an isolated profile per suite. Nothing was mocked except the model
provider, which is the fixture that makes a run deterministic; the tool, sandbox, process launch and
output capture are the production code paths.

Suites: `packages/desktop/e2e/script-execution/` (`bun run test:e2e:script-execution`) and
`packages/desktop/e2e/script-recovery/` (`bun run test:e2e:script-recovery`). Both drive
`_electron.launch` through `packages/desktop/e2e/quote/harness.ts`, which already isolates the profile,
the settings directory and the backend port per run.

### 12.1 Host condition that had to be fixed first

The desktop build could not start in this environment: Chromium's sandboxed renderer token was denied
read on the Electron distribution directory.

```
Sandboxed processes cannot read ...\node_modules\electron\dist:
its ACL has an entry for an AppContainer package SID but none for ALL APPLICATION PACKAGES
```

Granting read+execute to `ALL APPLICATION PACKAGES` on that directory fixed it (host-level change, not
a repository change). Without it no Electron launch succeeds here, which is why earlier attempts produced
no UI evidence.

### 12.2 Scenario results

`bunx playwright test --config e2e/script-execution/playwright.config.ts` — **8 passed, exit 0, 2m42s**.

| # | Scenario | Result | Evidence |
|---|----------|--------|----------|
| A | A script run reaches the project and reports exit 0 | PASS (2m) | `script-completed.png`; artifact file contains both expected lines (CRLF-normalized); result reports `exit 0` |
| B | A failing script is reported as failed, never as verified | PASS (33.1s) | `script-failed.png`; result carries exit 3 and the failure text, no "verified" claim |
| C | A script that outlives its timeout is reported as timed out | PASS | `script-timeout.png`; timeout wording plus the killed-process notice |
| D | Cancelling a running script reports cancellation without a stale output path | PASS (with a recorded defect, below) | `script-cancelled.png` |
| E | A dry run cannot write, and reports no file activity | PASS | `script-dry-run.png`; sentinel remains absent, no artifacts and no file activity |
| F | Retained execution evidence survives an application restart | PASS | `script-after-restart.png`; the same result reopens with the same text after relaunch |
| G | The project still accepts a new execution after a restart | PASS | `script-post-restart.png`; second script completes with its own output |
| H | A script run currently surfaces no approval prompt | PASS (pins a defect) | `script-running.png`; no permission card, no dock prompt, no pending request |

### 12.3 What the UI actually renders for a script run

- The tool card renders and expands; the result text is the tool's text parts, the structured record is
  in `state.metadata` (not `state.output`) — the spec reads both.
- **No approval prompt is requested.** A script executes immediately: there is no `inline-permission-card`,
  no `dock-prompt`, and the backend's `GET /api/permission/request?location[directory]=...` returns no
  pending request. Non-critical actions are never prompted under the default `Permission.ApprovalDefault`,
  and `script_execute` is not classified as critical. Making it critical was tried and reverted: the tool
  then blocked forever with no prompt rendered at all (a pending request existed while nothing mounted),
  which is a worse failure than the missing gate.
- **The Response Changes / File Activity surfaces do not mount for a script run.** Neither
  `[data-component="response-changes-summary"]` nor `[data-component="response-changes-panel"]` appears;
  the legacy `file-activity` element is gone. The execution is nonetheless visible in the tool card and in
  the session's file list, and the metadata now carries `files: [{ file }]` plus `script_execute` is in the
  timeline model's `changedTools`, so the surfaces can show it once they are mounted for script turns.
- Task replay (`data-slot="task-panel-replay"`) and the project Security Audit
  (`[data-component="project-activity"]`, `permission_audit`-based) exist but were not exercised by a
  script run: a script turn produces no plan/checklist and no permission decision to audit. They are
  therefore **not verified** for script executions.

### 12.4 Defects found in this pass

1. **Script execution is not approval-gated** (scenario H). The tool runs on the first turn with no
   prompt, so a person cannot review a script before it runs. Reclassifying it as critical currently
   breaks the prompt entirely (see 12.3), so this needs a dedicated permission category rather than a
   classifier edit.
2. **Cancelling a running script surfaces as an interrupted tool call**, not as a cancelled execution
   (scenario D): status `error`, message "Tool execution interrupted". The tool's own `cancelled` result
   never reaches the conversation because the turn is interrupted first. No deleted output path is shown
   (the reviewer finding is fixed at the tool level), but the UI has no way to distinguish "the person
   stopped it" from "it failed".
3. **File Activity / Response Changes do not surface script writes** (see 12.3).

### 12.5 Corrections carried by this pass

- `Output.outputFile` is optional and omitted when the capture file is gone, so a cancelled or
  missing-output run can never name a deleted path (`packages/core/src/tool/plugin/script.ts`).
- Dry runs skip `changeSet.reconcile`, so they report no artifacts and no file activity.
- Script results carry `files: [{ file }]`, and `script_execute` is treated as a changing tool by the
  timeline model, which is what the File Activity surfaces need to show a script's writes.
- `ScriptStore.sweep` verifies ownership through `meta.json` `owner: { hostPid, startedAt }` instead of
  trusting a directory-name prefix, and only removes a directory whose owner is verifiably dead or whose
  retention expired (`packages/core/src/script/store.ts`).

Screenshots for every scenario are in `doc/audit/script-execution/screenshots/`.

## 13. Real-process crash recovery

Suite: `packages/desktop/e2e/script-recovery/crash-recovery.spec.ts`
(`bun run test:e2e:script-recovery`). Nothing in it is simulated: it starts a real long-running Python
script through the tool, ends the real processes, restarts the real application on the same isolated
profile, and asserts on what the filesystem and the process table show afterwards.

### 13.1 How the crash is produced

```
taskkill /PID <app> /T /F     # TerminateProcess over the application tree the harness launched
process.kill(<backend>, SIGKILL)   # the registered backend process, from its own profile
```

`taskkill /T /F` is the same sudden end a power cut or a task-manager kill produces: no quit handler, no
flush, no cleanup. The pids are read from the harness's own launch and its own profile — never by image
name — so nothing else on the machine can be hit. A first attempt killed only the process Playwright
reported, which turned out to be the launcher while the app process kept holding the single-instance
lock; the restart then correctly refused with "Another OpenBots Editor is already running with this
profile". The suite now ends the whole tree, which is what a real crash does.

### 13.2 What recovery is

`ScriptStore.sweep` runs when the script plugin activates (that is, on the first script tool registration
of a fresh backend) and reclaims from evidence, not from names:

- each staging directory records `meta.json` with `owner: { hostPid, startedAt }` when it is created;
- a directory is removed when its retention expired, or when its recorded owner is verifiably dead
  (`process.kill(pid, 0)`), or — for legacy directories that recorded no owner — only after
  `ABANDONED_MS`;
- removal happens only for directories that are execution directories of *this* project store, so a
  directory name is never trusted on its own;
- the sweep is idempotent: a second instance re-running it removes nothing.

### 13.3 Verified after the crash (SCRIPT-RECOVERY-A)

All of the following held on the restart:

| Check | Result |
|-------|--------|
| The abandoned execution's staging directory is gone | PASS (polled until absent) |
| The script's own child process is not alive | PASS (no orphan) |
| No staging directory of the dead execution remains | PASS (`staged(root)` empty) |
| The user's own project file survived the recovery | PASS (marker still present) |
| The restarted application renders the project again | PASS (`crash-after-restart.png`) |

The one step that did **not** pass is the final "the project still accepts a new execution after the
crash" check: the follow-up prompt after recovery produced no script tool part within 240 s
(`Received: "missing"`), while an identical follow-up after a *graceful* restart passes as
SCRIPT-DESKTOP-G. So crash reclamation is verified; re-execution *after a crash* is not, and the
recovery suite leaves that step red rather than green.

### 13.4 Active instance protection (SCRIPT-RECOVERY-B) — PASS, 1m12s

Two real instances run against two isolated profiles inside one project directory. One runs a script and
is then crashed; the other keeps a live script running throughout. After the survivor's own sweep runs,
the dead instance's staging directory is reclaimed and the survivor's execution is untouched: its
directory, its heartbeat, its process and its retained output are unchanged. This is the guarantee that
recovery never identifies abandoned resources by directory-name prefix alone.

### 13.5 Recovery limitations recorded here

- The recovery suite's teardown now ends the restarted tree the same way the crash does; a graceful quit
  after a restarted instance can wait indefinitely on a process tree the harness no longer owns, which
  hangs Playwright's worker after the assertions have already passed.
- Orphan cleanup of a killed backend's children is left to the sandbox job object; the suite asserts the
  observation (no surviving child) rather than the mechanism.

## 14. Reviewer findings, with the regression that closes each

### 14.1 "Network denial test can false-pass" — FIXED

The old test denied an address the host itself could not reach, so a firewall, a missing route or an
absent listener would all pass it. The test now starts a **listener on the host** inside the test, proves
the host can reach it, and only then asserts the script cannot:

- `packages/core/test/tool-script-execute.test.ts` → `denies a network endpoint that the host itself can reach`
- **PASS, 22.6 s**, `accepted` list empty, no timeout.

### 14.2 "Cancelled execution returns a deleted output path" — FIXED (tool level) / GAP (UI)

`Output.outputFile` is optional and is omitted when the capture file no longer exists, so a cancelled or
missing-output run cannot name a deleted path. Regressions in the same file:

- `stops the process and reports cancelled when its job is cancelled` — **PASS, 16.5 s**; asserts
  `value.outputFile` is `undefined` and that the result says `The output was not retained.`
- The desktop equivalent is SCRIPT-DESKTOP-D, which passes while pinning a separate gap: a person's Stop
  reaches the conversation as "Tool execution interrupted" (status `error`), not as the tool's cancelled
  result, because the turn is interrupted before the tool can return. No deleted path is shown.

## 15. Remaining blockers (updated)

1. **Script execution is not approval-gated** (section 12.4). A dedicated permission category is required;
   reclassifying the action as critical leaves the request pending with no prompt rendered.
2. **Response Changes / File Activity do not mount for a script run**, so the execution's writes are only
   visible in the tool card and the file list (section 12.3).
3. **Cancellation is indistinguishable from failure in the UI** (section 12.4).
4. **Re-execution after a hard crash is unverified** (section 13.3) even though crash reclamation is.
5. **macOS — NOT TESTED.** No authorized host; nothing in this pass was run on macOS.
6. **GitHub Actions — unavailable.** Hosted runners could not be used, so every CI conclusion in this
   phase remains an infrastructure failure rather than a test result.
7. **Drive pool** — 14 unowned `subst` mappings (`M:`…`Z:`) still occupy the allocation pool; not removed
   here because they belong to other work on this machine.
8. **Gate 2 allocator branch** — still pending a separate merge; not included in this branch.

## 16. Checks run for this pass

| Command | Result |
|---------|--------|
| `bun run check` (repository root) | **exit 0**, 34/34 tasks, 1m23.5s wall |
| `bun test ./test/script-store.test.ts` (`packages/core`) | **9 pass / 0 fail**, exit 0, 0.59 s |
| `bun test ./test/tool-script-execute.test.ts` (`packages/core`) | **25 pass / 1 fail**, 425.8 s, exit 1 — the failure is `does not follow a junction out of the project`, which fails in its setup at `expect(linked).toBe(true)` because `mklink /J` is refused in this environment, before any script runs; the two reviewer regressions (section 14) pass |
| `bunx playwright test --config e2e/script-execution/playwright.config.ts` | **8 passed, exit 0, 2m42s** |
| `bunx playwright test --config e2e/script-recovery/playwright.config.ts` | RECOVERY-B passed (1m12s); RECOVERY-A fails at section 13.3 |

Evidence artifacts: `doc/audit/script-execution/screenshots/` (11 screenshots) and the Playwright
result folders under `packages/desktop/e2e/*/artifacts/results/`, which hold the failure contexts quoted
above.

## 17. Acceptance decision (revised)

The desktop application now demonstrably runs scripts end to end: success, failure, timeout,
cancellation, dry run, restart persistence and post-restart execution all pass against the real Electron
application with the real sandbox and the real Python runtime, and crash recovery reclaims a dead
instance's resources without touching a live one. Phase B is still **not fully accepted**: script
execution has no approval gate, its file activity is not surfaced by the Response Changes panel, a
cancellation is presented as an interruption, and re-execution after a hard crash is unverified. Phase C
language adapters must not start before those are closed.

## 18. Blocker 1 root cause (investigated while gating Phase C)

Blocker 1 in section 15 was "script execution is not approval-gated". The cause is now identified
precisely, and it is two defects rather than one.

### 18.1 The script body is not classified at all

The tool already routes its authorization through the shell gate
(`ShellAuthorize.prepare`, `packages/core/src/shell/authorize.ts`), passing `action: "shell"` with
`metadata: { kind: "script_execute", command: <the whole source> }`. The gate asks the critical-action
classifier about that metadata, and the classifier tokenizes `command` as if it were a shell command.
A script's first word is `import` — not an executable — so it yields no category:

```
$ bun .cls-probe.ts          # CriticalAction.classify + RiskAssessment.assess
benign    undefined low      # import csv ... print(len(rows))
deletes   undefined low      # import shutil; shutil.rmtree('build')
shellish  undefined low      # echo hi > out.txt
```

An unclassified request is not critical, so nothing asks and the script runs. A source that deletes a
directory is therefore rated exactly like one that reads a CSV.

### 18.2 Classifying it blocks the tool, because the prompt never renders

Treating the script body as arbitrary code (`categories: ["destructive_shell"], unknown: true`, risk
`high`, never permanently approvable) is the correct classification, and its regression passed:

```
(pass) RiskAssessment > treats a staged script as code that is never auto-approved
22 pass / 0 fail for permission-risk.test.ts
```

With that classification in place, SCRIPT-DESKTOP-H was re-run against the real application and the run
**hung**: the tool part never reached a terminal state within 240 s

```
Error: expect(received).toMatch(expected)
Expected pattern: /^(completed|error)$/
Received string:  "missing"
```

and the failing page snapshot contains no `inline-permission-card`, no `dock-prompt` and no
`permission-body`. A pending request exists on the backend while the renderer shows nothing, so the
conversation waits forever. The classification change was therefore **reverted**: an ungated but working
tool is preferable to a tool that blocks with no prompt until the render path is fixed.

### 18.3 What must be fixed, in order

1. Make the pending request render for a script's tool call — the shell tool's own critical requests do
   render (the existing permission-card suites cover them), so the difference is in this request's
   shape: `resources: ["script:<hash>"]`, `save: []`, a multi-line `metadata.command`, and the
   `skipScan` branch of `ShellAuthorize.prepare`. Find why the client's pending-request view does not
   pick it up before changing how it is classified.
2. Then apply the classification in 18.2 and turn SCRIPT-DESKTOP-H into "the prompt appears, denying
   blocks the run, approving runs it".
3. Then extend the same classification to the per-language checklists in Phase C section 11 (language,
   runtime executable, hash, arguments, workdir, grants, credentials, timeout).

No Phase C adapter work was started: section 2 of the Phase C brief makes Phase B acceptance a
prerequisite, and this blocker is exactly that.

## 19. P0 consolidation — resolution of the section 18.3 blocker

The render failure is fixed. `packages/session-ui/src/tools/tool-renderer.tsx` used
`slot?.(...)` — a JSX node, always truthy — as the `when` condition of `Show`, so
the permission card was built and thrown away. Both call sites now use
`<Show when={slot}>{(card) => card()({...})}</Show>`. The classification described
in 18.2 is applied again, and SCRIPT-DESKTOP-H passes: the prompt appears, nothing
runs before approval, denial blocks every side effect, and "Allow once" runs the
exact approved plan.

Current status of each Phase B item, including unresolved ones (post-crash
recovery, cancellation, and the File Activity panel), is recorded with test
evidence in `doc/p0/P0-CONSOLIDATED-STATUS.md`.

## 20. Runtime acceptance closure (2026-11-22)

Branch `fix/OB-runtime-acceptance`, based on `origin/main` `f2f13afc`. This pass
reaches the production Electron application and records real application evidence.

### 20.1 Sandbox launcher could not start a script

SCRIPT-DESKTOP-A and RECOVERY-A previously failed with
`[sandbox] launcher_refused: LAUNCHER_INTERNAL: UnauthorizedAccessException`. The
launcher trace showed the refusal at `env-profile-create`, after the AppContainer
grants succeeded. Writing the execution's scratch-tree DACL replaced the host
`C:\Windows\Temp` inheritance without an explicit owner ACE, so the launcher could
not create `profile/AppData/Local` for the child. `GrantPath` now keeps the current
user's FullControl ACE for the scratch tree only (`keepOwnerAccess`); the
AppContainer still receives only `Modify` beneath it. This restores pre-existing
owner authority and does not widen the sandbox. The host also precreates the profile
directories before the launcher starts.

### 20.2 Explicit cancellation (OB-D05)

A user-interrupted or denied tool now produces
`{ type: "cancelled", message: "Tool execution cancelled" }`. Provider
interruptions keep `aborted`, because the provider ended the call, not the user.
SCRIPT-DESKTOP-D asserts that exact cancelled result and that no stale output path
is shown: **PASS, 6.3 s**.

### 20.3 Settlement invariant (OB-D04)

`SessionExecution` now scans the store before publishing `Execution.Succeeded`. If
any tool is still `running` or `streaming`, it publishes `Tool.Failed` with
`tool.unsettled` and then `Execution.Failed`, releasing the claim. Crash-left tools
are terminalized by recovery and are not replayed. The two new regression tests pass
in `test/session-execution.test.ts` (42 pass total). SCRIPT-RECOVERY-A and -B pass
on the real application (47.2 s and 52.3 s).

### 20.4 Response Changes anchoring (OB-D06)

The summary slot also mounts for a tool-only turn when no text part exists. In the
real application, SCRIPT-DESKTOP-A passes: the summary row mounts, opening it shows
`acceptance-artifact.txt`, and the screenshot is
`doc/audit/script-execution/screenshots/script-file-activity.png`. The compact row
deliberately shows totals only; the e2e assertion now checks the panel that names
the file.

### 20.5 Results and limits

| Scenario | Result |
| --- | --- |
| SCRIPT-DESKTOP-A | PASS, 18.6 s |
| SCRIPT-DESKTOP-B | PASS, 14.0 s |
| SCRIPT-DESKTOP-C | PASS, 7.0 s (12.0 s standalone) |
| SCRIPT-DESKTOP-D | PASS, 4.3 s (6.3 s standalone) |
| SCRIPT-DESKTOP-E / F / G / H | PASS individually, 18.5 / 25.2 / 20.0 / 21.3 s |
| SCRIPT-RECOVERY-A / B | PASS, 47.2 / 52.3 s |
| `bun run check` | 34/34 tasks, exit 0, 33.8 s |

A single serial run of all eight desktop scenarios fails at the approval card of the
scenario after a cancelled run; each scenario passes when run alone. This is an
application-state race in the harness and is not claimed as green. Modified/deleted
files and multiple executions in one turn are covered by the timeline unit model but
were not captured as desktop screenshots.

## 21. Gate-closure pass on the prior host (main)

## 20. Gate-closure pass (2026-11-22) — desktop blocked, ownership fixed

On the host used for this pass, Smart App Control (`VerifiedAndReputablePolicyState=1`)
refuses to start the unsigned AppContainer launcher. SCRIPT-RECOVERY-A refused the script
with `launcher_blocked` and no execution occurred, so none of the scenarios in section 12,
13 or 17 can be re-run here. This is recorded as an infrastructure block; the tool's
refusal is the correct fail-closed behaviour.

One recovery defect was corrected independently of the sandbox:
`ScriptStore.sweep` treated a live PID as the owner without checking when that process
started. A reused PID therefore stranded an abandoned execution for its retention window.
The sweep now compares the recorded staging time with the OS process start time and
reclaims on a mismatch, while keeping records whose start time cannot be read. Covered by
three new cases in `packages/core/test/script-store.test.ts` (12 pass).

Phase B remains **not accepted**. See `doc/audit/security/GATE-CLOSURE-REPORT.md`.

That pass could not run the launcher because Smart App Control refused the unsigned
binary on that host. The current host built the launcher, and sections 20.1–20.5
above record the scripts that executed here. This branch supersedes the unresolved
D04–D06 status in that pass; the `ScriptStore.sweep` PID-reuse correction it added
is retained.

## 22. WP-R03 verification pass (2026-11-22)

Work package WP-R03 re-verified this Phase B implementation through the registered tool on branch
`fix/OB-script-approval-lifecycle` (base `origin/main@397d35da`, worktree `.worktrees/OB-script-approval`, host Windows
10.0.26300 x64, Bun 1.4.4). No production source was changed: this pass was verification, and every change it makes is
documentation plus evidence. Phase B remains **not accepted**, for the two reasons in §22.5.

### 22.1 Executed

| Suite (from the package directory) | Result |
| --- | --- |
| `packages/core`: `test/permission-regression.test.ts` + `test/session-execution.test.ts` | 65 pass, 0 fail, 262 assertions, 2.5 s |
| `packages/core`: `test/tool-script-execute.test.ts -t "registration"` | 2 pass, 0 fail, 6.6 s |
| `packages/core`: `test/codemode.test.ts` | 2 pass, 0 fail, 1.1 s |
| `packages/core`: `test/tool-script-execute.test.ts` (registered tool, live Python) | first six cases pass at 13–100 s each on the branch as-is; the full file cannot finish there |
| Targeted mutation / OB-ENV / Code Mode / cancellation | cancellation PASS 132 s, Code Mode PASS 148 s, mutation and OB-ENV timed out at 120 s and 150 s |
| Same full file with the WP-R02 reconcile scoping applied temporarily, then reverted | **26 pass, 0 fail**, 136 assertions, 391.5 s, exit 0, working tree clean afterwards |

### 22.2 The one blocking cost defect, proven not assumed

The Phase B suite is not slow because script execution is slow. Every sandboxed command pays a repository-wide
`git status` in `ChangeSet.reconcile`, and this host has a repository at the home directory, so a case that runs two
scripts costs ~90 s. Applying WP-R02's two-file reconcile scoping to the working tree for one run — then removing it —
moves the mutation case from a 120 s timeout to **34.0 s pass** and the OB-ENV case from a 150 s timeout to
**31.5 s pass**. Nothing was committed; the point is that the two behaviours are correct and the cost is elsewhere. With the
same temporary application the complete registered-tool file passes **26/26 in 391.5 s**, including containment, network
denial, timeout, cancellation, concurrency, mutation, OB-ENV and Code Mode.

### 22.3 What is verified, what is not

- **Verified on this host:** cancellation terminalizes the pending approval and its audit row; late, duplicate and
  stale replies are refused; approval correlation is `sessionID:callID`; the approved digest is the executed digest;
  Code Mode goes through the same registry, approval and evidence; OB-ENV values reach the process only by granted name
  and are redacted from preview, metadata and capture; timeouts, failures and cancellations stay distinct.
- **Not verified here:** real-process crash recovery (the recovery spec's worker does not exit — A11), the mandatory
  security gate's full run (blocked by the same cost defect), the 50–100-cycle stress thresholds, macOS and Linux
  (no hosts), a packaged build of the branch HEAD, and four production UI surfaces (To-Do checklist, Execution History,
  Security Audit, Task Replay).

### 22.4 Evidence added by this pass

`doc/fix/script-approval-lifecycle/`: `DEFECT-TRACKER.md` (SC-01…SC-14), `APPROVAL-LIFECYCLE.md`,
`SCRIPT-INTEGRITY.md`, `SECURITY-TEST-MATRIX.md`, `CRASH-RECOVERY-REPORT.md`, `OB-ENV-INTEGRATION.md`,
`CODEMODE-INTEGRATION.md`, `PRODUCTION-UI-EVIDENCE.md`, `CROSS-PLATFORM.md`, and the raw logs under `evidence/`.

### 22.5 Acceptance decision

Phase B stays **not accepted**. Two gates are mandatory and neither is green: real-process crash recovery, and the full
security regression suite. Both are blocked by infrastructure this branch cannot fix inside its own scope — A11 and the
unmerged WP-R02 reconcile scoping — and a blocked gate is reported as blocked, never as passed.

## 23. WP-R09D re-verification (2026-11-23)

Branch `fix/OB-script-execution`, base `origin/main` `d63c1bee`. Full report:
`doc/fix/script-execution/R09D-REPORT.md`. Phase B status after this pass: **accepted for Windows
development builds, still not accepted overall** (macOS, packaged matrix and stress remain).

| Phase B gap | Status now | Evidence |
| --- | --- | --- |
| A7 Stop during pending approval | **fixed** — the inline approval card and the dock carry the turn's Stop, wired to the same `session.interrupt` the composer uses | `SCRIPT-DESKTOP-I` presses the control and asserts the card clears, nothing ran, and the next execution completes |
| A9 outstanding lint failures | clean on this candidate | `bun run check` 34/34, exit 0 |
| A10 dependency on scoped reconcile | **resolved on `main`** — the scan is bounded to the project in `change-set.ts` | the registered-tool file passes 26/26 in 308 s with no temporary patch (Phase B needed one and timed out at 120–150 s per case) |
| A11 Playwright worker does not terminate | **not reproduced** — the recovery suite exits in 1.7 min, bounded by `timeout 900` | `script-recovery` 2/2 pass, `timeout` did not fire |
| Tests needing temporary source patches | none | every run above is against the committed candidate |
| Missing Code Mode / replay redaction evidence | Code Mode verified in the registered-tool suite; replay UI still not driven | `R09D-REPORT.md` §2, §5 |
| Incomplete crash recovery | **complete for Windows** — real `taskkill /T /F` of the app tree and backend | `script-recovery` 2/2 |
| Missing application evidence | captured for this candidate | `doc/audit/screenshots/{script-execution,application}/<run>-d63c1be/` |
| Missing cross-platform verification | unchanged — macOS not run | §5 |
