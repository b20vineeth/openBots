# Plugin runtime isolation

Status: **process foundation implemented and verified on Windows (MP-WP05A). The isolated plugin
worker, the capability broker and the out-of-process SDK client are not implemented (MP-WP05B), so
external plugin code still does not run at all.** This document describes the confinement that exists
today, the verified streaming driver, the communication contract, and what remains before a plugin may
start.

## 1. What executes where

| Code | Process | Trust |
| --- | --- | --- |
| Built-in plugins (`tool.*`, `PluginInternal`) | server process | trusted application code |
| SDK / instance plugins | server process | supplied by the host that embeds the server |
| External package or folder | **refused** | needs an approval record **and** an isolated worker |
| Shell commands | confined launcher (one-shot) | `SandboxGateway.shell` |
| Long-running external surface (plugin, MCP stdio, job) | driver can host it; **no worker exists** | `SandboxGateway.plugin` / `external` |

`PluginSupervisor` refuses an external target **before** `PluginModule.load` imports it, so
module-scope code never runs in the server. That refusal has two distinct reasons, and they are not
interchangeable:

- *no hosting driver* — the platform cannot confine a long-running process (`isolation_unsupported`);
- *no isolated worker* — the driver can host one, but this build has no worker to run it in
  (`The verified sandbox driver can host a long-running process, but this build has no isolated
  plugin worker…`).

A driver reporting `streaming` never becomes permission to import the module here. `SandboxGateway`
answers a question about the **driver**; the supervisor decides what this **process** may do, and it
never imports third-party code.

## 2. Trust classification

`PluginSupervisor` classifies every generation it is asked to activate:

- **trusted** — built-in, SDK and instance plugins. They carry no `source`; the process itself
  supplied them, and a manifest cannot claim this state.
- **authorized** — an external package or folder whose target has a `consumed` `ExtensionApproval`
  record (`kind = plugin`). Approval says the code may exist at this path; it does not say the host
  can run it safely.
- **unapproved** — external and without a record. Reported as `failed` with the approval instruction.
- **unhostable** — authorized, but no verified driver can host its process, or no isolated worker
  exists. Reported as `failed` with the runtime reason.

Approval is checked first, so an unapproved plugin is never described as merely lacking a runtime.

## 3. The streaming driver

The Windows launcher (`packages/core/native/windows-sandbox/launcher.cs`) has two modes. The one-shot
mode reads a whole job specification from stdin, runs one command and writes one result. The **relay**
mode (`--stream`, protocol 3) keeps the same confinement and replaces “run and report” with “host and
relay”:

```
  host ──── one JSON line ─────────────────▶ launcher           job specification
  host ──── {"type":"in","data":<base64>} ─▶ launcher ──▶ child stdin
  host ──── {"type":"eof"} ────────────────▶ launcher ──▶ child stdin closed
  host ──── {"type":"cancel","reason":…} ──▶ launcher           terminate the job tree
  host ──── {"type":"ping"} ───────────────▶ launcher ──▶ {"type":"pong"}
  host ◀─── {"type":"ready",…} ──────────── launcher           child resumed, identity reported
  host ◀─── {"type":"out","channel":…} ──── launcher ◀── child stdout / stderr
  host ◀─── {"type":"exit",…} ─────────────  launcher           exit status, accounting, cleanup
```

The confined child is created exactly as in the one-shot path — AppContainer token, explicit ACL
grants, job object, scrubbed environment — with three changes that matter for safety:

1. **Three pipes, and nothing else.** `CreateProcessW` is called with
   `PROC_THREAD_ATTRIBUTE_HANDLE_LIST` naming the child's stdin, stdout and stderr, so the worker
   cannot inherit any other handle the launcher holds.
2. **Bounded input.** Frames are queued (32 frames / 3 MiB) and written from a dedicated thread, so a
   worker that stops reading cannot block the control channel, and a host that writes without bound is
   refused with `INPUT_OVERFLOW` rather than growing the launcher.
