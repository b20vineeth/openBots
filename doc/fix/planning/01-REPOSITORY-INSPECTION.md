# 01 — Repository Inspection (read-only)

**Date:** 2026-10-27
**Repository:** `D:\app\proj\openbots-dev`
**Task:** Step 1 repository inspection only. No source files were modified, no dependencies installed, no branch changed, nothing deleted or reset.
**Audience note:** The product name is "OpenBots Editor"; the repo is the openbots/OpenBots monorepo (`packages/*`, all internal scopes are `@openbots/*`).

---

## 0. Method and evidence rules

* Every path listed below was opened, listed, or grepped on disk in this session. No path is inferred from naming conventions.
* "Works" means an implementation exists **and** something references it (route registration, renderer call site, or a test). "Missing" means I looked for it and found nothing.
* Read-only commands used: `git rev-parse`, `git status --short`, `ls`, `find`, `grep -rln`, `sed -n`, and file reads.
* Credentials were not read or printed. No `.env` file was opened.

---

## 1. Repository state (item 13)

| Fact | Value |
| --- | --- |
| Branch | `compact-sidebar` |
| HEAD at inspection time | `64d1b8999771a42a9472e8bd4a45f56a15bb4a32` |
| HEAD now (2026-10-27) | `ba76e99c4681cff333685d5d7b92be51fda63e8c` |
| Working tree at inspection time | **dirty — 75 entries** in `git status --short` |
| Working tree now (2026-10-27) | **dirty — 68 entries: 29 modified + 17 deleted tracked paths, 22 untracked, nothing staged** |

> **State update (2026-10-27, after R01).** The WP-02 ripgrep stream listed as group 2 below is no
> longer uncommitted: it is commit `ba76e99` (18 paths), and no WP-02 path is dirty. The state table and
> the three-group list below are preserved as the inspection-time record, not as the current tree.

The 75 entries broke down as: 1 lockfile modification (`bun.lock`), 17 deletions of tracked `doc/*.png`/`.jpg` screenshots, ~40 modified tracked source files, and ~21 untracked paths. The 17 screenshot deletions are the same 17 entries today.

Three groups matter for planning, because they are **uncommitted work that already exists on disk**:

1. **A new CLI-connection feature (untracked, feature-complete looking):**
   `packages/core/src/cli.ts`, `packages/schema/src/cli.ts`, `packages/protocol/src/groups/cli.ts`, `packages/server/src/handlers/cli.ts`, `packages/app/src/providers/cli/` (dialog, models, section, state, presentation, selection, `cli.css`), `packages/core/test/cli.test.ts`, `packages/server/test/cli.test.ts`.
2. **A ripgrep offline-packaging work stream (untracked + modified) — now committed as `ba76e99`:**
   new `packages/core/src/ripgrep/{archive,release,binding}.ts`, `packages/core/src/ripgrep/licenses/`, `packages/cli/script/ripgrep.ts`, `packages/core/test/ripgrep-binary.test.ts`; modified `packages/core/src/ripgrep.ts`, `packages/core/src/ripgrep/binary.ts`, `packages/cli/script/build.ts`, `packages/cli/package.json`, `packages/desktop/electron-builder.config.ts`.
3. **Provider/Settings UI changes:** modified `packages/app/src/providers/connect/{controller.ts,dialog.tsx}`, `packages/app/src/settings/providers/providers.tsx`, `packages/app/src/providers/models/provider-group.tsx`, `packages/app/src/runtime/i18n/en.ts`, plus untracked `packages/app/src/providers/models/browser.tsx`, `packages/app/src/settings/providers/{brand-icon.tsx,connect-menu.tsx}`, `packages/app/src/providers/catalog/descriptions.ts`.
4. **Project sidebar work:** modified `packages/app/src/project-first/{sidebar.tsx,sidebar-state.ts,sidebar-state.test.ts}` plus new `packages/app/e2e/regression/project-sidebar.spec.ts`.

**Risk:** every subsystem status below must be read twice — once as committed, once as working tree. `packages/core/src/ripgrep.ts` is a good example: HEAD still resolves/downloads at runtime, the working tree does not.

**Not to be touched by later work packages:** the 17 deleted screenshot files and `bun.lock` are pre-existing changes from other work; they are unrelated to any of the subsystems below.

---

## 2. Root manifest and package layout (items 1 and 2)

