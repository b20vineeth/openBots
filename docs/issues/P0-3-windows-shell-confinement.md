# P0-3 — Windows shell confinement is never provisioned as verified, so sandboxed shell always refuses

- Status: **Open** (fail-closed behaviour is intact; confinement is unusable)
- Severity: P0 — every agent-controlled shell command in a sandbox-owned project is refused
- Affected packages: `packages/core` (`sandbox/*`, `filesystem/isolation.ts`, `shell.ts`), `packages/desktop` (packaging)
- Tracker: no tracker configured; this file is the record.

## Symptom

A project whose policy owns shell execution cannot run any command:

```
This project's sandbox policy owns shell execution and no verified confinement driver is available,
so the command is refused rather than run unrestricted.
```

and, once the launch is planned, the fallback refusal:

```
The AppContainer launcher is not verified, so the command is refused rather than run unrestricted.
```

Security suite: 47 of 436 cases failing, dominated by shell cases that expect a confined run. The standalone
AppContainer acceptance run passes (`profile.create=OK`, workspace/temp read+write OK, `protected.read=Access is
denied`, `root.escaped=False`, `junction.read=Access is denied`, `decision=PASS`), which is the important contrast:
the *capability* exists on this host, but the runtime never sees a verified driver.

## Root cause

Confinement is gated on a verified packaged launcher, and that artifact is not provisioned in a development
checkout:

- `packages/core/src/sandbox/launch.ts:58` denies with `isolation_unsupported` when `input.enforced` is false.
- `enforced` comes from `FilesystemIsolation.probe()`, which is only `enforced` after
  `FilesystemIsolation.verify()` (`packages/core/src/filesystem/isolation.ts`) succeeded for the packaged
  launcher: `WindowsSandboxDriver.verify(options)` must confirm the launcher path, hash, version and protocol and
  then observe a real allow/deny probe.
- `shell.ts:294` calls `FilesystemIsolation.verify()` and ignores its result (`Effect.ignore`), so a failed
  verification is invisible; `sandbox/driver.ts:35` then reports `filesystem: "unavailable"`, and
  `platform/health.ts` records `state: "unavailable"` with every mandatory capability listed as failed.
- `shell.ts:352` additionally refuses when `WindowsSandboxDriver.current()` is undefined, which is the same
  unprovisioned state expressed at launch time.

So the gate is correct (fail-closed, never degrade to an unrestricted spawn) but there is no path from "launcher
exists on disk / can be built" to "driver verified" during development or packaging.

## Affected components

- `packages/core/src/filesystem/isolation.ts` — `verify`, `probe`, `require`
- `packages/core/src/sandbox/{launch,driver,gateway,health}.ts`
- `packages/core/src/shell.ts` — `planFor`, `startSandboxed`
- Packaging/build for the Windows launcher artifact

## Smallest safe correction

1. Make the launcher artifact part of the build and record its path/hash/version so `verify()` can succeed in a
   development checkout and in the packaged app, rather than only in a manual acceptance script.
2. Surface the verification failure instead of `Effect.ignore`: log the driver state (`SandboxHealth.current()`)
   so a refused command reports *why* the driver is unavailable.
3. Keep every refusal exactly as it is: no fallback to an unrestricted spawn, no capability downgrade, no
   "degraded equals ready".

## Regression tests

Existing: the security suite's shell cases (currently refusing where they expect a confined run), and the
Windows host acceptance run recorded in `docs/verification/PHASE-1-VERIFICATION-REPORT.md`.

To add:

- `verify()` fails with a named reason when the artifact is missing, and refuses rather than degrading;
- with the artifact present, `SandboxHealth.current().state === "verified"` and a confined `echo` runs;
- a confined command cannot read a protected directory, cannot escape the project root through a junction, and is
  terminated with its descendants;
- a policy denial still refuses even when the driver is verified.

## Acceptance criteria

- Shell execution works only inside approved confinement.
- Fail-closed behaviour remains intact.
- Filesystem and process restrictions are verified (read, write, delete, junction escape, tree termination).
- Windows host acceptance tests pass and the shell cases in the security suite go green.

## Evidence kept

