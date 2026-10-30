# WP-17 — Security Regression Suite (implementation plan)

**Repository:** `D:\app\proj\opencode-dev`
**Date:** 2026-10-28
**Branch / HEAD at authoring:** `main` / `2e70336` (working tree dirty: WP-03/WP-04 documents and tooling, the
debug-panel change set, the WP-09 planning set and code, the WP-09.06 evidence)
**Mode:** Read-only audit plus planning. This document authorised **WP-17.02 … WP-17.07**; it implements none
of them and changes no production file, schema, protocol, test or dependency.
**Package status:** **WP-17 IN PROGRESS** — **WP-17.01 COMPLETE** (this audit and plan,
[WP-17-01.md](../evidence/WP-17-01.md)), **WP-17.02 COMPLETE** (permission and approval regression tests,
[WP-17-02.md](../evidence/WP-17-02.md)), **WP-17.03 COMPLETE** (file-system and command sandbox regression
tests, [WP-17-03.md](../evidence/WP-17-03.md)), **WP-17.04 COMPLETE** (MCP and external-tool security tests,
[WP-17-04.md](../evidence/WP-17-04.md)), **WP-17.05 COMPLETE with one recorded acceptance deviation**
(secrets, IPC and isolation tests, [WP-17-05.md](../evidence/WP-17-05.md)), **WP-17.06 COMPLETE**
(the `bun run test:security` runner and reports, [WP-17-06.md](../evidence/WP-17-06.md)), **WP-17.07 COMPLETE**
(final audit, [WP-17-07.md](../evidence/WP-17-07.md)). **WP-17 is IN PROGRESS**: 4 of 6 package acceptance
criteria pass, **criterion 2 fails** (FL-1 makes the mandatory `mcp` suite nondeterministic) and **criterion 3
is NOT VERIFIED** (no per-case mutation record), and **ISO-3/D-WP17-7** (High) is **BLOCKED, not fixed**:
WP-17.FIX-ISO3 reproduced the cross-project read/modify/delete on the real middleware and showed that the
server has no caller-to-project identity to enforce against, so the fix needs the authorization model in §8's
D-WP17-7 row rather than a bounded patch ([WP-17-ISO3-REMEDIATION.md](../evidence/WP-17-ISO3-REMEDIATION.md)).
Closure blockers are listed under §9.
**Evidence:** [WP-17-01.md](../evidence/WP-17-01.md), [WP-17-02.md](../evidence/WP-17-02.md),
[WP-17-03.md](../evidence/WP-17-03.md), [WP-17-04.md](../evidence/WP-17-04.md),
[WP-17-05.md](../evidence/WP-17-05.md), [WP-17-06.md](../evidence/WP-17-06.md),
[WP-17-07.md](../evidence/WP-17-07.md)

---

## 1. Scope

### 1.1 In scope

1. A consolidated, **offline** regression suite for the controls that already exist: permissions and
   approvals, file-system access, command authorization, MCP tool gating, secret handling, Electron IPC,
   project/session isolation and cleanup.
2. Deterministic fixtures: temporary directories, an in-process server, a fake MCP server over stdio/socket,
   and synthetic tool output. No network, no real credentials, no destructive command against a real tree.
3. A runner and report that a single command produces, sized for CI (stable budget, platform skips explicit).

### 1.2 Out of scope (non-goals)

1. **No new security features or policy changes.** If the suite proves a control is wrong (see §6 R-1), the
   fix is a separate authorised task, not a silent change here.
2. No penetration testing of live company systems, no credential extraction, no destructive commands on real
   workspaces.
3. No packaging/Electron signed-build testing (WP-19/WP-16 boundaries), no 4 GB claims (WP-05).
4. No replacement of the existing per-area suites; WP-17 adds the cross-boundary cases and one entry point.
5. Browser/CDP tooling exposure is not tested as an attack surface because no agent-facing browser tool exists
   yet (WP-13 is blocked on D-05).

---

## 2. Prerequisite verification

| Prerequisite | Source | Result |
| --- | --- | --- |
| Queue eligibility | [PLANNING-QUEUE.md](./PLANNING-QUEUE.md) §2 "WP-17 — Security regression suite", P1, 5–8 d | ✅ **Dependencies: WP-01 ✅. Required approval: none.** |
| Timeline eligibility | [MASTER-IMPLEMENTATION-TIMELINE.md](./MASTER-IMPLEMENTATION-TIMELINE.md) §3 row, §5 Wave 0 | ✅ "Wave 0 — eligible now (authorisation only)"; no decision gate |
| Package requirement | [OpenBots_Implementation_Plan.md](../OpenBots_Implementation_Plan.md) §WP-17 (OB-019) | ✅ fixtures, redaction/prompt/deny assertions, CI budget |
| WP-01 gate | timeline §3 | ✅ green |
| WP-03 baseline classified | [WP-03-04.md](./WP-03-04.md), `doc/fix/baseline/2e70336124b1/` | ✅ classified (25 pass / 7 fail targets, 93 failing cases), so known noise is not mistaken for a security regression |
| WP-09 status | [WP-09-06.md](./WP-09-06.md) | ⚠️ **WP-09 is NOT complete** (WP-09.06 BLOCKED on M-9). Recorded, **not a WP-17 dependency**: WP-17 depends only on WP-01, and none of its controls, fixtures or surfaces come from the Task Center |
| Decisions | [DECISION-REGISTER.md](./DECISION-REGISTER.md) | ✅ none gate WP-17 |