### Root workspace

**Status:** Implemented

**Existing files:** `package.json`, `tsconfig.json` (and per-package `tsconfig.json`), `bun.lock`

**What currently works:** a Bun workspace (`workspaces: packages/*`) whose root scripts drive the monorepo: `check`, `typecheck:tsc`, per-package `dev`/`build`, and the `dev:live` TUI-to-live-server script. Type checking is available in two flavours — fast `bun check` per package, and the authoritative `tsc` build via `@typescript/native` for CI and publishing.

**Main application packages (verified as directories under `packages/`):**

| Package | Role |
| --- | --- |
| `core` | Domain engine: sessions, providers, tools, integrations, MCP, ripgrep, location/state layers |
| `schema` | Effect Schema definitions shared across the boundary (`model`, `cli`, `integration`, `connection`, `provider`, `agent`, `filesystem`) |
| `protocol` | HTTP API definitions, groups, OpenAPI document, generated client types |
| `server` | HTTP server: `routes.ts`, `handlers.ts`, `handlers/*`, `fetch.ts`, `process.ts` |
| `client` | Generated SDK consumed by the renderer (`api.cli`, `api.mcp`, `api.provider`, …) |
| `app` | SolidJS renderer UI (sessions, projects, settings, providers) |
| `desktop` | Electron shell (main, preload, renderer bootstrap, packaging) |
| `cli` | Standalone CLI + server binary, asset/binary build scripts |
| `util` | Shared Effect helpers (`effect/app-node`, `layer-node`, `runtime-import`, `npm`) |
| `openbots/ui` | Design-system components and icon set (`src/icons/icon/additional-icons.ts`) |
| `gui-extensions` | Auxiliary renderer extensions: debug bar/metrics/memory infra, updater UI |
| `ai` | Provider packages (`@openbots/ai/providers/*`) used by `core`'s provider registry |

**What is missing:** nothing structurally. The architecture is fully built out; the gaps are all feature-level (below).

**Dependencies:** Everything flows `schema → core/protocol → server`, and `app` consumes `client`+`schema` only. `desktop` wraps `server`+`app`.

**Risks:** the package graph is deep and the working tree carries three concurrent feature streams; a work package that touches `protocol` will ripple into `client` generated files (`packages/client/src/{effect,promise}/generated/*` are already modified), so regeneration discipline matters.

**Evidence:** `package.json` root scripts; directory listings of `packages/*`.

---

## 3. Electron main and renderer entry points (item 3)

**Status:** Implemented

**Existing files:**
* `packages/desktop/src/main/index.ts` — main-process entry
* `packages/desktop/src/main/desktop.ts`, `constants.ts`, `paths.ts`, `env.d.ts`
* `packages/desktop/src/main/ipc.ts`, `ipc-events.ts`, `ipc-transport.ts` (+ `ipc-transport.test.ts`)
* `packages/desktop/src/main/windows/`, `packages/desktop/src/main/lifecycle/` (`configure.ts`, `desktop-initialization.ts`, `onboarding.ts`, `shutdown.ts`, `deep-link.ts`, `marks.ts`, `environment.ts`)
* `packages/desktop/src/preload/`
* `packages/desktop/src/renderer/` (`startup/`, `onboarding/`, `platform/`, `window/`)
* `packages/desktop/src/shared/ipc-rpc/`

**What currently works:** Electron main boots the lifecycle stages, creates the window, exposes an IPC transport plus an RPC-style channel to the renderer, and the renderer has a dedicated startup/splash path. Deep links and shutdown are handled.

**What is missing:** nothing at the entry-point level. The startup splash has tests and, per the corrected audit, already passes.

**Dependencies:** `packages/app` (renderer bundle), `packages/server` (embedded/sidecar), `packages/desktop/src/main/service/*` (see §11).

**Risks:** IPC is the seam where renderer/privileged-process security is enforced; any new privileged capability (CLI login, binary resolution) must go through this seam rather than the renderer.

**Evidence:** directory listings of `packages/desktop/src/**`; `packages/desktop/test/startup-splash.test.ts`; `packages/desktop/package.json` scripts (`dev`, `prebuild`, `build`, `package:*`).

---

## 4. Projects and conversations (item 4)

**Status:** Implemented