3. **Disconnect means terminate.** If the host closes the control channel, the launcher terminates the
   job instead of leaving a worker behind.

Verification (`WindowsSandboxDriver.verify`) runs two live self-tests against the artifact, both inside
the AppContainer:

- the existing allow/deny filesystem self-test (one-shot);
- a **streaming self-test**: `cmd /d /q` is started over the relay, receives `echo STREAM_MARKER` on its
  stdin, must return the marker on stdout, and must exit with the code it was asked for (`exit 3`).

`capabilities.streaming` is true only when that second self-test passes. A launcher that still runs a
single command but can no longer host a relay reports `streaming: false`, so the gateway keeps refusing
long-running surfaces instead of routing them to a mode that does not work.

## 4. Process lifecycle

| Stage | What happens |
| --- | --- |
| Admission | `SandboxGateway.plugin` / `external` decide whether a long-running process is allowed at all; `SandboxDriver.open` refuses when no verified streaming driver exists |
| Start | `SandboxStream.open` writes one job line; the launcher creates the AppContainer profile, grants ACLs, creates the job object and resumes the child |
| Ready | The `ready` frame carries driver, `confinementVerified`, execution id and pid. Callers wait for it before treating the session as running; missing it within the startup timeout terminates the session |
| Running | Input frames carry bytes to the worker's stdin; output frames carry stdout/stderr; `ping`/`pong` gives an optional liveness probe |
| Cancellation | `cancel` (or the session-owned cancel file, or revocation through `SandboxExecution`) terminates the whole job tree; the host escalates to a kill when the launcher does not settle |
| Exit | The `exit` frame carries status, exit code, duration and job accounting; the launcher removes grants and profile before it exits |
| Host loss | A closed control channel terminates the job; a crashed host leaves a record that `sweepStaleProfiles` reconciles at the next verification |

## 5. Communication contract

Two layers, both bounded:

- **Relay frames** (`packages/core/src/process/sandbox-stream.ts`): newline-delimited JSON, decoded with
  an Effect schema. Frame ≤ 256 KiB, payload ≤ 96 KiB (larger writes are chunked), combined output
  capped by the session (`maxOutputBytes`, 8 MiB default). An unrecognized or oversized frame stops the
  session instead of being skipped.
- **Worker channel** (`packages/core/src/sandbox/channel.ts`): newline-delimited JSON `{ id, type,
  payload }` → `{ id, ok, result | error }`, validated against a schema on every reply. It correlates
  by request id, times out each request (10 s default), caps outstanding requests (16) and message size
  (64 KiB), and fails every pending request when the worker exits. A malformed reply cancels the
  session — a peer that answers outside the contract is not something to keep talking to.

The channel exposes **no host service**. A worker can only answer request types the caller itself
issued; privileged APIs are unreachable because they are not on the wire. The broker that would mediate
them, with per-request capability checks, is MP-WP05B.

## 6. Security boundaries

Operating-system enforced, by the AppContainer token and job object:

| Boundary | Mechanism |
| --- | --- |
| Filesystem reach | ACL grants on the project, temp and approved runtime directories only; the rest of the user profile and the app's own state are never granted |
| Network | no capability on the AppContainer profile, so denial is structural |
| Environment | the launcher clears its own block and builds a fresh one; reserved names are set by the launcher, secret-shaped names are refused or dropped |
| Handle inheritance | `PROC_THREAD_ATTRIBUTE_HANDLE_LIST` with exactly the three relay pipes |
| Process ownership | the child is assigned to a job object before it is resumed; closing the job kills the tree |
| Memory / process count | job-object limits when a budget is supplied |
| Timeout | the launcher enforces the deadline and terminates the job (exit 124) |