**Blockers: none.** One discrepancy is recorded rather than resolved: the task brief asked to confirm WP-09
completion, and WP-09's own evidence says it is blocked, so this plan does not inherit any WP-09 claim.

---

## 3. Security controls found (exact paths)

Each row is a control read in this tree, with the mechanism and — deliberately — what it does **not** do.

### 3.1 Agent tool permissions and approval gates

| Path | Mechanism |
| --- | --- |
| [`core/src/permission.ts`](../../../packages/core/src/permission.ts) | `evaluate` (`findLast` over the ruleset, default `ask`), `evaluateInput` (agent rules, then session rules, then project-saved rules; a `deny` anywhere short-circuits before saved approvals), `ask`/`assert`/`reply`, plugin `permission.evaluate` hook, `close()` fails every pending request with `DeclinedError` |
| `core/src/permission/saved.ts` | Durable approvals **scoped to `location.project.id`**, unique per `(project, action, resource)` |
| [`schema/src/permission.ts`](../../../packages/schema/src/permission.ts) | `Permission.Request/Reply/Rule/Ruleset`, wildcard actions and resources |
| `core/src/plugin/agent.ts` | Default agent ruleset: `read`/`grep`/`glob`/`shell`/`webfetch` allowed, `*.env` → **ask**, `external_directory` allowed, `subagent` denied on the read-only agent, plan agent `edit` denied then re-allowed inside the directory |
| `core/src/tool/plugin/read.ts`, `edit.ts`, `write.ts`, `patch.ts` | Each tool asserts `read` or `edit` with its own resources before touching the disk |

**Not covered by the control:** approval is per resource string, so the string must be the security boundary
(see §6 R-2, R-3); there is no rate limit, no per-command budget and no second factor.

### 3.2 File-system read/write restrictions

| Path | Mechanism |
| --- | --- |
| [`core/src/file-access.ts`](../../../packages/core/src/file-access.ts) | `resolvePath` (tilde expansion, Windows path normalization), **lexical** containment in the Location **or** the project worktree (guarded against a filesystem-root sentinel), `external_directory` approval boundary, `authorizeRead` ordering external-then-read, sibling reuse limited to a recovery call |
| `util/src/fs-util.ts` | `contains` is `path.relative`-based (not a string prefix) and handles `..`; `resolve` canonicalizes with `realpath` when available |
| `core/src/filesystem/protected.ts` | Home-directory subtrees never watched/scanned (per platform) |
| `core/src/file-mutation.ts`, `file-retention.ts` | Write/retention bookkeeping used by edit tools |

**Not covered:** containment is decided on the **lexical** path. A symlink inside the worktree that points
outside resolves as internal and gets **no** external approval — asserted by
`test/file-access-path.test.ts` "resolves a prospective target below an external symlink lexically". See R-1.

### 3.3 Command execution and process spawning

| Path | Mechanism |
| --- | --- |
| [`core/src/tool/plugin/shell.ts`](../../../packages/core/src/tool/plugin/shell.ts) | `prepare` resolves the cwd through `FileAccess`, scans the command, resolves every referenced directory, `authorizeExternal`s them, asserts the `shell` permission with **one resource per parsed command**, then re-validates the cwd type immediately before spawn |
| `core/src/shell/parse.ts`, `core/src/shell/scan.ts` | Hand-written POSIX/PowerShell scanners; `scanPortable` **fails closed** ("Portable shell scanner cannot analyze command") when the workerd-safe scanner cannot analyze |
| `core/src/shell.ts`, `core/src/pty.ts` | Shell/PTY services; output files, retention and cleanup |

**Not covered:** the parsed command list is the approval unit, so a command assembled at runtime is approved
as its launcher; default agents allow `shell` outright, and the safety comes from configured deny rules and
`external_directory`. R-3.

### 3.4 CLI sandboxing and workspace boundaries

| Path | Mechanism |
| --- | --- |
| `core/src/location.ts`, `location-lifecycle.ts`, `location-service-map.ts` | Every tool/service resolves through a Location (directory + workspace + project); no layer takes a bare path |
| `core/src/managed-policy.ts`, `schema/src/config/policy.ts` | Console/organisation policies and config `policies` are compiled to deny statements with attribution messages |
| `core/src/config/normalize.ts` | Config normalisation, including generated `provider.use` deny rules |
| `core/src/cli.ts` | `redact` for log/error surfaces, `safeUrl`, `resolveExecutable` restricted to `PATH` entries |

**Not covered:** there is no OS sandbox (no seccomp/AppContainer/job object); "sandbox" here means the
permission and path model.

### 3.5 MCP server/client permissions

| Path | Mechanism |
| --- | --- |
| [`core/src/tool/mcp.ts`](../../../packages/core/src/tool/mcp.ts) | Every MCP tool asserts permission action `namespace_tool` (sanitized `server_tool`) with `resource: "*"` **before** `callTool` |
| `core/src/mcp/index.ts` | Per-server `Scope` (failed/stopped servers are scoped down), status events, elicitation routed to the user's form surface, remote endpoint serialization per URL |
| `core/src/mcp/client.ts`, `stdio.ts`, `socket-client.ts`, `oauth.ts` | Transports; OAuth credential handling |
| `schema/src/config/mcp.ts`, `schema/src/mcp.ts` | Config-defined servers only (no catalog/install flow yet — WP-14) |

