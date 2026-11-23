# Common Services inventory

For each proposed Common Service: what exists today, its surface, callers, constraints and whether a
thin adapter is enough. `NOT VERIFIED` marks anything the source did not settle.

Legend: **Adapter** = a typed facade over existing code with no behaviour change. **Change** = the
underlying implementation must change. **New** = nothing suitable exists.

| Service | Existing implementation | Surface today | Callers | Adapter or change |
| --- | --- | --- | --- | --- |
| File | `core/src/tool/plugin/{read,write,edit,patch,glob,grep,file-diff}.ts`, filesystem service | tools, not a service | agent tool registry, editors | **Adapter** (service wrapping the tool implementations); `watch` exists in `filesystem/watcher.ts` |
| Prompt | `session/prompt.ts`, `plugin/system-prompt/*.txt`, `plugin/{plan,planning,requirement}.ts` | admit-only (`Session.prompt`), no render/register | runner, composer | **Change**: template registry and validated rendering do not exist |
| AI | `packages/ai`, `session/runner/`, `model.ts`, `provider.ts` | stream/generate per model, fallbacks | runner, subagents | **Adapter** (generate/stream exist); summarize/classify/extract/embed are prompt shapes, `NOT VERIFIED` for embeddings |
| Document | `core/src/spreadsheet/`, `gui-extensions/microsoft-office`, `packages/latex`, `packages/merman` | spreadsheet read/write, Office preview, LaTeX/Mermaid render | tools, UI | **Change**: Word/PDF/PowerPoint creation and OCR are absent |
| HTTP | `core/src/tool/plugin/{webfetch,websearch}.ts`, `network/`, `packages/plugin-browser` | fetch tool, network policy, browser navigations | tools | **Adapter** for GET/POST; upload/download via browser `files.*` |
| Storage | `plugin/storage.ts`, `desktop/main/extension/storage.ts`, `kv`, `blob` | per-extension KV | plugins, extensions | **Change**: CRUD/query/pagination/transactions scoped to an extension do not exist |
| Database | `effect-drizzle-sqlite`, `code_index_metadata` (schema analysis), `tool/plugin/code.ts` | internal ORM; code index queries | Core only | **New** for authorized user-facing queries; `NOT VERIFIED` whether code index is queryable by tools |
| Authentication | `core/src/provider/`, `app/src/providers/connect/*`, `mcp/oauth.ts`, CLI auth | provider OAuth/API-key flows | settings, MCP | **Adapter** (expose connect/status); SSO is not a product capability |
| Secrets | `core/src/credential.ts`, `schema/credential.ts`, `credential` table, env resolution | resolve by id, server-side | providers, environment | **Adapter**; rotation/revoke exist only insofar as delete/rewrite — `NOT VERIFIED` |
| Context | `app/src/knowledge/context.ts`, `composer/{quotes,attachments}`, session prompt assembly | user-chosen context only | composer, runner | **New**: discover/retrieve/rank/cite across providers |
| Search | `KnowledgeBase.search` (text), `tool/plugin/grep.ts`, `tool/plugin/websearch.ts` | per-source search | tool registry | **Change**: no unified keyword/semantic/hybrid interface; no vector table exists |
| Browser | `plugin-browser/src/*`, `gui-extensions/src/browser/*` | one `browser` tool with tabs/navigate/click/type/scroll/text/snapshot/screenshot/files | agents | **Adapter** |
| Terminal | `core/src/tool/plugin/shell.ts`, `core/src/shell*`, `protocol/groups/shell.ts` | shell tool with permission gate | agents | **Adapter** |
| Process | `pty` protocol group, `session/shell`, job service (`core/src/job.ts`) | PTY sessions, background jobs | TUI, desktop | **Adapter** |
| Git | `core/src/vcs/`, `protocol/groups/vcs.ts`, `session/replay-workspace.ts`, `worktree` package | status/diff/worktree operations | desktop, replay | **Adapter** |
| Project | `core/src/project.ts`, `workspace*`, `LocationServiceMap` | project CRUD, workspace resolution | everywhere | **Adapter** (read-only for extensions) |
| Chat | `session.ts`, `session/message.ts`, `app/src/session/*` | messages, attachments, streaming parts | UI, SDK | **Adapter** |
| To-Do | `session/task-store.ts`, `task-scheduler.ts`, `verification.ts` | create/transition/verify a plan | planner, tool `todo` | **Adapter**; `tool/plugin/todo.ts` already exposes it to agents |
| Agent | `agent.ts`, `agent-selection.ts`, `delegation.ts`, `tool/plugin/subagent.ts` | discovery, routing, delegation | chat, subagents | **Adapter** |
| Workflow | `session/task-scheduler.ts` + `job.ts` + `codemode` | sequential task states, background jobs; no pause/resume API | planner, UI | **Change**: pause/resume/retry exist as task transitions, not as a workflow API |
| Scheduler | `core/src/schedule.ts`, `schedule/`, migration `schedule` | stored scheduled prompts | server, app dialog | **Adapter** |
| Notification | `app/src/shell/notifications`, `desktop/src/renderer/platform/notifications.ts`, TUI feature plugin | in-app and OS notifications | UI | **Adapter** (server-side send does not exist; notifications are renderer-local) |
| Events | `core/src/bus.ts`, `session/event.ts`, event manifest, `event_sequence` table | publish/subscribe, durable log | everything | **Adapter** for in-process subscribe; cross-extension delivery needs a scoped subscription |
| Validation | Effect `Schema` everywhere; `tool-input-repair.ts` | schema decode at boundaries | all | **Adapter** (no separate rule engine; Effect Schema is the rule language) |
| Audit | `core/src/permission.ts` audit rows, `session/audit*`, `doc/audit` process docs | approval audit trail | permission, security | **Change**: extension operation audit events do not exist as a category |
| Diagram | `packages/merman` (Mermaid), `packages/session-ui` renderers | render Mermaid and charts in chat | session-ui | **Adapter** |

