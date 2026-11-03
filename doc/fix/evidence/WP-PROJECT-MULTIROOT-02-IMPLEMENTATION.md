# WP-PROJECT-MULTIROOT-02 — Multi-Root Agent Workspace Integration

**Repository:** `D:\app\proj\openbots-dev`
**Date:** 2026-10-29
**Branch / HEAD:** `main` @ `de084eaa6f6de4f9c9c879da79de0087933bf0d2`
**Mode:** Investigation + one added test. No production source, tool, permission, MCP or schema change.
**Platform:** Windows 11 Home `10.0.26300`, Bun `1.4.4`, package version `2.1.4`.

**IMPLEMENTATION: PARTIAL (verification complete, one coverage gap closed) · MULTI-ROOT AGENT PATH: PRE-EXISTING AND VERIFIED · MCP BLOCKED**

> Scope note: §2 gates broader agent reach on ISO-3. **Project authorization (Phase B) does not exist** — no `WP-17-ISO3-02B` evidence, no `authorizeProject`/`authorizeSession`. So this phase added **no** file-reading, editing, execution or MCP capability. What it did was verify the agent path that already exists, and close one test gap.

---

## 1. Repository state

| Item | Value |
| --- | --- |
| Branch | `main` |
| HEAD | `de084ea` (owner commit `chnages`, which also captured the Phase 01 paths) |
| Working tree on entry | One untracked evidence document (`WP-PROJECT-MULTIROOT-01`), preserved |
| Paths this phase changed | `packages/core/test/project-folders.test.ts` (one added case), this document |

Nothing was reset, stashed, cleaned, committed, pushed or switched.

## 2. Prerequisite verification (§2)

| # | Prerequisite | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Project V2 supports multiple roots | **PASS** | `core/src/project-v2.ts` — `roots` array + `default_root`; `project-v2-roots.test.ts` (12 cases) |
| 2 | Folder associations persist | **PASS** | `project-v2-roots.test.ts:279` — three roots survive a database reopen in stored order |
| 3 | Conversations keep authoritative ownership | **PASS** | `session_v2.project_v2_id`; sessions keep their own `location.directory` |
| 4 | **Project authorization enforced** | **FAIL — absent** | no `authorizeProject` / `authorizeSession`; `server/src/middleware/session-location.ts` still resolves a session without comparing it to the caller |
| 5 | Canonical containment enforced | **PASS** | `file-access.ts` `canonical()` + `inside()` classify the resolved target (R-1); `file-access-escape.test.ts` |
| 6 | Existing tool permissions active | **PASS** | `Permission.assert` in every tool; folder-scoped `external_directory` for mutations |
| 7 | Folder removal revokes future access | **PASS** | `ProjectRoots.forSession` re-reads stored state per call; `project-folders.test.ts` case 14 |
| 8 | Request-scoped authorization on execution paths | **PARTIAL** | Phase A provides `ServerAuth.RequestAuthorization` per HTTP request; **tool execution does not consume it** (that is Phase B) |

**Consequence:** item 4 failing and item 8 being partial means the mandatory gate applies. No capability was broadened; the only change is a test.

## 3. Agent workspace context (§4, §5)

Built in `core/src/session/runner/llm.ts:235-248` from the **stored project row loaded for that step**, and rendered by `session/runner/project-folders-prompt.ts`:

```text
<project_folders>
This project has N source folders. Paths are absolute and all of them belong to this project;
the primary folder is the default working directory. Search tools accept scope "project" to
cover every folder.
- C:\...\Screenshots 1 (primary)
- D:\app\proj\Splitvia\backend
</project_folders>
```

| Requirement | Status |
| --- | --- |
| Every authorized root present | PASS — one line per stored root |
| Primary identified | PASS — `(primary)` suffix from `defaultRoot` |
| Unauthorized roots excluded | PASS — the block is built from the session's own project row, never from the request |
| Low token cost / no full repeat | PASS — omitted entirely for single-folder projects (`roots.length <= 1`), otherwise one line per root in a stable system prefix |
| Updates when associations change | PASS — re-read each step, so an edit applies from the next step |
| Prompt is not the boundary | PASS — every tool re-resolves from stored state (`ProjectRoots.forSession`), so a stale or injected instruction cannot grant a folder |

No second source of truth exists: `project-roots.ts` is the only resolver, and it is consumed by `FileAccess`, `glob`, `grep`, `search-targets` and the prompt builder.

## 4. Multi-root discovery, grep and glob (§6, §7)

`core/src/tool/search-targets.ts` decides the directory set:

- an explicit `path` always wins, so `scope: "project"` can never widen a request that named its own folder;
- otherwise `scope: "project"` resolves the session's folders through `FileAccess.resolve` and reduces them with `ProjectRoots.outermost` (a nested folder is not traversed twice, and no valid file is excluded);
- `scope` defaults to `"location"`, so a search is not silently whole-project; the tool descriptions and the prompt both state this.