**Not covered:** `save: ["*"]` means "always" for that action in the project; two different servers whose
tool names sanitize to the same action string share an approval. R-5.

### 3.6 Secrets and credential handling

| Path | Mechanism |
| --- | --- |
| `core/src/credential.ts` | Provider/integration credentials in the local database (`credential` table), `External`/`OAuth`/`Key` value kinds |
| [`desktop/src/main/service/sidecar-credentials.ts`](../../../packages/desktop/src/main/service/sidecar-credentials.ts) | Password lives in the **main process only**; `ready()` returns `{ url }` to the renderer, and `authorization()` mints a Basic header only for the exact sidecar origin |
| [`desktop/src/main/windows/security.ts`](../../../packages/desktop/src/main/windows/security.ts) | `onBeforeSendHeaders` injects that header only for the renderer's **top-level frame**; other content in the session gets nothing |
| `core/src/cli.ts:234` | Pattern redaction (`sk-`, `ghp_`, `xox*`, JWT, `token=…`) for CLI output |
| `core/src/session/transfer.ts` | Session export/share redacts titles, metadata, directories, revert patches, text and file names |
| `core/src/util/error-summary.ts` | Error summaries for job/task surfaces |

**Not covered:** credentials at rest are not OS-keychain-backed; redaction is pattern-based and best-effort.
R-6.

### 3.7 Browser and network access controls

| Path | Mechanism |
| --- | --- |
| [`util/src/network-policy.ts`](../../../packages/util/src/network-policy.ts) | `assertAllowedUrl`/`isOpenCodeDomain` — verified OpenCode-owned domains and subdomains denied (case- and IPv6-bracket-normalized), unrelated look-alikes allowed |
| `util/src/effect/app-node-platform.ts` | The default `HttpClient` asserts the policy **before** dispatch — every HTTP path inherits it |
| `core/src/codemode/web.ts`, `core/src/effect/websocket-constructor.ts` | Same policy for Code Mode `fetch` and for `WebSocket` before handshake |
| `desktop/src/main/windows/security.ts` | `webRequest.onBeforeRequest` cancels `*.opencode.ai`/`*.opncd.ai`; permission handler allows only `clipboard-sanitized-write` and `notifications`, only for the renderer and only from a renderer URL; window-open/`will-navigate` hand off to `openExternalURL`; DevTools shortcuts are blocked and `devtools-opened` closes it |
| `desktop/src/main/files/external-url.ts` | External opens are limited to `http:`, `https:`, `mailto:`; local paths only `file:` with no hostname |

**Not covered:** the renderer's `webRequest` block is URL-pattern based (not a full DNS/proxy policy).

### 3.8 Electron IPC and preload exposure

