# Extension gap analysis

Classification of every capability the approved architecture needs. Two axes, as §5 of the brief
requires: the disposition (`REUSE`/`ENHANCE`/`EXTRACT`/`RETAIN`/`NEW`/`DEPRECATE`) and the implementation
status (`VERIFIED` / `IMPLEMENTED-NOT-VERIFIED` / `PARTIAL` / `DOCUMENTED-ONLY` / `NOT-IMPLEMENTED`).
"A verified" below means an automated test in this tree exercises it on the host named in the Gate A
report; documentation alone never counts.

## 1. Extension host and lifecycle

| Capability | Disposition | Status | Evidence |
| --- | --- | --- | --- |
| Extension definition/composition with typed tokens | REUSE | VERIFIED | `gui-extensions/src/sdk/core.ts:895`, `sdk/compose.typecheck.ts` |
| Manifest with schema id, id pattern, bundles, import allowlist | REUSE | VERIFIED | `desktop/src/main/extension/manifest.ts`; `manager.test.ts`, `lifecycle.test.ts` |
| Install from an archive, per-extension storage, enable state | REUSE | VERIFIED | `desktop/src/main/extension/{archive,storage,enable-state,manager}.ts` |
| Discovery of built-in extensions | REUSE | VERIFIED | 12 extensions under `gui-extensions/src/` |
| Discovery of third-party extensions from disk | ENHANCE | PARTIAL | the manager installs archives; no source directory scan for marketplace-installed extensions |
| Publisher identity, signatures, checksums | NEW | NOT-IMPLEMENTED | no signature verification found in `desktop/src/main/extension` |
| Version compatibility ranges | NEW | NOT-IMPLEMENTED | manifest has `version` but no `engines`/range |
| Dependency resolution between extensions | NEW | NOT-IMPLEMENTED | `Extension.compose` checks tokens statically for built-ins only |
| Permission requests declared by an extension | NEW | NOT-IMPLEMENTED | plugin permissions exist (`plugin/src/permission.ts`); GUI extensions have none |
| Process isolation for extension code | NEW | NOT-IMPLEMENTED | bundles run in the renderer/main processes |
| Rollback | NEW | NOT-IMPLEMENTED | no previous-version retention found |
| Resource limits (CPU/memory/tab budgets) | NEW | NOT-IMPLEMENTED | browser pane has tab/popup budgets only |
| Crash isolation | ENHANCE | PARTIAL | plugin failures die the instance and surface as `failed`; a crashed renderer extension takes the window with it |

## 2. Configuration-first framework

| Capability | Disposition | Status | Evidence |
| --- | --- | --- | --- |
| Declarative navigation (sidebar entry, icon, order) | NEW | NOT-IMPLEMENTED | `app/src/project-first/sidebar.tsx` is compiled |
| Declarative screens and layouts | NEW | NOT-IMPLEMENTED | components are imperative SolidJS |
| Declarative forms, tables, filters, pagination | NEW | NOT-IMPLEMENTED | `app/src/settings/environments/environments.tsx` is hand-written |
| Declarative buttons/actions | NEW | NOT-IMPLEMENTED | see `DECLARATIVE-CONFIGURATION-DESIGN.md` |
| Validated configuration format | REUSE | VERIFIED | Effect `Schema` decode at every boundary (`manifest.ts` `decodeManifest`) |
| Reusable SolidJS component library for a renderer | REUSE | VERIFIED | `packages/session-ui`, `packages/theme`, `gui-extensions/src/sdk/{solid,reactive}.ts` |
| Prompt templates contributed by configuration | NEW | NOT-IMPLEMENTED | prompt packs are `.txt` files compiled into Core |
| Slash commands from configuration | ENHANCE | PARTIAL | fixed switch in `composer/commands.tsx` |
| `@` mention providers from configuration | NEW | NOT-IMPLEMENTED | mentions resolve project files only |
| Context providers from configuration | NEW | NOT-IMPLEMENTED | see `CONTEXT-ORCHESTRATOR-DESIGN.md` |
| Scheduled tasks from configuration | ENHANCE | PARTIAL | `schedule.ts` stores prompts; no extension-facing API |
| Notifications from configuration | ENHANCE | PARTIAL | renderer-local UI notifications |

## 3. Declarative actions