Application-level monitoring, not OS enforcement: output byte accounting, message and queue bounds,
in-flight request limits, startup timeout, and the session watchdog. These are honest ceilings on this
process's memory and on what a worker can make the host do; they are not kernel limits and are labelled
as such everywhere they appear.

## 7. Platform matrix

| Platform | Confinement driver | Streaming | External plugins |
| --- | --- | --- | --- |
| Windows | AppContainer launcher, verified by manifest + hash + two live self-tests | **yes, verified** | refused (no isolated worker) |
| macOS | VM guest helper, requires a pinned image | no | refused |
| Linux / other | none | no | refused |

Windows streaming isolation was demonstrated on Windows 11 x64 against the built launcher
(`packages/core/test/sandbox-stream.test.ts`). macOS is **NOT TESTED**: there is no host, the driver
does not report streaming, and no weaker fallback was added.

## 8. Security regression matrix

| Case | Evidence |
| --- | --- |
| Unverified launcher rejected | `windows-driver.test.ts` (missing launcher, hash mismatch), `sandbox-stream.test.ts` (missing launcher) |
| Streaming claimed only after proof | `sandbox-stream.test.ts` "verification reports streaming only after hosting a real worker" |
| Unsupported streaming refusal | `sandbox-gateway.test.ts` admission cases |
| Unauthorized / cross-project filesystem access | `sandbox-stream.test.ts` "denies a read outside the granted project"; `windows-runtime.test.ts` |
| Path traversal, symlink/junction escape | `windows-runtime.test.ts`, `test/filesystem/*` |
| Network denial | `sandbox-network.test.ts` |
| Environment leakage | `sandbox-request.test.ts` (reserved + secret names), launcher tests |
| Subprocess creation / process count | job-object limit and accounting in `sandbox-stream.test.ts` |
| Handle inheritance | three-handle list in `launcher.cs` (structural) |
| Malformed / oversized channel messages | `sandbox-channel.test.ts` |
| Worker timeout, crash, cancellation, tree cleanup | `sandbox-stream.test.ts` (deadline, cancel, `activeProcesses === 0`) |
| No in-process external plugin execution | `plugin/activation-authorization.test.ts` "a streaming-capable driver alone does not import an external plugin" |
| Trusted plugins unaffected | `plugin/supervisor.test.ts`, `plugin/supervisor-reload.test.ts` |

## 9. Remaining runtime implementation work (MP-WP05B)

1. **The isolated worker**: a worker entrypoint that runs inside a `SandboxDriver.open` session,
   imports an approved plugin entrypoint, and speaks the channel protocol.
2. **The broker**: a host-side client that implements the plugin domains (command, tool, rpc, storage,
   permission, session, provider, mcp, skill) over the channel, with per-request capability checks,
   duplicate suppression and typed results. This is what makes `session` admission usable.
3. **Lifecycle states** beyond `active`/`failed`/`disabled`: starting, stopping, blocked, revoked,
   updating (`Plugin.State` is a schema change and needs `bun run generate`).
4. **Runtime audit** in the bounded `extension_audit` table: runtime identity, capability decisions,
   violations.
5. **macOS**: a verified VM-backed streaming driver, or an explicit decision to ship Windows-only.
6. **Package trust** (signature, archive digest) and marketplace distribution.

## 10. Known limitations

- No isolated worker and no broker, so no external plugin executes, and worker-side reload semantics
  (helper edits, RPC method replacement) are not observable.
- No runtime permission enforcement, revocation of a live plugin, or runtime audit.
- `Plugin.State` cannot express a runtime lifecycle.
- No macOS streaming driver; macOS is NOT TESTED.
- Application-level resource ceilings are not a substitute for kernel limits where the job object
  cannot express them (CPU rate).

## Launcher readiness and preparation (MP-WP05A final)

The sandbox launcher is prepared by exactly one workflow,
`packages/core/script/prepare-sandbox-launcher.ts`, which both `verify:local` and the security gate call.
It reuses an artifact the driver already verifies and rebuilds one that does not, under a lock so two gates
cannot compile over each other.

