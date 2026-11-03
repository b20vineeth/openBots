# WP-17.FIX — Security Blocker Closure

**Repository:** `D:/app/proj/openbots-dev`
**Date:** 2026-10-29
**Branch / HEAD:** `main` @ `2c90427`
**Working tree:** 50 dirty paths on entry (the WP-17A.02–17A.09 set, the unrelated `@openbots` → `@openbots`
rename sweep, and the four paths this phase touches), none reset, stashed, cleaned, committed or switched.
**Mode:** read-only verification of six findings plus **one** bounded remediation.
**Platform:** Windows 11 Home `10.0.26300`, Bun `1.4.4`.

**STATUS: PASS for the selected finding (R-1, containment). ISO-3 stays BLOCKED and still gates release.**

---

## 1. Verified finding inventory

Each row was re-checked against current source and current tests in this phase; none is carried over on the
strength of an earlier report.

| Finding | Concern | What current source does | Classification |
| --- | --- | --- | --- |
| **ISO-3** | Cross-project session access via a known session id | `server/src/middleware/session-location.ts:25–26` resolves the session from `route.params.sessionID` and calls `instances.provide(session)`; `auth.ts` is a server-wide gate, the session token signs only `expires`, pairing codes are unscoped. There is still **no caller-to-project claim** to check | **OPEN — BLOCKED** (needs D-WP17-7) |
| **R-1** | Filesystem escape through symlinks or NTFS junctions | `core/src/file-access.ts` `resolve()` classified with `FSUtil.contains(location.directory, path.resolve(...))`, a lexical `path.relative` test, so a link inside the boundary resolved internally. Reproduced this phase on Windows with a real junction **before** the fix | **FIXED AND VERIFIED** at the tool boundary (§4, §5); residual risks in §6 |
| **S-1** | Provider text in error summaries | `core/src/util/error-summary.ts` `from()` keeps `message` verbatim for up to 8 entries and its consumers log it; unchanged | **OPEN** — Medium, decision **D-WP17-6** |
| **W-2** | Shell approval scope widening | Saved `always` approvals are keyed by command resource, so one approval covers later payloads; unchanged by every WP-17A phase | **OPEN** — pre-existing |
| **F-1** | MCP tool identifier collisions | `core/src/tool/mcp.ts` `name("a.b","c")` and `name("a_b","c")` both yield `a_b_c`; `mcp-security.test.ts:382` still pins it | **OPEN** — Medium, needs D-WP17-5 |
| **C-1** | Untrusted MCP error content | `mcp.ts` passes `isError` text through verbatim; `mcp-security.test.ts` pins that behaviour | **OPEN** — Medium/informational |

**Selected finding: R-1.** ISO-3 is the higher-severity item but is architectural: a caller identity does not
exist anywhere in the auth path, so a fix means changing the pairing/token contract (D-WP17-7) and filtering
`session.list` / `/api/event` in the same change. That is beyond one bounded remediation, so it is reported
rather than attempted.

---

## 2. R-1 — root cause

`packages/core/src/file-access.ts`, `resolve()`:

```ts
const absolute = AbsolutePath.make(resolvePath(location.directory, input.path))
const internal =
  FSUtil.contains(location.directory, absolute) ||
  (worktree !== path.parse(worktree).root && FSUtil.contains(worktree, absolute))
```

`FSUtil.contains` is `path.relative(parent, child)` — a string test on the resolved path. `resolvePath` calls
`path.resolve`, which removes `.`/`..` but never follows a reparse point. A symlink or NTFS junction that lives
inside the boundary therefore produced a path string inside the boundary, `internal` became `true`, no
`external_directory` approval was requested, and every consumer of `FileAccess` (`read`, `write`, `edit`,
`patch`, `glob`, `grep`, `shell` cwd) treated the outside file as internal.

Reproduction before the fix (real NTFS junction, disposable temp fixtures):

```
(fail) FileAccess containment > requires external approval for an NTFS junction outside the workspace
  Expected: "<temp outside>"
  Received: undefined
(fail) project folder security (WP-17A.05) > 18. a link inside an authorized folder is classified by its target
  error: expect(received).toBeUndefined()
  Received: "<temp>/project-a/database"
```

**Trust boundary:** the decision that separates "inside the session/project boundary" from "external, needs
approval" — used by every filesystem tool, including the multi-folder boundary WP-17A added.

---

## 3. Remediation

**Files changed**

