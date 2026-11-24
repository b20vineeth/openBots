# WP-R11 P0 Closure Report — Secure Extension Runtime

- **Branch:** `fix/OB-extension-isolation`
- **Base:** `origin/main` at `adac6f14` (PR #170 merged project-scoped permissions)
- **Startup/isolation commit:** `63ecba8fb123bf3945ec37f6ce0746969120e1f7`
- **Runtime implementation commit:** `9c804705`
- **Platform exercised:** Windows 11 (`win32`)
- **macOS:** BLOCKED — no macOS host available

## 1. Status

Installed extensions can now execute inside a dedicated Electron-as-Node process confined by the
existing Windows AppContainer launcher. The trusted Electron main process no longer evaluates an
installed bundle. Every privileged operation crosses a typed, versioned mailbox bridge and is
authorized again from the live permission journal in the main process.

| Area | Status |
| --- | --- |
| Electron startup (EXT-13) | **VERIFIED** — production Settings spec 7/7 |
| Installed main-bundle runtime (EXT-14) | **VERIFIED on Windows** — real AppContainer execution test |
| SDK/RPC bridge | **VERIFIED on Windows** — 112 extension tests |
| Installed renderer bundles (EXT-15) | **BLOCKED** — not loaded; no isolated renderer contribution surface |
| Filesystem boundary (EXT-16) | **VERIFIED on Windows** — project, traversal, UNC, absolute and junction tests |
| Full 26-step Electron permission workflow (EXT-08) | **NOT TESTED** — no fixture project/install workflow in the E2E profile |
| macOS execution | **BLOCKED** — fail-closed, no host available |
| Agent-history suite (P1-01) | **NOT TESTED** in this change |

WP-R11 is **NOT READY** for merge: the real permission workflow and renderer isolation are still
open, and macOS is unverified.

## 2. Runtime architecture

### 2.1 Trust boundary

```
Renderer (built-in only)
  │ typed IPC
Electron main process (trusted)
  │  derives extension identity, project, grants, expiry, cancellation
  │  owns the permission journal and project roots
  │  one mailbox directory per runtime under %TEMP%\openbots-extension-*
  ▼
Extension host process
  electron.exe -e <runner>  with ELECTRON_RUN_AS_NODE=1
  confined by openbots-sandbox.exe (Windows AppContainer, protocol 2)
  no network, no user profile, no project root, no host environment grant
```

- The launcher is the existing verified one-shot command launcher. Its process lifetime is a 24-hour
  job; the runner it starts stays alive and serves activation and invocations, so the launcher is
  used as a confined process host rather than reimplemented.
- The bundle, config, mailboxes, ready/fatal markers, cancel file and output live in a random
  `%TEMP%\openbots-extension-*` directory. Only that tree is granted read-write. The project root is
  never mounted into the runtime.
- The runner is passed with `-e` because Node cannot `realpath` a drive root inside AppContainer.
  `ELECTRON_RUN_AS_NODE=1` is supplied only for an Electron executable.
- The host derives the extension id/version, installation identity, authorized project root,
  invocation id, declared/granted capabilities, expiry, abort signal and revocation state. The
  runner receives opaque authorization tokens and cannot supply any of these values.
- A failed launcher, invalid integrity manifest, failed self-test or unavailable platform keeps
  installed execution blocked. There is no fallback to unsandboxed execution.

### 2.2 Sandbox verification

`runtime/sandbox.ts` resolves the launcher, requires `openbots-sandbox.exe.manifest.json` with
protocol 2 and a SHA-256 digest, recomputes the digest, then runs a self-test. The self-test must
return `driver: windows-appcontainer` and `confinementVerified: true`, read an allowed file and fail
to read a protected file. Only then is `Isolation` set to available. Non-Windows platforms return a
blocked status with the missing-boundary reason.

### 2.3 Mailbox protocol

`runtime/protocol.ts` defines versioned Effect schemas for activation, invocation, shutdown, host
calls and responses, with ids bounded to 128 characters, errors to 2048 characters and frames to
4 MiB. The host writes requests atomically by renaming a temporary file, polls the response with a
30-second timeout, correlates by request id, and rejects unknown or duplicate responses. Shutdown
has a 2-second response window, then the cancel file is written, then the process tree is terminated
and the temporary runtime directory is removed.

### 2.4 Capability-scoped SDK bridge

The isolated SDK (`@openbots/gui-extensions/sdk/isolated`) exposes only:

- `ctx.id`, `ctx.version`
- `ctx.log.write` (fixed message, structured data)
- `ctx.storage.get/set/remove` (application-scoped, 1 MiB per value)
- `ctx.filesystem.read/write/delete/list` (project-relative, 4 MiB)
- `ctx.project.info` (backend-confirmed id and root)
- `ctx.register` and `ctx.onDeactivate`

The bridge supports `log.write`, `storage.*`, `filesystem.*` and `project.info`. Each call checks the
live journal: enabled/installed state, invocation cancellation and expiry, declaration, classification,
project presence, installation identity and grant. `filesystem.read` additionally requires the
project context; application grants cannot satisfy a project-scoped operation.

Raw Electron objects, Node builtins, internal IPC channels, arbitrary shell execution, network
clients and credential stores are not exposed through the bridge. The runtime's process environment
contains only the values explicitly staged by the host; `process.env.OPENBOTS_TEST_SECRET` is not
present in the confined process (asserted by the real runtime test).

### 2.5 Filesystem boundary

`runtime/filesystem.ts` resolves every path against the host-owned project root:

- relative paths only; absolute, drive-qualified and UNC paths are refused;
- `..`, NUL and overlong paths are refused;
- the canonical target must remain inside the canonical root;
- every existing component is checked with `lstat` and any symlink/junction is refused, including a
  junction that points at another project;
- a write may create a missing leaf, but its canonical parent must still be inside the root;
- reads are limited to 4 MiB and use UTF-8; deletes are non-recursive.

## 3. Lifecycle

`host.ts` keeps one runtime promise per installed extension and reuses it across activation. On
startup it verifies the boundary once, reports the result in Settings, and prepares a runtime for each
installed extension without starting a process. Activation requires every application-scoped
declaration to be granted, starts the confined process with a five-minute activation context, and
registers tools through the existing lifecycle. Each invocation gets a fresh project context from
the trusted binding. Disable, update, uninstall and app shutdown add finalizers that stop the runtime
and remove its temporary tree. A duplicate activation joins the existing runtime promise; a failed
runtime is retained as a failed promise and cannot silently fall back.

## 4. Renderer extensions (EXT-15)

Installed renderer bundles are still not loaded. `manager.ts` loads built-in renderer entries; the
existing `source()` path returns extension renderer source only to built-ins. Loading arbitrary
installed components into the privileged renderer would require a separate sandboxed renderer/iframe
surface, a declarative contribution contract, a CSP and renderer IPC authorization. That work is not
implemented in this change, so EXT-15 is **BLOCKED**, not passed. No `nodeIntegration` or
context-isolation weakening was introduced.

## 5. Tests

| Command | Result |
| --- | --- |
| `bun test src/main/extension` (`packages/desktop`) | **112 pass, 0 fail**, 295 expects, exit 0 |
| `bun test src/main/extension/runtime/runtime.test.ts` (`packages/desktop`) | **3 pass, 0 fail**, 14 expects, exit 0 |
| focused capability/policy/context/projects/module suite | **47 pass, 0 fail**, 119 expects, exit 0 |
| `bun test src/runtime/extension/ipc.test.ts` (`packages/app`) | **4 pass, 0 fail**, 9 expects, exit 0 |
| `bun typecheck` (`packages/desktop`, `packages/app`, `packages/gui-extensions`) | 0 errors, exit 0 |
| `bun run check` (root) | **34/34 tasks**, exit 0 |
| `bun run build` (`packages/desktop`) | exit 0 |
| `bunx playwright test --config e2e/settings/playwright.config.ts settings-navigation.spec.ts` | **7 passed**, 15.3 s, exit 0 |
| `bun run verify:local` (local CI mirror) | **FAILED**; see below |

### Local CI mirror

`bun run verify:local` finished with **FAILED** after 311 s. The failures are outside the extension
runtime or are host/tooling defects:

- `environment` — `script/environment-doctor.ts` exits 1 (missing `pwsh`/host tooling).
- `lint:changed` — 258 anti-slop warnings across the branch's changed files (spacing, unknown-parameter
  and assertion-comment rules); the canonical `bun run check` lint and typecheck pass.