**Existing files:**
* Projects: `packages/core/src/project/` plus `packages/core/src/project-v2*` usage in `packages/app/src/home/projects/*`, `packages/app/src/project-first/{sidebar.tsx,sidebar-state.ts}` (+ `sidebar-state.test.ts`), `packages/server/src/handlers/project.ts`
* Conversations (sessions): `packages/core/src/session.ts`, `packages/core/src/session/store.ts`, `packages/core/src/session/execution/restart.ts`, `packages/core/src/session/run-coordinator.ts`, `packages/server/src/handlers/session.ts`, `packages/protocol/src/groups/session.ts`, `packages/app/src/session/*` (`list.test.ts` modified), `packages/app/src/home/sessions/index.test.ts`
* Tabs/navigation: `packages/app/src/shell/routes/session-ui-provider.tsx`, `packages/app/src/app.tsx`

**What currently works:** projects are first-class entities with their own sidebar state machine (collapsed/expanded/compact behaviour under active development), and sessions (the "conversations") are persisted through the core event-store, listed in the sidebar, opened as tabs, and resumed. Session listing logic is currently being changed in the working tree (`session.ts`, `session/store.ts`, `session-list.test.ts`, `app/src/session/list.test.ts`).

**What is missing:** no verified "safe project removal" flow (the audit calls this OB-016) and no approvals/checkpoints UX regression suite (OB-018). Conversation *search across sessions* was not found.

**Dependencies:** `core/session` → `server/handlers/session` → SDK → `app/src/session`. Sidebar depends on project + session list projections.

**Risks:** this is the busiest area of the working tree (project-first sidebar + session list changes in flight). Any work package here risks colliding with uncommitted work; branch isolation and a diff review before editing are mandatory.

**Evidence:** the file list above; `project-first/sidebar-state.test.ts` and `session/list.test.ts` exist and are modified; `doc/fix/planning` sibling plan lists OB-016/OB-018 as open.

---

## 5. AI providers and CLI connections (item 5)

**Status:** **Partial** — API-key/OAuth provider connection is mature; CLI connection is new, uncommitted, and only partially wired.

**Existing files:**
* Core provider registry & credentials: `packages/core/src/provider.ts`, `packages/core/src/integration.ts`, `packages/core/src/integration/connection.ts`, `packages/core/src/aisdk-native.ts`
* Schemas: `packages/schema/src/provider.ts`, `packages/schema/src/integration.ts`, `packages/schema/src/connection.ts`, `packages/schema/src/model.ts`
* Server: `packages/server/src/handlers/{integration,model}.ts`; protocol `packages/protocol/src/groups/{integration,model}.ts`
* Renderer API-key/OAuth UI: `packages/app/src/providers/connect/dialog.tsx` (1641 lines), `packages/app/src/providers/connect/controller.ts` (554 lines), `packages/app/src/providers/connect/dialog.css`, `packages/app/src/providers/catalog/{providers.ts,integrations.ts,descriptions.ts}`, `packages/app/src/settings/providers/{providers.tsx,connect-menu.tsx,brand-icon.tsx,icons/}`
* Model selection: `packages/app/src/providers/models/{browser.tsx,manage.tsx,configured.ts,selection.tsx,provider-group.tsx}`
* **CLI connection (untracked):** `packages/core/src/cli.ts` (620 lines), `packages/schema/src/cli.ts`, `packages/protocol/src/groups/cli.ts`, `packages/server/src/handlers/cli.ts`, `packages/app/src/providers/cli/*` (`dialog.tsx`, `models.tsx`, `section.tsx`, `state.ts`, `presentation.ts`, `selection.ts`, `cli.css`), tests `packages/core/test/cli.test.ts`, `packages/server/test/cli.test.ts`
* Provider plugin example: `packages/core/src/plugin/provider/github-copilot.ts`, `packages/core/src/plugin/models-dev.ts`, `packages/core/src/wellknown/plugin.ts`

**What currently works:**
* Provider list, search, and connection dialogs for API-key and OAuth-style providers, backed by real core credential storage (Effect `Credential` service) — the renderer never holds raw keys.
* Model listing/selection UI already exists (`providers/models/*`), including per-provider grouping and a configured-model view.
* The new CLI feature is genuinely wired end-to-end: `packages/app/src/providers/cli/state.ts` calls `useServerSDK()` and `sdk.api.cli.list(...)`, i.e. renderer → generated client → protocol group → `server/handlers/cli.ts` → `core/src/cli.ts`. So CLI detection/status is not UI-only.

