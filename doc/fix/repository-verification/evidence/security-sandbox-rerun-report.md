# Security regression report — BLOCKED

- Run: `3874827c-acbd-40ad-9c10-4bbe9a7222f0` started 2026-11-22T21:25:26.068Z, finished 2026-11-22T21:30:34.717Z
- Commit: `397d35dac7b963c1a8ab78a6617302d950de126b` on `fix/OB-repository-verification-stability` (8 changed path(s))
- Tracked diff: sha256:f5c28d43547f4a82949f097e2d996e4260db9e3fd61cf0042abe9e8f77082518
- Host: win32 10.0.26300 x64, Bun 1.4.4, Node 26.3.0
- Command: `bun run test:security` (suite definition v3)
- Selection: sandbox; skip budget 65 case(s)
- Scope: 1 of 6 approved suite(s) — subset run, cannot be a full pass
- Duration: 308.6 s
- Totals: 45 cases, 43 pass, 0 fail, 2 skip
- Exit code: 2

## Suites

| Suite | Status | Cases | Pass | Fail | Skip | Skip budget | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- |
| sandbox | blocked | 45 | 43 | 0 | 2 | 65 | 308622 ms |

## Failures

None.

## Skipped cases

- `test/file-access-escape.test.ts:244` — requires external approval for a symlinked file outside the workspace
- `test/file-access-escape.test.ts:263` — requires external approval for a symlinked directory outside the workspace

## Guard

No guarded credential variable was present.

## Missing suites

None.

## Unsupported scenarios

- Electron runtime security (`webPreferences`, preload object contents, navigation denial) needs a launched app.
- Live OAuth exchanges; no synthetic authorization server exists in the repository.
- Cross-platform credential stores: a run reports the host it ran on, so DPAPI and Keychain evidence has to come from a run on that platform.
- Cross-project subagent execution: the session-to-project check and the project lifecycle transitions are covered, but a subagent invoked through a foreign session is not exercised.
- Packaging, signed builds and any 4 GB hardware claim belong to other work packages.

## Suite limitations

**sandbox**
- A symlink inside the worktree may resolve outside it without external approval (D-WP17-1) — pinned as current behaviour.
- POSIX-only cases skip on Windows; the budgets below record how many and why.

## Notes

- sandbox: packages/core timed out after 300s and produced no verdict
