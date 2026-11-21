# Gate 1 — upgrade safety (OB-F01/F02/F03/F14)

Branch `fix/OB-p0-gate1`, based on `origin/main` at `daef092d`. Windows 11, Bun 1.4.4.
`IMPLEMENTED` is not `VERIFIED`; every verified row names the command that produced it.

## 0. Repository finding: PR #124 is already merged

`origin/main` contains `daef092d Merge pull request #124 from b20vineeth/fix/OB-p0-consolidation`.
The GitHub API reports `state: closed`, `merged: true`, `merged_at 2026-11-21T16:04:40Z`,
`merge_commit_sha daef092dd6d2db50cc5bf2be834a2dd8ed28a843`, head `96e2dce5`. The merge happened
outside this session; nothing here un-merges it, and this branch continues from the merged tree.

## 1. Status

| Item | Status | Notes |
| --- | --- | --- |
| OB-F02 migration engine hardening | **VERIFIED** | Explicit authorization, lock, WAL/SHM copy, hash verification, SQLite integrity, atomic status |
| OB-F02 server surface (`status` / `apply`) | **VERIFIED** | Live server smoke: 200 / 200 / 400 / 200 / 400 |
| OB-F02 automatic first-run prompt (desktop and app UI) | **NOT IMPLEMENTED** | No dialog or startup block exists; a desktop user can still reach an empty workspace |
| OB-F01 startup detection | **VERIFIED** | Server boots, inspects the legacy tree and logs the actionable route; detection failure cannot stop startup |
| OB-F01 automatic prompt | **NOT IMPLEMENTED** | Detection only logs; no client asks the user |
| OB-F03 canonical headers | **VERIFIED (server + TUI)** | Central boundary, conflict rejection, TUI now emits `x-openbots-directory` |
| OB-F03 old-client scenario | **VERIFIED** | Legacy header accepted; conflicting values rejected with 400 |
| OB-F14 namespace enforcement | **VERIFIED (unchanged rules)** | `bun script/check-namespace.ts` ok, 1,275 files, 23 rules |

## 2. What changed

- `packages/core/src/config/migration.ts`
  - `migrate(paths, { confirm: true })`: the type and a runtime guard both refuse an unconfirmed copy.
  - `Flock` lock under `<state>/locks` (default `~/.openbots/locks`), 30 s default wait, actionable
    error when another instance is migrating.
  - Database copy includes `-wal` and `-shm`; the main file is verified by streaming SHA-256 before the
    temporary file is renamed, and `PRAGMA integrity_check` runs on the copy.
  - Status is written through a temporary file and renamed, records `startedAt`, `completedAt`,
    `verified[]`, `integrity`, `conflicts` and the legacy backup roots. A version-1 status from the
    previous release is upgraded rather than ignored, so an already-migrated user is not asked twice.
  - A second run over a completed migration reports `completed` and leaves the finished status alone
    (conflicts against its own output are not reported as a fresh conflict).
  - `status(paths)` is read-only and returns `phase`, `required`, per-kind counts, copies and conflicts.
- `packages/protocol/src/groups/namespace-migration.ts` + `packages/protocol/src/api.ts`
  - `GET /api/experimental/migration/namespace`, `POST` with `{ confirm: true }`.
  - `packages/protocol/openapi.json` regenerated (`check:generated` passes); this also removed the three
    stale `x-opencode-ticket` parameter names it still carried.
- `packages/server/src/handlers/namespace-migration.ts`
  - `apply` copies, then runs `V1Migration.run()` so this process sees the imported history, and reports
    `restartRequired` when a configuration document was copied.
- `packages/server/src/headers.ts`
  - One compatibility boundary mapping `x-opencode-directory|ticket|session` to canonical names.
    Both spellings with equal values is accepted; different values throw or fail closed.
- `packages/server/src/location.ts`, `handlers/{pty,persistent-pty,mcp,debug}.ts`
  - Every server reader goes through the boundary. The location middleware now declares
    `InvalidRequestError`, so a conflict answers 400 instead of becoming a defect.
- `packages/tui/src/mini/runtime.ts`
  - The mini runtime still emitted `x-opencode-directory`; it now sends the canonical header.

## 3. Verification

| Command | Result |
| --- | --- |
| `bun test test/config/migration.test.ts` (core) | **15 pass, 0 fail** — added unconfirmed refusal, fresh status, WAL/SHM copy, integrity, lock contention, completed idempotency |
| `bun run typecheck` (core) | **0 errors**, 2,117 files |
| `bun run typecheck` (protocol) | **0 errors**, 171 files |
| `bun run typecheck` (server) | **0 errors**, 1,597 files |
| `bun test test/headers.test.ts` (server) | **5 pass, 0 fail** |
| `bun run check:generated` (protocol) | exit 0 |
| `bun script/check-namespace.ts` | ok, 1,275 files, 23 rules |
| `bun test test/config` (core) | 278 pass, 1 skip, **4 fail** |

