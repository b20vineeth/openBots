# P0 Namespace Migration — Release Acceptance

Branch `fix/OB-p0-consolidation`, parent commit `fe8cd208` (`refactor(namespace): migrate runtime identifiers to OpenBots and enforce it`). This pass is verification and repair: no feature work, no merge to `main`.

Host: Windows 11, Bun 1.4.4, Node 24.14.1. macOS was not available and is reported as Not Tested.

## 1. Repository-wide namespace verification

`script/namespace-audit.py` scans every tracked text file (8,277 files) for `opencode`, case-insensitive, and classifies each occurrence by path and line rules. It exits non-zero when anything is classified `unauthorized-internal`, and writes `doc/p0/NAMESPACE-AUDIT-REPORT.md` plus `.audit/namespace-audit.json`.

| Classification | Occurrences | Files | Meaning |
|---|---|---|---|
| `documentation-content` | 8,823 | 447 | Docs, plans, reports, README files and translated page copy. |
| `external-dependency` | 2,019 | 415 | Names owned by external packages, services, repositories or published installers. |
| `published-console-content` | 1,304 | 51 | Hosted console pages, legal text, brand assets, installer artifact names, OAuth client metadata. |
| `legacy-compat` | 1,194 | 268 | Reads legacy plugin keywords, tool ids, scoped package names and model ids. |
| `test-fixture` | 1,010 | 217 | Test, e2e and story fixture data; never shipped. |
| `public-alias` | 630 | 166 | `OpenCode*` client/SDK/TUI aliases kept alongside the new `openbots` aliases. |
| `archived-evidence` | 346 | 37 | Recorded audit evidence under `doc/fix/`. |
| `provider-identity` | 136 | 70 | Stored hosted-provider/integration ids that external APIs and saved connections address. |
| `release-tooling` | 121 | 20 | Publishing tooling that addresses already-published packages and installer identities. |
| `environment-fallback` | 86 | 49 | Canonical `OPENBOTS_*` variable with a legacy fallback. |
| `developer-tooling` | 79 | 27 | Benchmark, simulation and packaging tooling over fixture repositories. |
| `public-theme-id` | 63 | 38 | Theme ids stored in user configuration and shipped asset names. |
| `comment-compatibility` | 60 | 42 | Comments documenting a compatibility exception or upstream history. |
| `migration-mechanism` | 47 | 13 | Code that reads legacy data once so an existing installation keeps working. |
| `config-compat` | 9 | 4 | Keybind and sound-pack ids stored in user configuration. |
| `published-legacy-service` | 8 | 2 | Deployed shutdown notice and the audience of an already-deployed GitHub Action. |
| `third-party-header` | 2 | 2 | Header value a third-party provider's billing attributes. |
| **`unauthorized-internal`** | **0** | **0** | **None remaining.** |

Audit exit status: 0. `bun script/check-namespace.ts`: `namespace: ok (1272 files, 23 allowlisted compatibility rules)`.

## 2. Repairs made in this pass

Product and runtime surfaces that still named the retired namespace:

- **App i18n (66 dictionaries):** 464 `OpenCode` display strings and 56 `'opencode2'` command references replaced with `OpenBots` / `'openbots'`. Provider translation keys (`dialog.provider.opencode.*`) stay: they are identifiers of the hosted integration.
- **Icons and theme preload (real bugs):** `index.html` emitted `%OPENCODE_FAVICON%` / `%OPENCODE_APPLE_TOUCH_ICON%` while the icon plugin substituted `%openbots_…%`, so app icons fell through to the browser default; both sides now use `%OPENBOTS_FAVICON%` / `%OPENBOTS_APPLE_TOUCH_ICON%`. `oc-theme-preload.js` read `opencode-color-scheme` while the theme store writes `openbots-color-scheme`, so a saved scheme was ignored on first paint; the preload now reads canonical then legacy. `vite.icons.test.ts`: 7 pass.
- **TUI:** terminal title, update dialog, crash screen and issue URL (`anomalyco/opencode` → this repository), restart prompt, permission placeholder, release highlights, error hints (`openbots models`, `openbots.json`), resume/splash commands (`openbots -s`, `openbots mini -s`), pair hint, 40+ internal plugin/module ids (`openbots.*`), debug temp file, debug query parameter. Keybind ids, sound-pack id and theme ids stay for configuration compatibility.
- **App identifiers:** `VITE_OPENBOTS_*`, `VITE_OPENBOTS_CHANNEL`, `dataset.openbotsMounted`, `openbots:gui-extensions-updated`, IndexedDB `openbots-drafts` (e2e fixtures updated), project config discovery prefers `.openbots` and falls back to `.opencode`.
- **GUI extensions:** 108 files — updater and browser locale strings, browser proxy realm, auth profile names, temp client directory, profiling source tag, restored-storage key, heap dump prefix, extension `Symbol.for` key; `OpenCode`/`OpenCodeClient` consumption of the public alias restored after the bulk rename.
- **Remote SSH bootstrap:** registration markers are `OPENBOTS_SSH_STATUS` / `OPENBOTS_SSH_REGISTRATION_BEGIN|END` on both sides; askpass env vars are `OPENBOTS_SSH_ASKPASS_*`; the service registration glob reads the canonical state directory and then the legacy one; the downloaded CLI cache moved to `.openbots/desktop-ssh`.
- **Server/protocol/client:** API title `openbots HttpApi`, route name `openbots`, client fallback command `["openbots","serve","--service"]`, CORS matcher renamed for the upstream vendor origins.
- **Session UI / stats / posts / merman / simulation / util:** `openbots-find` highlight names and `--openbots-diffs-bg`, line-comment style id, diagram palette helpers, stats site branding and internal slots, posts site branding and worker name, mermaid plugin id `openbots.merman`, network-policy identifier, prompt editor trait owner.

## 3. Canonical path verification

| Surface | Canonical | Verified by |
|---|---|---|
| Configuration | `~/.config/openbots`, project `.openbots`, `openbots.json`/`.jsonc` | `discovery.ts`, `config.ts`, TUI `config-directories.ts`; config tests |
| Application data / cache | `Global.data`, `Global.cache` | `packages/util/src/global.ts`; git tests |
| Databases | data dir (`opencode-next.db` retained as the V1 handoff name the importer reads) | migration tests, database tests |
| Skills / plugins / plans | `config/skill`, `config/plugin`, `~/.openbots/plan` | migration tests, skill suite |
| Logs / temp / runtime installs | `openbots*` prefixes, `openbots-untracked-` | namespace check |
| Sandbox resources | `openbots` profiles, `.openbots-probe` | sandbox lifecycle/watchdog suites |
| Git snapshots | `openbots.gitconfig`, `openbots-pack.lock`, migration of legacy artifacts | `git.test.ts` 16 pass |

No active component creates or modifies a legacy file: legacy trees are read-only inputs to discovery and migration; the migration is copy-only with temp-then-rename, records `namespace-migration.json`, and never deletes.

## 4. Migration integration testing

`packages/core/test/config/migration.test.ts` — 9 tests pass:

| Scenario | Result |
|---|---|
| Fresh installation, no legacy data | complete, empty copy list, status recorded |
| Legacy only (config, skills, plans, V1 database, project settings) | 5 copies, every byte matches, legacy sources still present |
| Both canonical and legacy config | conflict reported, canonical file unchanged |
| Read-only legacy file | copied, legacy content and `0444` mode unchanged |
| Large database (6 MiB) | copied, SHA-256 equal |
| Interrupted run (partial `.migrating-*` sibling left) | sweep removes it, migration finishes the missing copy |
| Repeated migration | second run copies nothing, reports `complete` |
| Existing project configuration on both sides | canonical kept, legacy extra copied, duplicate reported as conflict |
| Existing skills and plans | copied into canonical skill/plan trees |

## 5. Configuration and skill watcher verification

