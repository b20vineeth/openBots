# Current architecture audit — OpenBots, pre-extension

Gate A, read-only. Repository `b20vineeth/openBots`, branch `docs/OB-gate-a-extension-audit`, worktree
`.worktrees/OB-gate-a`, HEAD `645147e8` (`origin/main`, fetched 2026-11-22). Host Windows 11, Bun 1.4.4.
No source file was modified.

Every claim below cites a path in this tree. Where the code does not settle a question, the row says
`NOT VERIFIED` rather than guessing.

## 1. Shape of the system

| Layer | Package | What it is |
| --- | --- | --- |
| Domain core | `packages/core` | Sessions, agents, tools, permissions, projects, plugins, knowledge, environment, schedule, replay, verification |
| Wire schema | `packages/schema`, `packages/protocol` | Effect schemas and HttpApi groups (37 protocol files, e.g. `groups/environment.ts`, `groups/knowledge.ts`, `groups/task.ts`) |
| Server | `packages/server` | Handlers per protocol group (`src/handlers/knowledge.ts`) |
| SDK | `packages/sdk`, `packages/client` | `OpenCode.create` hosts, generated HttpApi client |
| Desktop | `packages/desktop` | Electron main (`src/main`), renderer, extension host (`src/main/extension`) |
| UI | `packages/app`, `packages/session-ui`, `packages/theme`, `packages/storybook` | SolidJS application shell, chat surface, design tokens |
| Extension SDK (UI) | `packages/gui-extensions` | `sdk/` (compose, registries, bridge), 12 built-in GUI extensions |
| Terminals | `packages/tui`, `packages/cli` | OpenTUI client and command line |
| Tooling | `packages/script`, `packages/codemode`, `packages/plugin-browser`, `packages/plugins` | Build, code-mode runtime, browser tools, bundled plugins |

Persistent store is SQLite through Drizzle (`packages/effect-drizzle-sqlite`). Tables created anywhere
in the tree: `account`, `account_state`, `blob`, `code_index_metadata`, `credential`, `document`,
`event_sequence`, `extension`, `instruction_blob`, `instruction_state`, `kv`, `memberships`, `project`,
`project_approval`, `sandbox_policy`, `teams`, `users`, `workspace` (from `sqliteTable("…")` across
`packages`). Migrations live in `packages/core/src/database/migration/` (two of them are `ob-env-*`).

## 2. Extension infrastructure that already exists

This is the single most important finding for Gate A. OpenBots already ships a **generic GUI extension
host**, not only a plugin runner.

| Piece | Evidence | Notes |
| --- | --- | --- |
| Extension definition and composition | `packages/gui-extensions/src/sdk/core.ts:895` (`Extension.define`, `Extension.compose`, `Registry.define`) | Typed `provides`/`uses` tokens; the compiler rejects a missing provider, a duplicate token and a duplicate extension id |
| Contribution registries | `packages/gui-extensions/src/sdk/registries.ts` (`Command`, `MenuItem`, `Panel`, `PanelTab`, `SettingsPage`, `ServerEntry`, `Link`, `TitlebarItem`) | Application features are already contributed, not hardcoded |
| Manifest | `packages/desktop/src/main/extension/manifest.ts` (`openbots.gui-extension/1`: `id`, `renderer`, `main`, `style`, `imports`) | Validated with Effect Schema; `archivePath()` rejects absolute, `..` and drive-letter paths |
| Install, enable, storage, presentation | `packages/desktop/src/main/extension/{manager,lifecycle,storage,presentation,archive,assets,embeds,enable-state}.ts` | Per-extension storage, enable state and lifecycle already exist |
| Built-ins | `packages/gui-extensions/src/{browser,terminal,file,review,details,debug,btw,ssh,wsl,updater,microsoft-office,context}` | Each is a real extension using the same SDK, so the host is exercised by production code |
| Renderer/main bridges | `packages/gui-extensions/src/{main.ts,renderer.ts}`, `sdk/{bridge,ipc,host-apis,reactive,solid}.ts` | Renderer and main halves are separate bundles with declared import allowlists |

