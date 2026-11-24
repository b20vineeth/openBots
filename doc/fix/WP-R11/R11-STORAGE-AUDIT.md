# WP-R11 — storage audit

Measured on the Windows host during this pass. Values are approximate directory sizes, recorded to bound disk use;
they are not a retention policy.

| Item | Size / value |
|---|---|
| `packages/desktop/out` (production build) | 172 MB |
| `doc/audit/screenshots` | 28 MB |
| `node_modules` | 3.2 GB |
| Git pack | 158.46 MiB |
| Free space on `D:` | 258 GB |
| Reused worktrees | 1 active verification worktree plus existing historical worktrees; none deleted |

## Evidence retained

- `doc/audit/screenshots/.run.json` points at run `20261124T080639Z-666aabe` and commit `666aabe4`.
- Screenshot directories created by this pass: `plan/`, `quote/`, `file-activity/`, `browser-app/` under
  `doc/audit/screenshots/`.
- Playwright failure artefacts live under each `packages/desktop/e2e/*/artifacts/` directory and are ignored by
  Git (`packages/desktop/.gitignore`).

## Cleanup policy applied

- No user projects, source files, Git history, active checkpoints or verification evidence were deleted.
- No historical worktree was removed.
- Temporary debug image `quote-fail.png` was removed after inspection.
- The production build output was reused between suites; no duplicate build tree was created.

## Gaps

- There is no storage-management UI verified in this pass for build caches, browser caches, indexes, screenshots,
  logs, checkpoints or generated documents.
- No bounded-retention or automatic cache-cleanup path was exercised.
- The screenshot and Playwright artefact growth is bounded only by manual cleanup today.

Storage management therefore remains **PARTIAL**: measured and preserved, but not product-verified.