- `typecheck:tsc` — every error is in `@openbots/stats-app` (`@openbots/stats-core/domain/home`
  cannot be resolved), a package this change does not touch.
- `unit-tests` — one unrelated `packages/app` permission-status expectation fails; 1087 other app
  tests pass. The failure is in `inline-permission-details.test.ts`.
- `security-suite` — 56 `tool-shell` cases fail because `pwsh` is not installed and AppContainer
  shell jobs time out; all extension, credential, permission, MCP, isolation and desktop IPC suites
  pass. The suite's own report is `doc/fix/security/54e7dd258455/security-report.md`.

Do not report the local mirror as passed. The focused extension, runtime, IPC, startup and Settings
suites listed above did pass.

The CI checks on `54e7dd25` also did not execute: all 26 check runs completed in about two seconds
with zero steps and no runner assigned. This is an Actions account/runner problem, not a test result;
it must be resolved before relying on CI.

The real runtime test is not a mock: it starts the verified launcher, executes a bundle in
AppContainer, proves the host secret is unreadable (`EPERM`), reads/writes Project A only with its
project grant, refuses Project B through a traversal, refuses a missing grant, refuses a junction to
Project B, and proves stop terminates the runtime. A separate path test refuses absolute,
drive-qualified, UNC and traversal inputs before disk access. A missing launcher test proves
fail-closed startup.

