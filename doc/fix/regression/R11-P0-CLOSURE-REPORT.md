# WP-R11 P0 Closure Report — Startup, Extension Isolation and Permissions

- **Branch:** `fix/OB-extension-isolation`
- **Base:** `origin/main` at `adac6f14` (PR #170 merged the project-scoped permission work)
- **Implementation commit:** `63ecba8fb123bf3945ec37f6ce0746969120e1f7`
- **Platform exercised:** Windows 11 (`win32`)
- **macOS:** BLOCKED — no macOS host available

## 1. Status

The Electron startup failure is fixed and verified against the production-built application.
Extension management is now part of production Settings. Installed archives are no longer executed
in the privileged Electron main process; because no verified process boundary exists in this build,
they are refused instead of being run unsandboxed.

The full Electron permission workflow still cannot be executed: its authorized-operation steps
require an installed extension to run, and installed execution is deliberately blocked. Project-
scoped permissions therefore remain **PARTIAL**, and WP-R11 remains **NOT READY**.

## 2. Root causes

### 2.1 Electron startup failure (R11-P0-EXT-13)

1. `packages/desktop/resources/openbots-cli-dev.exe` was a stale downloaded build whose embedded
   version is `0.0.0-phase-1-verification-202611131931`.
2. `openbots-cli.version` said `0.0.0-main-202611151406`. Both executables in the resources
   directory shared one version file, so whichever build wrote it last described the other binary.
3. `desktop-cli.ts` trusted that sidecar, staged the stale executable under the wrong version, and
   waited for a registration the executable never writes. The renderer timed out with “Couldn't
   start OpenBots”.
4. The E2E harness checked for `openbots-cli.exe` (which existed) and therefore used the isolated
   `openbots-cli-dev.exe` path rather than the CLI sources, so it exercised the stale artifact.
5. The isolated backend was not given `openbots_CHANNEL` or `openbots_VERSION`, so even a source
   backend could register a different file than the one the desktop looked for.
6. The environment override for the CLI path was not reliably visible to the launched application.

### 2.2 Unsandboxed installed code (R11-P0-EXT-14)

`evaluateMain` ran an installed archive inside the Electron main process. Its manifest could import
`electron` and Node builtins, so it could reach `fs`, `child_process`, `ipcMain` or the network
without any capability decision. The grant journal guarded the SDK accessors, not arbitrary code.

### 2.3 Production Settings (R11-P0-EXT-08 dependency)

The extension page was registered only under `import.meta.env.DEV`, and it had no navigation entry
at all. A production build could not manage an extension or approve a capability.

## 3. Startup repair

- **Per-executable version sidecar** (`scripts/utils.ts`, `desktop-cli.ts`): `openbots-cli.exe`
  reads `openbots-cli.version`; `openbots-cli-dev.exe` reads `openbots-cli-dev.version`. One build
  can no longer describe another.
- **Explicit CLI selection** (`desktop-cli.ts`, `e2e/support/backend.ts`): the harness passes
  `--openbots-cli-dev=<packages/cli>` in argv, with the environment variable as fallback. The flag
  cannot be lost between the runner and Electron.
- **E2E uses the current source CLI** (`settings-navigation.spec.ts`): the test no longer prefers a
  downloaded binary; the desktop main and renderer are still the production build.
- **Explicit channel and version** (`backend.ts`): `openbots_CHANNEL=local` and
  `openbots_VERSION=0.0.0-local-e2e` make the source CLI register `service-local.json`, the file the
  desktop looks for.

Verified: two isolated launches reached the title bar; the settings spec completed in 11.2 s with
7/7 passing tests and no orphaned backend.

## 4. Extension isolation boundary and threat model

**Threat:** an installed archive is attacker-controlled code. Running it in the desktop main process
gives it the application's Electron and Node privileges, which no capability journal can revoke.

**Boundary chosen:** remove untrusted execution from the main process entirely.
`packages/desktop/src/main/extension/isolation.ts` reports the boundary. This build has no verified
separate process with an OS restriction and a capability-scoped SDK bridge, so it reports
`blocked`. The existing Windows AppContainer and macOS VM drivers were evaluated; both are verified
**one-shot command launchers** that write output to a file, not hosts for a stateful extension
runtime, so they cannot safely host the SDK bridge as-is.

**Enforcement:**

1. `host.ts` refuses to load an installed main entry when isolation is blocked. The bundle is never
   evaluated.
2. `ExtensionCall` refuses an installed extension's Ipc when isolation is blocked.
3. `module.ts` allows only the extension SDK, Effect, Schema and client modules. `electron` and every
   Node builtin are refused at install validation and at evaluation.
4. Settings shows the blocked state and its reason. Installing and removing an archive is still
   possible; execution is not.
5. Built-in extensions ship inside the app, do not pass through `evaluateMain`, and remain trusted.

This closes the unsandboxed-execution defect. It does **not** implement isolated execution, so
R11-P0-EXT-14 stays open as an isolation gap rather than being reported as complete.

## 5. Permission enforcement hardening

- **Per-operation capabilities:** `host.call` no longer requires every declared project capability
  before an invocation. Admission authorizes the trusted project; each privileged accessor enforces
  the one capability it needs. One unapproved unrelated permission no longer blocks an approved one.
- **Long-running invocations:** a permitted access calls `ExecutionContext.renew()`, sliding the
  deadline forward only after the live journal check succeeded. Expired, cancelled and denied calls
  cannot renew.
- **Immediate revocation:** every accessor reads the live journal, so revoke, disable, uninstall,
  project removal and deny take effect on the next access, independent of the 30-second binding
  refresh.
- **Application grants cannot cross scopes:** a new policy test proves an application approval of a
  project-scoped name does not authorize that accessor.
- **Audit:** allowed/denied accesses, grants, denials, revocations, installation resets and project
  removals are recorded with extension, permission, scope, project, invocation, time and reason,
  bounded at 512 entries. No secret values are written.

## 6. Production Settings

`packages/app/src/settings/shell.tsx` always registers the extension page, and the root navigation
now has an **Extensions** item that needs no connected server. The page shows installed extensions,
declared and granted application/project capabilities, denials, revocation controls, the current
project and the execution-boundary status. Developer-only diagnostics inside the page remain behind
`import.meta.env.DEV`.

Verified in the production build: the page opens and renders its empty state without a renderer
error. Evidence: `doc/fix/regression/evidence/extensions-settings-production.png`.

## 7. Renderer extensions

Installed renderer bundles remain unsupported. `manager.ts` loads built-in renderer entries only.
Because installed execution is blocked, no renderer bundle from an archive is evaluated. This is an
open capability gap, not a pass.

## 8. Tests

| Command | Result |
| --- | --- |
| focused capability/policy/context/projects/module suite (`packages/desktop`) | **47 pass, 0 fail**, 119 expects, exit 0 |
| `bun test src/main/extension --timeout 30000` | **109 pass, 0 fail**, 281 expects, exit 0 |
| `bun test src/runtime/extension/ipc.test.ts` (`packages/app`) | **4 pass, 0 fail**, exit 0 |
| `bun typecheck` desktop / app / gui-extensions | 0 errors each, exit 0 |
| `bun run check` (root) | **34/34 tasks**, exit 0 |
| `node node_modules/electron-vite/bin/electron-vite.js build` (via E2E) | exit 0 |
| `bunx playwright test --config e2e/settings/playwright.config.ts settings-navigation.spec.ts` | **7 passed**, exit 0 |

New coverage: per-executable startup selection, source-CLI registration, production Settings,
Electron/Node import refusal, context renewal, expired/cancelled renewal refusal, application grant
not crossing into a project accessor. Existing 20 security cases remain covered.

## 9. Electron E2E

- Real production-built application, isolated profile, real backend launched from the current CLI
  sources.
- Startup and settings navigation: **PASS** (7/7, 11.2 s).
- Production extension page: **PASS**.
- Full permission workflow (install fixture, execute authorized operation, cross-project denial,
  revoke, restart, disable, bypass attempt): **NOT TESTED**. Execution is blocked by design and the
  isolated profile has no projects to scope a grant to.
- Screenshot: `doc/fix/regression/evidence/extensions-settings-production.png`.

## 10. Windows / macOS

- **Windows 11:** startup, production Settings, focused/extension/IPC tests, typechecks, root check
  and build verified.
- **macOS:** **BLOCKED**. No macOS host. The isolation boundary is platform-independent but macOS
  execution remains unverified.

## 11. Remaining gaps

1. **True isolated execution (P0).** Installed archives cannot run at all until a verified separate
   process with OS restrictions and a capability-scoped SDK bridge exists.
2. **Project-scoped Electron workflow (P0).** Needs an installable fixture, a real project, and an
   authorized operation through the isolated runtime.
3. **Renderer bundles (P1).** Installed renderer entries are not loaded; when supported, they need
   the same capability checks and a CSP boundary.
4. **Canonical path tests (P1).** Filesystem access goes through the server sandbox; symlink,
   junction and traversal cases were not re-run for extension accessors.
5. **macOS verification.**
6. **PR.** Opened as a draft because the work is not ready to merge. See PR #171.

## 12. Delivery

- Implementation: `63ecba8fb123bf3945ec37f6ce0746969120e1f7`
- Branch: `fix/OB-extension-isolation`, pushed to `origin`
- Pull request: [#171](https://github.com/b20vineeth/openBots/pull/171) → `main`, **draft**
- Mark ready only after isolated execution and the real permission workflow pass.
