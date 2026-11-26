# MP-WP05 — Secure plugin execution and runtime isolation

Branch: `feature/OB-mp-wp05-plugin-runtime-isolation`, based on `753d0c92` (the MP-WP04D tip, which
contains merged `main` `9741a0b9`). Design and threat model:
`doc/design/marketplace-catalog/PLUGIN-RUNTIME-ISOLATION.md`.

Status: **BLOCKED.** External plugin execution is now refused everywhere, which is the fail-closed
outcome this work package requires, but the isolated runtime itself is not implemented: no shipped
driver can host a long-running process inside its confinement. Nothing in this report claims runtime
isolation, Windows AppContainer execution or macOS verification.

## 1. Prerequisites

- `origin/main` = `9741a0b9` (merge of PR #203); this branch starts from `753d0c92`, which adds the
  MP-WP04D commits on top of it.
- MP-WP04D is **complete on its branch, not merged**: PR #203 is already merged, and the six MP-WP04D
  commits were pushed to `fix/OB-unsigned-approval-opt-in` without a follow-up PR (no GitHub CLI or
  token was available). This branch contains them, so the runtime gate builds on the approval gate.
- Signed approval architecture intact: Ed25519 key in the desktop main process only, sealed public key
  in the server, single-use records, fingerprint binding, audit. Unchanged here.
- Unrelated working-tree changes (documentation screenshots, `.audit/`) were left untouched and are not
  part of any commit.

## 2. Architecture findings

- Plugin modules are imported and executed **inside the server process** by `PluginSupervisor` →
  `PluginModule.load` → `plugin.effect(host)`. The host is the in-process Effect service graph.
- The repository already has the admission machinery: `FilesystemIsolation` (verified drivers only),
  `WindowsSandboxDriver` (AppContainer launcher verified by manifest, hash and self-test),
  `SandboxDriver` (probe), `SandboxGateway` (one-shot vs long-running admission) and `SandboxService`
  (policy, grants, elevation).
- `WindowsSandboxDriver` and `MacosVmDriver` both report `streaming: false`: the launcher runs one
  request and exits, so no driver can host a plugin process.
- `FilesystemIsolation.probe()` on this host: `{ driver: "none", enforced: false, reason: "the
  AppContainer launcher is not verified: verification has not run" }`.
- `SandboxGateway.external({ surface: "plugin", lifetime: "long-running" })` was already specified and
  tested as a refusal; nothing called it for plugins.

## 3. Implemented

1. `SandboxDriver.Probe` now carries `streaming`, filled from the verified driver's capability, so
   policy code can ask whether a long-running process can be hosted.
2. `SandboxGateway.plugin(probe)` expresses the plugin admission in one place, reusing the same
   `hosted` decision and refusal message as `external()`.
3. `PluginSupervisor` classifies each generation (trusted / authorized / unapproved) and refuses an
   external plugin **before** `PluginModule.load` when it is unapproved, or when the driver cannot host
   it. Approval is checked first. Both refusals keep the entry visible as `failed` with the reason.
4. Tests: `sandbox-gateway.test.ts` (plugin admission), `plugin/activation-authorization.test.ts`
   (authorized-but-unhostable refused before import, unapproved reported as unapproved, authorized and
   hosted loads), plus supervisor/reload suites with a driver stub.

## 4. Not implemented (why this is BLOCKED)

- A streaming confinement driver (AppContainer and macOS VM), without which no plugin may run.
- The capability broker and the out-of-process SDK client, so no runtime permission, revocation,
  project isolation, resource accounting or runtime audit exists to verify.
- Runtime lifecycle states in `Plugin.State`.
- Windows AppContainer execution of a plugin: not demonstrated. macOS: NOT TESTED.

## 5. Verification

| Command | Result |
| --- | --- |
| `packages/core` `bun typecheck` | pass (2,202 files) |
| `packages/core` `bun test --timeout 30000 test/sandbox-gateway.test.ts test/plugin/activation-authorization.test.ts` | 21 pass |
| `packages/core` `bun test --timeout 30000 test/plugin/supervisor.test.ts test/plugin/supervisor-reload.test.ts` | 16 pass, 1 fail (pre-existing policy case) |
| `bun run check` (root) | 34/34 tasks pass |
| `bun run lint:changed origin/main` | 0 problems (11 changed files outside the anti-slop scope are not linted) |
| oxlint over the touched sources and tests | 0 warnings, 0 errors |

The 5/5 Electron approval E2E, the browser approval path and the desktop installer suite were **not**
run: no file they cover changed, and the packaged Windows artifact does not exist (§4).

Note: this runner's default 5 s per-test timeout is exceeded by the supervisor suites on this machine
even on unmodified code; the suites were run with `--timeout 30000`, which is the same code path with a
larger budget, not a weakened assertion.

## 6. Remaining security limitations

- Process isolation, capability brokerage, runtime permissions/revocation, resource limits, runtime
  audit and package trust are all still open; the catalog stays `trust: "schema-only"`.
- The refusal is global: third-party plugins cannot run at all until a streaming driver and broker
  exist. That is deliberate (no weaker fallback) and is the visible product consequence of MP-WP05.
- OS-level automation of the approval dialog remains out of scope.

## 7. Readiness

MP-WP06 can start only after the streaming driver, broker and Windows demonstration land; this package
does not make the marketplace release-ready.