## 6. Electron E2E

- Real production-built main/renderer, isolated profile, backend from current CLI sources.
- Startup and Settings navigation: **PASS** (7/7, including the extension execution-boundary screen).
- Full 26-step permission workflow: **NOT TESTED**. The E2E profile has no fixture project and no
  install/activate UI path for a test archive; unit and runtime tests cover authorization, but they
  are not a substitute for the requested Electron workflow. EXT-08 stays open.
- Screenshot: `doc/fix/regression/evidence/extensions-settings-production.png`.

## 7. Windows / macOS

- **Windows 11:** AppContainer execution, project filesystem mediation, junction/traversal/UNC
  refusal, missing-grant refusal, host-secret denial, cleanup, startup, production Settings, build,
  typechecks and root check verified. Verified launcher manifest SHA-256
  `c1276d232d72441fe368b886229e90b47e98b05d39fac1b597fa6ead93a76f26`, source digest
  `32914f60677a3ebca4689999193e01ba4c6c6ac51a9ac75228ca09100e70b1cd`, protocol 2. A fresh unsigned
  local compile is blocked by Smart App Control (`EUNKNOWN` at spawn), so the run uses the trusted
  artifact from the same source digest; CI signs the launcher before packaging. A fresh local compile of the unsigned launcher is blocked by
  Smart App Control (`EUNKNOWN` at spawn), so the verified run uses the previously trusted
  protocol-2 artifact built from the same source digest. CI signs the launcher before packaging; a
  local developer must sign or use a trusted artifact before executing the runtime.
- **macOS:** **BLOCKED**. The macOS VM launcher is a one-shot command driver with no verified
  persistent extension host. Installed execution remains disabled on macOS; no macOS security claim
  is made.

## 8. Remaining blockers

1. **Real Electron permission workflow (EXT-08).** Need an installable fixture archive and two
   temporary projects in the isolated profile, then execute the full 26-step grant/revoke/restart/
   disable/remove/uninstall workflow.
2. **Installed renderer bundles (EXT-15).** Need a sandboxed renderer contribution surface with CSP,
   typed renderer IPC and the same journal checks.
3. **macOS runtime.** Need a verified persistent sandbox adapter on an actual macOS host.
4. **Agent-history suite (P1-01).** Not investigated or rerun.
5. The main build is unminified until the upstream rolldown banner/minifier collision is fixed.

## 9. Delivery

- Runtime implementation: `9c804705`
- Prior startup/isolation work: `63ecba8f`, `98530f56`, `2d018df0`
- Branch: `fix/OB-extension-isolation`, pushed to `origin`
- Pull request: [#171](https://github.com/b20vineeth/openBots/pull/171) → `main`, **draft**
- Mark ready only after EXT-08 and EXT-15 close; do not merge without approval.