**What is missing / unverified:**
* CLI connection code is **untracked and unreviewed** — treat its completeness as unknown until a dedicated audit (does it cover all four target CLIs? does it launch login, verify authentication, and distinguish "installed" from "authenticated"?).
* `packages/app/src/providers/cli/models.tsx` exists, but whether CLI-backed model discovery is verified against a real account rather than a static catalog is **not established**.
* No verified proof that CLI-backed execution is kept separate from direct API execution at the model layer.

**Dependencies:** `schema/connection` + `schema/cli` → `core/{provider,integration,cli}` → `server` handlers → `protocol` → generated `client` → `app` UI. Credentials live only in core.

**Risks:**
* Secrets leaking into renderer state or logs if the CLI dialog echoes command output.
* Two parallel connection systems (integration/connection vs. the new cli service) drifting apart if they are not unified behind one status model.
* Detection logic that spawns executables must use allowlisted binaries and validated arguments — otherwise it becomes a command-injection surface.

**Evidence:** file reads of `provider.ts`, `integration.ts`, `connect/controller.ts`; `state.ts` calling `sdk.api.cli.list`; `git status` showing the CLI stack as untracked; `server/test/cli.test.ts`.

---

## 6. Search and ripgrep (item 6)

**Status:** Implemented on HEAD (runtime download); **substantially reworked in the working tree** (offline bundled binary).

**Existing files:**
* HEAD: `packages/core/src/ripgrep.ts` (276 lines), `packages/core/src/ripgrep/binary.ts` (129 lines), `packages/core/src/filesystem/search.ts`, `packages/core/src/filesystem/protected.ts`, `packages/core/src/util/which.ts`
* Working tree (untracked): `packages/core/src/ripgrep/archive.ts`, `packages/core/src/ripgrep/release.ts`, `packages/core/src/ripgrep/binding.ts`, `packages/core/src/ripgrep/licenses/`, `packages/cli/script/ripgrep.ts`, `packages/core/test/ripgrep-binary.test.ts`
* Modified: `packages/core/src/ripgrep.ts`, `packages/core/src/ripgrep/binary.ts`, `packages/cli/script/build.ts`, `packages/cli/package.json`, `packages/desktop/electron-builder.config.ts`, `packages/core/test/ripgrep.test.ts` (existing test)

**What currently works:**
* File search in the app is real: `FileSystemSearch` layers fuzzy filename search over a ripgrep-produced index, with protected-directory exclusions and a 10-second index refresh.
* Ripgrep invocation goes through a typed service with structured arguments (no shell string assembly).

**What is missing:**
* ~~On committed HEAD, a packaged application still needs a ripgrep executable it did not ship — the working tree is the fix for this, and it is **not committed**.~~ **Resolved 2026-10-27:** the fix is commit `ba76e99`, so offline packaged search is a property of the branch, not of the working tree.
* macOS runtime verification for the bundled binary was not performed in this environment (Windows).

**Dependencies:** `core/ripgrep` ← `core/filesystem/search` ← tool/UI search; build-time assets produced by `packages/cli/script/build.ts` and consumed by `packages/desktop/electron-builder.config.ts`.

**Risks:**
* ~~Two resolution implementations (HEAD downloader vs. working-tree resolver) both live in the tree right now.~~ **Resolved by `ba76e99`:** the runtime downloader is gone from the branch and only one resolver remains, so nothing can import the old path. Reverting that commit is the remaining way to bring the unverified runtime download back.
* Architecture coverage is a matrix (win x64/arm64, mac x64/arm64); an untested cell is a runtime failure, not a warning.

**Evidence:** `git status` marking `ripgrep.ts`/`binary.ts` modified and the archive/release/binding modules untracked; `doc/fix/evidence/WP-02.md` documenting the WP-02 offline work; `packages/core/test/ripgrep.test.ts` and `ripgrep-binary.test.ts`.

---

## 7. Notifications (item 7)

**Status:** **Partial** — per-event sound/system notifications work; there is no central notification centre.

**Existing files:**
* `packages/app/src/shell/notifications/coordinator.ts` — focus-aware, de-duplicating coordinator
* `packages/app/src/shell/notifications/notification.tsx` (310 lines) — toast/presentation component
* Consumed from `packages/app/src/app.tsx` / shell, driven by session events through the SDK's event stream
* Notification preferences live in the settings surface (`packages/app/src/settings/*`)

