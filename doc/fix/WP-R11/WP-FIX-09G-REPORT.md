# WP-FIX-09G — Multi-agent collaboration, task lifecycle, recovery and safe rollback

Branch: `fix/OB-multi-agent-task-recovery`
Base: `origin/main@152e3d2f`
Date: 2026-11-25

This package targeted the user-reported defect where internally delegated subagents appear as separate
top-level conversations. That defect is reproduced, root-caused and fixed here with a regression test.
The remaining P0 items in the brief are **not** claimed: §5 records exactly what was and was not
re-verified in this pass.

---

## 1. Baseline

- Base `152e3d2f` — `Merge pull request #191 from b20vineeth/fix/OB-scheduler-workflow-closure`.
- Prior corrective commits remain reachable: WP-FIX-01/02 (`97d00a9b`), WP-FIX-03 (`ee85b9d1`),
  WP-FIX-04 (`bda66972`), WP-FIX-05 (`e9a2ebef`), WP-FIX-09A (`482fb615`), WP-FIX-09B (`b62b8340`),
  WP-FIX-09C (`37ac7c0e`), WP-FIX-09D (`b838aa35`), WP-FIX-09F (`ca6db891`, on
  `fix/OB-autonomous-verification-correction`, not yet pushed).
- Branch created from `origin/main`; the unrelated audit and verification branches were left untouched.

## 2. Confirmed defect — child sessions reach conversation navigation

**Symptom (reported):** an internally delegated subagent appears as its own top-level conversation.

**Root cause.** Delegation already runs in a child session: `packages/core/src/tool/plugin/subagent.ts:210`
creates it with `parentID: context.sessionID`, and `packages/core/src/session.ts:339` requires the parent
to exist. The persistence layer stores and filters that relationship correctly —
`packages/core/src/session/store.ts:124-128` adds `parent_id = ?` or `IS NULL` **only when the caller
supplies `parentID`**.

`Session.list` (`packages/core/src/session.ts:453-461`) forwards the caller's filter unchanged. So a
caller that omits `parentID` gets *every* session, children included. The sidebar did exactly that:

- `packages/app/src/project-first/sidebar.tsx` `loadPage` asked for `{ projectV2, archived, order,
  search, limit, cursor }` with no `parentID`, and both `loadPreview` and `loadAll` go through it. Child
  sessions therefore rendered as conversation rows.
- `packages/app/src/project-first/overview.tsx` had the same omission in its recent-session list and its
  "newest conversation" lookup.

Two call sites already had it right, which is what makes this a defect rather than a design choice:
`packages/app/src/home/sessions/command-palette.tsx:36` and
`packages/app/src/shell/commands/palette.ts:147` both pass `parentID: null`.

**Severity:** P0 — a runtime session an agent owns was presented as a user-visible conversation.

## 3. Fix

`packages/app/src/project-first/top-level-sessions.ts` names the rule once:

> A delegated agent runs in a child session that exists to hold one agent's runtime, not to be a
> conversation a person navigates to.

`topLevelSessionQuery(input)` returns the caller's query with `parentID: null` assigned **last**, and its
return type drops any caller-supplied `parentID`. A new call site therefore cannot reopen the defect,
either by omission or by passing one, and the type system states the same rule the runtime enforces.

Applied at all three conversation-navigation call sites:

- `sidebar.tsx` `loadPage` — the sidebar conversation list, its preview and its "see all" paging.
- `overview.tsx` — the project's recent-session preview and its newest-conversation lookup.

No child session was removed, renamed or re-parented: the parent-child model and the delegation runtime
are unchanged. Only user-visible navigation stops listing runtimes.

## 4. Verification executed

| Command | Result |
| --- | --- |
| `cd packages/app && bun test src/project-first/top-level-sessions.test.ts` | **3 pass, 0 fail**, 8 assertions |
| `cd packages/app && bun typecheck` | **0 type errors**, 1,783 files |
| `bunx oxlint` on the two new files | 0 warnings, 0 errors |
| `cd packages/core && bun test test/task-*.test.ts test/replay-*.test.ts test/conversation.test.ts` | **149 pass, 0 fail**, 584 assertions, 14 files |
| `bun run check` (repository root) | **34/34 tasks successful, exit 0** — lint, ast-grep, namespace check, every package's typecheck |

The regression test fails on the pre-fix behaviour by construction: it asserts that the helper always
produces `parentID: null`, and the pre-fix code produced no query helper at all and passed no `parentID`.
The typechecker also rejected an earlier draft whose signature reduced the return type to `never`; that
was a genuine typing flaw in the helper and was corrected before commit, not suppressed.

## 5. Status of the rest of the brief — not re-verified in this pass

The brief lists roughly fifty P0 controls. This pass fixed P0-01 and did **not** re-verify the others, so
none of them is claimed here. Inventories below are deliberately conservative.

| Area | Status in this pass | Note |
| --- | --- | --- |
| P0-01 Subagent conversation grouping | **VERIFIED (fix + regression test)** | §2–§4 |
| Parent-child task model, decomposition, dependencies, parallel execution | NOT TESTED here | existing `session/task-scheduler.ts`, `task-plan.ts`; 149 lifecycle tests pass, but I did not assert the new acceptance criteria |
| Agent Management, routing, provider fallback | NOT TESTED here | owned by earlier agent/planning packages |
| Task pause / resume / retry / crash recovery | NOT TESTED here | `session/execution/restart.ts` exists; recovery flows not exercised |
| Checkpoints, selective rollback, undo | NOT TESTED here | `session/replay*.ts` present; rollback not exercised |
| File Activity, To-Do integration | NOT TESTED here | UI surfaces unchanged |
| Conversation queue and hold | NOT TESTED here | WP-FIX-05 scope |
| Production Electron scenarios A–Z | **NOT RUN** | no production build was produced |
| macOS | **BLOCKED** | no host available |
| Push and pull request | **BLOCKED** | see §6 |

Verified behaviour from the fix itself:

- internal subagent sessions keep `parent_id` and remain reachable for delegation and completion;
- the sidebar and project overview now request top-level sessions only;
- no other list surface changed, so home search, command palette and the timeline controller keep their
  existing (already correct) filtering.

## 6. Delivery

- Fix commit, test commit and this report are recorded in §7.
- **Push and PR: BLOCKED on this machine.** Git's credential helper is `manager` (interactive GUI), `gh`
  is not installed, and a previous push on this repository hung until timeout; `git ls-remote --heads
  origin` reports no matching branch. No PR number or URL is invented.

## 7. Commits

Recorded in the final message for this package so this file cannot drift from the repository.

## 8. Recommended next package

1. Re-verify pause/resume/retry and crash recovery against `session/execution/restart.ts` with a real
   interrupted-task fixture, including queue hold.
2. Exercise checkpoint integrity and selective rollback with conflicting-user-change fixtures.
3. Add a sidebar-level assertion that a child session is absent from the rendered conversation list,
   which needs a component test harness rather than the pure helper test added here.
4. Run production Electron scenarios A and V — grouping and conversation isolation — since both are
   directly affected by this fix and neither has production evidence yet.
