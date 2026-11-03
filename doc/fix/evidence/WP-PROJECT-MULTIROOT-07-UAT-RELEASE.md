# WP-PROJECT-MULTIROOT-07 — User Acceptance, Packaging & Rollback Readiness

Read-only verification and non-destructive build inspection. No commit, push, install, publish or
release action was taken, and no installer was built.

Date: 2026-10-29. Host: Windows (Git Bash), Bun 1.4.4, Electron 42 packaging tree.

## 1. Initial repository state

| Item | Value |
| --- | --- |
| Branch | `main` (not switched) |
| HEAD | `de084ea` |
| Modified (20) | `packages/app/src/project-first/sidebar.tsx`, `packages/app/src/runtime/i18n/en.ts`, `packages/app/src/settings/workspaces/{project-folder-missing.tsx, project-folders-view.tsx, project-folders.test.ts, project-folders.ts, project-model.ts, project.css, project.tsx}`, `packages/app/test-browser/project-folders-view.test.tsx`, `packages/core/src/session/move.ts`, `packages/core/test/{project-folders.test.ts, session-move.test.ts}`, `packages/protocol/src/groups/session.ts`, `packages/server/src/{auth.ts, handlers/project.ts, handlers/session.ts, middleware/form-location.ts, middleware/session-location.ts, routes.ts}` |
| Untracked (8 before this document) | 6 evidence documents, `packages/app/src/settings/workspaces/folder-availability.ts`, `packages/server/test/project-scope.test.ts` |
| Schema migrations touched | **none** — no path under `migration/` or `migration.gen.ts` differs from HEAD |
| Versions | root `2.1.4`, `packages/desktop` `2.1.4` |
| Existing artifacts | `packages/desktop/out/{main,preload,renderer}`, `packages/desktop/dist/{builder-debug.yml, win-unpacked}` (both 2026-10-26), `resources/openbots-cli.exe` (265,226,632 bytes, 2026-10-26 08:53), `resources/openbots-cli.version` |

Nothing was reset, stashed, cleaned, committed, pushed, installed or published. Concurrent work in the
tree was left untouched.

## 2. Prerequisite status — FAILS

| Prerequisite | Status | Evidence |
| --- | --- | --- |
| D-WP17-7 approved | yes | `DECISION-REGISTER.md`, `WP-17-ISO3-DECISION-01.md` |
| D-ISO3-6 approved | yes | same |
| Request-scoped caller identity | present, incomplete | `packages/server/src/auth.ts`, `middleware/authorization.ts` |
| Project authorization on sessions | partial | P0-01 residual: `session.list`, `session.active`, `/api/event`, `session.log` unfiltered |
| Session move confinement | partial | P0-02 residual: an **owner**-credential holder can still move a session anywhere |
| Canonical folder containment + tool permissions | present | `packages/core/src/file-access.ts`, `project-roots.ts`, tests in §5 |
| Multi-root implementation | present | `project-v2-roots`, `project-folders`, `search-targets` |
| Revocation | **absent** | Q-1 unresolved; no credential registry; v2 issuance disabled |
| D-WP17-9 (same-OS-user credential protection) | **not implemented** | no code |

Because credential protection and revocation are unresolved, ISO-3 remains **OPEN** and §2's gate is
not met. The remainder of this document records what could still be verified independently.

## 3. Environment limitations

| Area | Result | Why |
| --- | --- | --- |
| Electron runtime UAT | NOT VERIFIED | A dev launch would attach to the live managed service and load the operator's real profile; the only packaged binary on disk predates this work (§7). Native Electron windows are not capturable by the available inspection tools, so a launch could not have produced the required visual evidence anyway. |
| macOS | NOT VERIFIED | No macOS host. |
| 4 GB RAM profile | NOT VERIFIED | No representative constrained host; inventing numbers was not an option. |
| Windows installer | NOT VERIFIED | No installer artifact exists and building one rewrites shared state (§8). |

Reference screenshots exist from earlier work packages (`doc/fix/evidence/wp17a06/`,
`wp17a08/01-edit-project-light.png`, 2026-10-29 01:49–02:08). They show the real sidebar (Projects,
project tree, plus button, no horizontal tabs, no right-side panel) and the Settings → project page
with a Source folders section: three folder rows, `Primary` badge, `Make primary`, per-row remove,
`Add folder`, `Cancel` / `Save`. They are **reference for the intended layout only**; they predate the
folder-card changes in this work and are not WP-07 UAT evidence.

## 4. Focused automated verification

Every command ran from its package directory with `set -o pipefail`; the reported exit code is the
test command's, not `tail`'s.