- Refusal strings: `sandbox/launch.ts:60`, `sandbox/gateway.ts:68`, `sandbox/gateway.ts:114`, `shell.ts:352`.
- Security suite report: `.tmp-security-report/security-report.md` (excluded from the verification commit).

## Resolution (2026-11-13)

Status: **launcher provisioning and verification fixed; confinement self-test passes on this Windows host.
End-to-end desktop/packaged acceptance and junction-escape acceptance remain unverified.**

### Root cause

The AppContainer launcher source (`packages/core/native/windows-sandbox/launcher.cs`) and the driver that verifies
it both existed, but nothing in the normal runtime path produced the artifact or its manifest. `bin/` is
gitignored, so `WindowsSandboxDriver.verify()` could only ever return `launcher_missing`; `FilesystemIsolation`
therefore stayed `enforced: false` and every agent-controlled shell was refused. On top of that,
`Shell.create` awaited verification through `Effect.ignore` (`shell.ts`), so even a failed or throwing
verification left only the generic "no verified driver" denial with no reason.

### Fix

- `packages/core/script/build-windows-sandbox.ts` + `bun run --cwd packages/core build:sandbox-launcher`:
  compiles `launcher.cs` with the in-box .NET Framework compiler (`csc /optimize+ /target:exe /platform:x64
  /r:System.Web.Extensions.dll`) into `native/windows-sandbox/bin/openbots-sandbox.exe` and writes
  `openbots-sandbox.exe.manifest.json` with the binary's SHA-256, the package version and `protocolVersion: 2`.
  Rebuilding always yields a new hash, so an earlier verification cannot stand for a new artifact.
- `packages/core/src/filesystem/windows-driver.ts`: `launcherCandidates()` now also resolves
  `../../native/windows-sandbox/bin/openbots-sandbox.exe` relative to the module, so a server, CLI or desktop main
  process started from any working directory finds the same provisioned artifact.
- `packages/core/src/shell.ts`: the verification await is no longer ignored. A verification failure refuses the
  command with `isolation_verification_failed` and the driver's own reason code (never a path).
- `packages/core/src/sandbox/launch.ts`, `sandbox/gateway.ts`: the `isolation_unsupported` denial now carries the
  driver's reason code and, for `launcher_missing`, the exact provisioning command. Fail-closed behaviour and the
  refusal messages are otherwise unchanged.

### Evidence

| Command | Result |
|---|---|
| `bun run --cwd packages/core build:sandbox-launcher` | exit 0; launcher + manifest written, sha256 `65d121ca…8404` |
| `bun -e "…FilesystemIsolation.verify()"` (from `packages/core`) | `{ enforced: true, protocolVersion: 2, version: "2.1.4" }` — manifest hash, protocol handshake and the real AppContainer allow/deny self-test all passed |
| `bun test test/windows-driver.test.ts test/sandbox.test.ts test/sandbox-gateway.test.ts test/sandbox-lifecycle.test.ts test/shell-authorization.test.ts test/process-isolation.test.ts` | 74 pass / 0 fail |
| `bun test test/session-shell.test.ts test/tool-shell.test.ts` | 64 pass / 9 fail / 63 skip |
| `bun typecheck` (core) | 2,076 files, no type errors |

### Remaining failures (not confinement)

All nine failures are `Session.shell` cases. The confined launch happens, but the resolved shell is
`C:\WINDOWS\system32\cmd.EXE` and the tests write PowerShell syntax, so the command exits 1
(`'Write-Output' is not recognized…`). Cause: the test run's `PATH` contains only the Git Bash bin directories and
`%USERPROFILE%\bin`, so `ShellSelect` cannot resolve `pwsh`/`powershell` and falls back to `%COMSPEC%`. With the
normal user `PATH` the same resolution returns
`C:\WINDOWS\System32\WindowsPowerShell\v1.0\powershell.EXE`. This is a Windows test-environment artifact, not a
confinement defect, and no assertion was changed.

### Not tested

- Packaged-desktop acceptance (the launcher inside an installed build) was not run.
- The junction-escape and ancestor-access acceptance cases were not executed; `sandbox-ancestor-access.test.ts`
  reports 1 skip.
- No unrestricted-fallback regression was observed: the refusal path is unchanged and still tested by
  `windows-driver.test.ts` ("fails closed when the launcher is missing" / "…hash mismatch").