**What currently works:** the renderer claims each notification exactly once (in-memory set + `localStorage` backstop, cross-tab guarded by Web Locks), suppresses system notifications while a window is focused, and distinguishes "sound" vs "system" notification kinds. Users can toggle notification behaviour in settings.

**What is missing:** a unified notification **centre** — no persisted history/inbox, no cross-subsystem aggregation (search failures, MCP errors, update events, agent failures each surface only where they happen), and no notification list UI. That is the OB-008 gap.

**Dependencies:** session event stream (`client` package types) → `notifications/coordinator` → toast component; settings for preferences; desktop layer for OS-level notifications.

**Risks:** notification dispatch is duplicated per event source; adding a centre without a single ingress will produce double-notify bugs. The existing localStorage claim list is capped at 500 entries and is per-renderer-profile.

**Evidence:** full read of `coordinator.ts`; existence and size of `notification.tsx`; settings references.

---

## 8. Agents and tools (item 8)

**Status:** Implemented

**Existing files:**
* `packages/core/src/agent.ts` — agent registry/state service (list, resolve, select, default, update/remove editor)
* `packages/schema/src/agent.ts` — `Agent.Info`, events
* Tools/plugins: `packages/core/src/tool/*`, `packages/core/src/plugin/*`, `packages/core/src/plugin/provider/github-copilot.ts`, `packages/core/src/plugin/models-dev.ts`
* Sub-agents referenced from tool definitions (agent-as-tool execution)

**What currently works:** agents are data, not hardcoded: they load from configuration into a mutable state service, publish `Agent.Event.Updated` on change, and expose a selection API that drives session execution. Tools are contributed through the plugin system, so provider-specific tools (e.g. GitHub Copilot) and MCP tools share one registry.

**What is missing:** no multi-agent **progress dashboard** (aggregated view of concurrent sub-agent work — OB-012) and no first-class *agent* browser/Playwright tooling (OB-013). Tool-level progress is only visible where a session renders it.

**Dependencies:** `core/agent` → `core/session` (agent selection per step) → `server` → `app` UI; plugin loader for tool registration.

**Risks:** agent state is a process-level mutable state service; any new dashboard must read it through the existing event stream rather than caching a second copy.

**Evidence:** full read of `packages/core/src/agent.ts`; plugin file inventory under `packages/core/src/plugin/`.

---

## 9. MCP (item 9)

**Status:** **Partial** — server management works; discovery/catalog does not exist.

**Existing files:**
* `packages/core/src/mcp/index.ts` (1003 lines) — MCP client/service implementation
* Server + protocol + SDK exposure (`api.mcp.*`), consumed by `packages/app/src/new-session/mcp.ts` and `packages/app/src/providers/connect/mcp.ts`
* Settings/extensions surface: `packages/app/src/settings/providers/extensions.tsx`

**What currently works:** MCP servers can be configured and listed, and the UI can check whether a session's enabled servers actually exist in the configured set: `new-session/mcp.ts` calls `sdk.api.mcp.list({ location })` and reports `missing` servers. Tool exposure from MCP servers flows into the same tool registry as built-in tools.

**What is missing:** a browsable **catalog** — there is no marketplace/registry of installable MCP servers, no search, no one-click add, no capability display. `mcp.list` returns the user's configured servers, which is not a catalog. That is OB-014.

**Dependencies:** `core/mcp` → `server` → `client` → settings/new-session UI; tool registry for tool exposure.

**Risks:** MCP servers are arbitrary third-party processes; a catalog must not become a silent-install path. Any catalog work has to respect the existing permission model.

**Evidence:** `grep` showing `catalog` in the UI is only a local variable for `api.mcp.list`; `core/src/mcp/index.ts` size and presence.

---

## 10. Memory and process management (item 10)

**Status:** **Partial** — instrumentation exists; enforcement does not.