| Capability | Disposition | Status | Evidence |
| --- | --- | --- | --- |
| Sandboxed scripted execution | REUSE | VERIFIED | `packages/codemode/src/interpreter/*`, tool bindings |
| Typed tool invocation with schema validation | REUSE | VERIFIED | `core/src/tool/*`, `tool-input-repair.ts` |
| Sequential steps | REUSE | VERIFIED | `session/task-scheduler.ts` (plan DAG) |
| Parallel steps | PARTIAL | PARTIAL | independent tasks run concurrently (`task-scheduler`); no declarative `parallel` block |
| Conditions, mapping, retries | NEW | NOT-IMPLEMENTED | no expression language; retries exist only for provider fallback |
| Timeouts and cancellation | REUSE | VERIFIED | Effect scopes; `browser`/shell RPC cancel |
| Approval checkpoints | REUSE | VERIFIED | `permission.ts` (`browser.sensitive` example) |
| Execution history and To-Do reporting | REUSE | VERIFIED | `task-store.ts`, `verification.ts`, `task-center` |
| File Activity reporting | REUSE | PARTIAL | `session-ui/src/timeline/activity-projection.ts` derives from events |

## 4. Environment Manager extraction

| Capability | Disposition | Status |
| --- | --- | --- |
| Credential storage, encryption, secret resolution | RETAIN | IMPLEMENTED-NOT-VERIFIED (encryption internals not audited) |
| Authentication services | RETAIN | VERIFIED (provider flows) |
| Project authorization | RETAIN | VERIFIED |
| Environment management screens | EXTRACT | VERIFIED today as core UI |
| User-defined variables, profiles, switching | EXTRACT | VERIFIED today as core (`environment.ts`, `environment-profile.ts`) |
| Import/export | EXTRACT | PARTIAL — `environment-format.ts` masks/parses; no user-facing import/export command found |
| Environment-specific commands and context providers | EXTRACT | NOT-IMPLEMENTED (no such seam exists) |

## 5. Knowledge Base extraction

| Capability | Disposition | Status |
| --- | --- | --- |
| Document storage and text extraction | EXTRACT | VERIFIED (`knowledge-base.ts`, `knowledge-text.ts`) |
| Keyword search over stored text | EXTRACT | VERIFIED (`search()`), unit-tested |
| Vector/embedding search | EXTRACT | NOT-IMPLEMENTED (no vector table, no embedding call) |
| Screens, picker, `/knowledge` command | EXTRACT | VERIFIED as core UI |
| Agent tool `knowledge` | RETAIN the tool contract, EXTRACT the store | VERIFIED (`tool/plugin/knowledge.ts`) |
| Citations | NEW | NOT-IMPLEMENTED |
| Background synchronization | PARTIAL | `schedule-knowledge-text.test.ts` exists; a sync job was not found — NOT VERIFIED |
| Project/global scoping | REUSE | VERIFIED (`visible(document, projectID)`) |

## 6. Marketplace

| Capability | Disposition | Status |
| --- | --- | --- |
| MCP catalogue (official, Smithery, Glama, custom) | REUSE | VERIFIED (`core/src/marketplace/*`, `marketplace.test.ts`) |
| Plugin catalogue (npm, git) | REUSE | VERIFIED (`core/src/plugin-marketplace/*`, tests) |
| Extension category | NEW | NOT-IMPLEMENTED |
| Publisher metadata, version history | NEW | NOT-IMPLEMENTED |
| Checksum/signature verification | NEW | NOT-IMPLEMENTED |
| Install/update/uninstall/enable | REUSE | VERIFIED for GUI extensions at the manager layer |
| Trusted repository sources | PARTIAL | `SourceKind` exists for MCP sources; no extension source list |

## 7. Automatic context

| Capability | Disposition | Status |
| --- | --- | --- |
| Provider discovery | NEW | NOT-IMPLEMENTED |
| Intent-based selection | NEW | NOT-IMPLEMENTED |
| Multi-provider retrieval, ranking, dedupe | NEW | NOT-IMPLEMENTED |
| Token budgeting for retrieved context | PARTIAL | runner has context limits; no retrieval budget |
| Source attribution | NEW | NOT-IMPLEMENTED |
| Failure isolation per provider | NEW | NOT-IMPLEMENTED |
| Retrieval caching | NEW | NOT-IMPLEMENTED |
| Prompt-injection protection for retrieved text | PARTIAL | system prompts label untrusted data (planner text, tool output) |

## 8. Retire candidates

| Capability | Disposition | Why |
| --- | --- | --- |
| Compiled `/knowledge` argument parser | DEPRECATE after EXT-15 | replaced by a contributed command with the same grammar |
| Hardcoded environment settings route | DEPRECATE after EXT-14 | replaced by a contributed navigation entry |
| Duplicate MCP/plugin marketplace aggregation code | DEPRECATE later | two aggregators (`marketplace`, `plugin-marketplace`) with similar shapes; merge when the extension category lands |

## 9. Unknowns that block confident planning

1. Encryption implementation for `credential` — needed before Environment Manager can be extracted without
   weakening secret handling.
2. Whether any embedding path exists (`packages/ai` exposure) — needed before "hybrid search" is promised.
3. Marketplace repository contents — needed before the `.obx` format is specified.
4. Whether the extension manager can install from a directory as well as an archive — needed for developer
   mode in EXT-18.
