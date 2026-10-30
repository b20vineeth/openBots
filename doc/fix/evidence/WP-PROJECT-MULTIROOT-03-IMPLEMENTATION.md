# WP-PROJECT-MULTIROOT-03 — Multi-Root Agent Execution & Tool Integration

**Verdict: BLOCKED at the §2 prerequisite gate.** Prerequisites 3 (cross-project session
isolation) and 6 (trusted caller/project context for tool execution) do not hold, because
WP-17-ISO3-02B and 02C were never implemented — only Phase 02A (caller identity) exists. Per
§2 the work stopped before any production execution change. This document is the read-only
investigation §3 asks for, plus verification of the execution controls that *do* exist today.

No production source file was modified in this work package.

## 1. Repository state

| Item | Value |
| --- | --- |
| Branch | `main` |
| HEAD | `de084ea chnages` |
| Working tree | clean except pre-existing Phase 01/02 artifacts (see below) |

```
 M packages/core/test/project-folders.test.ts        (Phase 02, case 29)
?? doc/fix/evidence/WP-PROJECT-MULTIROOT-01-IMPLEMENTATION.md
?? doc/fix/evidence/WP-PROJECT-MULTIROOT-02-IMPLEMENTATION.md
```

No reset, stash, clean, commit, push or branch switch was performed. Both earlier phases'
changes were preserved untouched.

## 2. Prerequisite verification (§2)

| # | Prerequisite | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Multi-root project persistence | **PASS** | `project_v2.roots` + `default_root`; WP-PROJECT-MULTIROOT-01 |
| 2 | Agent context resolves all authorized roots | **PASS** | `session/runner/project-folders-prompt.ts`; `tool/search-targets.ts`; WP-PROJECT-MULTIROOT-02 |
| 3 | Cross-project session isolation | **FAIL** | no session-ownership check on the HTTP boundary — §2.1 |
| 4 | File read authorization verified | **PASS** | `file-access.ts` resolves against stored roots; cases 7, 8, 22 |
| 5 | Folder removal invalidates access | **PASS** | case 14; no cache in `ProjectRoots.forSession` |
| 6 | Trusted caller/project context for tools | **FAIL** | `Tool.Context` carries no authenticated principal — §2.2 |
| 7 | File-write and shell approvals effective | **PASS** | `authorizeMutation` in `edit`/`patch`/`write`; `permission.assert` + `authorizeExternal` in `shell` |

### 2.1 Prerequisite 3 — why it fails

`packages/server/src/middleware/authorization.ts` and `packages/protocol/src/middleware/authorization.ts`
carry a single service with one middleware: it validates the bearer credential (owner password,
or a v2 paired-device token from Phase 02A). There is no `authorizeProject`, no `authorizeSession`,
and `packages/server/src/middleware/session-location.ts` resolves a session ID to a location
without ever asking whether the caller may address that session.

Consequently any holder of the owner credential — including a local process that reads the
credential file, which §4 of the decision record explicitly names as a known limitation — can
`GET` any session by ID and therefore reach any project's folders. Multi-root folder scoping is
precise *within* a session; it is not caller-scoped. That is exactly the ISO-3 defect class this
phase would otherwise widen.

### 2.2 Prerequisite 6 — why it fails

The execution context a tool receives is:

```ts
Tool.Context = { sessionID, agent, messageID, id, directory, … }
```

The project of an execution is *derived* — `ProjectRoots.forSession(sessionID)` reads the session
row, then that session's `projectV2ID`, then the project row. That derivation is trustworthy as
data flow, but it is not an authorization decision: it answers "which project does this session
belong to", never "is this caller allowed to act on this session". Since §4 requires project
identity and session ownership to be *server-verified*, and neither is, broadening execution
across roots would add reach to a boundary that does not yet exist.

## 3. Consumer inventory (§3)