| # | Command | Result | Exit |
| --- | --- | --- | --- |
| 1 | `packages/server`: `bun test test/isolation.test.ts test/auth.test.ts test/project-scope.test.ts test/process.test.ts` | **19 pass, 0 fail**, 242 expect, 18.93 s | 0 |
| 2 | `packages/core`: `bun test test/project-folders.test.ts test/project-v2-roots.test.ts test/session-move.test.ts test/file-access.test.ts` | **65 pass, 1 skip, 0 fail**, 192 expect, 21.71 s | 0 |
| 3 | `packages/app`: `bun test src/settings/workspaces/project-folders.test.ts` | **28 pass, 0 fail**, 90 expect | 0 |
| 4 | `packages/app`: `bun test src/project-first/sidebar-state.test.ts` | **22 pass, 0 fail**, 39 expect | 0 |
| 5 | `packages/app`: `bun test --conditions=browser --isolate --preload ../openbots/ui/test/solid-jsx.ts --preload ./happydom.ts ./test-browser/project-folders-view.test.tsx` | **11 pass, 0 fail**, 41 expect | 0 |
| 6 | `packages/desktop`: `bun run typecheck` (`bun check --no-script -b`) | no type errors, 2,675 files / 2 projects, 2.90 s | 0 |
| 7 | repo root: `bunx oxlint` | **0 errors**, 1,979 warnings | 0 |

Totals for the multi-root and ISO-3 surface: **145 passed, 1 skipped, 0 failed**.

The skip is the pre-existing `Session.move > recovers an idle session from an unreadable source
directory` case, skipped by the file itself, not by this package.

Harness note, recorded because it first looked like a failure: invoking test 5 as plain
`bun test ./test-browser/project-folders-view.test.tsx` exits 1 with
`Export named 'jsxDEV' not found in module 'solid-js'`. The file needs the flags from the project's
`test:browser` script (`--conditions=browser`, the solid JSX preload and `happydom`). With them it
passes. No source change was needed or made.

Lint caveat: the 1,979 warnings all come from one advisory rule, `anti-slop(require-readable-spacing)`,
enabled only for `packages/app/**`, `packages/desktop/**`, `packages/gui-extensions/**`,
`packages/openbots/ui/**`, `packages/session-ui/**` in `.oxlintrc.json`. 147 of them fall in four app
files this work touched (`sidebar.tsx` 95, `project-folders.ts` 42, `project-model.ts` 7,
`project.tsx` 2). They are warnings, not errors, they do not fail `bun run check`'s lint stage, and
they were not reconciled line-by-line against HEAD — see P2-09.

## 5. Multi-root acceptance, as far as automation reaches

| Acceptance criterion (§22) | Result | Evidence |
| --- | --- | --- |
| One project holds several folders | PASS (unit) | `project-v2-roots` 1–3: identity and primary preserved, three folders keep insertion order across updates and reads |
| Duplicate roots rejected | PASS | `project-v2-roots` 4 |
| Folders survive a reopen | PASS (DB level) | `project-v2-roots` 12: associations survive a database reopen |
| Removal never deletes the directory | PASS | `project-v2-roots` 5, 12 |
| Removal blocked while conversations use the folder, with no side effect | PASS | `project-v2-roots` 6 |
| Primary outside configured roots rejected | PASS | `project-v2-roots` 8 |
| Archive/restore preserve folders | PASS | `project-v2-roots` 9 |
| Adding a folder grants no permission | PASS | `project-v2-roots` 11 |
| Add / remove / promote / reveal gating in the UI | PASS (DOM) | `project-folders-view` 11 tests: row per folder with full path and primary marker, only extra folders removable, unsaved folder cannot be revealed, save/cancel disabled until dirty, duplicate-save blocked |
| Missing folder labelled with reconnect | PASS (DOM + model) | `project-folders-view`, `project-folders` reconnect cases |
| Reveal of a saved folder | PASS (model only) | `project-folders`: only a saved folder is revealable, path spelling irrelevant — the native reveal call itself is Electron-only and unverified |
| Folder associations survive an **application** restart | NOT VERIFIED | Verified at the database layer only; requires a real Electron relaunch |

## 6. Conversation, agent and terminal behavior