| Path | Change |
| --- | --- |
| `packages/core/src/file-access.ts` | `canonical()` helper (realpath, or the deepest existing ancestor for a prospective path, UNC paths left alone); containment now requires **both** the lexical path and the canonical target to be inside the boundary; folder ownership resolved from the canonical target; the external approval boundary derived from the canonical target when it differs |
| `packages/core/test/file-access-escape.test.ts` | three R-1 cases flipped from "treated as internal" to "requires external approval" (POSIX file symlink, POSIX directory symlink, **Windows NTFS junction**) |
| `packages/core/test/file-access-path.test.ts` | prospective target under an external link now requires approval (junction on Windows, symlink on POSIX) |
| `packages/core/test/project-folders.test.ts` | test 15 flipped to the secured expectation |
| `packages/core/test/project-folders-security.test.ts` | test 18 flipped; **new 18b** (denied write through a junction, zero side effect) and **18c** (denied read stops before the read approval, no content in the approval resources) |

**The decision, in code**

```ts
const target = yield* canonical(absolute)
const inside = (boundary: string) =>
  containsDirectory(boundary, absolute)
    ? canonical(boundary).pipe(Effect.map((resolved) => containsDirectory(resolved, target)))
    : Effect.succeed(false)
```

Design properties, each chosen to avoid widening anything:

1. **Strictly shrinking.** A path is internal only when the named path *and* the canonical target are both inside
   the boundary. Following a link can revoke reach; it can never grant it.
2. **Prospective paths are covered.** A target that does not exist yet is resolved through its deepest existing
   ancestor, so creating a file under a link cannot step around the check.
3. **Denial names the real directory.** When the target resolves elsewhere, `externalDirectory.directory` is the
   directory actually reached, so an approval can never be widened to the directory the caller named.
4. **No new permission, no bypass.** The fix only moves targets from "internal" to "external approval required";
   the existing gate, saved-approval scope and per-folder write approval are untouched.
5. **No network probes.** UNC paths are classified lexically and never resolved, because `exists` on an
   unreachable share costs a DNS/SMB round trip (measured: 2.7 s cold on this host) — see §5.
6. **Fail-safe fallback.** If the target cannot be read at all, classification falls back to the lexical form,
   which is the previous behaviour; it never invents a new internal path.

---

## 4. Regression evidence

Command: `cd packages/core && bun test …` — every suite below ran against real temp directories, real
junctions and the real `read`/`write`/`edit`/`patch`/`glob`/`grep` plugins.

| Suite | Result |
| --- | --- |
| `project-folders-security.test.ts` (R-1 matrix, incl. new 18b/18c) | **22 pass / 0 fail** |
| `file-access-path.test.ts` + `file-access-escape.test.ts` (2 POSIX-only skips) | **34 pass / 2 skip / 0 fail** |
| `file-access*.test.ts`, `tool-{read,write,edit,patch,search}.test.ts`, `project-folders*.test.ts` | **205 pass / 2 skip / 0 fail**, 582 assertions |
| `tool-shell`, `tool-subagent`, `project-v2`, `project-v2-roots`, `session-runner` | **320 pass / 63 skip / 0 fail**, 1,499 assertions |
| `permission`, `permission-regression`, `permission-boundary`, `mcp-security`, `session-runner` | **374 pass / 0 fail**, 2,198 assertions |
| `packages/server` `isolation.test.ts` | **5 pass / 0 fail** |
| `cd packages/core && bun run typecheck` | **no type errors in 1,703 files across 2 projects** |
| `bunx oxlint` (5 changed files) | **0 errors, 0 warnings** |

**Zero-side-effect checks (explicit):**

- `18b` — a `write` through a junction into another project, with `external_directory` denied: the tool returns
  `error`, the only recorded assertion is `external_directory`, and the target file **does not exist** afterwards.
- `18c` — a read through the same junction with the approval denied: `authorizeRead` fails at the external gate,
  and no `read` assertion is recorded, so no content path is opened. The approval resources contain no file
  content.
- The pre-existing denials (`file-access*.test.ts`, folder suite) still pass, so a denied operation leaves the
  filesystem byte-identical.

**Before / after, same commands**

| Case | Before | After |
| --- | --- | --- |
| NTFS junction inside the workspace → outside file | classified internal, no approval | classified external, approval names the real outside directory |
| Prospective file under an external junction | internal, created outside with no approval | external, approval required |
| Symlink/junction inside an authorized **project folder** → another project | `root` = the containing folder | `root` undefined, external reference to the other project |
| In-boundary symlink (`linked` → `actual`) | internal | **still internal** (unchanged, asserted) |
| Plain in-boundary and external paths, UNC, case/separator variants | — | **unchanged** (their suites pass without edits) |

**Cost, measured** (`bun .tmp/bench-file-access.ts`, 930 targets, 465 of them prospective, 5 repetitions):

| Classification | Per resolve |
| --- | --- |
| lexical (before) | **0.005 ms** |
| canonical (after) | **0.048 ms** |

Resolve is called once or a few times per tool invocation, so the added cost is far below a millisecond per
tool call. Realpath dominates it.

---

## 5. What was NOT verified

1. **POSIX symlink cases did not execute here.** The two POSIX-only cases are skipped on Windows; only the NTFS
   junction path was executed. macOS/Linux containment is therefore **NOT VERIFIED** by this phase.