| Component | Location |
| --- | --- |
| Execution coordinator | `packages/core/src/session/execution.ts` (process-global, session-ID based; `session/execution/restart.ts` for recovery) |
| Tool registry | `packages/core/src/tool.ts` — plugins register through `ctx.tool.transform`; per-session filtering happens in each plugin's `execute.before`/context hook |
| Permission evaluation | `packages/core/src/permission.ts` (`Permission.assert`, `Permission.evaluate`) |
| Terminal / shell | `packages/core/src/tool/plugin/shell.ts` + `packages/core/src/shell.ts` |
| File edit / write / patch | `tool/plugin/edit.ts`, `tool/plugin/write.ts`, `tool/plugin/patch.ts` |
| Subagents | `tool/plugin/subagent.ts` |
| MCP client / discovery | `packages/core/src/mcp/client.ts`, `packages/core/src/tool/mcp.ts` |
| Project workspace resolver | `packages/core/src/project-roots.ts`, `packages/core/src/file-access.ts`, `packages/core/src/tool/search-targets.ts` |
| Session/project authorization | `packages/server/src/middleware/authorization.ts` — **credential only**, no session or project scope |
| Task cancellation | `SessionExecution.interrupt`, `Job.Service.cancel` |

There is no separate "execution workspace" object, and this phase deliberately did not add one:
a second source of folder permissions is the thing §4 forbids.

## 4. Multi-root execution architecture as built (§4, §5)

The `ExecutionWorkspace` of §4 already exists, expressed as derived state rather than a new type:

- **Session location** — `Location.directory`, the folder the session was created in. This is the
  primary root and the default working directory where a single cwd is required.
- **Authorized roots** — `ProjectRoots.forSession(sessionID)` returns the stored `roots` in stored
  order plus a `primary` flag. It reads both halves from the database on every call, with no cache,
  so a request, a tool argument or a model answer cannot add a folder, and a removal takes effect
  on the next call.
- **Per-target ownership** — `FileAccess.resolve(path, context)` sets `target.root` to the
  associated folder that owns the path (most specific match, so a nested folder keeps its identity)
  and leaves it undefined for anything else. Reads, searches and mutations all go through this one
  function.

The agent is told about the set in `session/runner/project-folders-prompt.ts`, re-rendered from the
stored project row on every step (`session/runner/llm.ts:247`). It is a hint, not the boundary:
every tool re-derives the set itself.

Cross-root planning (§7) therefore needs no new mechanism — one tool call per root, absolute paths
in results, and results keep their originating folder because `grep`/`glob` report
location-relative paths that resolve back to an absolute path under a specific root.

## 5. Terminal working-directory behaviour (§6)

A process has one cwd, and the implementation keeps it that way.

| Step | Behaviour |
| --- | --- |
| Default cwd | `packages/core/src/shell.ts:275` — `input.cwd ?? location.directory`, i.e. the primary root |
| Explicit cwd | `shell.ts` tool `prepare` resolves it through `FileAccess.resolve` and overwrites `invocation.cwd` with the canonical absolute path |
| Associated root | resolves to `target.root`, no `externalDirectory` → no extra approval; the command-level `permission.assert` remains the gate |
| Unauthorized path | `externalDirectory` set → `authorizeExternal` requires approval before spawn |
| Directories named *inside* the command | every directory the parser finds is resolved and approved individually, so `cd`/argument paths cannot smuggle a foreign folder past the workdir check |
| Immediately before spawn | `Environment.typeFollowing` re-validates the directory — "approval can outlive the directory" |

Case 26 pins this: resolving `backend` from a session in `app` yields `root === backend` with **no**
`external_directory` assertion, while a path outside every folder yields an
`externalDirectory`. The comment there states the design intent explicitly: "Command approval
remains the gate for running there; no folder-wide write grant is implied."

Selecting `backend` as cwd does not change the project's primary root, and no command is ever
dispatched to every folder.

## 6. File mutation authorisation (§8)

`edit`, `write` and `patch` all call `FileAccess.authorizeMutation`, which approves any target
carrying either an `externalDirectory` **or** a `writeApproval`. An associated folder gets a
folder-scoped `writeApproval` — so a source folder is excludable from the location boundary for
reads and searches without that association authorising writes. Reads skip the external gate via
`authorizeRead`; mutations never do.