| Consumer | Multi-root | Verified | Note |
| --- | --- | --- | --- |
| Conversation ownership | yes | PASS | `project-folders` 29: two conversations in different projects never adopt each other's folder set; `isolation`: a session keeps the placement it was created with |
| Agent file read | yes | PASS (unit) | `project-folders` 3–4, 7–11: associated folder reads internal, other project's folder external, most specific folder owns the target |
| Agent file write | yes | PASS (unit) | `project-folders` 12, 21–22: denied approval leaves the file untouched; allowed only with the folder approval |
| Search (glob/grep) | yes | PASS (unit) | `project-folders` 16–20: every folder searched and labelled, result limit bounds a whole-project search, a folder missing from disk does not fail the search, nested folder not searched twice |
| Terminal cwd | yes | PASS (unit) | `project-folders` 26: black-box terminal cwd follows the same folder boundary |
| Subagents | inherited, bounded | PASS (unit) | `project-folders` 13: a child session inherits only the parent's project folder set; execution-level evidence is P1-04 |
| MCP | no | BLOCKED | P1-02: `roots/list` still advertises one root; needs N-4/F5-3 plus P0-01 |
| File explorer | n/a | NOT IMPLEMENTED | P1-01: no multi-root tree exists; Edit Project folder cards are the only multi-root UI |

## 7. Windows packaging — configuration inspected, artifact not built

Configuration: `packages/desktop/electron-builder.config.ts`, channel resolution from
`openbots_CHANNEL` (unset here → `dev`).

Correct and verified by reading the config:

- Product name `OpenBots Editor` (prod) / `OpenBots Editor Beta` / `OpenBots Editor Dev`; runtime identity in `src/main/constants.ts` matches (`com.openbots.editor` for prod).
- Icons present: `resources/icons/icon.ico` (56,486 B), `resources/icons/icon.icns` (733,629 B).
- Windows target `nsis`, `oneClick: true`, `perMachine: false` (per-user install), custom `installer.nsh`, protocol schemes `openbots` and `openbots`.
- `extraResources` ships `openbots-cli.exe` + `openbots-cli.version`, and an `afterPack` hook that fails the build when the CLI is empty, the wrong native arch, or node-pty's `conpty.node` is empty.
- Startup shell: splash is 420×260, `show: false`, shown on `ready-to-show` (`windows/splash.ts`); the main window is `show: false` (default 1280×800) and is only shown once the renderer reports its shell has mounted (`windows/index.ts:211`). No full-screen loading window exists in the code path — structurally consistent with §4/§12, but unverified at runtime.

Not verified:

- No installer artifact exists. `dist/` contains `win-unpacked` and `builder-debug.yml` only.
- `bun run package:win` was **not** run: `prebuild` rewrites `resources/openbots-cli.exe` (265 MB) and `package:win` writes into the existing `dist/win-unpacked`, both shared state this package must not overwrite.
- Signing is skipped unless `GITHUB_ACTIONS=true` (`signWindows` early-returns), so a locally built installer would be unsigned.
- `verifyUpdateCodeSignature: false`.

## 8. macOS — NOT VERIFIED

Inspected only: `dmg` + `zip` targets, hardened runtime, entitlements (`entitlements.plist`,
`entitlements.cli.plist` for the Bun CLI), `notarize: true`, `gatekeeperAssess: false`, icon and
`NSAutoFillRequiresTextContentTypeForOneTimeCodeOnMac`. Bundle identifier resolves through
`APP_IDS`. Finder reveal, native picker and preload/IPC behavior on macOS were not exercised. No claim
of macOS support is made on the basis of Windows inspection.

## 9. Upgrade compatibility

| Item | Result | Basis |
| --- | --- | --- |
| Schema changes in this work | **none** — no migration path differs from HEAD | `git status` |
| Projects / project IDs / roots / primary / conversations / messages | preserved by construction | the work adds authorization checks and UI, not storage; `project-v2-roots` 1–3, 9–10, 12 confirm the stored shape |
| Authorization state | unchanged files; owner credential model untouched | `auth.ts`, no registry added |
| Legacy unrestricted credentials silently restored | no — legacy v1 device tokens are rejected and v2 issuance stays disabled | `auth.test.ts` in run 1 |

A synthetic-profile upgrade was not executed (§3): it needs an Electron relaunch against a copy of a
profile, which this package could not perform.

## 10. Backup and rollback

Storage locations (read from code, not guessed):

| Data | Location |
| --- | --- |
| Root of all state | `Global.Path.data` — `$XDG_DATA_HOME/openbots`, defaulting to `~/.local/share/openbots` on Windows and macOS (`packages/util/src/global-roots.ts`) |
| Database | `<data>/openbots.db` for prod/latest, `<data>/openbots-dev.db` for a dev build, overridable with `openbots_DB` (`packages/cli/src/database-path.ts`) |
| Sidecars | `<db>-wal`, `<db>-shm`; SQLite runs `journal_mode = WAL`, `synchronous = NORMAL` |
| Settings / skills | `$XDG_CONFIG_HOME/openbots` (e.g. `~/.config/openbots`) |
| Credentials | the server password file under the install's config/state root; **no** per-device registry exists (Q-1) |

