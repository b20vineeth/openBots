# OpenBots Storage Cleanup Report

Date: 2026-11-23. Host: Windows 11 Home 10.0.26300 x64, 15.72 GB RAM.
Repository: `b20vineeth/openBots` at `D:\app\proj\openbots-dev`.

## 1. Result

| Measure | Value |
| --- | --- |
| Free space on `D:` before | **8.7 MB** (0 GB of 500 GB) |
| Free space after build-output cleanup | 3.7 GB |
| Free space after dependency cleanup | **204 GB** |
| Total recovered from `D:` | **~197 GB** (dependency trees) + 3.7 GB (build output) |
| `D:` in use after | 297 GB of 500 GB (60%) |
| Other drives | `C:` 16 GB free, `E:` 160 GB free |

The immediate blocker was `ENOSPC` during `bun install` in a new worktree. That is resolved: a fresh
worktree can install again, and 204 GB is available for builds, packaging and Playwright runs.

## 2. What caused it

The repository root has **93 Git worktrees** (`.audit/`, `.w/`, `.worktrees/`) accumulated across work
packages. Most carried a full, independent `node_modules`: the root checkout alone is 8.9 GB and the
R11 worktree 3.2 GB, so dozens of worktrees accounted for the bulk of the 500 GB.

Measured sources:

| Location | Size | Category | Safety | Action |
| --- | --- | --- | --- | --- |
| `D:\app\proj\openbots-dev` (root) | — | Source | Protected | Preserved |
| Root `node_modules` | 8.9 GB | Dependencies | Conditional | Kept (active checkout) |
| `.worktrees/OB-r11-closure/node_modules` | 3.2 GB | Dependencies | Conditional | Kept (live server runs from it) |
| 41 merged worktrees' `node_modules` | ~189 GB | Dependencies | Conditional | **Removed with approval** |
| Root `packages/cli/dist` | 2,390 MB | Build output | Usually safe | Removed |
| Root `packages/desktop/dist` | 1,106 MB | Build output | Usually safe | Removed |
| Root `packages/app/dist` | 163 MB | Build output | Usually safe | Removed |
| Root `packages/*/dist` (others) | ~50 MB | Build output | Usually safe | Removed |
| Root `.turbo` | 19 MB | Cache | Usually safe | Removed |
| Root `node_modules/.cache` | small | Cache | Usually safe | Removed |
| `C:\Users\Vineeth\.bun\install\cache` | 11 GB | Cache | Review | Preserved (C:) |
| `C:\Users\Vineeth\AppData\Local\npm-cache` | 5.4 GB | Cache | Review | Preserved (C:) |
| `C:\Users\Vineeth\AppData\Local\ms-playwright` | 1.9 GB | Tools | Review | Preserved |
| `C:\Users\Vineeth\AppData\Local\electron\Cache` | 604 MB | Cache | Review | Preserved |
| `/tmp` (C:) | 3.5 GB | Temp | Conditional | Preserved |

## 3. Cleanup performed

### Build output (no approval needed; regenerable)

Removed from the **root checkout only**, which had no running process:
`packages/{cli,desktop,app,core,schema,ai,protocol,server,client,util,simulation,sdk,plugin,plugin-browser,codemode}/dist`,
`.turbo`, `node_modules/.cache`. Recovered 3.7 GB.

### Dependency trees (explicit approval given)

Selection rule, enforced twice — once when compiling the list and again immediately before each
deletion:

1. Worktree working tree completely clean (`git status --porcelain` empty).
2. `HEAD` already contained in `origin/main` (`git merge-base --is-ancestor HEAD origin/main`), so every
   commit in that worktree is in `main`.

41 worktrees met both conditions and were stripped of `node_modules`, `dist`, `out`, `.turbo`,
`coverage` and `test-results`. **41 stripped, 0 skipped.** Source files, `.git` pointers, branches and the
worktrees themselves were untouched.

## 4. Skipped and protected

- **31 worktrees with uncommitted changes** — not touched at all; their `node_modules` remain.
- **Root checkout** (`fix/OB-project-folder-icons`) — only regenerable `dist`/`.turbo` were removed; its
  three pre-existing untracked paths (`.w/`, `appprojopenbots-dev.tmpsnk/`,
  `doc/fix/security/46b1f620c424/`) were preserved.