Both tools then run one bounded `ripgrep` per root, sharing a single result budget (`remaining`), with the existing timeout and truncation behaviour, and report paths resolved against the working directory so a result from another folder stays attributable by its absolute path.

| Requirement | Status |
| --- | --- |
| Search every authorized root | PASS — `project-folders.test.ts` 16, 17 |
| Respect ignore rules and limits | PASS — existing `FileSystem` limits; case 19 bounds a whole-project search |
| No duplicate results / no double traversal | PASS — `outermost`; case 24 |
| Missing folder does not fail the search | PASS — case 20 |
| Explicit path beats project scope | PASS — case 18 |
| Unauthorized roots never searched | PASS — case 7 (another project's folder is external) |
| Cancellation | PASS by construction — the search runs inside the tool's interruptible effect; **no dedicated cancellation test was added** |

## 5. File read and write (§8, §9)

`FileAccess.resolve` has three internal outcomes:

1. inside `location.directory` (or the legacy worktree) → internal, no approval;
2. inside a **project root** → internal for reads, and carries a folder-scoped `writeApproval` (`external_directory`, resource `folder/*`) so a **mutation** needs an explicit approval naming that folder;
3. anything else → external, approval required.

`authorizeRead` runs the read permission gate and calls `authorizeExternal` only when the target is external, so reading a secondary root is allowed without a folder approval while writing to it is not. Approvals are re-resolved at approval time (H5-1), so a folder removed between request and approval fails closed.

| Requirement | Status | Evidence |
| --- | --- | --- |
| Read across roots | **PASS** | cases 3, 4 |
| Write requires folder approval | **PASS** | cases 5, 21 (denied writes nothing), 22 (allowed after approval) |
| Containment / traversal / junction | **PASS** | cases 7, 8, 15, 25; `file-access-escape.test.ts` |
| Cross-project read/write refused | **PASS** | case 7 (folder-scoped, external) |
| **New mutation capability added** | **NONE** — no source change | — |

**Not claimed:** read/write on macOS, and any write path outside the tested host.

## 6. Conversation switching (§10) — the gap closed

No test proved that two conversations in different projects resolve disjoint folder sets. `ProjectRoots.forSession` has no cache, so this holds by construction — but "by construction" is not evidence, and the failure mode (one project's roots leaking into another conversation) is exactly the ISO-3 class of defect.

Added `project-folders.test.ts` case 29: two seeded projects, one session each, resolution interleaved in both directions. It asserts each session gets its own project id and its own folder list, a repeated call is unchanged, and the foreign session's set does not contain any of the first project's roots.

**29 pass / 0 fail** for that file after the addition.

## 7. Consumer coverage matrix (§3, §12)

| Consumer | Implementation | Multi-root | Verified | Blocker / note |
| --- | --- | --- | --- | --- |
| Workspace resolution | `core/src/project-roots.ts` | **Yes** | **Pass** | single resolver, fail-closed |
| Agent prompt / context | `session/runner/project-folders-prompt.ts`, `llm.ts:235` | **Yes** | **Pass** | cases 27, 28; informational only |
| Conversation creation / ownership | `session_v2.project_v2_id` | **Yes** | **Pass** | one project per session; no per-folder session |
| Session restoration | stored row → resolver | **Yes** | **Pass** | nothing cached across restarts |
| File listing | `glob` (no dedicated list tool) | **Yes** | **Pass** | `**` patterns; no `list` tool exists |
| Glob | `tool/plugin/glob.ts` + `SearchTargets` | **Yes** | **Pass** | cases 16, 18, 19, 24 |
| Grep / code search | `tool/plugin/grep.ts` + `SearchTargets` | **Yes** | **Pass** | cases 17, 20, 23 |
| File read | `tool/plugin/read.ts` → `authorizeRead` | **Yes** | **Pass** | cases 3, 4 |
| File write / edit / patch | `write.ts`, `edit.ts`, `patch.ts` → `authorizeMutation` | **Yes, approval-gated** | **Pass** | cases 5, 21, 22 |
| Terminal | `tool/plugin/shell.ts` | **One authorized cwd** | **Pass with caveat** | case 26; post-approval reach is **W-1** (pre-existing) |
| Subagents | `session.ts:313-320` inheritance | **Yes** | **Pass** | case 13 |
| MCP | `mcp/client.ts:221` | **No** | **Blocked** | advertises exactly one root (`location.directory`); **N-4 / F5-3** + ISO-3 gate |
| Browser file upload | `plugin-browser/src/tools.ts:27` | **No** | **Blocked** | resolves against `location.directory` only (carried from Phase 01) |
| Cross-project isolation | not implemented | **n/a** | **Blocked** | ISO-3 Phase B |

## 8. Folder removal revocation (§11)

`ProjectRoots.forSession` reads the session row and then the project row on **every** call, so a saved removal applies to the next tool call with no invalidation step to forget. Case 14 covers the resolver and file access after removal; Phase 01's extended reopen test covers the persisted association. Existing conversation history is untouched because nothing rewrites session rows on project edit, and `project-v2.ts` refuses to remove a folder that a conversation still lives in — so "removed" cannot strand a session.

## 9. Performance (§13)

No new measurement was taken in this phase, and none is claimed. The design bounds are structural rather than benchmarked here:

- **Lazy** — no workspace scan at startup or on project switch; roots are read as rows, not walked.
- **Bounded** — one `ripgrep` per root, sharing one result budget (`remaining`), plus the existing per-search timeout; case 19.
- **Deduplicated** — `outermost` prevents traversing a nested root twice; case 24.
- **No prompt bulk** — one line per root, omitted for single-folder projects, in a stable prefix so the provider cache still applies.
- **No duplicate indexing** — there is no index; searches and reads hit the filesystem directly.

The earlier WP-17A.06 measurement (process tree 946 MB, `PATCH /api/project-v2/:id` 3–7 ms) stands as the only recorded figure; the 4 GB target remains **NOT VERIFIED**.

## 10. Verification

| Check | Command | Result |
| --- | --- | --- |
| Focused multi-root + tool suites | `cd packages/core && bun test ./test/{project-folders,project-folders-security,project-v2-roots,file-access,file-access-escape,tool-search,tool-subagent,tool-shell}.test.ts` | **156 pass / 65 skip / 0 fail**, 526 assertions (51.9 s) |
| New case in isolation | `bun test ./test/project-folders.test.ts` | **29 pass / 0 fail** |
| Typecheck | `cd packages/core && bun run typecheck` | **no errors in 1,703 files** |
| Lint | `bunx oxlint packages/core/test/project-folders.test.ts` | **0 findings** |

The 65 skips are the pre-existing platform-conditional shell/PTY cases (zsh-only and POSIX-signal expectations), not tests disabled by this phase.

**Not run:** no Electron or TUI launch, no provider-backed agent run, no macOS pass, no packaging.

## 11. Remaining blockers

1. **ISO-3 project authorization (Phase B) absent.** A caller holding the owner credential still reaches any project's sessions, and therefore its folders. Multi-root folder scoping is precise; the caller-to-project boundary is the missing half.
2. **MCP advertises one root** (`N-4 / F5-3`). Requires the MCP boundary decision; not widened here.
3. **Browser file upload is single-root** (`plugin-browser/src/tools.ts:27`).
4. **No dedicated file-listing tool**; `glob` covers listing.
5. **Terminal post-approval reach (W-1)** unchanged.
6. **No cancellation test** for multi-root search (behaviour is interruptible by construction).
7. **Electron runtime and macOS not verified** in this phase.

## 12. Final report

```text
================================================================================
WP-PROJECT-MULTIROOT-02 — IMPLEMENTATION REPORT
================================================================================
IMPLEMENTATION:              PARTIAL (verification + one test gap closed)
PHASE 01 PREREQUISITE:       PASS
ISO-3 AUTHORIZATION:         BLOCKED (Phase A identity only; Phase B absent)
AGENT WORKSPACE CONTEXT:     PASS (all roots, primary marked, per-step, compact)
MULTI-ROOT DISCOVERY:        PASS
MULTI-ROOT GREP/GLOB:        PASS (per-root, shared budget, attributable paths)
FILE READ AUTHORIZATION:     PASS
FILE WRITE AUTHORIZATION:    PASS (folder-scoped approval, zero side effects on denial)
CONVERSATION ISOLATION:      PASS (new case 29; resolver has no cross-session state)
FOLDER REMOVAL REVOCATION:   PASS
TERMINAL INTEGRATION:        PASS with caveat (W-1 post-approval reach)
MCP INTEGRATION:             BLOCKED (single root; N-4/F5-3)
SUBAGENT INTEGRATION:        PASS (parent project enforced)
ELECTRON RUNTIME:            NOT VERIFIED
FOCUSED TESTS:               156 passed / 0 failed / 65 skipped (pre-existing)
TYPECHECK:                   PASS (1,703 files)
LINT:                        PASS (0 findings on the changed test)
FILES CHANGED:               packages/core/test/project-folders.test.ts
                             doc/fix/evidence/WP-PROJECT-MULTIROOT-02-IMPLEMENTATION.md (new)
REMAINING BLOCKERS:          ISO-3 Phase B absent; MCP single-root; browser upload
                             single-root; no dedicated listing tool; W-1; no macOS run
================================================================================
```

**Three statements this report will not soften:**

1. **The agent path was already multi-root.** The deliverable is evidence, not new capability — and no capability was widened while project authorization is missing.
2. **Prompt text is not the boundary.** The block is a hint; every tool re-derives the folder set from stored state, which is what makes a stale prompt harmless.
3. **MCP and cross-project isolation remain the two real gaps** — one blocked on a product decision, one on Phase B.

**STOP.** No other work package was started.