Consistent backup boundary: with the app closed, copy the database **and** every sidecar that exists
after `PRAGMA wal_checkpoint(TRUNCATE)`; do not copy the `.db` alone while `-wal` holds committed
pages.

Restoration test (synthetic data only, `.tmp/wp07-rollback/restore-test.ts`): created a WAL-mode
database with the server's pragmas, a project, two roots, two sessions; checkpointed; copied
`db` + `-wal` + `-shm`; deleted the profile; restored; reopened.

```
copied: openbots-dev.db, openbots-dev.db-wal, openbots-dev.db-shm | db bytes: 24576
integrity: { integrity_check: "ok" }
roots: [ C:/tmp/frontend, D:/tmp/backend ]
sessions: { n: 2 }   after insert: { n: 3 }
```

Restoration passes for this mechanism. **Rollback does not restore access state**: there is no
credential registry, so rolling the binary back changes who the *code* admits, not what any credential
was granted — and a rollback to the 2026-10-26 artifact would restore the pre-scoping server (§11,
P1-05). No downgrade or replacement of the active installation was performed.

## 11. Findings

Ids P0-01…P2-05 carry over from `WP-PROJECT-MULTIROOT-06-REMEDIATION.md` / `-05`; P1-05…P2-09 are new
in this package.

| ID | Sev | Finding | Where | Expected | Actual / impact | Recommended fix |
| --- | --- | --- | --- | --- | --- | --- |
| P0-01 | P0 | `session.list`, `session.active`, `/api/event`, `session.log` compare no caller claim | `packages/server/src/handlers/session.ts`, event feed | list/active filtered by principal, `total`/pagination still correct | a scoped caller can enumerate other projects' sessions; release blocker | filter in the store query, then re-cover with `project-scope` tests |
| P0-02 | P0 | Owner-credential holder can move a session to any directory | `packages/core/src/session/move.ts`, projector | D-ISO3-6 refuses cross-project moves for every principal | scoped callers refused; owner unrestricted | add the `projectV2ID` consistency rule for the owner path |
| P0-03 | fixed | Project roots mutable by any credential holder | `packages/server/src/handlers/project.ts` | owner-only | **FIXED**, test-covered | — |
| P1-01 | P1 | No multi-root file explorer | app | tree with one expandable node per root | absent; §11 cannot pass | separate feature package |
| P1-02 | P1 | MCP advertises one root | `packages/core/src/mcp/client.ts` | authorised roots only | leaks nothing but under-reports the workspace | after N-4/F5-3 + P0-01 |
| P1-03 | P1 | No in-flight revocation | runner/tool loop | running work re-checks permission at each step | removal applies to new calls only | needs the Q-1 policy |
| P1-04 | P1 | Subagent isolation has no execution evidence | `packages/core/src/tool/plugin/subagent.ts` | bounded child execution test | unit-level inheritance only | runner-level test |
| **P1-05** | **P1** | **The packaged app predates this work** — `dist/win-unpacked` (2026-10-26 23:40) embeds `resources/openbots-cli.exe` (2026-10-26 08:53), a 265 MB Bun-compiled bundle of the server; every ISO-3 and multi-root change is in that bundle, not in `app.asar` | `packages/desktop/dist/win-unpacked/resources/` | build produced from the current tree | UAT or shipment of `dist/` would exercise the pre-scoping server with none of the authorization fixes | rebuild with `bun run prebuild` + `bun run package:win`; never ship the existing `dist/` |
| **P1-06** | **P1** | Prod/beta auto-update points at an upstream service (`https://openbots.ai/update/api/…`), and `verifyUpdateCodeSignature: false` | `electron-builder.config.ts` (`publish`, `win`) | an OpenBots-controlled feed | an OpenBots prod build would check upstream openbots for desktop updates; unsigned update metadata accepted | decide the update feed before any prod build |
| P2-06 | P2 | `artifactName` and Linux `packageName` still use the upstream `openbots-desktop-…` / `openbots` names while `productName` is OpenBots Editor | `electron-builder.config.ts` | installer filename matches the product | confusing download name only | rename when the release channel is decided |
| P2-07 | P2 | No installer artifact exists; only `win-unpacked` + `builder-debug.yml` | `packages/desktop/dist` | NSIS one-click per-user installer | per-user install path, uninstall and protocol registration unverified | build and install into a throwaway profile |
| P2-08 | P2 | Local Windows packaging is unsigned (signing runs only on `GITHUB_ACTIONS=true`) | same | documented signing path | local test builds trip SmartScreen | sign in CI only; document it |
| P2-09 | P2 | 147 advisory `require-readable-spacing` warnings in four touched app files (1,979 repo-wide, 0 errors) | `.oxlintrc.json` `packages/app/**` override | warning-free additions | noise in review, nothing blocks | reconcile per file or scope the rule |
| P2-01…P2-05 | P2 | Availability cannot distinguish missing from denied; probe cost via `fs.list`; no watcher for project roots; two Windows symlink skips; probe anchor when the first root is gone | `handlers/fs.ts`, `filesystem/watcher.ts`, `file-access` tests | — | unchanged from WP-05 | unchanged |