- **`OB-r11-closure`** — kept intact because a live OpenBots server (PID 2268) runs from it.
- **`feature/OB-screenshot-verification`** branch and its worktree — preserved. Its partial, failed
  `node_modules` was removed as part of the approved set; the branch itself is unchanged.
- **Audit evidence** (`.audit/`, `doc/audit/screenshots/`, `doc/fix/**`), SQLite databases, `.env` files,
  credentials and application data: none deleted.
- **`C:` caches** (Bun, npm, Playwright, Electron) and `/tmp`: preserved; they were not the drive under
  pressure.

No `git clean`, `git reset`, force removal, branch deletion or worktree deletion was used.

## 5. Worktree state

| Check | Result |
| --- | --- |
| Worktrees listed before | 93 |
| Worktrees listed after | 94 (one added: `docs/OB-storage-cleanup`) |
| Worktrees still holding `node_modules` | 35 |
| Branches `fix/OB-r11-closure`, `feature/OB-screenshot-verification` | present |
| `origin/main` | `1cd9243e` (unchanged by this task) |
| Stripped worktree source intact (spot check `OB-wp-r11`) | clean status, `packages/core/src/cli.ts` present |

## 6. Verification after cleanup

| Check | Result |
| --- | --- |
| `bun run check` (root) | **exit 0**, 34/34 tasks, 1m16s (cache was cleared, so nothing was served from Turbo) |
| Focused test `packages/core` `model-free.test.ts` in `OB-r11-closure` | **8 pass / 0 fail** |
| Same test in the root checkout (older branch base) | 4 pass / 4 fail — expected: that checkout predates the model fix now on `main`, unrelated to cleanup |
| Sandbox launcher | `packages/core/native/windows-sandbox/bin/openbots-sandbox.exe` present in `OB-r11-closure` |
| Electron runtime | `packages/desktop/node_modules/electron/dist/electron.exe` present in root |
| Playwright | `packages/desktop/node_modules/.bin/playwright.exe` present in `OB-r11-closure` |
| Live server | PID 2268 still running from `OB-r11-closure` |
| Bun / Node | 1.4.4 / v24.14.1 |
| Screenshot worktree recovery | `bun install --frozen-lockfile` → **2,163 packages in 70 s, exit 0** (the install that had failed with `ENOSPC`) |
| Electron in that worktree | Bun skipped the package postinstall, so `node packages/desktop/node_modules/electron/install.js` was run explicitly → `dist/electron.exe`, 246,588,416 bytes |
| Playwright in that worktree | `packages/desktop/node_modules/.bin/playwright.exe` present |

**Not run:** full core and server suites, Electron E2E, and packaging. They were not required to prove the
cleanup safe, and the full core suite alone takes ~30 minutes.

## 7. Remaining risk

- 35 worktrees still carry dependency trees; another cleanup would recover more, but those worktrees are
  dirty or not yet merged into `main` and must be reviewed individually.
- `C:` has 16 GB free while 11 GB of Bun cache and 5.4 GB of npm cache sit unused. Safe to prune later
  with `bun pm cache rm` and `npm cache clean --force` if `C:` becomes the constraint.
- Playwright and Electron downloads live on `C:` by default; keeping them there is preferable to
  duplicating them per worktree.
- A worktree stripped today needs `bun install --frozen-lockfile` before it can build or test again. The
  Bun cache on `C:` makes that offline-capable and fast.

## 8. Recommended future practice

1. Before creating another worktree, ask whether an existing one can be reused; the count grew to 93.
2. Remove a worktree (after confirming it is merged and clean) instead of leaving it with a full
   dependency tree: `git worktree remove <path>` — this task did not delete any.
3. Keep one "hot" worktree with dependencies and strip the rest, as done here.
4. Delete `dist` and `.turbo` before a large packaging run rather than after the disk fills.
5. Watch `D:` free space before `bun install`; the failure mode is a half-linked `node_modules` and an
   `ENOSPC` install.
6. Retention: keep screenshots and test artifacts only for the current acceptance cycle; the audit
   directories are evidence and were preserved deliberately.

## 9. Scope

No application source code, protocol, dependency version or lockfile was changed. No commit, push or merge
was part of the cleanup itself; the only repository change is this report.