**Existing files:**
* Diagnostics/instrumentation: `packages/gui-extensions/src/debug/{bar.tsx,metrics.ts,memory-infra.ts,server-heap.ts,contract.ts,main.ts,renderer.tsx,index.ts}` with tests `metrics.test.ts`, `memory-infra.test.ts`, `server-heap.test.ts`
* Process/session lifecycle: `packages/server/src/process.ts` (245 lines), `packages/core/src/session/run-coordinator.ts`, `packages/core/src/session/execution/restart.ts`
* Persistent PTY: `packages/core/src/persistent-pty/{index.ts,daemon.ts,pty-binding.ts,binary.bun.ts,binary.node.ts,binary.workerd.ts}`
* Desktop service supervision: `packages/desktop/src/main/service/{background-service.ts,background-service-state.ts,cli-stages.ts,cli-version.ts,desktop-cli.ts,sidecar-credentials.ts,sidecar-probe.ts,shell-env.ts}` (+ tests)

**What currently works:** memory/heap metrics are measured and displayed in a debug bar (renderer metrics plus server heap sampling), session runs are coordinated with explicit claims and restart recovery, background service state is tracked with staged CLI readiness, and persistent PTYs have per-runtime binary resolution.

**What is missing:**
* No **resource governor / admission control**: nothing verifies that a claim about memory usage is enforced (limiting concurrent sessions, capping tool fan-out, or shedding work under pressure). `memory-infra.ts` observes; it does not govern.
* No **4 GB hardware validation gate** — the target hardware (4 GB, no discrete GPU) is stated as a requirement but no test or budget enforces it.

**Dependencies:** debug extensions read from core/server telemetry; governor work would need `core/session` + `server/process.ts` + a policy layer.

**Risks:** the audit's memory numbers were explicitly identified as unverified; the planning document warns that the 4 GB claim must be re-measured before scheduling optimisation work. Building a governor on unvalidated numbers wastes the effort.

**Evidence:** `ls packages/gui-extensions/src/debug` showing `memory-infra.ts` + `server-heap.ts` and their tests; `server/src/process.ts`; the desktop service directory; `doc/fix/OpenBots_Implementation_Plan.md` WP-04/WP-05/WP-07 framing these as "audit first".

---

## 11. Packaging and updates (item 11)

**Status:** **Partial** — packaging is complete; auto-update is not verified end-to-end.

**Existing files:**
* Packaging: `packages/desktop/electron-builder.config.ts` (289 lines, modified), `packages/desktop/scripts/prebuild.ts`, `packages/desktop/package.json` scripts (`package`, `package:mac`, `package:win`, `package:linux`), `packages/cli/script/build.ts` (310 lines), `packages/cli/script/node-assets.ts`, `packages/cli/script/openbots-pty.ts`, `script/native-arch.ts`
* Updater: `packages/cli/src/services/updater.ts` (CLI-side, 634 lines), `packages/gui-extensions/src/updater/{machine.ts,main.ts,platform.ts}`, `packages/desktop/electron-builder.config.test.ts`
* Tests: `packages/desktop/test/startup-splash.test.ts`

**What currently works:** multi-target desktop packaging (Windows/macOS/Linux) with a prebuild step that stages native assets into the app resources, and a CLI update service that understands package-manager-managed installs. `electron-updater`/`autoUpdater` is referenced by the desktop config test and the gui-extensions updater extension.

**What is missing:**
* Verified **signed, end-to-end desktop auto-update** (producer publishes → client checks → downloads → verifies → installs → relaunches). The plan explicitly files this as unverified (OB-011).
* A packaging identity decision: the audit notes the backend executable naming/identity question (OB-024). This matters because the location of bundled assets (e.g. a ripgrep binary) depends on the final product/binary naming.

**Dependencies:** packaging depends on build artifacts from `cli` scripts and on the asset resolution logic in `core` (see §6). Updates depend on `gui-extensions/src/updater` plus desktop lifecycle hooks.

**Risks:** platform-specific verification cannot be completed from a Windows host; macOS/Linux claims must be marked "not executed on target platform". Also, asset path changes (WP-02 territory) can silently invalidate electron-builder resource copy rules.

**Evidence:** `packages/desktop/package.json` packaging scripts; sizes/existence of the scripts above; the plan document's WP-16 ("macOS runtime verification, hardware-dependent") and WP-11 (updater verification).

---

## 12. Existing reports and planning documents (item 12)

**Status:** Implemented (documents exist and are substantive)

