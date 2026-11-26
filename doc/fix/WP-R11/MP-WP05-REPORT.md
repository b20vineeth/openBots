# MP-WP05 — Secure plugin execution and runtime isolation

## MP-WP05A — streaming sandbox driver and secure process foundation

Branch: `feature/OB-mp-wp05-plugin-runtime-isolation` (continues from `5b0fc022`, which carries the
MP-WP04D approval work and the MP-WP05 fail-closed admission).
Design and threat model: `doc/design/marketplace-catalog/PLUGIN-RUNTIME-ISOLATION.md`.

Status: **MP-WP05A VERIFIED on Windows 11 x64.** The AppContainer launcher builds, verifies and hosts
a real long-running confined worker with bidirectional stdio, cancellation, deadline enforcement,
bounded buffers and process-tree termination. External plugin execution remains **refused**, now with
the accurate reason: the driver can host a worker, but the isolated plugin worker and capability broker
do not exist yet (MP-WP05B). MP-WP05 as a whole is **not** complete.

macOS: **NOT TESTED** (no host, no verified streaming driver, no weaker fallback added).

## 1. Repository and dependency status

- `origin/main` at the start of this work package: `9741a0b9` (PR #203 merged). MP-WP04D's six commits
  live on `fix/OB-unsigned-approval-opt-in` and are **not merged**; they are contained in this branch
  through `753d0c92`, which is why this branch's base is that commit rather than `main`.
- Reused the existing worktree and installed dependencies. The 43 unrelated working-tree changes
  (documentation screenshots and `.audit/` evidence) were left untouched and are not part of any
  commit.
- No dependency was added. No worktree was created.
- MP-WP04D remains a separate PR: see §13.

## 2. Launcher verification findings

The previous report recorded `driver: "none", enforced: false` and attributed it to an unverified
launcher. The measured cause was **an artifact that had never been built in this worktree**, not an
operating-system refusal:

```
cd packages/core && bun run build:sandbox-launcher
  launcher: native/windows-sandbox/bin/openbots-sandbox.exe
  manifest: native/windows-sandbox/bin/openbots-sandbox.exe.manifest.json
  sha256:   589ad79371cfbb4dd6d0a7c0f6eeb05641f1ed6cb9fb6d3dffec37e80c4e6851
```

`csc.exe` from the in-box .NET Framework 4 (`C:\Windows\Microsoft.NET\Framework64\v4.0.30319`) is
available, so the launcher builds from `native/windows-sandbox/launcher.cs` as designed. With the
artifact and manifest present:

```
WindowsSandboxDriver.verify()  -> enforced: true, driver: windows-appcontainer, protocolVersion 2
FilesystemIsolation.probe()    -> driver: windows-appcontainer, enforced: true
```

Findings that kept the earlier result honest rather than bypassed:

- **Source digest.** Development and CI builds record and compare the SHA-256 of `launcher.cs`, so an
  artifact from another worktree is refused (`launcher_stale`) instead of verifying code it does not
  contain.
- **Manifest + hash.** The expected hash comes from `<launcher>.manifest.json` written after the last
  write to the binary; no path accepts a self-reported hash.
- **Two live self-tests.** One-shot allow/deny confinement, and (new) a real streaming relay run.
- **Nothing disabled.** Windows Smart App Control, WDAC and every other OS policy were left as they
  were. The launcher is unsigned in a development build, which is what `launcher_blocked` reports if a
  host does refuse it; that path still fails closed (covered by `windows-driver.test.ts`).

## 3. Streaming driver architecture

The launcher gained a second mode rather than a second mechanism. `--stream` / protocol 3 reuses the
existing AppContainer profile, ACL grants, job object, environment scrubbing and cancellation file, and
replaces “run one command, print one result” with a framed relay:

```
  host ─── one JSON line ──────────────────▶ launcher           job specification
  host ─── {"type":"in","data":<base64>} ──▶ launcher ──▶ child stdin
  host ─── {"type":"eof"} ─────────────────▶ launcher ──▶ child stdin EOF
  host ─── {"type":"cancel","reason":…} ───▶ launcher           terminate the job tree
  host ─── {"type":"ping"} ────────────────▶ launcher ──▶ {"type":"pong"}
  host ◀── {"type":"ready",…} ───────────── launcher           child resumed, identity reported
  host ◀── {"type":"out","channel":…} ───── launcher ◀── child stdout / stderr
  host ◀── {"type":"exit",…} ────────────── launcher           status, exit code, accounting
```

Three properties make it safer than a plain relay:

1. **Handle inheritance is an explicit list.** `CreateProcessW` runs with
   `PROC_THREAD_ATTRIBUTE_HANDLE_LIST` naming exactly the three pipes the child may own, so no other
   handle the launcher holds can reach the sandboxed worker.
2. **Input is bounded and off the control path.** Frames go through a 32-frame / 3 MiB queue written by
   a dedicated thread; a worker that stops reading cannot stall `cancel`, and a host that floods is
   stopped with `INPUT_OVERFLOW` instead of growing memory.
3. **Host loss terminates the job.** A closed control channel is treated as cancellation.

Host side, `packages/core/src/process/sandbox-stream.ts` is the only module that speaks the protocol. It
decodes every frame with an Effect schema, chunks input to the payload bound, accounts combined output
against `maxOutputBytes`, enforces a startup timeout and escalates to a kill when the launcher does not
settle. `SandboxDriver.Interface` gained `open`, which fails with `Unavailable` unless the verified
driver reports streaming — a driver cannot degrade into an ordinary spawn.

**Streaming is reported only after proof.** `WindowsSandboxDriver.verify` now runs a second live
self-test: it starts `cmd /d /q` through the relay inside the AppContainer, writes `echo STREAM_MARKER`
to its stdin, requires the marker on stdout, and requires the exit code it asked for (`exit 3`).
`capabilities.streaming` is that result, per artifact; a launcher that runs one command but cannot host
a relay reports `streaming: false`.

## 4. Actual Windows confinement results

`packages/core/test/sandbox-stream.test.ts` — every case starts a real child inside the AppContainer
through the verified launcher (Windows 11 x64, 7 cases, 19 including channel unit tests):

| Case | Result |
| --- | --- |
| Verification reports streaming only after hosting a real worker | pass — `streaming: { ok: true }`, `capabilities.streaming: true` |
| Confined long-running worker round-trips stdin → stdout | pass — marker returned on stdout |
| Worker's own exit status is reported | pass — `{ status: "ok", exitCode: 7 }` |
| stdout and stderr stay separate | pass |
| Execution deadline terminates the job | pass — `status: "timeout"`, `exitCode: 124` |
| Cancellation leaves no live descendant | pass — `totalProcesses ≥ 2`, `activeProcesses: 0` |
| Output bound stops a flooding worker | pass — `status: "overflow"` |
| Read outside the granted project is denied by Windows | pass — the protected marker never crosses the boundary |

The filesystem case is operating-system evidence, not an application check: the path is handed to the
confined `cmd`, and Windows refuses it because the AppContainer SID was never granted that tree.
Network denial is structural (the profile carries no capability) and is covered by the existing
`sandbox-network.test.ts`; it was not re-measured over the relay in this package.

## 5. Communication verification

Two bounded layers, both schema-validated:

- **Relay** (`sandbox-stream.ts`): frame ≤ 256 KiB, payload ≤ 96 KiB, output capped per session. An
  unknown frame stops the session.
- **Channel** (`sandbox/channel.ts`): `{ id, type, payload }` → `{ id, ok, result | error }`, request-id
  correlation, per-request timeout (10 s default), 16 outstanding requests, 64 KiB messages, malformed
  or oversized replies cancel the session.

`packages/core/test/sandbox-channel.test.ts` (10 cases, all pass): correlation, unmatched-id rejection,
timeout without leaks, malformed JSON, schema mismatch, oversized unterminated reply, oversized request,
concurrency bound, worker exit failing pending requests, remote error mapping. These are unit evidence
over a synthetic session and are labelled as such; they do not prove confinement.

The channel exposes no host service: a worker can only answer request types the caller issued. The
broker that would mediate privileged APIs is MP-WP05B.

## 6. In-process execution bypass findings

**Confirmed and closed.** The previous `authorized+hosted` case reached
`SandboxGateway.plugin → { effect: "session" }` and then fell through to
`PluginModule.load → plugin.effect(host)` **inside the server process**. With the driver now reporting
`streaming: true`, that path would have become live.

The architecture now separates the four questions:

| Question | Answer | Where |
| --- | --- | --- |
| May this code exist here? | approval record | `ExtensionApproval.approved()` |
| Can this platform confine a long-running process? | driver probe | `SandboxGateway.plugin` |
| Is there a runtime to execute it? | **no** (MP-WP05B) | `PluginSupervisor` |
| Execute it | isolated worker only | not implemented |

`PluginSupervisor` now refuses `effect: "session"` with the isolated-worker reason and never calls
`PluginModule.load`, so a streaming-capable driver is not permission to import third-party code.
Regression test: `plugin/activation-authorization.test.ts` — “a streaming-capable driver alone does not
import an external plugin” (no module-scope execution, error names the missing worker, not a missing
approval).

## 7. Resource management results

| Concern | Mechanism | Type |
| --- | --- | --- |
| Process ownership | job object assigned before resume; `SandboxExecution.register` on `open` so revocation terminates the session | OS |
| Memory / process count | job-object limits from the request budget | OS |
| Execution deadline | launcher deadline → `TerminateJobObject` (exit 124) | OS |
| Process tree termination | closing the job kills the tree; verified `activeProcesses: 0` after cancel | OS |
| Output ceiling | session stops a worker past `maxOutputBytes` | application |
| Input / message bounds | 32 frames, 3 MiB queue, 96 KiB payload, 64 KiB channel messages | application |
| Startup / shutdown timeouts | 20 s startup; 2 s kill escalation; 5 s pump join | application |
| Temporary directory | launcher-owned grants and profile over the session temp tree, removed with the grants | OS + application |
| Crash recovery | `remember`/`sweepStaleProfiles` reconcile a host crash; `reconcile` undoes an interrupted launch | application |

A statement that a limit is OS-enforced means the job object or the token refuses the work; the
application-level ceilings bound what this process will buffer or deliver, and are labelled that way.

## 8. Security regression results

Unit and integration evidence are separated in `PLUGIN-RUNTIME-ISOLATION.md` §8. New cases in this
package: streaming claimed only after proof, missing launcher, worker timeout, cancellation with tree
cleanup, output bound, cross-project read denial, malformed and oversized channel messages, and no
in-process external plugin execution. Windows isolation evidence comes only from
`sandbox-stream.test.ts` and `windows-runtime.test.ts`; the channel suite is unit evidence.

**Coverage change that must be read as a removal, not a fix.** `plugin/supervisor-reload.test.ts`
previously asserted helper-driven RPC reload of in-process external plugin code — the path this package
deleted. It now pins the contract that replaced it: refusal re-evaluated on every watcher/config/bus
trigger, no module-scope execution, trusted (SDK, built-in) plugins unaffected, and the org-policy case
that used to fail on `main` cannot recur because its subject no longer runs. Worker-side reload
semantics are recorded as blocked on MP-WP05B in the report and in the test header.

## 9. Verification

Run from `packages/core` unless noted. Windows 11 x64, Bun 1.4.4.

| Command | Result |
| --- | --- |
| `bun run build:sandbox-launcher` | pass — launcher + manifest written; recorded source digest and binary hash both match on disk |
| `WindowsSandboxDriver.verify()` / `FilesystemIsolation.probe()` | `enforced: true`, `windows-appcontainer`, protocol 2, `streaming: true` |
| `bun run typecheck` (core) | pass — 2,206 files across 2 projects |
| `bun test --timeout 150000 test/sandbox-stream.test.ts test/sandbox-channel.test.ts` | 19 pass, 0 fail |
| `bun test` over gateway, stream, channel, windows-driver, windows-runtime, activation, supervisor, supervisor-reload | 87 pass, 0 fail, 1 skipped (88 tests, 179 s) |
| `bun test test/tool-shell.test.ts` (full file) | 77 pass, 0 fail, 63 skipped (140 tests, 119 s) |
| `bun run test:security` | **PASS** — 503 cases, 437 pass, 0 fail, 66 skip, 200.7 s |
| `bun run check` (root) | 34/34 tasks, 1 m 5 s |
| `bun run lint:changed origin/main` | 0 problems |
| `bun run verify:local` | 9 passed, 2 failed, 6 skipped (Linux-only), 12 not run (other groups), 394 s |

`verify:local` detail: `dependencies`, `lint`, `lint-changed`, `typecheck-tsc`, `integration-session`,
`integration-task-events`, `search-core`, `isolation` and `security-suite` all pass. The two failures are
environmental/baseline and are analysed below. `client-generated`, `codemode-publish`,
`effect-rule-tests`, `effect-simplifications`, `protocol-generated` and `sdk-package` are skipped because CI
runs them on Linux only; the build, desktop, e2e, packaged and cleanup groups are not selected by default.

### Baseline and pre-existing failures

1. **`environment`** — `bun script/environment-doctor.ts` exits 1 because `pwsh` and `rg` are not on this
   host's `PATH` (14 pass, 3 warn, 2 fail). Both are development prerequisites unrelated to this change.
2. **`unit-tests`** — `@openbots/schema` fails three cases (`public event manifest`, two `TaskPlan status
   model` cases). `git diff --stat origin/main -- packages/schema` is empty, so the package is untouched by
   this branch and the failures reproduce identically on `main`; `packages/schema` also runs with
   `--only-failures`, which replays the previously recorded failures.
3. **`tool-shell.test.ts` — investigated, artifact-dependent, not code-dependent.** The first security run
   reported 56 failures, all of the form *"An agent-controlled command runs only inside verified
   confinement"*. That message is the fail-closed admission produced when
   `FilesystemIsolation.verify()` cannot verify the launcher artifact — `shell.ts` verifies lazily before an
   agent-controlled command. Reproduced against the branch base with a launcher rebuilt from base source: the
   same single test **passes**, which isolated the variable to the artifact. After rebuilding from the current
   source (`sourceDigest` and binary hash both match, §2), the full file passes 77/0 and the security suite
   passes 437/0. The same 56-case signature exists in `doc/fix/security/54e7dd258455/` (2026-11-24, an
   unrelated branch), confirming it is an artifact-state symptom rather than a regression from this package.

Not run: the Electron Playwright suites, the packaged installer, and macOS. No file those cover changed
except the sandbox and shell tests already listed, and no macOS host exists.

## 10. Windows and macOS compatibility

- **Windows 11 x64: VERIFIED** for the streaming foundation (see §4).
- **macOS: NOT TESTED.** `MacosVmDriver` still reports `streaming: false`; no pinned VM image or guest
  helper is verified, and no weaker fallback was added. External plugins stay refused on macOS.

## 11. Remaining blockers

1. **MP-WP05B**: the isolated plugin worker and the capability broker. Without them no external plugin
   may run, which is the current, deliberate product consequence.
2. **Runtime lifecycle states** in `Plugin.State` (schema change + `bun run generate`).
3. **Runtime audit** of runtime identity, capability decisions and violations.
4. **macOS** streaming driver or an explicit Windows-only decision.
5. **Package trust** (signature, archive digest) and marketplace distribution.

## 12. Changed files

- `packages/core/native/windows-sandbox/launcher.cs` — relay mode (protocol 3), handle list, pumps.
- `packages/core/src/process/sandbox-stream.ts` — relay client (new).
- `packages/core/src/sandbox/channel.ts` — typed worker channel (new).
- `packages/core/src/sandbox/driver.ts` — `open` + `Unavailable`, execution registration.
- `packages/core/src/filesystem/windows-driver.ts` — streaming self-test, dynamic capability.
- `packages/core/src/sandbox/gateway.ts`, `packages/core/src/plugin/supervisor.ts` — admission vs.
  execution separation.
- `packages/core/test/sandbox-stream.test.ts`, `sandbox-channel.test.ts` (new),
  `plugin/activation-authorization.test.ts`, `plugin/supervisor-reload.test.ts`,
  `fixture/sandbox-driver.ts`.
- `doc/design/marketplace-catalog/PLUGIN-RUNTIME-ISOLATION.md`, this report,
  `EXTENSION-APPROVAL.md`, `DEFECT-TRACKER.md`, `MARKETPLACE-READINESS-REPORT.md`,
  `R11-FEATURE-INVENTORY.md`.

## 13. Delivery

MP-WP04D is still unmerged and is a dependency of this branch. It is submitted as its own PR from
`fix/OB-unsigned-approval-opt-in` so the MP-WP05 PR does not carry unrelated commits; its proposed
  description is in `doc/fix/WP-R11/MP-WP04D-REPORT.md` §14.

## 14. MP-WP05B readiness

**Ready to start, with one architectural precondition already met:** the driver can host a confined
long-running worker, verified per artifact, with bidirectional stdio, cancellation, deadlines, bounded
buffers and tree termination. The worker must be created through `SandboxDriver.open`, must talk only
over `sandbox/channel.ts`, and must not widen `SandboxGateway.plugin` into an in-process import. No
external plugin may run until the worker, the broker, runtime audit and package trust exist.