What is missing for marketplace-grade extensions: publisher identity and signatures, dependency
resolution, version compatibility ranges, rollback, resource limits, extension-level permission
requests, and a marketplace category for extensions (§`EXTENSION-GAP-ANALYSIS.md`, §`MARKETPLACE-INTEGRATION-PLAN.md`).

## 3. The 28 audit areas

Each area: source, public surface, storage, flow, security, tests, gaps, recommendation classification
(`REUSE`/`ENHANCE`/`EXTRACT`/`RETAIN`/`NEW`/`DEPRECATE`) and implementation status.

### AUD-01 Environment Manager — EXTRACT (screens) + RETAIN (secret infrastructure)

- Source: `packages/core/src/environment/environment.ts` (`Service` `@openbots/Environment`, `node` via
  `makeLocationNode`), `environment-profile.ts`, `environment-variables.ts`, `cli-environment.ts`,
  `session/environment.ts`, `process/environment.ts`; `packages/schema/src/environment.ts`,
  `environment-profile.ts`; `packages/protocol/src/groups/environment.ts`;
  `packages/app/src/settings/environments/{environments.tsx,environment-details.tsx,environment-format.ts}`.
- Storage: `kv` (profile documents), `credential` (secret values), migrations
  `20261109233656_ob-env-secure-environment-management`, `20261110000751_ob-env-environments-and-defaults`.
- Flow: a session resolves its environment at process start (`process/environment.ts`) and injects
  variables into tool and shell environments; secrets resolve through the credential store.
- Security: values never returned to the renderer in clear text (`environment-format.ts` masks); the
  credential service owns encryption (AUD-17).
- Tests: `packages/core/test/{environment-profile,environment-variables,cli-environment}.test.ts`,
  `packages/app/e2e/regression/environment-details.spec.ts`, `packages/app/e2e/performance/timeline-stability/environment-matrix.spec.ts`.
- Gap: UI and profile CRUD are first-class core screens with no contribution seam; extraction requires a
  settings-page contribution point (exists: `SettingsPage` registry) plus a service the extension can call.
- Status: implemented and verified at unit level; packaged desktop path not verified in this audit.

### AUD-02 Knowledge Base — EXTRACT (product) + RETAIN (retrieval contract)

- Source: `packages/core/src/knowledge.ts` (file-backed `knowledge.json`: `fromJson`, `createEntry`,
  `updateEntry`, `visible`, `holdsSecretMaterial`, `unsafeContent`), `knowledge-base.ts` (`Service`
  `@openbots/KnowledgeBase`, `MAX_UPLOAD_BYTES` 20 MiB, `Filter`, `SearchInput`, `layer`, `node`),
  `knowledge-text.ts`, `tool/plugin/knowledge.ts` (agent tool), `packages/schema/src/knowledge.ts`,
  `packages/protocol/src/groups/knowledge.ts`, `packages/server/src/handlers/knowledge.ts`,
  `packages/app/src/knowledge/{screen.tsx,model.ts,picker.tsx,context.ts}`,
  `packages/app/src/composer/knowledge-command.ts`.
- Storage: `document` and `blob` tables plus the JSON document; no vector table is created anywhere in
  the tree, so semantic search is `NOT VERIFIED` (see `KNOWLEDGE-EXTRACTION-PLAN.md`).
- Flow: upload → text extraction (`knowledge-text.ts`) → entry in the document → `search()` over the
  stored text → tool/command/`@` mention surfaces the hits into the prompt.
- Security: upload size cap, secret-material rejection, `visible()` project scoping; the tool is a normal
  registered tool and therefore obeys permissions.