Readiness is verification, never process creation. An artifact counts as usable only when the driver has
confirmed its manifest, recorded source digest, binary hash, protocol version 2, the one-shot allow/deny
self-test and the relay self-test; that is what `capabilities.streaming` reports and what the gateway
admits against. A build that cannot pass its own self-tests is refused, and the reason is classified
(missing, manifest, integrity, stale, protocol, permission, execution refusal, timeout, readiness,
unsupported, unknown) so an operator is told what to fix. An operating-system refusal is reported as one:
`EACCES`/`EPERM` are permission failures, and an unexplained `EUNKNOWN` asks for the CodeIntegrity record
rather than claiming an application-control policy.

## Shell selection on Windows (MP-WP05A RC)

A shell path is verified with `stat`, falling back to `lstat`: Windows publishes Store and winget tools as
App Execution Aliases under `%LOCALAPPDATA%\Microsoft\WindowsApps`, and their target directory refuses
`stat` to an ordinary process even though the alias starts. Treating that refusal as "not present"
previously killed the shell tool before spawning; treating it as "present" is only an existence check, and
the sandbox still inspects and admits whatever is spawned.

The launcher build lock is owned, not timed: a lock records its process and is never taken from a live
owner, however long the build runs, while a dead owner's lock is recovered immediately.
## SDK contract for extension approvals (MP-WP05A closure)

The approval surface is part of the generated client, so its group name is public API. It is `extension`:
the code generator names a group through `groupNames[identifier] ?? identifier`, and the three newest
`server.*` groups had no entry, which published internal identifiers (`server.extension`,
`server.catalog`, `server.namespace-migration`) beside the short names every other group uses. The
mapping was completed and the client regenerated; callers use `sdk.api.extension.approval.*`,
`sdk.api.catalog.*` and `sdk.api.namespaceMigration.*`.

Renaming a group changes no authorization. `extension.approval.list` and `extension.audit` require
`acting()`; `decide` and `cancel` require `acting()` and `approving()`, so a device or automation
credential may request an approval but never answer one. A record is still answered exactly once, still
bound to its fingerprint by the local approval surface's signature, and every refusal is still audited
durably. A test asserts that the generated group keys equal `ClientApi.groups` mapped through
`groupNames` and contain no dots, so a future group cannot silently leak its internal name.
## Verification gate repair (2026-11-27, `fix/OB-verification-gate`)

All 21 CLI failures are fixed. Twenty were one production defect: `9b1c123c` replaced the release request
with an unconditional failure instead of pointing it at the update Worker this repository ships, which made
every package-manager and installer upgrade path unreachable; `release()` now calls
`/api/<channel>/<artifact>/<distribution>` again (33 pass, 0 fail). The twenty-first was a stale web-UI
test still expecting pairing links to mint a cookie after `WP-17-ISO3-02A` disabled them.

Ripgrep: the core test harness isolated `HOME`, hiding the verified cache production resolves, so 28 tests
reported ripgrep unavailable while the gate's own search step passed; the harness now supplies that cache
entry through the runtime's explicit-path seam (75 pass). The verification runner killed only its direct
child, leaving `bun test` trees running for 20+ minutes after interrupted gates, which is what produced the
earlier "contention" failures in unrelated packages; it now stops every descendant it started.

The gate is still red: a full sequential run failed `@openbots/core` with 148 failures in 9054 tests, 53 of them tracing to the standalone catalog decision (`ModelsDev.fetchApi` refuses any request without an
explicit URL) and the rest to this host's missing `python3`, unpinned Playwright browsers, and Linux-only
confinement suites; security had one 3-second timeout in `tool-shell`. Turbo's cached `core#test` result had
been hiding that suite. MP-WP05A stays PARTIAL, macOS stays NOT TESTED, and no assertion was weakened to
reach a green count.
