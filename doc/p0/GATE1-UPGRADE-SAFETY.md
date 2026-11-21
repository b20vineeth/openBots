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

### Regression results on the final tree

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

## 5. Remaining blockers

1. **Desktop/app first-run prompt** — the requirement "prevent the application from silently presenting
   an empty workspace" is not met. The server can report and apply an upgrade, but no client asks.
   This remains the reason Gate 1 is not accepted.
2. **Automatic prompt** — detection at boot only writes a warning; no client (app, desktop, TUI) asks the
   user, so the warning is the only surface.
3. **Project `.opencode` migration** requires the endpoint's optional `directory` query; no client sends it.
4. macOS not tested (no host). CI still blocked by GitHub Actions billing; no job has run this branch.