That is the multi-root write boundary: project membership is not blanket write approval, and each
file in a different root is approved against its own folder. Nothing was relaxed here, and no
change was made.

## 7. Subagent inheritance (§9)

- **Context** — the child session is created with the parent's directory and `parentID`; it has no
  parameter for a project or a folder. It inherits the parent's project because it inherits the
  parent's location, not because anything is copied.
- **No project switching** — continuing an existing child requires
  `existing.parentID === context.sessionID`, otherwise the call fails with
  "is not a child of the current session".
- **No privilege escalation** — spawning asserts permission on the agent id first, and the child's
  available tools are filtered by the agent's own `permissions` (`Permission.evaluate`). A subagent
  cannot hand itself write, and a tool cannot be enabled for a child that its agent definition denies.
- **Cancellation** — a foreground child is awaited via
  `jobs.block(...).onInterrupt(() => Effect.all([sessions.interrupt(child.id), jobs.cancel(child.id)]))`,
  so interrupting the parent propagates. Backgrounded children (`background: true`, admitted with
  `resume: false`) deliberately outlive the tool call; they are job-tracked and notify on completion,
  so this is bounded, resumable work rather than an orphan.
- **Depth** — bounded by `experimental.subagent_depth` (default 1).

The remaining gap is not inheritance, it is the same missing piece as everywhere else: because the
parent session was never proven to belong to the caller, the child's inherited project is inherited
from an unverified parent.

## 8. MCP integration status (§10) — BLOCKED

Verified independently of the WP-17 report: `packages/core/src/mcp/client.ts` registers

```ts
client.setRequestHandler("roots/list", () => ({ roots: [{ uri: pathToFileURL(directory).href }] }))
```

Exactly one root, always the session location. The negotiation comment notes roots are deprecated
as of the 2026-07-28 protocol era and this path serves legacy servers only.

Advertising the full root set would hand third-party servers filesystem capability that (a) the
product has not decided to grant (N-4 / F5-3 remain open) and (b) the server cannot scope to a
caller, since prerequisite 3 fails. Per §10 this integration is **BLOCKED pending a separate
architecture decision**; it was not touched. MCP tool invocations keep their own approval gates,
which this phase neither inspected in depth nor changed.

## 9. Folder removal during execution (§12)

| Question | Answer |
| --- | --- |
| Does a new operation targeting a removed root get denied? | **Yes.** Case 14 — "removing a folder revokes it on the next request" — resolves the removed folder again and gets `externalDirectory`. No cache exists to go stale. |
| Does the model still see the removed folder? | **No.** The prompt is rebuilt from the project row each step. |
| Does the physical directory change? | **No.** Phase 01 asserts it survives on disk. |
| Are already-running operations stopped? | **No.** `SessionExecution.interrupt` is driven by the user or shutdown; there is no revocation-triggered cancellation. An in-flight tool call keeps the authority it started with and its result returns to its own session. |

The last row is a real limitation, stated rather than papered over: new work is denied, existing
work is not revoked mid-flight.

## 10. Cancellation (§11)

- `SessionExecution.interrupt(sessionID)` is process-global and session-targeted; idle or locally
  unowned sessions are a no-op; operator API rejects unknown sessions.
- Foreground subagents cancel with their parent (§7); background ones are job-tracked.
- Shell jobs are cancellable through `Job.Service`; shell process cleanup is covered by
  `shell-cleanup.test.ts` and `shell-retention.test.ts` (POSIX-only cases skip on this host).
- No unbounded background execution was introduced: nothing in this phase adds a background path.
- Not verified in this phase: late-result rejection across a project switch, and revocation during
  an in-flight shell command. Both need prerequisite 3 to be meaningful.

## 11. Tool authorisation coverage matrix