- Tests: `knowledge.test.ts`, `knowledge-base-upload.test.ts`, `knowledge-store.test.ts`,
  `knowledge-text-encoding.test.ts`, `schedule-knowledge-text.test.ts`, `app/src/composer/knowledge-command.test.ts`,
  `app/src/knowledge/model.test.ts`.
- Gap: product surface (screen, command, picker) is core; retrieval is not pluggable, so a marketplace
  Knowledge Base cannot replace it without a provider contract.
- Status: implemented and verified at unit level; automatic (non-command) retrieval with citations is
  not implemented.

### AUD-03 Plugins — ENHANCE (host) / REUSE (lifecycle)

- Source: `packages/core/src/plugin/{host,service,instance,management,internal,module,source-directory,planning,requirement,skill,sdk,supervisor,update,warming,hooks,identity}.ts`,
  `packages/plugin/src/{host,runtime,storage,rpc,permission,options,source.*,effect,tui,worktree}.ts`.
- Public surface: `Plugin.Service` (`activate`, `awaitActivation`, `list`), `Instance.Service`, plugin
  storage (`packages/plugin/src/storage.ts`), RPC (`rpc.ts`), permission gate (`permission.ts`).
- Storage: `extension` table, per-plugin storage in `kv`.
- Flow: discovery from source directories → manifest parse → activation in an instance scope → tool and
  command contributions → inventory with per-plugin state (`failed` visible to Core).
- Security: plugin setup failure dies the instance (`sdk/src/internal/instances.ts`), plugin ids are
  reserved against host collisions (`extension/manager.ts` `reserved`), permissions per plugin.
- Tests: `packages/core/test/marketplace.test.ts`, `plugin-marketplace.test.ts`, plugin lifecycle suites
  under `packages/core/test/plugin-*`, `packages/plugin` has 1 test file.
- Gap: no signatures/checksums, no dependency graph, no version ranges, no isolation stronger than the
  current instance scope; see §11.

### AUD-04 Skills — REUSE

- Source: `packages/core/src/plugin/skill.ts`, `packages/core/src/plugin/skill/` (registry),
  `packages/core/src/tool/plugin/skill.ts`, `.openbots/skills/*` project skill files.
- Flow: skills are discovered from the project, registered in the skill registry, offered to agents as a
  tool; `SKILL.md` supplies instructions.
- Tests: skill registry suite (12 cases reported earlier in this audit series), `config/command-subagent.test.ts`.
- Gap: skills are prompt-level only, with no marketplace packaging or version metadata.

### AUD-05 MCP and UTCP — REUSE

- Source: `packages/core/src/mcp/` (client, oauth), `packages/core/src/mcp-codemode-defaults.ts`,
  `packages/protocol/src/groups/mcp.ts`, `packages/schema/src/mcp.ts`, server handlers.
- Flow: MCP servers are configured per project/session, tools are enumerated dynamically and exposed to
  the model; OAuth is handled by `mcp/oauth.ts`.
- Security: server commands come from user configuration; spawned servers were changed to inherit only
  the runtime allowlist (commit `871e812a` message).
- Gap: MCP tools are not part of the contribution registry, so an extension cannot contribute a tool
  through the same path.

### AUD-06 Marketplace — ENHANCE

- Source: `packages/core/src/marketplace/{official,smithery,glama,custom,aggregate,preview,types}.ts`
  (MCP catalogue), `packages/core/src/plugin-marketplace/{npm,git,aggregate,types}.ts`,
  `packages/schema/src/marketplace.ts` (`SourceKind` = official/smithery/glama/custom, `InstallMethod`),
  `packages/schema/src/extension-repository.ts`, `packages/schema/src/installation-event.ts`.
- Separate repository: `https://github.com/b20vineeth/openbots-marketplace` exists; `git ls-remote`
  reports `main` at `2f433e11`. Cloning it was out of scope for this worktree, so its contents are
  `NOT VERIFIED`.
- Gap: no extension category, no publisher identity, no checksum/signature verification for extension
  archives.

### AUD-07 File tools — REUSE