2. **The full security suite was not run.** `bun run test:security` (410 cases, WP-17.06) is out of scope for a
   focused remediation, so R-1's own closure record there is unchanged.
3. **TOCTOU is narrowed, not eliminated.** Classification resolves the target, then the tool opens the named
   path. A link swapped between the two steps can still redirect the operation. Closing it needs
   descriptor-relative opens (or an equivalent), which is a different design; the window is unchanged from
   before, only the classification is now correct.
4. **A link whose target is a network path** resolves through `realpath` and is classified external; if
   `realpath` fails, classification falls back to lexical. This combination was not exercised.
5. **No application run.** No Electron/dev-server session was used for this fix; the evidence is the real
   filesystem plus the real tool plugins, not the UI.

---

## 6. Remaining vulnerabilities

| ID | Severity | Status | Owner |
| --- | --- | --- | --- |
| ISO-3 — no caller-to-project identity | High | **OPEN / BLOCKED** on D-WP17-7 (project-scoped tokens + filtered list/event feed) | WP-17 |
| S-1 — provider text in error summaries | Medium | OPEN (D-WP17-6) | WP-17 |
| W-2 — command-keyed shell approvals | Medium | OPEN | WP-17 |
| F-1 — MCP action-name collisions | Medium | OPEN (D-WP17-5) | WP-17 |
| C-1 — verbatim MCP `isError` text | Medium | OPEN | WP-17 |
| F-2 / G-4 — `Session.move` outside project roots | High | OPEN (refuse-vs-re-home decision) | WP-17A follow-up |
| N-4 / F5-3 — MCP outside the enforceable boundary | Medium | OPEN (scoped-exposure decision) | WP-17 |

---

## 7. WP-17A release implications

- **F5-1 / R-1 is remediated at the boundary WP-17A depends on.** The junction test that recorded the escape in
  WP-17A.05 (its test 18) now asserts the secured behaviour, and its folder-level twin (17A.04 test 15) does the
  same. Multi-folder reads, searches and the per-folder write gate all inherit the fix because they pass through
  the same `FileAccess.resolve`.
- **This does not make WP-17A releasable.** The release gate still fails on **ISO-3** (project ownership), which
  no WP-17A phase may resolve, and **F-2/G-4** (a move-behaviour decision).
- **WP-17 is still IN PROGRESS.** R-1 now has a fix and regression evidence, but WP-17's closure criteria include a
  fresh `bun run test:security` run and its own acceptance record; neither was produced here.
- WP-17A's earlier statements that "containment is lexical" are now outdated; the handover and the timeline are
  updated to say "containment follows the resolved target (verified for NTFS junctions; POSIX NOT VERIFIED here)".

---

## 8. Recommended next security action

**Decide D-WP17-7 and implement project-scoped caller identity (ISO-3).** It is the only remaining High finding
that blocks both WP-17 closure and WP-17A release, and it cannot be done as a local patch: the recommendation on
record is to sign `expires.projectID` into the session/pairing token, keep the shared password as the unscoped
admin credential, enforce in `sessionLocationLayer` with a 404 so existence is not disclosed, and filter
`session.list`, `/api/session/active` and `/api/event` in the same change. `session.move`, import and export
would then require the admin credential.

If a decision is not available yet, the next bounded item is **S-1**: stop `ErrorSummary` from carrying verbatim
provider text into logs (redact by pattern at the summary boundary), which needs D-WP17-6.

---

## 9. Report

- **STATUS: PASS** for the selected finding.
- **SELECTED FINDING: R-1** — lexical filesystem containment.
- **ROOT CAUSE:** `packages/core/src/file-access.ts`, `resolve()` — containment decided with `FSUtil.contains`
  on a `path.resolve`d string.
- **REMEDIATION:** canonical classification (realpath, or deepest existing ancestor for prospective paths; UNC
  exempt), internal only when lexical and canonical both agree, folder ownership and the external approval
  boundary derived from the canonical target. 5 files: 1 source, 4 test suites.
- **SECURITY TESTS: 205 + 320 + 34 + 22 + 5 passed / 0 failed** (2 POSIX skips); typecheck 0 errors; lint 0
  findings.
- **ZERO-SIDE-EFFECT VERIFICATION: PASS** (18b write denial leaves no file; 18c read denial stops before the read
  gate; existing denial suites unchanged).
- **WP-17A COMPATIBILITY: PASS** — single-folder and multi-folder classifications, folder ownership, per-folder
  write approval and the in-boundary symlink case are unchanged; two 17A tests were updated because they pinned
  the vulnerable behaviour.
- **REMAINING: ISO-3 (BLOCKED), S-1, W-2, F-1, C-1, F-2/G-4, N-4.**
- **NEXT ACTION:** D-WP17-7 decision → ISO-3 implementation; otherwise S-1.