## Cross-cutting properties

| Property | Finding |
| --- | --- |
| Error handling | Tagged Effect errors per service (`Schema.TaggedError`), e.g. `KnowledgeBase.RejectedError`, `NotFoundError`; tools wrap failures in `ToolFailure` |
| Cancellation | Every Effect runs in a scope; tool calls are interruptible; browser and shell expose explicit cancel in their RPC |
| Permissions | All agent-visible operations pass `core/src/permission.ts`; `browser.sensitive` binds approvals to `operation@origin` |
| Audit | Permission decisions are audited (`audit.resolve`); no generic per-service audit hook |
| Platform | Everything above is TypeScript on Bun/Node; native differences are in packaging, notifications and sandbox (AUD-18, AUD-28) |
| Isolation | Services are location-scoped (`makeLocationNode`) and project-keyed; an extension must not hold a global handle past its scope |

## What a Common Services SDK must add

1. A stable, typed facade per row above with the **same** permission gate as the agent tools — no service
   may be callable by an extension when the equivalent tool call would be denied.
2. A per-extension capability token: the facade is handed out by the host and carries the extension id,
   its grant set and its project scope.
3. Cancellation and timeouts in every signature (Effect interruption already provides the mechanism).
4. An audit event per mutating call, tagged with the extension id (new category, see `SECURITY-IMPACT-ANALYSIS.md`).
5. Documented error taxonomy so configuration-driven actions can react without string matching.

## Not verified in this pass

- Exact encryption and key derivation for `credential` (AUD-17).
- Whether embeddings exist anywhere (no vector table, no embedding call found in `packages/ai`).
- Whether the notification bridge can send from the server process rather than the renderer.
- Marketplace repository contents (`b20vineeth/openbots-marketplace`, `main` @ `2f433e11`).