- Source: `packages/core/src/tool/plugin/{read,write,edit,patch,glob,grep,file-diff}.ts`,
  `packages/core/src/filesystem*`, `packages/core/src/session/file*`.
- Surface: one tool per operation, each with schema-validated input; `file-diff.ts` computes diffs.
- Security: path confinement through the filesystem service, permission-gated writes, project scoping.
- Tests: `packages/core/test/tool-*` suites, desktop `e2e/file-activity/file-activity.spec.ts`.
- Gap: the operations are tools, not a reusable service API; a Common Services `File` facade does not exist.

### AUD-08 Prompt management — ENHANCE

- Source: `packages/core/src/plugin/system-prompt/*.txt` (per-provider prompt packs),
  `packages/core/src/session/prompt.ts`, `packages/core/src/plugin/plan.ts`, `planning.ts`,
  `requirement.ts`; `packages/app/src/composer/prompt.ts`.
- Flow: system prompt assembled from provider pack + skills + tool descriptions + project instructions;
  user prompt admits through `Session.prompt` (durable inbox).
- Gap: no template registry, no rendering service, no way for an extension to contribute a prompt
  fragment in a validated way.

### AUD-09 AI runtime — REUSE

- Source: `packages/ai` (protocols, testing, model registry), `packages/core/src/{model,provider}.ts`,
  `packages/core/src/session/runner/` (step loop), `packages/core/src/session/execution.ts`.
- Flow: one explicit `llm.stream` call per step from reloaded history; model resolution per agent;
  fallback on safe provider failure (`5987a4ab`).
- Tests: extensive `packages/ai` suites, `session runner` tests in core.

### AUD-10 Agents — REUSE

- Source: `packages/core/src/{agent,agent-selection,delegation}.ts`,
  `packages/core/src/tool/plugin/subagent.ts`, built-in agent definitions (twelve specialists,
  commit `b3a782fd`).
- Security: agent-specific tool permissions; subagents inherit the parent's project scope.
- Tests: `tool-subagent.test.ts`, `subagent-lifetime.test.ts` (3 failing, see WP-F06 report),
  `app/e2e/regression/subagent-child-navigation.spec.ts`.

### AUD-11 Sidebar and routing — ENHANCE

- Source: `packages/app/src/project-first/sidebar.tsx`, `packages/app/src/shell/routes/routes.tsx`,
  `packages/app/src/shell/{shell.tsx,tabs/}`, `packages/app/src/project-first/section-nav.tsx`.
- Finding: the rail and routes are compiled into the application; GUI extensions contribute panels and
  settings pages (`registries.ts` `Panel`, `SettingsPage`) but not first-class sidebar destinations.
- Gap: a navigation contribution with icon, order, visibility and route is `NEW`.

### AUD-12 Chat composer — ENHANCE

- Source: `packages/app/src/composer/{composer.tsx,commands.tsx,client-slash-command.ts,knowledge-command.ts,schedule-command.ts,prompt.ts,editor/}`.
- Finding: slash commands are a compiled switch over a fixed set (`parseSlashCommand`, `useComposerCommands`);
  `@` mentions are handled in the editor (`editor/actions.ts`, `editor/dom.ts`) against project files.
- Gap: no registry for extension-supplied slash commands or mention providers.

### AUD-13 Context management — ENHANCE

- Source: `packages/app/src/composer/{quotes.tsx,attachments/}`, `packages/app/src/knowledge/context.ts`,
  `packages/core/src/session/prompt.ts`, `packages/core/src/plugin/system-prompt/`.
- Finding: context today is user-driven (attachments, quotes, `/knowledge`, `@file`), plus project
  instructions. There is no automatic retrieval orchestrator and no citation model.
- Gap: the whole of `CONTEXT-ORCHESTRATOR-DESIGN.md`.

### AUD-14 UI components — REUSE

- Source: `packages/session-ui/src/components/*`, `packages/theme`, `packages/storybook`,
  `packages/gui-extensions/src/sdk/{registries,solid,reactive}.ts`.