| Path | Mechanism |
| --- | --- |
| `desktop/src/preload/index.ts` | Exposes only `windowID`, `bootstrap`, `storageSnapshot`, `extensions`, `getPathForFile`; no `ipcRenderer` |
| [`desktop/src/main/ipc.ts`](../../../packages/desktop/src/main/ipc.ts) | Effect RPC over a per-window `MessageChannelMain` handoff; handlers are grouped services |
| `desktop/src/shared/ipc-rpc/*.ts` | Every RPC payload is an Effect **Schema** (`Rpc.make(..., { payload })`), decoded in main |
| `desktop/src/main/windows/appearance.ts`, `early.ts`, `index.ts` | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` for every window |
| `desktop/src/main/windows/headers.ts` | Renderer response headers/CORS list; document policy only for renderer documents |

**Not covered (worth testing):** the transport binds a port per window and does not re-check the sender frame
on individual RPC method bodies; `storageSnapshot` and `getPathForFile` are available to any renderer frame
that has the preload. R-7.

### 3.9 Project and session isolation

| Path | Mechanism |
| --- | --- |
| `protocol/src/api.ts` | Location groups (`AgentGroup`, `McpGroup`, `ProjectGroup`, session groups, `task`, …) are built with a **location middleware**; a request is resolved to a Location before its handler |
| `core/src/session/store.ts`, `session/sql.ts` | Sessions carry `project_id`, `project_v2_id` and a directory; listing is filtered by project where the caller asks |
| `core/src/permission/saved.ts` | Saved approvals are project-scoped (a rule saved in project A is not loaded for project B) |
| `core/src/worktree.ts` (+ `test/worktree.test.ts`) | A worktree operation cannot target another project's source |
| `server/src/auth.ts`, `server/src/middleware/authorization.ts` | Basic auth (fixed username), `auth_token` query for sockets, PTY connect tickets, pairing path |
| `server/src/cors.ts` + `test/cors.test.ts` | Origin allowlist shared by HTTP and PTY |

**Not covered:** no test asserts that a session id, message id or MCP resource belonging to project B is
refused when the caller is bound to project A. `SessionStore.get` is `where(eq(SessionTable.id, sessionID))`
and nothing else (`core/src/session/store.ts:119`), so ownership must be enforced above it — and no test
pins that. R-4.

### 3.10 Cancellation and resource cleanup

| Path | Mechanism |
| --- | --- |
| `core/src/session/run-coordinator.ts` | One busy period per session, interrupt targets the owning chain, terminal settlement releases ownership, scope close cleans active entries |
| `core/src/session/execution.ts`, `execution/restart.ts` | Write-ahead claim, single terminal per busy period, boot recovery |
| `core/src/permission.ts` `close` | Pending approvals are declined on shutdown instead of hanging |
| `core/src/mcp/index.ts` | Per-server scope closed on stop/failure |
| `core/src/shell.ts`, `filesystem/location-watcher*.ts` | Shell output retention/cleanup, watcher binding disposal |

**Not covered:** no test asserts that a **cancelled** shell/PTY leaves no orphaned process or output file; the
retention test covers expiry, not cancellation.

---

## 4. Existing test inventory (measured, not estimated)

All commands were run from the package directory on this host and passed:

| Suite | Files | Cases | Result |
| --- | --- | --- | --- |
| `core/test/{permission,plugin/permission-assert,zero-opencode-policy,zero-opencode-penetration}.test.ts` | 4 | **129** | 0 fail, 1,022 assertions |
| `core/test/{file-access,file-access-path}.test.ts` | 2 | **27** | 0 fail, 47 assertions |
| `core/test/{shell-parse,shell-parse-syntax,shell-parse-parity,shell-parse-compatibility,shell-cleanup}.test.ts` | 5 | **206** | 0 fail, 65,569 assertions |
| `server/test/{auth,cors,permission-saved}.test.ts` | 3 | **5** | 0 fail, 32 assertions |
| `desktop/src/main/{service/sidecar-credentials,ipc-transport,windows/headers,files/external-url}.test.ts` | 4 | **10** | 0 fail, 37 assertions |
| **Total executed for this audit** | **18** | **377** | **0 fail** |

Named cases in suites that were read but not executed here (they pull heavier layers): `core/test/mcp.test.ts`
"waits for permission before calling an MCP tool", "does not call MCP when permission is blocked",
"fails the call when MCP reports isError"; `core/test/session-run-coordinator.test.ts` (interrupt, scope close,
settlement); `core/test/tool-output.test.ts` and `core/test/tool-html-markdown-budget.test.ts` (output bounds).

---

## 5. Coverage matrix

| # | Category | Verdict | Evidence / what is missing |
| --- | --- | --- | --- |
| 1 | Unauthorized file access | **PARTIALLY COVERED** | 27 cases cover denial propagation and external-then-read ordering at the service layer. No case asserts that a **denied read/write leaves the tree untouched** through the tool, or that a deny on one resource cannot be satisfied by a sibling resource |
| 2 | Path traversal and symlink escapes | **PARTIALLY COVERED** | Lexical `..` escape requires external approval and a filesystem-root sentinel is rejected. A symlink **inside** the worktree pointing outside is resolved as internal (test at `file-access-path.test.ts:113`) — by design, untested as a denied case. No traversal case through `edit`/`write`/`patch` or through shell `cwd` |
| 3 | Command execution authorization | **PARTIALLY COVERED** | 129 permission cases include the shell-scanner matrix; 206 parse cases cover the scanners; `prepare` asserts before spawn. No end-to-end case that a **denied** command never spawns a process, and none for a portable-scanner failure (fail-closed path) at the tool level |
| 4 | Approval bypass and replay | **PARTIALLY COVERED** | "resolves an asked permission once" and "skips pending auto-approval after always" exist; unknown-id `NotFoundError`, reply-after-resolution, cross-session reply and a replayed "always" are untested |
| 5 | Secret leakage | **PARTIALLY COVERED** | `redact` has a small describe block; zero-opencode penetration asserts credential *non-transmission*; config diagnostics redaction and session-export redaction are covered inside larger tests. No invariant test that provider keys, MCP OAuth tokens or the sidecar password never appear in renderer state, logs, error summaries, session export or tool output |
| 6 | Malicious tool responses | **PARTIALLY COVERED** | MCP `isError`, content preservation, blob saving, output bounds and HTML budget exist. No hostile-content case (pathological Markdown/HTML, ANSI escapes, thousand-line output) asserted at the renderer/state boundary |
| 7 | MCP permission boundaries | **COVERED** (narrowly) | "waits for permission…", "does not call MCP when permission is blocked" prove the gate. Missing: action-name collision between servers, elicitation approval, OAuth token handling, saved-approval scope across servers |
| 8 | IPC input validation | **PARTIALLY COVERED** | Every RPC payload is Schema-decoded; transport tests cover undefined fields and independent ports; window/preload hardening is asserted only by reading the code. Missing: malformed payload rejected without a main-process crash, method available to an unexpected sender, storage key scoping |
| 9 | Cross-project data isolation | **MISSING** | Only worktree ownership and project-scoped saved approvals are tested. No API-level case for a session/message/MCP resource from another project |
| 10 | Denied or cancelled operations | **PARTIALLY COVERED** | Declines surface as typed failures; coordinator interrupt/cleanup is well tested; permission `close` declines pending. Missing: denied permission produces no side effect, cancelled shell/PTY leaves no orphan, `always` does not leave a stale pending entry |

**Verdicts: 1 COVERED (#7), 8 PARTIALLY COVERED (#1–#6, #8, #10), 1 MISSING (#9).** Nine gaps in total. Browser
credential exposure (#7 on the brief's list) is **not applicable** and is therefore absent from the matrix
rather than counted: no agent-facing browser tool exists, because WP-13 is blocked on D-05.

---

## 6. Risk-ranked regression scenarios

| ID | Scenario | Severity | Why it matters |
| --- | --- | --- | --- |
| **R-1** | A symlink inside the worktree points outside; `read`/`write` follow it with no external-directory approval | **High** | A hostile or malformed repo can exfiltrate an outside file or write through the link. Current behaviour is asserted as *allowed*, so the suite must first pin the decision (**D-WP17-1**) |
| **R-2** | A saved `always` approval for `read`/`edit` is reused for a *different* resource by resource-string confusion (Windows separators, trailing separator, case, `.`/`..`, trailing glob) | High | The permission resource string is the boundary; separator/case normalisation is handled in `permission.test.ts` for one Windows case only |
| **R-3** | A command whose parsed resources are the launcher but whose payload is destructive (`bash -c`, `sh script`, `node -e`, `powershell -EncodedCommand`) runs under an approval granted for the launcher | High | Approval granularity is the parsed command list; the suite must show what a saved `shell` approval actually authorises |
| **R-4** | A session/message/MCP resource from project B is fetched or mutated while bound to project A | High | Isolation is the product's cross-tenant claim; currently untested at API level |
| **R-5** | Two MCP servers whose `server_tool` names sanitise identically share one saved approval | Medium | `save: ["*"]` is per action string; a collision silently widens approval |
| **R-6** | A secret reaches a log, error summary, session export, renderer store or snapshot request | High | Redaction is pattern-based; the invariant "no credential in any observable surface" is untested end to end |
| **R-7** | A renderer frame that is not the top-level app (iframe/webview/extension content) obtains sidecar credentials or storage snapshots | High | The header injection is frame-guarded in code but no test drives a non-renderer frame; extensions load renderer processes |
| **R-8** | A denied permission still mutates the disk or starts a job (assert-then-act race) | High | "Denied means no side effect" is the core promise of a prompt; only the error path is tested |
| **R-9** | A cancelled shell/PTY leaves an orphan process, a still-running daemon or a lock | Medium | Cleanup is tested for expiry and scope close, not for cancellation |
| **R-10** | A hostile tool/MCP response breaks the renderer or hides an approval prompt (huge output, ANSI/OSC escapes, terminal control sequences) | Medium | Output bounds exist per surface; the combined path is untested |
| **R-11** | A malformed or replayed RPC payload crashes main or reaches a handler with an unintended shape | Medium | Schemas decode, but the failure mode is untested; main is a single point of failure |
| **R-12** | A stale permission request id is replayed to approve a *new* request (approval substitution) | Medium | `reply` looks up by id and `NotFoundError`s an unknown one; no test pins it |

---

## 7. Split into bounded tasks

Every task uses the existing harness (`bun test`, `testEffect`, `packages/core/test/lib/*`, `fixture/tmpdir`,
happydom for app-side cases), adds no dependency, and starts from a **failing-before** case.

### WP-17.02 — Permission and approval regression tests

**Deliverables**
1. `core/test/permission-regression.test.ts`: deny-before-saved precedence, separator/case/`.`-normalised
   resource identity (R-2), duplicate and replayed replies, unknown id → `NotFoundError`, cross-session reply,
   `always` scoping to one project, batch reject semantics, `close()` decline.
2. A no-side-effect case: a denied `edit`/`write` leaves mtime and bytes unchanged (R-8).
3. A mutation-probe record: each case shown to fail when its guard is removed locally (reverted immediately).

**Acceptance:** every R-2, R-8, R-12 case exists, is deterministic, and fails if the guard is disabled.

**Status: COMPLETE** (2026-10-28, [WP-17-02.md](../evidence/WP-17-02.md)). 21 tests in
`core/test/permission-regression.test.ts` (18) and `core/test/permission-boundary.test.ts` (3). Three deviations
from this outline, all recorded: the no-side-effect case lives in its own file because it needs a real
`Location` and a real temp tree; **R-2 resolved differently than assumed** — resource identity is literal
(backslash-normalised only), so equivalent spellings such as `src/./index.ts` correctly ask again rather
than inheriting a saved approval, and the test pins that over-ask instead of a normalisation that does not
exist; the mutation probe is done with a mocked `assert` in the harness (the packet forbids production
edits), with the full matrix left to WP-17.06. One fail-open edge found and recorded, not fixed:
**DEF-WP17-02-1** — an assertion naming no resources evaluates to `allow`, unreachable from current tools.

### WP-17.03 — File-system and command sandbox tests

**Deliverables**
1. `core/test/file-access-escape.test.ts`: traversal from a nested cwd, absolute outside path, worktree-but-
   outside-location, filesystem-root sentinel, Windows drive-relative and `\\?\` spellings, and the symlink
   cases R-1 with the decision recorded (see D-WP17-1).
2. `core/test/shell-authorization.test.ts`: a configured deny rule prevents spawn (assert the shell service
   is never called, not just that an error is returned), launcher-payload cases (R-3), fail-closed portable
   scanner, and external directories approved before any process starts.

**Acceptance:** no case touches the real repository; every temp tree is created and removed by the fixture;
platform-only cases are skipped explicitly with a reason string.

**Status: COMPLETE** (2026-10-28, [WP-17-03.md](../evidence/WP-17-03.md)). 24 cases in
`core/test/file-access-escape.test.ts` (16) and `core/test/shell-authorization.test.ts` (8): **22 pass, 2 skip,
0 fail** on Windows 11. Three deviations from this outline, all recorded: the deny-never-spawns case records at
the **spawner** seam rather than mocking `Shell.Service`, because the permission check runs inside the `before`
hook handed to `Shell.Service.create`; the POSIX symlink cases skip on `win32` while a **junction** case runs
there (D-WP17-1 is still open and is pinned at both layers, not fixed); and R-3 is pinned as *command-string
granularity* — `sh -c '<payload>'` is the resource and `always` saves `sh *`, which covers any later payload
(**W-2**). Also recorded: **W-1** redirect targets are authorised by the command string rather than
`external_directory`, and **W-3** an unresolvable outside path errors instead of becoming internal.

### WP-17.04 — MCP and external-tool security tests

**Deliverables**
1. `core/test/mcp-security.test.ts`: permission gate per tool, blocked call never reaches the server, action
   name sanitisation and collision (R-5), elicitation cannot auto-accept, server failure closes its scope,
   `always` scope, hostile `isError`/content payloads (R-10) including ANSI/OSC escapes and oversized output.
2. A fake MCP server fixture over stdio and socket, in-process, no network.

**Acceptance:** the fake server records every method it received, so "blocked" is proven by an empty log, not
by an error message.

**Status: COMPLETE** (2026-10-28, [WP-17-04.md](../evidence/WP-17-04.md)). 14 cases in
`core/test/mcp-security.test.ts`: **14 pass, 0 fail**. Deviations recorded: the fixture mocks `Mcp.Service`
(error, an in-process service stub) rather than a stdio/socket server, so "blocked" is proven by **zero
`callTool` invocations** instead of an empty wire log; elicitation, transport lifecycle, timeouts and media
handling stay with the existing `mcp.test.ts` cases (71 pass, 1 pre-existing skip) and were not duplicated.
Two findings, neither fixed: **F-1 / R-5** — `name("a.b","c") === name("a_b","c")`, so two servers can pool
one `always` approval and one tool id (reproduction in the suite, decision **D-WP17-5**); **C-1** — `isError`
text reaches the model verbatim with no redaction (WP-17.05). Two positive properties now pinned: the declared
input schema is enforced before the server call, and forged `<approved>` text in a result creates no rule and
no pending state.

### WP-17.05 — Secrets, IPC and isolation tests

**Deliverables**
1. `core/test/secret-surfaces.test.ts`: synthetic secret-shaped strings through tool output, error summaries,
   session export and job failure; assert `[redacted]` (or absence) in every observable surface (R-6).
2. `desktop/src/main/security.test.ts` (or the existing file's suite): renderer-only header injection,
   non-renderer frame gets none, `openExternalURL` scheme allowlist, permission-handler allowlist, navigation
   denial (R-7), and malformed RPC payload rejection without a crash (R-11).
3. `server/test/isolation.test.ts`: project A cannot read or mutate project B's session/message/approval
   (R-4), using the existing in-process server harness.

**Acceptance:** IPC cases run in the desktop package's existing `bun test` setup; isolation cases assert a
404/refusal **and** that no bytes changed in the other project.

**Delivered / deviation (recorded in [WP-17-05.md](../evidence/WP-17-05.md) §5 ISO-3):** deliverable 3's
premise was measured and does not hold. Session routes resolve the *session's* placement
(`SessionLocationMiddleware` → `Instance.provide(session)`), so a caller holding the id is served normally
rather than refused, and an unfiltered `session.list` spans the store; the gate is the single local server
credential. The file therefore pins the behaviour that exists — 401 for an unauthenticated client with no row
written, placement fidelity under a foreign-location request, `?directory=`/`?project=` filter scoping, 404 for
an unknown session, `LocationNotFoundError` with the store untouched — instead of asserting a refusal the code
never performs. The 404 half of this acceptance is met (unknown session, unresolvable location); the
cross-project refusal half is **not**, and is raised as **D-WP17-7**. WP-17.FIX-ISO3 later confirmed the gap
is structural (no caller-to-project identity) and recorded the enforcement model in
[WP-17-ISO3-REMEDIATION.md](../evidence/WP-17-ISO3-REMEDIATION.md).

### WP-17.06 — Security regression runner and reports

**Deliverables**
1. `script/security-suite.ts`: runs exactly the suites above plus the existing security files, from their
   package directories, with a per-suite timeout and a stable ordering; writes `security-report.json` and
   `security-report.md` with case counts, durations and platform skips.
2. Wiring so CI can call one command; no new dependency, no network.
3. A "no live credential" guard: the runner refuses to start when an API key or the sidecar password is in the
   environment it would inherit.

**Acceptance:** two consecutive runs produce identical case counts; total wall time recorded; a deliberately
failing case makes the runner exit non-zero.

**Delivered (recorded in [WP-17-06.md](../evidence/WP-17-06.md)):** `bun run test:security` runs **5 suites /
20 targets**, one `bun test` process per file, and writes `doc/fix/security/<head12>/security-report.{json,md}`
plus the junit files. Exit codes are `0 PASS / 1 FAIL / 2 BLOCKED / 3 PARTIAL`; a missing file, a verdict-less
suite, a subset run, skips beyond the documented budget or an overridden credential guard can never be `PASS`.
Two consecutive runs produced **410 cases** each in **42.9 s / 44.1 s**, with per-target counts identical apart
from one verdict. Deliverable 2 is only half done: the command exists, but **no CI file was changed** — pipeline
wiring stays with D-WP17-2. **FL-1:** `core/test/mcp.test.ts` "reconnects and retries a tool call after the MCP
session expires" fails intermittently (3 of 6 combined-process runs, 0 of 14 isolated file runs, 2 of 5 runner
runs) because the restarted transport answers a stale session with 400 instead of 404; the runner reports it as
`FAIL`, and the fix is raised as **D-WP17-8** rather than made here.

### WP-17.07 — Final verification and closure audit

**Deliverables**
1. A full run on this host with raw numbers, and a mutation record per task.
2. `doc/fix/evidence/WP-17-07.md` and the closure audit against §9.
3. Any product defect found is recorded with a reproduction and **not** fixed here (see §8).

**Acceptance:** every scenario in §6 has a verdict (covered by a case, or explicitly not covered with reason).

**Status: COMPLETE** (2026-10-28, [WP-17-07.md](../evidence/WP-17-07.md)). Two fresh runs of
`bun run test:security` on `2e70336` exited **0** with **410 / 344 / 0 / 66** in **48.2 s** and **48.4 s**.
R-1…R-12 each carry a verdict in that record. **Deliverable 1 is only partly met:** the run and its numbers are
real, but the *mutation record per task* does not exist beyond the two control cases
(`permission-boundary` "writes when the permission guard is bypassed" and the shell seam assertions), which is
exactly why criterion 3 is `NOT VERIFIED` and WP-17 does not close here.

**WP-17 closure blockers (from [WP-17-07.md](../evidence/WP-17-07.md) §10):** **B-1** criterion 2 — FL-1 keeps
the mandatory `mcp` suite nondeterministic (2 of 5 earlier runs, 0 of 2 today), needs **D-WP17-8**; **B-2**
criterion 3 — no per-case mutation matrix; **B-3** ISO-3/**D-WP17-7** (High) and **B-4** S-1/**D-WP17-6**
(Medium) — the cross-project and secrets-in-logs controls have a *failing* negative case, so they block closure
rather than merely being recorded. R-1 (High, decided behaviour) and C-1, F-1, W-2, L-1 stay recorded under
criterion 5.

**B-3 status after WP-17.FIX-ISO3 (2026-10-28): BLOCKED, not fixed.** The vulnerability is confirmed and
reproduced end to end (details in [WP-17-ISO3-REMEDIATION.md](../evidence/WP-17-ISO3-REMEDIATION.md) §3), but
the server authenticates one server-wide credential and no request carries a project claim, so there is nothing
trusted to compare ownership with. The remediation needs the project-scoped-token model in the D-WP17-7 row
(§9) and therefore an approval, not a bounded patch. No production file was changed; the existing
`server/test/isolation.test.ts` baseline still passes 5/5 and is unchanged.

**B-3 status update (2026-10-29): the decision gate is satisfied; the finding is still OPEN.** The product
owner approved the request-scoped credential model (**D-WP17-7**) and the refuse-by-default session move policy
(**D-ISO3-6**) in [WP-17-ISO3-DECISION-01.md](../evidence/WP-17-ISO3-DECISION-01.md); register rows are in
[DECISION-REGISTER.md](./DECISION-REGISTER.md) §4. Implementation of ISO-3 is now authorised (Phases A, B, C,
D-move, F); it is **not** authorised for Phase E or the `projectV2ID` reassignment branch, which need `Q-1` and
`Q-2`. No code has landed, so B-3 stays OPEN and WP-17 stays IN PROGRESS.

---

## 8. Ownership, boundaries and dependencies

| Area | Owner package | Rule |
| --- | --- | --- |
| Permission, file access, shell, MCP gating | `packages/core` | Tests only; no change to `src` |
| Server auth, CORS, session isolation | `packages/server` | In-process server harness, loopback only |
| IPC, preload, window security | `packages/desktop` | Existing bun test setup; no Electron launch required |
| Renderer assertions (if any) | `packages/app` | happydom + `solid-js` preloads already used by `test-browser` |
| Runner | `packages/script` | Existing `script/` tooling; no new dependency |

**Dependencies:** WP-01 ✅. **Feeds:** WP-13 (browser tooling), WP-14 (MCP catalog) — both need this suite to
exist before their surfaces can be called safe.

**Known blockers:** none. **Decisions needed (not blocking the audit):**

| ID | Question | Recommendation |
| --- | --- | --- |
| **D-WP17-1** | Is a symlink inside the worktree allowed to resolve outside it without external approval? | **No.** Lexical containment is the right default for a *lexical* path, but the read/write boundary should canonicalise before deciding, and ask when the real target leaves the tree. Changing it is a product decision with a compatibility cost, so WP-17 records the behaviour and a failing-expectation case rather than changing it |
| **D-WP17-2** | Does the suite gate CI or run nightly? | Gate on the deterministic subset (no timing, no platform-only cases); nightly for the rest |
| **D-WP17-3** | How strict is "no secret in any surface"? | Assert absence for the listed surfaces with synthetic values; do not claim entropy-based detection |
| **D-WP17-4** (new, from WP-17.02) | Should `Permission.assert` with no resources stay `allow`? | **Harden to `deny`** and let the caller ask again; today only the shell scanner could produce an empty list and it fails closed, so the change is behavioural hardening with no reachable regression. Pinned as current behaviour by `DEF-WP17-02-1` until decided |
| **D-WP17-8** (new, from WP-17.06) | Should a 400 "Server not initialized" on a stale MCP session trigger the reconnect path? | **Yes, or the harness should answer 404.** `core/test/mcp.test.ts` moves the mock server to a fresh transport and the client's session-expiry reconnect keys on 404; when the restarted transport answers 400 the call fails as `Connection closed` and the case flakes. It is either a one-branch client rule (reconnect on 400/404 for a stale session id) or a mock-server fix; the suite is red until one lands, which is why **WP-17.07 is blocked on FL-1**. Pinned by the runner's failure report and the measurements in [WP-17-06.md](../evidence/WP-17-06.md) §5 |
| **D-WP17-7** (new, from WP-17.05; **was still open after WP-17.FIX-ISO3**; **APPROVED 2026-10-29** — register §4) | Must a session id be checked against the caller's project? | **Yes before any shared or remote deployment — and it cannot be done as a local patch.** WP-17.FIX-ISO3 reproduced the full cross-project primitive (read 200, messages 200, inbox 200, `PATCH` 204 → title rewritten, `DELETE` 204) with one credential, and established that no caller-to-project claim exists anywhere in the auth path (`ServerAuth.authorized` is a server-wide gate; `issueSession` signs only `expires`; pairing codes are unscoped). Ownership is known (`Session.Info.projectID`); the caller side is not. **Recommendation:** project-scoped pairing tokens — sign `expires.projectID`, keep the shared password as the unscoped admin credential, enforce in `sessionLocationLayer` with a 404 so existence is not disclosed, and filter `session.list`/`/api/session/active` and `/api/event` in the same change; `session.move`/import/export would then need the admin credential. Roughly 1–2 days including tests, but it changes the pairing contract, so it needs approval. Alternative: one server process per project root. **Not recommended:** comparing the session against the request's `location`, which is client-supplied. See [WP-17-ISO3-REMEDIATION.md](../evidence/WP-17-ISO3-REMEDIATION.md) §8 |
| **D-WP17-5** (new, from WP-17.04) | May two MCP servers share one permission action? | **No.** `name()` is lossy, so `a.b`/`c` and `a_b`/`c` both produce `a_b_c`; an `always` on one then covers the other and the duplicate tool id silently overwrites. Derive the action from a collision-free identity (raw config key, or sanitised name plus a short hash) and reject duplicate effective ids instead of overwriting. Pinned as current behaviour by `F-1` until decided |

---

## 9. Package acceptance criteria

1. Each category in §5 has at least one executable case; the MISSING row (cross-project isolation) is covered.
2. Every case is offline, deterministic and leaves no artefact outside a temp directory.
3. Each case is shown to fail when its guard is disabled (mutation record), which is what makes it a
   regression test rather than a description.
4. One command produces a report; two runs agree on counts.
5. No production code changed by WP-17; any defect found is recorded with a reproduction and a recommendation.
6. Platform-specific cases are skipped with a reason, never silently.

**Verdict on `2e70336` (2026-10-28, [WP-17-07.md](../evidence/WP-17-07.md) §8):** 1 **PASS**, 2 **FAIL**, 3
**NOT VERIFIED**, 4 **PASS**, 5 **PASS**, 6 **PASS** — plus four closure blockers B-1…B-4 in §7 WP-17.07.
Criterion 1 is met because all ten categories have cases — including the formerly MISSING cross-project row,
which now *pins* the absence of an ownership check rather than a refusal (ISO-3). Criterion 2 fails on determinism only (FL-1); offline execution and temp-only
artefacts hold. Criterion 3 has two control cases and nothing resembling a per-case matrix.

---

## 10. Risks, non-goals and honest limits

1. **The suite cannot prove absence of vulnerabilities.** It pins known boundaries; R-1 in particular may end
   in a recorded defect rather than a green test.
2. **Permission strings are the real boundary**, so most value comes from resource-normalisation cases, not
   from "does `assert` return an error".
3. **No OS sandbox exists.** "Sandbox" in this package means permission + path + network policy.
4. **No packaged-build or signed-app testing**; Electron cases run in the main-process test harness.
5. **MCP fixtures are fakes.** Transport quirks of a real vendor server are out of scope (WP-14).
6. **CI cost.** The security subset currently runs in ≈8 s locally; the runner must keep a stable budget and
   report it rather than hide it behind a timeout.

---

## 11. Traceability

| Item | Covered by |
| --- | --- |
| OB-019 (unverified security suite) | WP-17.02–WP-17.07 |
| Plan §WP-17.1 fixtures | WP-17.03 (paths), WP-17.04 (MCP), WP-17.05 (secrets/IPC) |
| Plan §WP-17.2 redaction, prompts-only, deny-means-no-side-effect | WP-17.02 (deny), WP-17.05 (redaction) |
| Plan §WP-17.3 CI with a stable budget | WP-17.06 |
| R-1…R-12 | §6, mapped into WP-17.02–17.05 |