| Capability | Multi-root aware | Verified | Status |
| --- | --- | --- | --- |
| Agent context (folder list) | Yes | Pass | every step, from stored state |
| File discovery / `glob` | Yes | Pass | one bounded search per outermost root |
| Text / code search (`grep`) | Yes | Pass | shared budget, absolute results |
| File read | Yes | Pass | associated root internal; foreign folder external (case 7) |
| File edit / write / patch | Yes | Pass | per-folder `writeApproval`, not blanket |
| Terminal cwd selection | Yes | Pass (resolver) | real spawn only via command permission |
| Subagent inheritance | Yes | Pass | child inherits location; cannot name a project |
| Cancellation | Yes | Pass (unit) | parent→child propagation; no revocation cancel |
| MCP roots | **No** | Blocked | one root; needs product decision + enforcement |
| Trusted caller → project | **No** | Blocked | ISO-3 Phase 02B/02C absent |
| Removed-root revocation (in-flight) | **No** | Blocked | new work denied; running work not revoked |

## 12. Performance (§14)

No new dependency, no new background service, no index. The bounds are structural and unchanged
from Phase 02: one ripgrep process per outermost root sharing a single result budget, no
whole-project rescan on project switch, and one indexed project-row read per tool call (not per
file). The recorded 4 GB target remains **NOT VERIFIED** — no measurement was taken in this phase
and none is claimed.

## 13. Verification

Command (from `packages/core`, exit status preserved with `pipefail`):

```
bun test test/tool-shell.test.ts test/shell-authorization.test.ts test/tool-subagent.test.ts \
  test/subagent-lifetime.test.ts test/permission-boundary.test.ts test/mcp-security.test.ts \
  test/session-execution.test.ts test/tool-patch.test.ts test/tool-write.test.ts \
  test/patch.test.ts
```

| Check | Result |
| --- | --- |
| Focused execution suites (10 files) | **215 pass / 63 skip / 0 fail**, 758 assertions, 38.18 s, exit 0 |
| `bun typecheck` (core) | no type errors in **1,703 files**, exit 0 |
| Lint | not run — no source file changed this phase |

The 63 skips are the pre-existing zsh / POSIX-signal cases (legacy `zsh` shell-syntax parity,
SIGTERM escalation) that skip on this Windows host. They are not tests this phase disabled.

## 14. Remaining blockers

1. **Cross-project session isolation (ISO-3 Phase 02B)** — no session-ownership check on any HTTP
   route. This is the single blocker behind most of this phase's BLOCKED rows.
2. **Trusted caller/project context (ISO-3 Phase 02C)** — `Tool.Context` carries no verified
   principal; project is derived from an unverified session.
3. **MCP multi-root** — one advertised root; requires a separate decision (N-4 / F5-3) plus (1).
4. **Revocation of in-flight work** — removal denies new calls only; there is no policy for
   cancelling or re-validating a running tool call.
5. **Electron runtime / macOS** — not verified this phase.

## 15. Final report

- IMPLEMENTATION: **BLOCKED** (gate held; no production change made)
- PHASE 01: **PASS**
- PHASE 02: **PASS**
- ISO-3 AUTHORIZATION: **BLOCKED**
- MULTI-ROOT AGENT EXECUTION: **BLOCKED** (exists and verified within a session; not caller-scoped)
- TERMINAL ROOT SELECTION: **PASS**
- FILE MUTATION SECURITY: **PASS**
- SUBAGENT AUTHORIZATION: **PASS**
- MCP MULTI-ROOT SUPPORT: **BLOCKED**
- PROJECT SWITCH ISOLATION: **PASS** (folder sets); **BLOCKED** (caller→session)
- FOLDER REMOVAL REVOCATION: **PASS** (new operations) / not implemented for in-flight work
- CANCELLATION: **PASS** (unit-level)
- ELECTRON RUNTIME: **NOT VERIFIED**
- FOCUSED TESTS: **215 passed / 0 failed / 63 skipped**
- TYPECHECK: **PASS**
- LINT: **NOT RUN** (no source changed)
- FILES CHANGED: this document only
- REMAINING BLOCKERS: items 1–5 above
- ISO-3 STATUS: **OPEN**
- WP-17A RELEASE STATUS: **NOT READY**

**Stopped here.** Phase 04 was not started.