**Existing files:**
* `doc/fix/OpenBots_Detailed_Issue_Fix_Plan.md` (424 lines) — the issue register OB-001…OB-024 with remediation requirements, implementation order, and required quality gates
* `doc/fix/OpenBots_Implementation_Plan.md` — review of that register plus work packages WP-01…WP-19, sequencing/gates, open decisions
* `doc/fix/evidence/WP-01.md` — TypeScript gate restoration, marked **Complete — gate green**
* `doc/fix/evidence/WP-02.md` — offline ripgrep/bundled-binary work
* `doc/providers_models_settings/cli-connections.md` (untracked) — notes on the CLI connection feature

**What currently works:** the register is already triaged. The implementation plan contains three explicit corrections to the original audit, which this inspection corroborates:

1. **The typecheck gate was red**, and for a specific reason: `packages/server/src/handlers/cli.ts` acquired `Cli.Service` inside each handler, producing `HttpRouter.Request` requirements that the request-scoped layer never discharged. WP-01 fixed this at the source (no `as any`, no mass test edits) and records the gate as green.
2. **The splash test harness was stale** — splash tests already pass; OB-002 was outdated.
3. **LSP is absent, not merely unverified** — OB-007 is a build decision, not an audit.

**What is missing:** no document yet covers the *provider/CLI connection* redesign beyond the untracked `cli-connections.md`, and there is no consolidated status for the CLI stack now sitting uncommitted on this branch.

**Dependencies:** all work packages in the plan reference the evidence files.

**Risks:** the plan's WP numbering assumes WP-01/WP-02 are done and *committed*. WP-01 is complete and WP-02's core change is now committed (`ba76e99`), so that assumption holds for WP-02's landed portion — but WP-02 as a whole is still **PARTIAL** (R04–R16 open), and the tree still carries 68 uncommitted entries owned by other streams.

**Evidence:** `find doc/fix -type f` listing; headings extracted from both plan documents; WP-01 status line.

---

## 13. Capability summary

| # | Subsystem | Status | One-line gap |
| --- | --- | --- | --- |
| 2 | Root manifest & packages | Implemented | — |
| 3 | Electron main/renderer entry points | Implemented | — |
| 4 | Projects & conversations | Implemented | safe project removal; approvals/checkpoints UX |
| 5 | AI providers & CLI connections | Partial | CLI stack uncommitted and unaudited; CLI-vs-API execution separation unproven |
| 6 | Search & ripgrep | Implemented | offline bundling committed (`ba76e99`); macOS, Linux and Windows-ARM64 runtime cells unexecuted |
| 7 | Notifications | Partial | no persisted notification centre or cross-subsystem aggregation |
| 8 | Agents & tools | Implemented | no multi-agent progress dashboard; no agent browser tooling |
| 9 | MCP | Partial | server management only; no browsable catalog |
| 10 | Memory & process management | Partial | instrumentation only; no governor, no 4 GB validation |
| 11 | Packaging & updates | Partial | auto-update unverified end-to-end; packaging identity undecided |

**Capabilities that do not exist at all** (verified absent, not merely unverified): LSP integration, a resource governor with enforcement, a notification centre with history, an MCP catalog, and an end-to-end signed auto-update.

---

## 14. Recommended planning order

Ordered by (a) the plan's own P0 priorities, (b) what unblocks measurement of everything else, and (c) collision risk with the current dirty tree.

1. **Consolidate and commit the in-flight work first.** At inspection time three feature streams (CLI connections, offline ripgrep, project sidebar) were uncommitted on `compact-sidebar`. **Update 2026-10-27:** the offline-ripgrep stream is committed (`ba76e99`, R01); the CLI-connection and project-sidebar streams plus these planning records are still uncommitted (68 entries). Decide and record what is in scope for those. Nothing below is safe to plan against a tree that can be reset.
2. **Reproducible test baseline** (plan WP-03 / OB-003) — before any new subsystem work, know which tests are green, skipped, or flaky, especially with the modified test files currently in the tree.
3. **Memory accounting and 4 GB validation** (WP-04/WP-05 / OB-004/OB-005) — these are "audit first, then decide" items. They gate whether the resource governor (WP-07) and any performance-sensitive feature is even justified on 4 GB hardware.
4. **Provider & CLI connection audit, then hardening** — the code exists but is unreviewed. Audit detection/verification/secret handling and the CLI-vs-API execution boundary before extending it.
5. **Notification centre** (WP-08 / OB-008) — build on the existing coordinator rather than a second ingress.
6. **Updater verification** (WP-11 / OB-011) — end-to-end, signed, on at least one platform, then the others as hardware allows.
7. **MCP catalog** (WP-14 / OB-014), **multi-agent progress** (WP-12), **agent browser tooling** (WP-13), **task/diagnostics centres** (WP-09/WP-10) — P1 feature work that depends on the foundations above.
8. **LSP** (WP-06 / OB-007) — a decision first (build vs. defer), because it is the single largest item (15–25 days if approved).
9. **macOS/Linux runtime verification and packaging identity** (WP-16/WP-19 / OB-017/OB-024) — schedule where the hardware/platform exists; identity should be settled before further asset-path work.