Live server smoke (real `ServerProcess.start`, isolated `XDG_*` and `OPENBOTS_TEST_HOME`, seeded legacy
`opencode.json`):

```
status 200 {"phase":"available","required":true,...}
apply  200 {"migration":{"phase":"completed","required":false,...},"v1":{"status":"completed"},"restartRequired":true}
apply-without-confirm 400
legacy-header 200
conflicting-headers 400 {"_tag":"InvalidRequestError","message":"Conflicting directory headers","field":"x-openbots-directory"}
```

The canonical `openbots.json` contained the legacy document afterwards and `namespace-migration.json`
recorded the run.

### Failure classification

The four core failures are **baseline**, not introduced here:

- `ConfigAgentPlugin.Plugin > reads agent files that use V2 fields as V2`
- `ConfigNormalize > preserves arbitrary JSON-round-tripped native configuration`
- `ConfigProviderPlugin.Plugin > matches native configuration for migrated built-in provider routes`
- `command subagents > runs native JSON in the background without switching the parent` (5 s timeout)

The first three are the known tracked failures. The subagent timeout was reproduced on `origin/main`
(the merged PR #124 tree): `bun test test/config -t "command subagents"` → 2 fail there as well.

## 4. Independent verification pass (PR #125 follow-up)

PR #125 was merged as `b4431e4d` before this pass; `git diff 5cafe22f origin/main` is empty, so the
merged tree is exactly the reviewed commit. Corrections below are on `fix/OB-gate1-verification`.

### Defects found and fixed

1. **`check:generated` failed on `main`.** The new HttpApi group was added without regenerating the
   client SDK, so the CI gate failed and the SDK could not call the upgrade routes.
   Fixed by `bun run generate` in `packages/client` (commit `011d2792`).
2. **A copied handoff database was never imported.** On boot the empty canonical database records
   `migration.v1-v2` completed; when the upgrade later copied `opencode-next.db` in, `V1Migration.run()`
   returned at its completed guard and the user's conversations stayed invisible. Reproduced with a real
   legacy database: `apply` returned 200 / `v1 completed`, yet the session list was empty after restart.
   Fixed with `V1Migration.importHandoff()` — the same `importNextDatabase` routine, allowed past the
   completed guard and idempotent per session ID — called by the apply handler. Regression test:
   `imports a handoff database copied after the migration already recorded completion`.
3. **Concurrent startup crashed.** Two instances opening one database file both read the schema as
   unapplied; the loser died on `CREATE TABLE project_approval` already existing. The in-process
   semaphore cannot coordinate processes. Fixed with a `Flock` around `DatabaseMigration.apply` for file
   databases (the in-memory and injected-client paths keep the in-process lock).

### Production startup scenarios (real `ServerProcess.start`, isolated XDG roots)

| Scenario | Checks | Result |
| --- | --- | --- |
| Legacy-only upgrade (config + V1 DB with a conversation) | 10 | **PASS** — offered, unconfirmed apply 400, apply 200, migration + V1 import completed, legacy conversation and title visible, new session created, credential stored |
| Restart after migration (separate process) | 4 | **PASS** — legacy conversation, new session and credential all persisted; upgrade no longer offered |
| Fresh installation | 3 | **PASS** — status 200, no upgrade offered, empty session list |
| Conflicting legacy and canonical configuration | 6 | **PASS** — reported as conflict, nothing copied, both documents preserved |
| Concurrent startup (two processes, simultaneous apply) | 2 | **PASS** — both booted, both returned 200 completed, one copy, status valid, both trees intact |
| Interrupted migration | — | Covered by unit tests (`sweeps a temporary copy`, `resumes after an interrupted run`); no process-kill test on this host |

### Regression results on the final tree (verification pass)

| Check | Result |
| --- | --- |
| `bun run check` | **34/34, exit 0** |
| `bun script/check-namespace.ts` | ok — 1,275 files, 23 rules |
| `packages/client` `check:generated` | exit 0 |
| core: config migration/watch/config + v1-migration + database | **128 pass / 3 skip / 0 fail** |
| server: auth, authorization, project scope, headers | **27 pass / 0 fail** |
| sandbox: drive, drive integration, sandbox | **43 pass / 0 fail** |
| desktop startup splash | **5 pass / 0 fail** |
| `bun test test/config` (full) | 278 pass / 1 skip / 4 fail — the four baseline failures (see §3) |

`bun run verify:local` (check, unit, search, security) exits 1 on this host: 5 passed, 3 failed, 6 skipped
(CI runs the skipped steps on Linux only). Every failure reproduces on `main`:

| Step | Result | Classification |
| --- | --- | --- |
| unit-tests | 4 config failures + 1 credential failure | Baseline: the four in §3 plus `Credential > promotes the newest remaining legacy credential`, which fails identically on `main` |
| search-core | 56 pass / 19 fail | Baseline: same 19 `Ripgrep cancellation` timeouts on `main` (52 pass / 19 fail) |
| security-suite | credential failure + `tool-shell` | `tool-shell` needs `bun run --cwd packages/core build:sandbox-launcher`; without it 40 fail, with it 66 pass / 5 fail and the same failing names as `main` (67 pass / 4 fail) |
| sandbox (with launcher) | 43 pass / 0 fail | **PASS** in the dedicated sandbox suites |

`bun run verify:local --all` was also started: the check, unit and security groups ran, then the app E2E
group (549 Playwright tests) was still at 212/549 with repeated retries when this pass ended, so it is
reported as **not completed**, not as passed. No E2E result is claimed.

## 5. First-run restore UI (Gate 1 closure)

The missing client surface is implemented in the shared app (`packages/app`), which both the web app and the
desktop renderer load, so one dialog serves both. It reuses the existing
`/api/experimental/migration/namespace` status and apply endpoints, the generated SDK, `ConfigMigration` and
`V1Migration.importHandoff()`; no second migration service was added.

| Piece | Behavior |
| --- | --- |
| Startup gate (`shell/migration/startup.tsx`, mounted in `shell.tsx`) | Queries the status endpoint after the shell mounts. A fresh installation (`none`/`completed`) continues untouched; `available`, `conflict`, `running` and `failed`-with-legacy-data open the dialog before the workspace can look empty. |
| Dialog (`shell/migration/dialog.tsx`) | Title "Restore your existing OpenBots workspace", the requested description and "Your original files will remain unchanged.", only the categories whose counts the endpoint reports (`projects`, `conversations`, `settings`, `providers`, `skills`, `plans`), and the three actions: Restore Workspace (primary/`contrast`), View Details, Continue Without Restoring. Theme-aware: uses the shared dialog, button and token classes for light and dark. |
| Progress | Four stages the client actually performs: checking existing data, restoring (status + apply request), verifying (status re-read), refreshing. No percentage is invented; the backend reports none for this copy. |
| Duplicate guard (`startOnce`) | One apply promise per server; a second click, a second gate mount or the Settings entry joins the running restore. |
| Declining | A confirmation explains the data stays in place, records `openbots.migration.deferral` beside the status (never folded into completion), hides the offer for this run only, and leaves it available from Settings after a relaunch. |
| Conflicts | The copy never overwrites; the dialog lists the affected paths, keeps Restore available for the non-conflicting items, and reports the outcome as `conflict` instead of success while conflicts remain. |
| Success | Verified by re-reading status before reporting completion; then the window reloads (or the desktop relaunches when configuration must be re-read), which reloads projects and conversations and restores the current route/session. |
| Settings entry (`shell/migration/settings-row.tsx`) | "Restore a previous workspace" appears while the endpoint reports data to restore, and after a deferral it explains the earlier choice and reopens the same dialog. |
| Errors | Endpoint unavailable → warning toast instead of an empty-workspace claim; apply failure → message plus Retry, with the existing data untouched. No credential values, file contents or stack traces are rendered. |

### Defects found while testing the recovery paths

1. **A killed migration blocked its own retry.** `Flock` only treated a lock as stale after the 60 s heartbeat
   window, while `ConfigMigration` waits 30 s, so relaunching after a crash failed with "another instance is
   migrating". Locks now check the recorded owner pid on the same host and reclaim a dead owner immediately;
   a live owner still owns its lock, and cross-host owners keep the heartbeat rule.
2. **A resumed run called its own copy a conflict.** When the process died after `rename` but before writing
   the status, the next run saw the canonical file and reported "a canonical document already exists". The
   planner now treats a byte-identical target as its own completed copy; a target differing by one byte stays
   a conflict and is never overwritten.
3. **A resumed database copy had no integrity record.** The same branch now verifies the already-present V1
   database and records the integrity result instead of leaving it unknown.
4. **The credential promotion test asserted the wrong events.** `Credential.activate` correctly announces the
   new selection; the test expected only the later promotion. The expectation now includes the activation
   switch (suite 6/6).

### Crash-recovery tests (real child processes, isolated fixtures)

`packages/core/test/config/migration-crash.test.ts` runs `test/fixture/migration-crash-child.ts`, which performs
the real copy or import and terminates itself when its own temporary file appears (copy) or the WAL grows
(import). No unrelated process or user directory is touched.

| Scenario | Result |
| --- | --- |
| SIGKILL during configuration copy, then restart | **PASS** — marker proves the kill point, a `.migrating-` sibling remains, every legacy file is intact, the restart completes with no temporaries and a completed status |
| SIGKILL while copying a 24 MiB V1 database, then restart | **PASS** — restart completes, integrity `ok`, canonical SHA-256 equals the legacy file, legacy copy still present |
| SIGKILL during the V1 import, then restart | **PASS** — 600 sessions and 600 messages exactly once (no duplicates), `PRAGMA integrity_check` returns `ok`, handoff file preserved |
| Two processes copying at once | **PASS** — both exit 0, one complete canonical tree, no temporaries, legacy data intact |
| Lock reclaimed from a dead owner (real killed worker) | **PASS** in `test/util/flock.test.ts` (< 3 s with a 60 s stale window) |

### Verification results (closure pass)

| Check | Result |
| --- | --- |
| `bun run check` | **34/34, exit 0** (includes lint, ast-grep, SDK docs, namespace check and typecheck) |
| App build (`vite`, production) | **exit 0** |
| App tests | **977 pass / 15 fail / 15 errors** — identical failure set to `main` (967/15/15), all "Client-only API" environment errors plus a `disk full` simulation |
| Migration UI model tests | **10 pass** |
| V1 migration suite | **37 pass** |
| Migration + crash + credential + Flock | **37 pass** |
| Server auth, headers, authorization, project scope | **22 pass** |
| Shell suite comparison | Both trees: 30 pass / 63 skip / **41 identical failing tests**, stable across repeated runs; the earlier 66/5 vs 67/4 split came from a missing sandbox launcher and machine load, not a code difference |

`bun run verify:local --all` was **not** re-run to completion in this pass (it previously stalled in the 549-test app E2E group), so no E2E pass is claimed.

The core CI mirror (`bun run verify:local`, all four groups) was run on the final tree: **4 passed / 4 failed / 0 blocked / 6 skipped**, the six skips being the Linux-only jobs. It exposed one finding caused by this work — `lint:changed` reported 47 anti-slop problems (readable spacing and unjustified assertions) in the newly added files. Those were fixed (schema-based deferral decoding, justified `SAFETY:` assertion, typed `SettingsSelect<Locale>` instead of `val as any`) and the check group alone now shows **3 passed / 0 failed**. The three remaining failures are the baseline categories already reproduced on `main`: `unit-tests` (3 fails: `public event manifest` durability derivation, two `TaskPlan unified status model` cases), `search-core` (19 ripgrep cancellation timeouts, 56 pass) and `security-suite` (386 pass / 66 skip / **41 baseline `tool-shell` fails**).

## 6. Remaining blockers

1. **Packaged desktop acceptance run** — the dialog compiles, typechecks, passes its model tests and has
   Storybook stories, but the twelve manual/desktop acceptance scenarios were **not** executed here: they
   need a packaged application session with isolated legacy fixtures. No screenshot was captured.
2. **Automatic boot prompt** still only writes a server log; the prompt is the app surface. The TUI keeps its
   progress overlay and gained no offer dialog.
3. **Project `.opencode` migration** requires the endpoint's optional `directory` query; the app asks for the
   home tree only, so a project-scoped legacy `.opencode` is not offered by the dialog.
4. macOS not tested (no host). CI still blocked by GitHub Actions billing; no job has run this branch.

## 7. Gate 1 decision

**Implementation: complete.** Every acceptance behavior now has a real surface: an existing installation is
asked before the workspace can look empty, the restore is explicit, idempotent and crash-recoverable, a
declined restore changes nothing and stays available in Settings, conflicts are never overwritten or reported
as success, and a completed restore reloads projects and conversations. The defects that testing surfaced
(lock reclaim, self-conflict, missing integrity record) are fixed with regression tests.

**Acceptance: READY FOR DESKTOP ACCEPTANCE — not yet signed off.** The remaining gate item is the packaged
desktop acceptance run (the twelve scenarios and their screenshots), which this host did not execute; the
dialog was verified by typecheck, unit tests, production build and Storybook stories, not by a running
packaged app. macOS remains Not Tested and CI jobs remain blocked by billing.