`packages/core/test/config/watch.test.ts` — 5 tests pass, including new cases: legacy project directory watched; canonical and legacy names collapse into one parent entry watch with no duplicate targets; repeated planning yields an identical target set (watchers replaced, not accumulated); legacy direct documents merged into the canonical entry watch. Canonical precedence is enforced by `loadDocuments` (canonical above legacy) and covered by config tests.

## 6. API and internal identifier verification

Headers (`x-openbots-session`, `x-openbots-ticket`, `x-openbots-directory`), IPC channel names, Effect service tags, `OPENBOTS_*` environment variables with legacy fallbacks, CLI binaries `openbots`/`openbots2`, package names `@openbots/*`, protocol schema title, telemetry/OTLP service name, Electron `ai.openbots.desktop`, and desktop notification titles were checked. `bun run check` typechecks the client/server contract in all packages, so the rename did not break the wire contract.

## 7. Database and session integrity

`database.test.ts`, `database-migration.test.ts`, `database-drizzle.test.ts`: 31 pass, 2 skip, 0 fail — schema, journal rollback, restart recovery, and file permissions. Sessions, project associations, message history, preferences, providers, checklist, execution evidence, scheduled jobs, agents and plugin settings are stored under the canonical data directory; migration copies the V1 database byte-identically (hash-verified) and leaves the legacy database as backup. No credentials were read, printed or logged during verification.

## 8. Platform verification

| Area | Windows | macOS |
|---|---|---|
| Desktop build (`electron-vite`) | Pass | Not Tested |
| Web app build (`vite`) + icon bundling | Pass (7 icon tests) | Not Tested |
| Configuration discovery / migration | Pass | Not Tested |
| Runtime discovery / sandbox | Pass (29 sandbox+agent tests) | Not Tested |
| Skill discovery | Pass (67 tests) | Not Tested |
| Git snapshot and restore | Pass (16 tests) | Not Tested |
| Desktop startup / shutdown | Unit tests pass; packaged GUI E2E not run | Not Tested |

## 9. Regression results

| Suite | Result |
|---|---|
| `bun run check` (lint + namespace + typecheck) | 34/34 tasks, exit 0 |
| `script/check-namespace.ts` | ok, 1,272 files |
| `script/namespace-audit.py` | 0 unauthorized |
| Config (`test/config`, 277 tests) | 273 pass, 1 skip, 3 fail — all three pre-existing (`ConfigAgentPlugin` V2 fields, `ConfigNormalize` JSON round-trip, `ConfigProviderPlugin` provider routes) |
| Skills (`test/skill`, 67 tests) | 67 pass |
| Migration (9) + watcher (5) | 14 pass |
| Database (33) | 31 pass, 2 skip |
| Sandbox + agent (29) | 29 pass |
| Desktop unit (`src`, `test`, e2e support, 248) | 245 pass, 3 environment failures: `pwsh` not on PATH for the Windows sandbox ACL installer, and Bun's inability to load Electron's CJS entry as an ES module in two suites |
| App build / desktop build | exit 0 |
| Git diff | reviewed: 276 files, +1,515/−1,376, no unrelated changes; untracked additions are the audit script and report |

Newly introduced regressions: none observed. The three config failures and three desktop failures reproduce independently of this change and touch no migrated identifier.

## 10. Outstanding defects and release decision

Outstanding:

- macOS verification Not Tested (no host).
- Packaged desktop GUI E2E not run in this pass (requires a packaged app session).
- Pre-existing baseline failures listed above remain open and are not part of this migration.
- Compatibility exceptions that require a deprecation window: public `OpenCode*` aliases, hosted provider/integration ids, theme ids, keybind and sound-pack ids, legacy environment fallbacks, legacy-only data reads, published console/legal content, published installer/download identities, and remote SSH installers.

**Decision: READY FOR MERGE**, on Windows evidence, with macOS explicitly Not Tested and the documented compatibility exceptions above. No merge to `main` was performed; this awaits explicit approval.
