# Phase 1 P0 defects — resolution and verification report

## 1. Baseline

| Item | Value |
| --- | --- |
| Base | `origin/main` = `91c817f2` |
| Worktree | `D:\app\proj\openbots-dev` (reused; no clone, no reinstall) |
| Branch | `fix/OB-phase1-p0-defects` |
| Disk | 252 G available before and after |

**Delivery route.** The repository's own instructions forbid committing to `main` and require
`fix/* → pull request → main`. This report therefore delivers on a branch; the merge into `main` needs the
pull-request path, which this environment cannot open (no `gh`, no token, private repository). Nothing was
pushed to `main`.

## 2. OB-DEF-001 — Source folder removal failure

**Status: backend VERIFIED · UI PENDING.**

### Root cause

`ProjectV2.update()` refused any edit that removed a configured root while a conversation's directory sat
inside it (`packages/core/src/project-v2.ts`, the former "still use it" branch). The refusal was correct but
unconditional: the stored reason was that nothing rewrites a session directory, so the only safe answer was
to reject the edit. There was no way for a person to say what should happen to those conversations, which is
what the defect reports as a hard block.

### Implementation

`ProjectV2.UpdateInput` gained two optional fields:

- `removeRoots: "block" | "detach" | "reassign"` — default `block`, which preserves the previous behaviour
  exactly.
- `reassignTo: AbsolutePath` — the folder affected conversations move to under `reassign`.

`update()` now:

1. reads the conversations inside the roots being removed,
2. refuses with the original message when the policy is `block` (no side effect, as before),
3. under `detach`, moves those conversations to the project's primary remaining folder,
4. under `reassign`, moves them to `reassignTo`, which must be one of the roots that stay configured,
5. refuses with a field-specific message when the policy cannot be honoured (no target named, or a target
   that is not configured), leaving the project and the conversations untouched.

What the change deliberately does **not** do: touch the filesystem. No folder or file is deleted, which the
new test asserts by writing a marker inside the removed folder and reading it afterwards. Only the
conversation's working directory changes, so messages, attachments, checkpoints and task history — all keyed
by conversation identity, which is preserved — are unaffected, and a detached conversation can no longer
execute against the removed workspace because its directory is now a folder the project still authorises.

### Verification

`packages/core/test/project-v2-detach.test.ts` (new, 5 tests) plus the 12 existing root-persistence tests and
the 20 service tests: **37 pass, 0 fail**.

The new tests cover: detach keeps the conversation, its id and its slug, and repoints it at the primary
folder while the removed folder and its contents survive; reassign moves it to the named folder; reassign
without a target is refused with `field: "reassignTo"` and changes nothing; reassigning to an unconfigured
folder is refused; and the default policy still refuses. The pre-existing test 6, which asserts the original
error message and the no-side-effect guarantee, still passes unchanged, so this is backward compatible.

### Remaining work for this defect

The confirmation dialog has **not** been built. The API now supports the three choices and reports how many
conversations are affected, but `packages/app` still surfaces the blanket error; wiring the dialog (count,
detach, reassign picker, cancel), the settings refresh, and the Electron walk-through are outstanding. The
defect cannot be called closed on the strength of the service change alone.

## 3. OB-DEF-002 — Sub-agents appear as independent chats

**Status: OPEN.** Not started. No code was changed. Resolving it needs a durable parent/child association on
internal sessions, a Recent Chats filter, and an Agent Activity surface — none of which exist yet.

## 4. OB-DEF-003 — macOS sandbox helper missing

**Status: BLOCKED.** The failure path is real and located (`packages/core/src/filesystem/macos-vm.ts`
returns `helper_missing`; `packages/core/src/sandbox/launch.ts` renders
`No verified confinement driver is available`). It cannot be resolved or verified from this environment: the
defect is in the macOS guest helper's build, packaging, integrity verification and runtime initialisation,
and there is no macOS host here to build, sign, launch or test it. Per the package's own rules, no fallback
to unrestricted host execution was added and nothing that weakens the Windows sandbox was changed.

## 5. OB-DEF-004 — Script permission lifecycle inconsistency

**Status: OPEN.** Not started. The state machine lives in
`packages/app/src/session/requests/permission-card-model.ts` (671 lines with a 425-line test file); no change
was made.

## 6. OB-DEF-005 — Temporary script and resource cleanup

**Status: OPEN.** Not started.

## 7. Verification summary

| Check | Command | Result |
| --- | --- | --- |
| Project root tests | `bun test test/project-v2-detach.test.ts test/project-v2-roots.test.ts test/project-v2.test.ts` (in `packages/core`) | **37 pass, 0 fail**, 124 assertions |
| Client regeneration | `bun run generate` (in `packages/client`) | exit 0; `removeRoots` / `reassignTo` present in generated types |
| Repository gate | `bun run check` | **34/34 tasks**, exit 0 |

Not run: production Electron verification, any macOS verification, any e2e suite, `verify:local` (its
preflight still fails on this host because `pwsh` and `rg` are absent). No screenshot evidence exists for
this change, and the UI dialog it needs is not built, so nothing here is presented as visually verified.

## 8. Remaining issues

- Four of the five defects are untouched: OB-DEF-002, OB-DEF-004, OB-DEF-005 are Open; OB-DEF-003 is Blocked
  on macOS hardware.
- OB-DEF-001 is complete only in the service layer; the confirmation dialog and its refresh behaviour are
  outstanding.
- The repository requires a pull request to reach `main`, and that cannot be created from this environment.
- GitHub Actions remains unreadable (account billing condition), so CI status is unknown.
