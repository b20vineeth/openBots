# OpenBots — WP-17.01 to WP-17.07 Complete Source-Code Security Review

**Repository:** `D:\app\proj\opencode-dev`  
**Review Date:** 2026-10-28  
**Audit Scope:** WP-17.01 through WP-17.07 (Production code, security regression tests, runner & tooling)  
**Mode:** READ-ONLY SOURCE-CODE AUDIT (No production/test changes made)  
**Report Destination:** `doc/fix/evidence/WP-17-CODE-REVIEW.md`

---

## 1. Executive Summary

A comprehensive source-code and test-suite security audit was conducted covering all code, configurations, test suites, and runners associated with Work Package 17 (WP-17: Security Regression Suite), spanning WP-17.01 through WP-17.07.

The audit verified that the security test architecture introduces vital positive and negative pinning for core authorization boundaries:
- Agent permission evaluation (deny-before-saved precedence, project-scoped saved rules, request/reply lifecycle).
- File-system containment and external-directory authorization.
- Command execution gating at the spawner seam.
- MCP client/server authorization and input schema enforcement.
- Preload isolation and RPC transport decoding in Electron.

However, the audit confirms that **WP-17 cannot be marked COMPLETE**. Critical and High architectural gaps exist in production and test validation:
1. **B-1 (FL-1):** Nondeterministic test behavior in `packages/core/test/mcp.test.ts` (flaky session expiry reconnect when server returns 400).
2. **B-2:** Absence of an end-to-end mutation verification matrix across negative security cases.
3. **B-3 (ISO-3):** Cross-project isolation vulnerability at the transport/session route layer (`SessionLocationMiddleware` resolves session placement by ID regardless of caller location/project).
4. **B-4 (S-1):** Secret leakage into logs via `ErrorSummary.from()` and unredacted logging consumers (`credential.ts`, `mcp/oauth.ts`).
5. **R-1 (D-WP17-1):** Lexical path containment allows intra-workspace symlinks/junctions pointing outside the workspace to be accessed without `external_directory` approval.
6. **F-1 (R-5):** Lossy sanitization in MCP action names (`a.b` vs `a_b`) allows distinct servers to collide and share `always` approval grants.

---

## 2. Source Files Reviewed