- Finding: SolidJS components are shared through packages and exposed to extensions through the bridge;
  design tokens live in `packages/theme`.
- Gap: no declarative renderer (screen/table/form descriptions) — components are used imperatively.

### AUD-15 Storage — ENHANCE

- Source: `packages/plugin/src/storage.ts`, `packages/desktop/src/main/extension/storage.ts`,
  `kv` and `blob` tables, `packages/effect-drizzle-sqlite`.
- Finding: per-extension key/value storage already exists on both hosts; a scoped relational store does not.
- Gap: extension-scoped CRUD with pagination/transactions (see §`COMMON-SERVICES-INVENTORY.md` Storage).

### AUD-16 Authentication — REUSE

- Source: `packages/core/src/provider/`, `packages/app/src/providers/connect/{controller.ts,dialog.tsx}`
  (OAuth device/browser flows), `packages/core/src/mcp/oauth.ts`, CLI auth in `packages/cli`,
  `packages/schema/src/{credential,connection}.ts`.
- Finding: OAuth and API-key provider auth is implemented; SSO/SAML is not a product feature (the browser
  can reach an IdP, but OpenBots does not authenticate users itself).
- Tests: provider connect suites in `packages/app` and `packages/core/test/provider*`.

### AUD-17 Credentials — RETAIN

- Source: `packages/core/src/credential.ts` (aliases of `Credential.OAuth|Key|External|Value`),
  `packages/schema/src/credential.ts`, `credential` table, environment secret resolution
  (`environment-variables.ts`), `packages/protocol/src/groups/credential.ts`.
- Security: values are resolved server-side; masked in the UI (`environment-format.ts`); never placed in
  model context by any tool in the tree.
- Gap: encryption implementation detail (key source, rotation) is `NOT VERIFIED` in this pass.

### AUD-18 Security sandbox — RETAIN

- Source: `packages/core/src/sandbox.ts`, `packages/core/src/sandbox/`, `packages/schema` `sandbox_policy`
  table, `packages/containers` (container sandbox), `packages/core/src/permission.ts`.
- Finding: tool execution policy is enforced in Core with approval requests and audit rows; GUI
  extensions run with `contextIsolation: true`, `sandbox: true` and an explicit import allowlist
  (`manifest.ts` `imports`).
- Gap: extension bundles are evaluated in the same renderer/main processes; there is no separate
  extension process (§`SECURITY-IMPACT-ANALYSIS.md`).

### AUD-19 Project management — RETAIN

- Source: `packages/core/src/project.ts`, `project_approval` and `workspace` tables, `ProjectTable`,
  location-scoped services (`LocationServiceMap`), `packages/core/src/session/workspace-gate.ts`.
- Finding: every durable row and every location-scoped service is keyed by project/workspace; sessions
  carry a location, and a moved session is reselected (`instances.test.ts` *qualifies application keys by
  workspace and reselects a moved Session*, passing).

### AUD-20 Browser — REUSE

- Source: `packages/plugin-browser/src/{tools,connection,permissions,queue,files,security,rpc}.ts`,
  `packages/gui-extensions/src/browser/` (pane, popups, challenge detection), `packages/desktop/e2e/browser`.
- Security: `browser.sensitive` approvals bound to `operation@origin`; per-profile partitions
  `openbots-browser-<profile>`; challenge detection hands control to the user.
- Gap (from WP-F05): the desktop browser suite exercises a harness, not the shipped pane.

### AUD-21 Documents — PARTIAL / ENHANCE

- Source: `packages/core/src/spreadsheet/`, `packages/core/src/tool/plugin/spreadsheet.ts`,
  `packages/gui-extensions/src/microsoft-office/` (Office preview), `packages/latex`, `packages/merman`.
- Finding: spreadsheet read/write and Office preview exist; Word/PowerPoint/PDF creation and OCR are
  `NOT VERIFIED` — no such package exists in the tree.