---

## 15. Files inspected (consolidated)

**Git/state:** `git rev-parse`, `git status --short`, `find doc/fix`.

**Root & layout:** `package.json`, directory listings of `packages/*`, `packages/desktop/src/**`, `packages/core/src/persistent-pty`, `packages/gui-extensions/src/debug`.

**Read in full or substantially:** `packages/core/src/agent.ts`, `packages/core/src/provider.ts`, `packages/core/src/filesystem/search.ts`, `packages/app/src/shell/notifications/coordinator.ts`, `packages/app/src/providers/cli/state.ts`, `packages/core/src/ripgrep.ts`, `packages/core/src/ripgrep/binary.ts`, `packages/core/src/persistent-pty/binary.node.ts`, `packages/core/src/persistent-pty/binary.workerd.ts`, `packages/cli/src/services/updater.ts`, `packages/core/src/session/execution/restart.ts`, `packages/core/src/session/run-coordinator.ts`, `packages/core/src/mcp/index.ts`, `packages/core/src/integration.ts`, `packages/core/src/integration/connection.ts`, `packages/core/src/cli.ts`, `packages/schema/src/cli.ts`, `packages/schema/src/connection.ts`, `packages/schema/src/integration.ts`, `packages/schema/src/model.ts`, `packages/protocol/src/groups/cli.ts`, `packages/protocol/src/groups/integration.ts`, `packages/protocol/src/groups/model.ts`, `packages/protocol/src/api.ts`, `packages/server/src/fetch.ts`, `packages/server/src/routes.ts`, `packages/server/src/handlers.ts`, `packages/server/src/process.ts`, `packages/server/src/handlers/{cli,project,integration,model}.ts`, `packages/app/src/providers/connect/{dialog.tsx,controller.ts}`, `packages/app/src/providers/models/{browser.tsx,manage.tsx,configured.ts,selection.tsx}`, `packages/app/src/providers/cli/{dialog.tsx,models.tsx,section.tsx,presentation.ts,selection.ts,cli.css}`, `packages/app/src/providers/catalog/{providers.ts,integrations.ts,descriptions.ts}`, `packages/app/src/settings/providers/{providers.tsx,connect-menu.tsx}`, `packages/app/src/new-session/mcp.ts`, `packages/app/src/shell/routes/session-ui-provider.tsx`, `packages/desktop/electron-builder.config.ts`, `packages/desktop/src/main/service/background-service.ts`, `packages/cli/script/{build.ts,node-assets.ts,openbots-pty.ts}`, `script/native-arch.ts`, `packages/core/test/{ripgrep.test.ts,fixture/location.ts,lib/effect.ts}`, `packages/server/test/{cli.test.ts,fetch.test.ts}`, `packages/desktop/test/startup-splash.test.ts`, `packages/gui-extensions/src/debug/{bar.tsx,metrics.ts}`, `packages/openbots/ui/src/icons/icon/additional-icons.ts`, `doc/fix/OpenBots_Detailed_Issue_Fix_Plan.md`, `doc/fix/OpenBots_Implementation_Plan.md`, `doc/fix/evidence/WP-01.md`.

**Not inspected (deliberately):** any `.env`/credential file, the user's OS credential store, and `node_modules`.

---

## 16. Inspection limitations

* No commands were run that execute the application, package it, or install anything, so all "works" statements are **code-and-test-level**, not runtime-verified. Only WP-01/WP-02 have recorded runtime evidence in `doc/fix/evidence/`.
* macOS/Linux behaviour could not be executed on this Windows host.
* Memory figures from the audit were not re-measured; they remain unverified, as the planning document already states.
* The CLI connection feature is untracked, so its tests were inventoried but not executed as part of this inspection.