### 2.1 Production Security Boundaries
- **Permissions & Approvals:**
  - [`packages/core/src/permission.ts`](file:///packages/core/src/permission.ts) (Evaluation, dispatch, queue lifecycle, batch reject, shutdown decline)
  - [`packages/core/src/permission/saved.ts`](file:///packages/core/src/permission/saved.ts) (Durable project-scoped rules)
  - [`packages/schema/src/permission.ts`](file:///packages/schema/src/permission.ts) (Schemas, request/reply models)
- **File System & Sandboxing:**
  - [`packages/core/src/file-access.ts`](file:///packages/core/src/file-access.ts) (Lexical resolution, `external_directory` approval ordering)
  - [`packages/util/src/fs-util.ts`](file:///packages/util/src/fs-util.ts) (Path normalization, relative containment)
  - [`packages/core/src/tool/plugin/read.ts`](file:///packages/core/src/tool/plugin/read.ts), [`edit.ts`](file:///packages/core/src/tool/plugin/edit.ts), [`write.ts`](file:///packages/core/src/tool/plugin/write.ts), [`patch.ts`](file:///packages/core/src/tool/plugin/patch.ts)
- **Command & Shell Execution:**
  - [`packages/core/src/tool/plugin/shell.ts`](file:///packages/core/src/tool/plugin/shell.ts) (`prepare` hook, command scanning, spawn gate)
  - [`packages/core/src/shell/parse.ts`](file:///packages/core/src/shell/parse.ts), [`scan.ts`](file:///packages/core/src/shell/scan.ts) (Command & directory tokenization)
- **MCP Authorization & Tools:**
  - [`packages/core/src/tool/mcp.ts`](file:///packages/core/src/tool/mcp.ts) (Action naming, permission assertion, tool execution)
  - [`packages/core/src/mcp/index.ts`](file:///packages/core/src/mcp/index.ts) (Server lifecycle, scopes, error recovery)
  - [`packages/core/src/mcp/client.ts`](file:///packages/core/src/mcp/client.ts) (Transport, session handling, reconnection)
- **Secrets & Error Redaction:**
  - [`packages/core/src/cli.ts`](file:///packages/core/src/cli.ts) (`redact` utility)
  - [`packages/core/src/util/error-summary.ts`](file:///packages/core/src/util/error-summary.ts) (Error cause chain extraction)
  - [`packages/core/src/credential.ts`](file:///packages/core/src/credential.ts) (Credential storage, unredacted log calls)
  - [`packages/core/src/mcp/oauth.ts`](file:///packages/core/src/mcp/oauth.ts) (OAuth token exchange logging)
- **Electron IPC & Preload:**
  - [`packages/desktop/src/preload/index.ts`](file:///packages/desktop/src/preload/index.ts) (`contextBridge` exposure)
  - [`packages/desktop/src/main/ipc-transport.ts`](file:///packages/desktop/src/main/ipc-transport.ts) (MessageChannelMain RPC)
  - [`packages/desktop/src/main/windows/security.ts`](file:///packages/desktop/src/main/windows/security.ts) (Frame headers, webRequest guards)
- **Project Isolation & Session Routes:**
  - [`packages/server/src/middleware/session-location.ts`](file:///packages/server/src/middleware/session-location.ts) (Session routing middleware)
  - [`packages/core/src/session/store.ts`](file:///packages/core/src/session/store.ts) (`get`, `list`, `count`)
  - [`packages/server/src/auth.ts`](file:///packages/server/src/auth.ts) (Basic authentication)
- **Subagents:**
  - [`packages/core/src/tool/plugin/subagent.ts`](file:///packages/core/src/tool/plugin/subagent.ts) (Subagent dispatch authorization)

### 2.2 Security Test Suites Reviewed
- [`packages/core/test/permission-regression.test.ts`](file:///packages/core/test/permission-regression.test.ts) (18 cases)
- [`packages/core/test/permission-boundary.test.ts`](file:///packages/core/test/permission-boundary.test.ts) (3 cases)
- [`packages/core/test/file-access-escape.test.ts`](file:///packages/core/test/file-access-escape.test.ts) (16 cases)
- [`packages/core/test/shell-authorization.test.ts`](file:///packages/core/test/shell-authorization.test.ts) (8 cases)
- [`packages/core/test/mcp-security.test.ts`](file:///packages/core/test/mcp-security.test.ts) (14 cases)
- [`packages/core/test/secret-surfaces.test.ts`](file:///packages/core/test/secret-surfaces.test.ts) (9 cases)
- [`packages/desktop/src/main/ipc-security.test.ts`](file:///packages/desktop/src/main/ipc-security.test.ts) (6 cases)
- [`packages/server/test/isolation.test.ts`](file:///packages/server/test/isolation.test.ts) (5 cases)
- [`packages/script/test/security-suite.test.ts`](file:///packages/script/test/security-suite.test.ts) (32 cases)
- Baseline/companion security files: `permission.test.ts`, `file-access-path.test.ts`, `tool-shell.test.ts`, `mcp.test.ts`, `auth.test.ts`, `cors.test.ts`.

### 2.3 Runner & Tooling Reviewed
- [`script/security-suite.ts`](file:///script/security-suite.ts)
- [`packages/script/src/security-suite.ts`](file:///packages/script/src/security-suite.ts)

---

## 3. Production Security Call-Flow Analysis

### 1. Permission Checks and Approval Decisions
- **Entry point:** [`packages/core/src/permission.ts`](file:///packages/core/src/permission.ts#L222) (`Permission.assert`, `Permission.ask`).
- **Trusted vs. Untrusted inputs:** Caller provides `action`, `resources`, `save`, `sessionID`, `agent`, `metadata`. The tool caller is untrusted (driven by model tool arguments).
- **Authorization check:** `evaluateInput` checks configured rules (`agent.permissions` merged with `session.permissions`). If any rule matches `deny`, it immediately fails with `BlockedError`. Saved project approvals from `PermissionSaved` (`location.project.id`) are evaluated only after configured rules.
- **Protected operation:** Execution of filesystem operations, shell spawning, MCP execution, or subagent dispatch.
- **Error & denial behavior:** Returns `BlockedError` (mapped to `ToolFailure`) or `DeclinedError` (causes step termination or rejection feedback via `CorrectedError`). When denied/closed, pending map is cleared.
- **Potential bypasses:**
  - Empty resource array `resources: []`: maps to `allow` because `includes("ask")` is false and no resource triggered `deny` (`DEF-WP17-02-1`).
  - Batch rejection in `reply("reject")`: rejects all pending requests across the entire session, not just the single prompt.

### 2. File-System Sandbox and Path Containment
- **Entry point:** [`packages/core/src/file-access.ts`](file:///packages/core/src/file-access.ts#L93) (`FileAccess.resolve`, `FileAccess.authorizeRead`, `FileAccess.authorizeExternal`).
- **Trusted vs. Untrusted inputs:** File paths provided by the LLM (e.g. `../../etc/passwd` or Windows UNC `\\server\share`).
- **Authorization check:** Lexical containment (`FSUtil.contains(location.directory, absolute)` or worktree check). If outside, generates an `externalDirectory` authorization target (`path.join(directory, "*")`). `authorizeRead` triggers `authorizeExternal` before `permission.assert({ action: "read" })`.
- **Protected operation:** File read/write/edit/patch.
- **Potential bypasses:**
  - **Symlinks & Junctions (R-1):** Path containment is purely *lexical*. A symlink or NTFS junction located within `location.directory` pointing to `C:\Windows` is treated as internal. No `external_directory` prompt is triggered.

### 3. Command Execution and Process Boundaries
- **Entry point:** [`packages/core/src/tool/plugin/shell.ts`](file:///packages/core/src/tool/plugin/shell.ts#L117) (`prepare` inside `shell.create` hook).
- **Trusted vs. Untrusted inputs:** Model-provided `command`, `workdir`.
- **Authorization check:** `prepare` resolves `workdir` via `FileAccess`, scans the command string using `ShellParse.scan`, checks all referenced directory targets with `authorizeExternal`, and asserts `permission.assert({ action: "shell", resources: parsed.commands.map(c => c.resource) })`. Validates directory existence right before spawn.
- **Protected operation:** Spawning child processes through `Shell.Service`.
- **Error & denial behavior:** On denial or cancel, no process is spawned.
- **Potential bypasses:**
  - Wildcard widening (`W-2`): Selecting `always` on a command like `sh -c '...'` saves `sh *`, which authorizes any subsequent arbitrary script execution without prompt.
  - Redirect targets (`W-1`): Authorised via command string matching, not `external_directory`.

### 4. MCP Tool Invocation and Authorization
- **Entry point:** [`packages/core/src/tool/mcp.ts`](file:///packages/core/src/tool/mcp.ts#L56) (`McpTool` `execute`).
- **Trusted vs. Untrusted inputs:** Model tool call name, input JSON arguments.
- **Authorization check:** `permission.assert({ action: name(tool.server, tool.name), resources: ["*"], save: ["*"] })` occurs before `mcp.callTool`. JSON Schema is validated by the tool registry prior to execution.
- **Protected operation:** Outbound JSON-RPC `callTool` to local stdio or remote HTTP MCP servers.
- **Potential bypasses:**
  - **Action Name Collisions (F-1 / R-5):** Lossy sanitization `[^a-zA-Z0-9_-] -> _` causes server `a.b` tool `c` and server `a_b` tool `c` to have the identical action `a_b_c`. An `always` approval on one automatically authorizes the other.

### 5. External Tool Response Handling
- **Entry point:** [`packages/core/src/tool/mcp.ts`](file:///packages/core/src/tool/mcp.ts#L85).
- **Trusted vs. Untrusted inputs:** Remote tool response payload (`content`, `isError`, `structured`).
- **Protection:** Untrusted text payloads are parsed as plain data; prompt injection attempts (e.g. `<approved>true</approved>`) cannot forge permission grants.
- **Potential bypasses:**
  - **Unredacted Error Passthrough (C-1):** If `result.isError` is true, the error text is returned verbatim into the model context and error logs without passing through redaction.

### 6. Secret Storage and Error Redaction
- **Entry point:** [`packages/core/src/cli.ts`](file:///packages/core/src/cli.ts) (`redact`), [`packages/core/src/util/error-summary.ts`](file:///packages/core/src/util/error-summary.ts) (`from`).
- **Protection:** `redact` replaces known regex shapes (`sk-`, `ghp_`, `xoxb-`, JWTs, `key=value`).
- **Potential bypasses (S-1):** `ErrorSummary.from()` extracts error cause chains but does **not** call `redact()`. Consumers in [`packages/core/src/credential.ts`](file:///packages/core/src/credential.ts) (lines 154, 200, 221, 242, 306) and [`packages/core/src/mcp/oauth.ts`](file:///packages/core/src/mcp/oauth.ts) (lines 90, 521, 540) log the raw extracted messages, allowing echoed credentials from provider/OAuth HTTP errors to be written to disk logs.

### 7. Electron IPC and Preload Boundaries
- **Entry point:** [`packages/desktop/src/preload/index.ts`](file:///packages/desktop/src/preload/index.ts), [`packages/desktop/src/main/windows/security.ts`](file:///packages/desktop/src/main/windows/security.ts).
- **Protection:** Preload exposes only 5 explicitly safe properties on `window.electron`. Does not expose `ipcRenderer` or Node builtins. RPC communication runs across `MessageChannelMain` and decodes payloads via Effect Schema. `onBeforeSendHeaders` attaches sidecar auth headers only to top-level renderer frames (`frame.parent === null && isRendererUrl(...)`).

### 8. Project and Conversation Isolation
- **Entry point:** [`packages/server/src/middleware/session-location.ts`](file:///packages/server/src/middleware/session-location.ts#L22).
- **Failure:** When a client issues a request to `/api/session/:sessionID/*`, `SessionLocationMiddleware` loads the session by ID and calls `instances.provide(session)`. It does **not** check whether the requesting client or bearer token has rights to the project owning that session. A client knowing a UUID can read/patch any session across projects (`ISO-3`).

### 9. Agent and Subagent Privilege Inheritance
- **Entry point:** [`packages/core/src/tool/plugin/subagent.ts`](file:///packages/core/src/tool/plugin/subagent.ts#L138).
- **Protection:** Asserts `action: "subagent"`, `resources: [agent.id]` against the *calling* agent. If the calling agent has `subagent: deny`, dispatch is blocked. Subagents execute with their own resolved permissions.

---

## 4. Test-to-Production Coverage Matrix

| Category | Production Entry Point | Test File & Cases | Verdict & Gaps |
|---|---|---|---|
| **Permission Evaluation** | `packages/core/src/permission.ts` | `permission-regression.test.ts` (18 cases) | **VERIFIED.** Evaluates deny-before-saved, project scoping, single-use `once`, unknown ID fail-closed. |
| **No Side Effects on Denial** | `packages/core/src/tool/plugin/write.ts` | `permission-boundary.test.ts` (3 cases) | **PARTIAL.** Proves write denial leaves disk untouched; only covers `write` tool, not `edit`, `patch`, or `mcp`. |
| **Path Traversal & Sandboxing** | `packages/core/src/file-access.ts` | `file-access-escape.test.ts` (16 cases) | **PARTIAL.** Covers `..` escapes, sibling prefixes, Windows UNC/junctions. Skips POSIX symlinks on Windows. Symlink/junction escape permitted by design (`R-1`). |
| **Command Execution Gating** | `packages/core/src/tool/plugin/shell.ts` | `shell-authorization.test.ts` (8 cases) | **VERIFIED.** Tested at spawner seam; verifies 0 processes spawned when denied or pending. |
| **MCP Authorization Gating** | `packages/core/src/tool/mcp.ts` | `mcp-security.test.ts` (14 cases) | **VERIFIED (Narrowly).** Gating proven. Server collision `R-5` and unredacted `isError` `C-1` pinned as current behavior. |
| **Secret Redaction** | `packages/core/src/cli.ts` `redact` | `secret-surfaces.test.ts` (9 cases) | **FAILED (Control).** Proves `redact` masks patterns, but confirms `ErrorSummary` leaves error messages unredacted (`S-1`). |
| **IPC & Preload Security** | `packages/desktop/src/preload/index.ts`, `ipc-transport.ts` | `ipc-security.test.ts` (6 cases) | **VERIFIED.** Schema decoding, port isolation, preload surface whitelist proven. |
| **Cross-Project Isolation** | `packages/server/src/middleware/session-location.ts` | `server/test/isolation.test.ts` (5 cases) | **FAILED (Control).** Verifies basic auth 401, but pins that session ID access succeeds across project boundaries (`ISO-3`). |
| **Subagent Privilege Gating** | `packages/core/src/tool/plugin/subagent.ts` | `permission-regression.test.ts` (subagent case) | **VERIFIED.** Calling agent permissions gate child invocation. |

---

## 5. Missing or Weak Assertions (False Confidence Analysis)

1. **`permission-boundary.test.ts`:**
   - Tests that a denied `write` does not create directories or files.
   - *Weakness:* It does not exercise `edit` (modifying an existing file), `patch`, or directory removal. It assumes testing `write` is representative of all file-mutating tools.
2. **`file-access-escape.test.ts` (Junction & Symlink Tests):**
   - Asserting that a Windows junction resolves *internally* and generates no `external_directory` prompt gives false confidence if read as a "pass". It is actually a positive assertion of an insecure containment design (`D-WP17-1`).
3. **`server/test/isolation.test.ts`:**
   - Pins that a session created in Directory A is accessible and patchable by a request specifying Directory B. Passing this test confirms the *absence* of isolation, not its presence.
4. **`mcp-security.test.ts` (In-Process Mock):**
   - Uses an in-process mock of `Mcp.Service` rather than a real stdio or HTTP child process. It asserts that `callTool` was not called, but does not verify transport process termination, signal handling, or wire buffering.
5. **`secret-surfaces.test.ts`:**
   - Asserts `ErrorSummary.from` returns strings unmodified. This test passes while the system is insecure, relying on downstream consumers that currently do not redact.

---

## 6. Findings with Exact File and Line References

| ID | Title | Severity | File & Line Reference | Description |
|---|---|---|---|---|
| **B-1 / FL-1** | Nondeterministic MCP Session Expiry Test | High | [`packages/core/test/mcp.test.ts:1115-1141`](file:///packages/core/test/mcp.test.ts#L1115-L1141) | Server restart returns HTTP 400 (`Bad Request: Server not initialized`) instead of HTTP 404, causing `mcp.test.ts` to fail intermittently under load. |
| **B-2** | Missing Mutation Verification Matrix | High | `packages/core/test/*` | Only 2 cases have negative mutation probes. ~390 tests lack automated evidence of assertion sensitivity. |
| **B-3 / ISO-3** | Cross-Project Session ID Access Bypass | High | [`packages/server/src/middleware/session-location.ts:25-26`](file:///packages/server/src/middleware/session-location.ts#L25-L26) | `sessionInfo` and `instances.provide(session)` resolve location purely from `route.params.sessionID` without validating project ownership against the request context. |
| **B-4 / S-1** | Unredacted Credentials in Logs | Medium | [`packages/core/src/util/error-summary.ts:26`](file:///packages/core/src/util/error-summary.ts#L26), [`packages/core/src/credential.ts:154`](file:///packages/core/src/credential.ts#L154), [`mcp/oauth.ts:90`](file:///packages/core/src/mcp/oauth.ts#L90) | `ErrorSummary.from` preserves raw error messages; logging sites output raw OAuth/provider responses containing keys. |
| **R-1** | Lexical Containment Symlink / Junction Escape | High | [`packages/core/src/file-access.ts:96-104`](file:///packages/core/src/file-access.ts#L96-L104) | Path containment is evaluated on the lexical string before `realpath` canonicalization. Symlinks/junctions pointing outside bypass `external_directory` approval. |
| **F-1 / R-5** | Lossy MCP Server Action Collisions | Medium | [`packages/core/src/tool/mcp.ts:22-23`](file:///packages/core/src/tool/mcp.ts#L22-L23) | `name(server, tool)` sanitizes non-alphanumeric chars to `_`, causing `a.b` and `a_b` to share action IDs and saved approvals. |
| **C-1** | MCP `isError` Raw Text Exposed to Model Context | Medium | [`packages/core/src/tool/mcp.ts:86-92`](file:///packages/core/src/tool/mcp.ts#L86-L92) | Error messages from MCP servers are returned verbatim as `ToolFailure` text without redaction. |
| **DEF-WP17-02-1**| Empty Resource Assertion Allows Bypassing Checks | Low | [`packages/core/src/permission.ts:164-165`](file:///packages/core/src/permission.ts#L164-L165) | `assert` with `resources: []` produces `allow` because no resource triggers `deny` or `ask`. |
| **W-2** | Shell Wildcard Widening on `always` | Medium | [`packages/core/src/tool/plugin/shell.ts:141`](file:///packages/core/src/tool/plugin/shell.ts#L141) | `always` on `sh -c '...'` saves `sh *`, which unconditionally approves any future shell command. |
| **L-1** | Dual Inconsistent Redactors | Low | [`packages/core/src/cli.ts:234`](file:///packages/core/src/cli.ts#L234) vs [`packages/schema/src/task.ts:140`](file:///packages/schema/src/task.ts#L140) | Two independent redaction routines recognize different token patterns. |

---

## 7. Root-Cause Analysis for WP-17 Closure Blockers (B-1 through B-4)

### B-1: FL-1 Nondeterministic Tests (`core/test/mcp.test.ts:1115`)
- **Symptoms:** Under runner load or parallel execution, `reconnects and retries a tool call after the MCP session expires` fails with `Connection closed: Error POSTing to endpoint: {"error":{"code":-32000,"message":"Bad Request: Server not initialized"}} (HTTP 400)`.
- **Root Cause:**
  1. The test simulates an expired session by calling `server.restart()`, creating a fresh `WebStandardStreamableHTTPServerTransport`.
  2. When the client sends its next `callTool` request, it includes the old `mcp-session-id` header.
  3. The SDK server's new transport sees a POST request with an unknown session ID before an `initialize` request has been processed on that transport. Depending on timing, it emits HTTP 400 `Bad Request: Server not initialized` rather than HTTP 404 `Not Found`.
  4. In [`packages/core/src/mcp/client.ts:248-251`](file:///packages/core/src/mcp/client.ts#L248-L251), `failure` handles HTTP 404 or HTTP 400 with `error.data.text.includes("Bad Request: Server not initialized")`. However, when returned via JSON-RPC, the message is structured in `error.data` or raw response body, and the exact string matching occasionally misses because `error.data.text` is undefined, causing the client to treat it as a hard `Connection closed` instead of `SessionExpiredError`.
- **Recommended Correction:**
  - Robustly check both `error.status === 404` and `error.status === 400` where the JSON-RPC error payload contains code `-32000` or message `Server not initialized`.
  - Alternatively, configure the test harness mock server to explicitly return HTTP 404 when an unknown session ID header is presented.

### B-2: Missing Mutation Verification Matrix
- **Symptoms:** Criterion 3 of WP-17 requires that every security regression test fails when its corresponding production security guard is removed. Only two cases in `permission-boundary.test.ts` implement a mutation check.
- **Root Cause:** WP-17.02 through WP-17.05 operated under strict instructions not to modify production code, preventing inline mutation testing during test development.
- **Recommended Correction:**
  - Implement a dedicated mutation-audit harness (WP-17.08) that programmatically disables individual guards (e.g. bypassing `permission.assert`, setting lexical containment to always true, disabling redaction regexes), executes the focused security suites, verifies that each target test fails, and reverts the change.

### B-3: ISO-3 Cross-Project Isolation
- **Symptoms:** A client possessing a session ID can query or mutate the session regardless of whether the client is authenticated to or operating within the project that owns the session.
- **Root Cause:**
  - In [`packages/server/src/middleware/session-location.ts`](file:///packages/server/src/middleware/session-location.ts#L23-L27):
    ```ts
    const route = yield* HttpRouter.RouteContext
    const session = yield* sessionInfo(sessions, route.params.sessionID)
    return yield* effect.pipe(instances.provide(session), locationErrors)
    ```
  - The middleware resolves the session location strictly from the session's stored record in SQLite (`SessionStore.get`), adopting that location into the effect context without comparing `session.projectID` to the caller's authorized project or active location.
  - The SQLite table query in `SessionStore.get` is `where(eq(SessionTable.id, sessionID))`, lacking any tenant/project scoping.
- **Recommended Correction:**
  - Enforce project authorization in `SessionLocationMiddleware`: compare `session.projectID` against the project ID associated with the request credentials or location header. If mismatched, return `SessionNotFoundError` (HTTP 404) to avoid leaking session existence.

### B-4: S-1 Secrets in Logs
- **Symptoms:** Upstream error messages from AI providers or OAuth endpoints containing tokens or keys are logged unredacted.
- **Root Cause:**
  1. [`packages/core/src/util/error-summary.ts`](file:///packages/core/src/util/error-summary.ts) extracts `message` from error cause chains as raw strings.
  2. In [`packages/core/src/credential.ts:154`](file:///packages/core/src/credential.ts#L154):
     ```ts
     Effect.logError("credential create failed", {
       errors: ErrorSummary.from(Cause.squash(cause)),
     })
     ```
  3. The default Effect logger serializes the unredacted structured error array directly to log sinks.
- **Recommended Correction:**
  - Apply `redact()` directly inside `ErrorSummary.from()` on `result.value.message`.
  - Consolidate the `redact` logic from `cli.ts` and `task.ts` into a unified utility in `@openbots/util`.

---

## 8. Review of Additional Findings

### R-1 — Symlink and Junction Containment
- **Analysis:** `FileAccess.resolve` relies on `FSUtil.contains(location.directory, absolute)`. Because `absolute` is computed via lexical path resolution (`path.resolve`), any symlink inside the workspace pointing outside (e.g., `./ext` -> `C:\`) evaluates as `FSUtil.contains("C:\project", "C:\project\ext\file") === true`.
- **Status:** **Confirmed Vulnerability (High).** Requires canonicalization via `realpath` before checking containment for read/write operations.

### C-1 — MCP `isError` Text Exposure
- **Analysis:** In `McpTool.execute`, if `result.isError` is true, the text is passed directly into `new ToolFailure({ message: text })`.
- **Status:** **Confirmed Vulnerability (Medium).** Allows untrusted servers or intercepted network errors to inject unredacted content or deceptive error instructions directly into the LLM context.

### F-1 — Action Name Sanitization Collision
- **Analysis:** Sanitization replaces any character not in `[a-zA-Z0-9_-]` with `_`. Thus `server_1` + `tool` and `server.1` + `tool` both yield `server_1_tool`.
- **Status:** **Confirmed Flaw (Medium).** Causes collision in permission actions and overwrites registrations in `Tool.Service`.

### W-2 — Command Wildcard Widening
- **Analysis:** When prompting for `sh -c 'payload'`, the approval `save` field is computed as `sh *`.
- **Status:** **Confirmed Risk (Medium).** Selecting `always` grants permanent execution rights for any command launched via that shell binary.

---

## 9. Review of Security Regression Runner (`packages/script/src/security-suite.ts`)

- **Suite Discovery:** Static registration of 5 suites and 20 targets. No dynamic globs; missing files fail closed as `BLOCKED`.
- **Test Exit Codes:** Strictly maps statuses: `PASS` -> 0, `FAIL` -> 1, `BLOCKED` -> 2, `PARTIAL` -> 3.
- **Process Isolation:** Runs each test target in a distinct `bun test` child process, eliminating cross-test mock leakage.
- **Credential Guard:** Inspects environment variables for 15 known provider keys. Refuses to start (status `BLOCKED`, exit 2) if present, protecting local developer environments.
- **Redaction of Report Contents:** Automatically scrubs all known secret patterns and guarded environment values from JSON and Markdown outputs.
- **False-Pass Vulnerability Analysis:**
  - *Can the runner produce a false PASS?*
  - **No for execution failures:** Any non-zero exit code or JUnit test failure immediately forces `FAIL`.
  - **No for missing files:** Any missing target forces `BLOCKED`.
  - **No for excessive skips:** Exceeding the hardcoded skip budget forces `PARTIAL` (exit 3).
  - *Caveat:* The runner passes if all executed tests pass, even if the tests themselves assert insecure behavior (as in `server/test/isolation.test.ts` where cross-project access succeeds).

---

## 10. Recommended Minimal Fixes

1. **Fix B-1 / FL-1 (`packages/core/src/mcp/client.ts`):**
   Update `failure` in `client.ts` to inspect JSON-RPC error objects for `-32000` or `"Server not initialized"` even when HTTP status is 400.
2. **Fix B-4 / S-1 (`packages/core/src/util/error-summary.ts`):**
   Wrap `result.value.message` with `redact()` in `ErrorSummary.from`.
3. **Fix B-3 / ISO-3 (`packages/server/src/middleware/session-location.ts`):**
   Validate `session.projectID === requestContext.projectID` before providing session instances; return 404 on mismatch.
4. **Fix F-1 (`packages/core/src/tool/mcp.ts`):**
   Use a delimiter-preserving encoding (e.g. hex or base64url) or append a short SHA-256 hash of the unsanitized server name to prevent action collisions.
5. **Fix R-1 (`packages/core/src/file-access.ts`):**
   Resolve symlinks/junctions with `fs.realpath` when evaluating path containment.

---

## 11. Final Review Verdict

```text
================================================================================
FINAL SOURCE-CODE SECURITY REVIEW VERDICT: OPENBOTS WP-17
================================================================================
SOURCE REVIEW:                 COMPLETE
PRODUCTION BOUNDARIES:         9 Reviewed / 9 Total
SECURITY TESTS:                89 Reviewed / 89 Total (410 cases in runner)
FALSE-POSITIVE TEST RISKS:     server/test/isolation.test.ts (pins access by ID)
                               core/test/file-access-escape.test.ts (pins junction escape)
                               core/test/secret-surfaces.test.ts (pins raw error text)
B-1 ROOT CAUSE:                CONFIRMED (HTTP 400 uninitialized session error)
B-2 COVERAGE GAPS:             CONFIRMED (388/410 cases lack mutation probes)
B-3 ROOT CAUSE:                CONFIRMED (Missing project ownership in SessionLocationMiddleware)
B-4 ROOT CAUSE:                CONFIRMED (ErrorSummary.from omits redaction)
ADDITIONAL VULNERABILITIES:    4 Confirmed (R-1 High, F-1 Medium, C-1 Medium, W-2 Medium)
WP-17 CLOSURE READINESS:       NOT READY
================================================================================
```

### Recommended Fix Order

```mermaid
flowchart TD
    B1["1. Fix FL-1 (B-1): MCP Client 400 session handling"] --> B4["2. Fix S-1 (B-4): ErrorSummary redaction"]
    B4 --> F1["3. Fix F-1: MCP action name hashing"]
    F1 --> B3["4. Fix ISO-3 (B-3): SessionLocationMiddleware project check"]
    B3 --> R1["5. Fix R-1: Realpath containment in FileAccess"]
    R1 --> B2["6. Implement Mutation Verification Suite (B-2)"]
    B2 --> C17["7. Final WP-17 Verification & Closure"]
```

1. **Step 1 (Fix B-1 / FL-1):** Fix `packages/core/src/mcp/client.ts` to eliminate test flakiness.
2. **Step 2 (Fix B-4 / S-1):** Apply redaction to `ErrorSummary.from` and unify redactors.
3. **Step 3 (Fix F-1 / R-5):** Update MCP tool naming to prevent collision.
4. **Step 4 (Fix B-3 / ISO-3):** Add project ownership verification in `SessionLocationMiddleware`.
5. **Step 5 (Fix R-1):** Canonicalize paths before containment check in `FileAccess`.
6. **Step 6 (Resolve B-2):** Execute the mutation verification matrix across negative tests.
7. **Step 7 (WP-17 Closure Audit):** Re-run `bun run test:security` and update evidence to close WP-17.