## 12. Security regression results

| §14 check | Result | Evidence |
| --- | --- | --- |
| Unauthorized project access denied | PASS (scoped) | `project-scope`: cannot read, list or repoint another project; `project-folders` 7–8 |
| Foreign session access denied | PASS (scoped) | `project-scope`: own project only; refusals are `SessionNotFoundError` — indistinguishable from unknown ids |
| Forged project IDs rejected | PASS | `project-scope`; `allowsProject` compares the signed `prj` claim to the resource |
| Unauthorized roots rejected | PASS | `project-scope`: source folders change is owner-only |
| Path traversal rejected | PASS | `project-folders` 25: a relative path never resolves into another folder |
| Symlink/junction escape rejected | PASS (Windows-covered) | `project-folders` 15 (R-1); two platform skips remain (P2-04) |
| Removed-root access rejected | PASS | `project-folders` 14: removing a folder revokes it on the next request |
| File writes require approval | PASS | `project-folders` 12, 21–22; `file-access` denial propagation |
| Terminal execution bounded | PASS (unit) | `project-folders` 26 |
| Subagent permissions do not expand | PASS (unit only) | `project-folders` 13 |
| MCP boundaries enforced | BLOCKED | P1-02 |
| Denied mutations have zero side effects | PASS | `project-folders` 12, 21; `project-v2-roots` 6, 8 |

**The release must not be marked ready while P0-01 and P0-02 stay partial**, regardless of the green
matrix above: every row that says "scoped" is about paired-device credentials, and the owner path is
still install-wide (P0-02) with enumeration gaps (P0-01).

## 13. Performance — NOT VERIFIED

No 4 GB profile, no measurement. What is known structurally: this work adds no watcher and no
background service (P2-03: project roots have no watcher at all), the folder-availability probe is one
bounded `fs.list` per folder (P2-02), and search is bounded by the existing result limit
(`project-folders` 19). No startup, memory or watcher-count number is claimed.

## 14. What a human must run

The parts this package could not execute, in the order that answers the release question:

1. Isolated profile: set `XDG_DATA_HOME`, `XDG_CONFIG_HOME`, `XDG_STATE_HOME`, `XDG_CACHE_HOME` to a
   temp directory and `openbots_DB=uat.db`, then launch the app. Everything below then touches
   synthetic state only.
2. Splash and main window, light and dark, the simplified project menu, plus-button conversation
   creation, Edit Project round trip (add on a second drive, reveal, remove, save, restart).
3. One conversation across two roots: ask it to search and read a file in each, confirm results name
   the root, then restart and confirm history and folder set.
4. `bun run prebuild` then `bun run package:win` into a fresh output directory, install into the
   throwaway profile, and repeat step 2 against the installed binary — this is the only way to see
   P1-05 closed.
5. macOS: repeat 2–3 on a Mac; nothing here substitutes.

## 15. Release recommendation

**NOT READY.**

Mandatory security prerequisites fail (ISO-3 open: P0-01 and P0-02 partial, D-WP17-9 unimplemented,
Q-1 unresolved), Electron runtime UAT was not performed, packaging was not built or installed, macOS
and 4 GB were not verified, and the one packaged artifact on disk would ship without any of the
authorization work (P1-05).

| Measure | Count |
| --- | --- |
| P0 findings | 2 (P0-01 partial, P0-02 partial) |
| P1 findings | 6 (P1-01…P1-04, P1-05, P1-06) |
| P2 findings | 9 (P2-01…P2-09) |
| Focused tests | 145 passed, 1 skipped, 0 failed |
| Typecheck | desktop PASS; protocol/core/server/client/app PASS as recorded in WP-06, not re-run here |
| Lint | 0 errors, advisory warnings only |
