# P0-2 — Session isolation: two failing assertions

- Status: **Open**, reproduced on `phase-1-verification` @ `871e812a` (base `97a1ecbb`)
- Severity: P0 — the isolation suite proves neither per-project identity nor per-directory listing
- Affected packages: `packages/core` (project resolution), `packages/server` (session placement and listing)
- Tracker: no tracker configured; this file is the record.

## Symptom

```
$ cd packages/server && bun test test/isolation.test.ts
(fail) a session keeps the placement it was created with, whatever location asks
  Expected: not "global"
(fail) listing is scoped by the filter, not by the requesting location
  + "ses_e2ce03d5effet6UciGyCP4eLQX"   // the other project's session appears in the list
3 pass
2 fail
```

Both sessions, created in two different directories, carry the same project identity `global`.

## Root cause

Project identity is derived by walking upward to a VCS marker and then falling back to a single shared id:

- `packages/core/src/project.ts:358` `resolve()` runs `fs.up({ targets: [".git", ".hg"] })` from the caller's
  directory with no boundary, then
- `id = remote(repo) ?? previous ?? rootCommit(repo)`, falling back to `ID.global` at `project.ts:352` and
  `project.ts:381`. A repository with no remote and no resolvable root commit therefore names *every* directory
  under it `global`.

On this host an ancestor marker exists at `C:/Users/Vineeth` (the same environment that produces P0-1), so both
harness directories resolve to that one repository, both sessions are stored under `global`, and the
directory-filtered listing matches both rows. The placement stored on the session is correct
(`location.directory` still reports `alpha`), which is why only the identity and listing assertions fail.

## Affected components

- `packages/core/src/project.ts` — `resolve`, `git.repo.discover`, `rootCommit`, the `ID.global` fallbacks
- `packages/server` — session creation/listing paths that persist and filter by `projectID`
- `packages/core/src/project-roots.ts` — the most-specific-folder rule that already exists and should be authoritative

## Smallest safe correction

1. Do not collapse distinct directories into `ID.global`: when no remote and no root commit identify a repository,
   derive the id deterministically from the canonical directory (the non-VCS branch already does exactly that with
   `Hash.fast(\`directory:${directory}\`)`).
2. Bound discovery to the requested workspace so an ancestor marker outside it cannot claim the directory; this is
   the same correction as P0-1 item 3 and should be made once, in one place.
3. Keep listing keyed by the resolved project/directory filter, and keep the stored session placement immutable —
   the existing assertions for placement and cross-session mutation already pass and must stay green.

## Regression tests

Existing, currently failing: `packages/server/test/isolation.test.ts` — "a session keeps the placement it was
created with, whatever location asks" and "listing is scoped by the filter, not by the requesting location".

To add:

- two directories under one ancestor marker resolve to two distinct project ids;
- a directory with no VCS marker at all gets a directory-derived id, not `global`;
- a foreign `directory` query parameter never changes the session's own placement;
- listing by project returns only that project's sessions (already asserted; keep as the guard).

## Acceptance criteria

- Sessions cannot access unauthorised resources.
- Project boundaries remain enforced.
- Execution contexts do not inherit unrelated permissions.
- Both reported assertions pass, and the remaining isolation cases stay green.

## Evidence kept

- Reproduced 2026-11-13; suite: `3 pass / 2 fail` on `packages/server/test/isolation.test.ts`.
- Security suite aggregate: `docs/verification/PHASE-1-VERIFICATION-REPORT.md` (isolation row: 15 cases, 13 pass,
  2 fail).

## Resolution (2026-11-13)

Status: **Fixed in the working tree**, uncommitted. Root cause confirmed: the ancestor `.git` at
`C:/Users/Vineeth` was discovered for every harness directory, `id = remote ?? previous ?? rootCommit` was
undefined, and the `ID.global` fallback gave both sessions one project.

Changes in `packages/core/src/project.ts` (`resolve`):

- An unidentifiable checkout (no remote, no cached id, no root commit) no longer becomes `ID.global`.
- Opened at its own root it keeps its VCS marker and gets a path-derived id (`Hash.fast("directory:<path>")`),
  so an empty `git init` checkout still reports `git`.
- Adopted from an ancestor it does not scope the directory at all: the opened directory becomes its own project
  with no VCS. That is what keeps `%TEMP%/alpha` and `%TEMP%/beta` distinct.
- The mercurial path follows the same rule.
- The final markerless branch reuses the same helper.

`ID.global` remains only where it is deliberate: the legacy row created by the v1 migration, the sweep's
exclusion of that row, and the default `previous` value used by worktree resolution. Session creation and listing
were not changed; they already persist and filter by the resolved project id.

Behaviour before → after (two sessions, two temp directories, ancestor marker present):

```
projectID: "global" for both                    → two distinct directory-derived ids
listing by project: both sessions                → only the matching session
```

Verified:

| Check | Result |
| --- | --- |
| `bun test test/isolation.test.ts` (`packages/server`) | 5 pass, 0 fail |
| `bun test test/isolation.test.ts test/authorization.test.ts test/project-scope-enumeration.test.ts test/permission-saved.test.ts` | 18 pass, 0 fail |
| `bun test test/session-create.test.ts test/project-approval.test.ts` | 5 pass, 0 fail |
| `bun test test/project-scope.test.ts --timeout 30000` | 4 pass, 0 fail (default 5 s timeout trips on CLI probing) |
| `bun run typecheck` (`packages/server`) | pass, 1,573 files |
| `bun test test/project.test.ts` (`packages/core`) | 27 pass, 0 fail |

New regression test: `Project.resolve > keeps sibling directories distinct when the checkout above them has no
identity`. Two existing expectations that asserted `global` were updated with comments
(`derives a directory identity for a repo with no commits and no remote`,
`derives a directory identity for unreadable mercurial metadata`), and the nearest-marker test now asserts that an
unidentifiable marker does not adopt the outer repository. Two stale tests that wrote `.git/openbots` while the
code reads `.git/opencode` were corrected so the file is green.

Restart stability: the identity is `Hash.fast("directory:<canonical path>")`, so a second resolution returns the
same id (asserted in the new test) and the stored project row is reused after restart.