### AUD-22 Scheduler — REUSE

- Source: `packages/core/src/schedule.ts`, `packages/core/src/schedule/`,
  `packages/core/src/session/task-scheduler.ts`, `packages/app/src/scheduler/schedule-dialog.tsx`,
  migration `20261112011618_schedule.ts`.
- Flow: scheduled prompts are stored, woken by the server, and delivered as session prompts.

### AUD-23 To-Do and File Activity — EXTRACT (visibility surfaces) / RETAIN (task store)

- Source: `packages/core/src/session/task-store.ts`, `session/verification.ts`, `session/task-scheduler.ts`,
  `packages/app/src/task-center/{screen,model,subscription}.tsx`,
  `packages/session-ui/src/timeline/activity-projection.ts` (File Activity projection).
- Finding: task state and verification are durable and derived; File Activity is a projection of session
  events in the UI, with no backend service of its own.

### AUD-24 Task Replay — REUSE

- Source: `packages/core/src/session/{replay,replay-timeline,replay-workspace}.ts`, replay tests,
  `packages/app/src/session/` replay surfaces.
- Finding: replay reconstructs a session from durable events and can restore a workspace; evidence checks
  are in `task-store.test.ts` (replay suite).

### AUD-25 Notifications — REUSE

- Source: `packages/app/src/shell/notifications/notification.tsx`, `packages/desktop/src/renderer/platform/notifications.ts`,
  `packages/tui/src/feature-plugins/system/notifications.ts`.

### AUD-26 Code Mode — REUSE (base for the Action Engine)

- Source: `packages/codemode/src/{codemode,interpreter,namespace,openapi,stdlib,tool-runtime,tool-schema,tools,data,extension}.ts`.
- Finding: a sandboxed TypeScript interpreter that executes model-authored code against registered tools,
  with schema-checked tool bindings. It is the strongest existing candidate for a declarative action
  engine, but it executes code, which a configuration format must not.

### AUD-27 Build and verification — REUSE

- Source: `packages/core/src/tool/plugin/build.ts` (`build_verify`), `packages/core/src/session/verification.ts`,
  `packages/core/src/tool/plugin/code.ts`.
- Finding: build and test evidence is recorded as durable evidence rows; verification is a pure function
  over them, including `check-build` and `check-tests` (see WP-F06).

### AUD-28 Platform runtime — REUSE / ENHANCE

- Source: `packages/desktop/src/main/` (Electron), `packages/cli`, `packages/tui`, `packages/core/src/runtime*`,
  `packages/util` platform helpers, `packages/desktop/src/main/lifecycle/`.
- Finding: Windows is the verified platform in this tree (desktop E2E, packaged acceptance); macOS and
  Linux are source-compatible but untested here (`CROSS-PLATFORM-ANALYSIS.md`).

## 4. Cross-cutting dependencies

- Everything durable flows through `Bus` → `SessionProjector` → SQLite; UI and SDK read projections, which
  is what makes replay and restart recovery possible.
- Location-scoped services (`makeLocationNode`, `makeGlobalNode`) decide instance boundaries; an extension
  that bypasses them loses project isolation.
- Tool registration is Core-owned (`Tool.Service`), and permissions are enforced in `permission.ts` before
  a tool runs — any extension action must enter through the same gate.

## 5. Summary

- Reusable today: plugins/instances, GUI extension host and contribution registries, tools, permissions,
  credentials, knowledge, schedules, replay, verification, marketplace clients (MCP/plugin).
- Missing for the approved architecture: extension packages with identity and integrity, a declarative
  screen/action format, a unified contribution registry that spans UI and tools, automatic context
  retrieval with citations, an extension marketplace category, and extraction seams for Environment and
  Knowledge Base.
- The audit did not find a second, duplicate extension runtime; one host exists and is in production use by
  the built-in extensions, which is the base the proposal builds on.
