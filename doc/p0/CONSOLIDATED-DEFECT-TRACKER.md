# P0 consolidated defect tracker — Gate 0 audit

Status values: **NOT STARTED**, **IN PROGRESS**, **IMPLEMENTED**, **VERIFIED**, **FAILED**, **BLOCKED**.
`IMPLEMENTED` is never read as `VERIFIED`; a claim needs a command and its output in this repository.

Base for every measurement below: `origin/main` at `9c61d890` (2026-11-21), worktree
`.worktrees/OB-p0-consolidation`, branch `fix/OB-p0-consolidation`, host Windows 11 / Bun 1.4.4.
macOS was not available on this host; nothing is claimed for it.

## 1. Repository audit (Gate 0)

| Fact | Evidence |
| --- | --- |
| `origin/main` = `9c61d890`, 32 commits ahead of the pre-existing checkout | `git fetch origin main`, `git rev-list --left-right --count origin/main...HEAD` = `32 0` |
| The pre-existing checkout was on `fix/OB-project-folder-icons` with unrelated untracked files (`appprojopenbots-dev.tmpsnk/`, `doc/fix/security/46b1f620c424/`) and 40 other worktrees | `git status`, `git worktree list` — left untouched; work continues in a separate worktree |
| PR #114 (`feature/OB-build-execution`) is merged | `git log --all --grep="#114"` → `51733042` |
| PRs #119 and #120 (`fix/OB-p0-runtime-stabilization`) are merged | merge commits `904f6f5d`, `d68b72d0`; they carry the sandbox scratch-path and drive-mapping fixes |
| PRs #121, #122 and #123 are **audit documents only** | their merge commits point at `27a9e3b6`, `9f296935`, `a116be7a`, each `docs: add the … gate A audit`; `git ls-tree` on `origin/main` finds no `script_execute`, Java-analysis or SQL-analysis source |
| `build_verify` is a real registered tool | `packages/core/src/tool/plugin/build.ts`, registered by `packages/core/src/plugin/internal.ts`, exercised by `packages/core/test/tool-build-integration.test.ts` |

Classification: `doc/audit/*/GATE-A-AUDIT.md` describes architecture, not shipped features. Workstreams
E, F and G are therefore **NOT STARTED** in implementation terms regardless of the merged PR numbers.

## 2. Workstream status

| ID | Item | Priority | Status | Evidence / blocker |
| --- | --- | --- | --- | --- |
| A1 | npm/Node execution, `NODE_OPTIONS`, scratch path | P0 | **VERIFIED (Windows, this pass)** | The scratch path was already correct. `Runtime.WindowsRuntime.requirements` *assigned* `NODE_OPTIONS`, discarding the user's options and applying the `node --test` isolation workaround to every Node process; the specification test failed. npm/npx now get the symlink flags, `node` gets none, `nodeOptions()` preserves user flags, drops code-loading flags (`--require`, `--import`, `--loader`, `--env-file`), and adds `--test-isolation=none` only to a command that starts Node's test runner. |
| A2 | Windows sandbox drive allocation and recovery | P0 | **VERIFIED (Windows, real processes)** | Owner-aware recovery, plus this pass: the ledger is read-modify-written under an atomic directory lock, an owner is identified by pid *and* process start (a pid that started after the mapping is not the owner), unreadable records are preserved instead of dropped, and every removal is re-verified immediately before `subst /d`. Real-process tests: SIGKILL recovery and two concurrent allocators where only the dead owner's drive is released. Residual host state in §6. |
| A3 | Launcher provenance and integrity | P0 | PARTIALLY VERIFIED | Implemented and exercised in a source checkout: manifest `sha256` of the launcher file (replacement detected as `hash_mismatch`), `sourceDigest` compared with `launcher.cs`, protocol version 2 required, and a confinement self-test that must allow and deny. A packaged artifact does not exist on this host, so the packaged path and signing-dependent controls remain unverified. |
| A4 | Java and Maven execution | P0 | BLOCKED | Machine-wide JDK is not grantable to an AppContainer; a per-user JDK install needs user approval |
| A5 | macOS confinement and execution | P0 | BLOCKED | No macOS host; `runtime.ts` correctly refuses every plan on Darwin |
| B | `build_verify` execution evidence | P0 | **FIXED this pass (D-06)** | A blocked command that had started produced two records: one from its execution and one from its own check. Evidence now derives a second record only from a planner-blocked check that never produced an execution, and every run carries a unique `executionId`. Retries remain separate records. New gate: `test/tool-build-evidence.test.ts`. |
| C | Context budget, compaction, security | P0 | PARTIALLY VERIFIED | See C-01…C-04 |
| C-01 | Legacy `opencode` identifiers in outbound headers | P0 | **VERIFIED FIXED** | `bun test test/session-compaction.test.ts` → 26 pass / 0 fail on `9c61d890`; `App.make()`/`App.useragent()` are OpenBots (`packages/core/src/app.ts`). The Gate A audit's failure no longer reproduces. |
| C-02 | Desktop compaction action, usage indicator, status | P1 | NOT STARTED | TUI-only today |
| C-03 | Model-aware token estimation and pre-dispatch overflow check | P1 | NOT STARTED | `util/token.ts` is `length / 4`; overflow is detected after provider rejection |
| C-04 | Compaction security: summaries untrusted, redaction, retention | P0 | IN PROGRESS | Additive compaction and `tool-output.ts` redaction/truncation exist; no regression test proves a summary cannot override instructions |
| D1 | Database agent references nonexistent tools | P0 | **IMPLEMENTED this pass** | Fixed in `packages/core/src/builtin-agent.ts`; catalogue held `sql`, `schema-inspection`, `query-plan`, `migrations`, none registered. Gate: `test/builtin-agent-tools.test.ts` |
| D2 | Remaining legacy `opencode` identifiers (paths, temp dirs, watchers) | P0 | **Runtime namespaces migrated and enforced** | Discovery is `openbots.json(c)`, `.openbots`, `%ProgramData%\openbots` and `ai.openbots.managed`; `opencode.json(c)`, project `.opencode`, the legacy system directory and `ai.opencode.managed` are read below them (§8). Test roots are `openbots-core-test-*`, the built-in guide is `skill/openbots.md`, plans live in `~/.openbots/plan`, and the skill watch is OpenBots-first with legacy read-only. `test/config/config.test.ts` 50 pass / 0 fail. Remaining: git snapshot artifacts (§6). |
| D3 | Agent configuration consistency | P0 | **IMPLEMENTED this pass** | The same gate validates tool references, delegation targets and duplicate declarations. Provider/model availability and skill/plugin enablement remain open. |
| E | `script_execute` | P1 | NOT STARTED | Architecture only (`doc/audit/script-execution/GATE-A-AUDIT.md`) |
| F | Java codebase analysis | P0 | NOT STARTED | Architecture only; the existing parser extractor (`parser/extract/java.ts`) is syntax-only |
| G1 | Offline SQL analysis | P0 | NOT STARTED | Architecture only |
| G2 | Live database connectivity | P0 | BLOCKED | Depends on G1 and the database security acceptance requirements; unrestricted SQL execution stays disabled by design |

## 3. D1/D3 root cause and correction

**Confirmed defect.** `BuiltinAgent.definitions` is product data consumed twice: it is rendered into the
agent's system prompt as `Recommended tools: …` (`packages/core/src/plugin/agent.ts#withGuidance`) and it
feeds `AgentSelection` phrase scoring. Every specialist advertised tools that no plugin registers:
`git`, `sql`, `schema-inspection`, `query-plan`, `migrations`, `selenium`, `postman`, `kibana`, `grafana`,
`datadog`, `cloudwatch`, `dependency-scanner`, `secret-scanner`, `zap`, `browser`, `documents`, `pdf`,
`office365`, `sharepoint`, `google-drive`, `jenkins`, `github`, `azure-devops`, `docker`, `kubernetes`,
`aws`, `jira`, `confluence`. The registry's real surface is `read`, `edit`, `write`, `patch`, `grep`,
`glob`, `shell`, `todowrite`, `question`, `build_verify`, `skill`, `knowledge-base`, `spreadsheet`,
`subagent`, `webfetch`, `websearch`, the `code_*` symbol tools, the `playwright_*` browser-automation
tools and the `openbots`/`browser` Code Mode namespaces.

The Database specialist was the worst case: it was told to use four SQL tools that do not exist while its
permissions deny `edit`/`write`, so it could only fall back to reading files and shelling out.

**Correction.** Each catalogue now lists only registered tools, chosen for the specialist's role
(`code_*` symbol tools replace the imaginary `sql`/`migrations` tools, `playwright_*` replaces
`browser`/`selenium`). No tool was created, stubbed or made to report success.

**Validation gate.** `packages/core/test/builtin-agent-tools.test.ts` boots the production instance
graph, awaits plugin activation, reads `Tool.Service.list()` and asserts that every recommended name is
registered (`missing` must be empty) plus that delegation targets are declared specialists and no
catalogue repeats a tool. It is a real registry comparison, not a copy of the catalogue.

## 4. Acceptance criteria for this pass

1. No built-in agent references an unregistered tool — asserted against the live registry.
2. The assertion fails when a bad name is reintroduced (verified by temporarily restoring `sql`).
3. Existing agent profile, selection and delegation behaviour is unchanged.
4. `bun run check` passes from the repository root.
5. Unrelated working trees and uncommitted user files are untouched.

## 5. Verification ledger

| Check | Command | Result |
| --- | --- | --- |
| Compaction suite (C-01) | `bun test test/session-compaction.test.ts` in `packages/core` | 26 pass, 0 fail |
| Agent catalogue gate | `bun test test/builtin-agent-tools.test.ts test/builtin-agent.test.ts` | 13 pass, 0 fail |
| Gate negative control | same gate with `sql` restored temporarily | fails as intended (§4.2) |
| A1 npm production integration (re-run) | `bun run --cwd packages/core build:sandbox-launcher`; `bun test test/tool-build-integration.test.ts -t "npm"` | launcher built; **7 pass, 0 fail**, 47.5 s total, 3.2–12.5 s per case |
| Drive lifecycle after the npm runs | `bun test test/sandbox-drive.test.ts test/builtin-agent-tools.test.ts` | 14 pass, 0 fail |
| A2 real-process crash recovery | `bun test test/sandbox-drive-integration.test.ts` | **1 pass, 0 fail**, 581 ms: allocating instance killed with SIGKILL, substitution still present, second instance released it and the ledger became `[]` |
| D2 configuration namespace (new legacy-read cases included) | `bun test test/config/config.test.ts` | **50 pass, 1 skip, 0 fail** |
| D2 skills, plans and drive rules | `bun test test/skill.test.ts test/skill-edit.test.ts test/tool-skill.test.ts test/sandbox-drive.test.ts` | 23 pass, 0 fail |
| Full lint/typecheck after D2 | `bun run check` | **34/34 tasks successful**, exit 0 |
| Unrelated config failures are pre-existing | `git stash`, then the same suites on the unchanged tree | `ConfigAgentPlugin` V2 fields, `ConfigNormalize` round-trip, `ConfigProviderPlugin` built-in routes and the `command subagents` timeouts fail there too (4–5 failures) |
| A2 identity, locking and real concurrency | `bun test test/sandbox-drive.test.ts test/sandbox-drive-integration.test.ts` | **pass**: reused-pid reclamation, unidentifiable and unreadable records retained, two real allocators, only the dead owner's drive released |
| A1 Node options (unit) | `bun test test/windows-runtime.test.ts test/sandbox-drive.test.ts test/sandbox-drive-integration.test.ts test/build-execute.test.ts test/generate.test.ts` | **91 pass, 0 fail** |
| D-06 evidence | `bun test test/tool-build-evidence.test.ts test/build-execute.test.ts test/task-context.test.ts` | **54 pass, 0 fail** |
| Agent catalogue gate | `bun test test/builtin-agent-tools.test.ts test/builtin-agent.test.ts` | **13 pass, 0 fail** |
| A1 npm suite, re-run against the new merge | `bun test test/tool-build-integration.test.ts -t "npm projects"` (6 cases) and `-t "selects one npm package of a monorepo"` (1 case) | **all 7 pass, exit 0** (36 s and 8 s); the isolated re-run of the first case exposed the full-path detection defect above, which the base-name matcher fixes |
| A1/A2/D-06 combined gate | `bun test test/windows-runtime.test.ts test/sandbox-drive.test.ts test/sandbox-drive-integration.test.ts test/tool-build-evidence.test.ts` | **49 pass, 0 fail** |
| Launcher artifact integrity | manifest hash vs file hash (`sha256`) | **match** (`dfd06c19…4e53`); a rebuild was refused by the OS because a prior test run still held the binary, which is why the artifact was verified rather than regenerated |
| A2 residue after those runs | `subst`; `ls "$TEMP" | grep -E "^ob-sbx-|^openbots-tool-"` | no `ob-sbx-*` scratch tree from this run; **residual pre-existing state in §7** |
| Full lint/typecheck | `bun run check` | **34/34 tasks successful**, exit 0 (`check` = `lint` + `typecheck`) |

## 6. Residual findings on this host (not caused by this pass)

Measured before and after the verification runs:

- `subst` reports ten mappings `M:`–`V:` → `D:\`, while the ledger `%TEMP%\openbots-sandbox-drives.json`
  is `[]`. `M:` resolves, so these consume ten of the fourteen allocator letters. Because no ledger
  entry exists, `reconcile` cannot attribute them, and they are indistinguishable from a user's own
  mapping, so they were **not** removed. Effect while present: four letters remain for concurrent
  sandboxed executions.
- Twenty `%TEMP%\openbots-tool-*` trees remain, all dated before this pass. They survived the earlier
  builds' cleanup, which is why the owner-based recovery above matters: each such tree kept its
  letter until its directory disappeared.
- The skill watcher reads `~/.config/openbots` first and keeps `~/.config/opencode` as a read-only
  migration source: a legacy skill stays listed and loadable but is never edited in place. Test temp
  roots are `openbots-core-test-*` (D2, §8).
- Still legacy on purpose or because each needs its own migration: the git snapshot artifacts
  (`opencode.gitconfig`, `index.opencode-*`, `.opencode-probe`, `opencode-pack.lock`), the
  `x-opencode-session` header, `opencode-next.db` as a v1 import source, and third-party identifiers
  (`@opencode/*` service tags, the `opencode-go` provider, the `opencode-cli` OAuth client, the
  upstream `opencode-pty` executable).

Classification: the stale `M:`–`V:` mappings are **suspected** OpenBots leftovers with **no** attached
ledger evidence. They are reported, not guessed at; clearing them is a user decision
(`subst <drive>: /d`).

## 7. Next actions

1. A2: integration test for real-process crash and two-instance concurrent drive allocation.
2. A3: packaged-launcher provenance comparison.
3. C-02/C-03: desktop compaction action and a pre-dispatch budget check.
4. D2: done for configuration, skills, plans and test roots; renaming the git snapshot files still
   needs an include-path migration in `$GIT_DIR/config` before it can move.
5. B: unique execution IDs and duplicate-evidence suppression with retry preserved.
6. E/F/G: implement from their Gate A audits; G2 stays blocked until G1 and its security gates pass.
7. A4/A5: blocked on user approval for a per-user JDK and on macOS infrastructure.

## 11. Namespace migration pass

Full inventory, applied mappings and staged remainder: `doc/p0/NAMESPACE-MIGRATION.md`.

**Scope closed.** Internal workspace packages (`@opencode/console-*`, `@opencode/stats-*`) renamed with
imports, dependencies and `bun.lock`; 77 Effect service tags; git snapshot artifacts (`openbots.gitconfig`,
`index.openbots-*`, `.openbots-probe`, `openbots-pack.lock`) with an in-place include rewrite for existing
stores; project state file; plan directory; global data/cache roots; `OPENBOTS_*` environment names with legacy
fallbacks; PTY and directory headers (client regenerated); log and OTLP identifiers; temp-directory prefix;
simulation format literal; agent-identity prompts; provider/Console user-facing strings.

**Defects the audit found.** Legacy project configuration was never discovered or watched, so edits never
reloaded; the Plan agent could still write `~/.opencode/plan`; `Global` adopted a pre-existing legacy data
directory, so a new install kept writing there; the PTY handoff environment name disagreed between client and
service (handoff silently dropped); `${OPENCODE_TOOL_GUIDANCE}` no longer matched the placeholder the session
replaces, so it reached the model verbatim; and a snapshot store created by an earlier release lost its Git
settings because its include still named the old config file.

**Migration.** `ConfigMigration` (`packages/core/src/config/migration.ts`) copies config documents, skills,
plans, the V1 database handoff and project entries. Copy-only (legacy tree is the backup), never overwrites a
canonical target, detects conflicts, is idempotent, sweeps interrupted temporaries and records status in
`namespace-migration.json`. Deleting legacy data stays a user action. Not wired into startup yet.

**Enforcement.** `script/check-namespace.ts` runs inside `bun run check`; 23 allowlisted rules in
`script/namespace-allowlist.json` cover public client aliases, external service/package identities, generated
catalog data, release tooling and the migration's own legacy paths.

**Verification.** `bun run check` 34/34; config/watch/migration 57 pass; git 16 pass; server PTY transport pass;
client 23 pass; simulation 24 pass; namespace check clean (1,272 files). Staged remainder: website and product
copy (15 locales, `packages/app`, `packages/tui`, console i18n), untouched test fixtures, and macOS verification.

## 10. Gate 1 runtime pass (this pass)

**A2 — drive ownership was rebuildable but not identifiable.** Root causes: the ledger was written by
an unlocked read-modify-write, so two instances could lose each other's entry; ownership was a pid
liveness check with no process identity, so a reused pid made a dead owner look alive; and a record the
loader could not parse was filtered out and then erased by the next save. Corrections: an atomic
directory lock around every read-modify-write (with stale-lock recovery and a bounded wait that fails
open, because losing a record leaks a letter while never removing a live drive); an owner identity of
pid plus process start, where a pid that started after the mapping is not the owner and every other
unproven case is retained; unreadable records carried forward verbatim; and a re-verification of the
letter immediately before `subst /d`. Two further guards came out of review: a ledger that cannot be
written never fails a command that is otherwise ready (the in-process lease still releases the drive),
and an entry with no recorded start time is unverifiable rather than reclaimable. Real-process coverage: SIGKILL recovery, two concurrent
allocators, and a survivor that releases only the dead instance's drive. Not done: no test forces an
OS-level `TerminateProcess` on the *launcher* (the execution owner is the host process), and the
M:–V: mappings on this host remain untouched because their ownership is unproven.

**A1 — `NODE_OPTIONS` was assigned, not merged.** Root cause: `requirements()` returned a complete
value that replaced the user's, and it carried `--test-isolation=none` for every Node executable even
though the flag only affects Node's test runner. The repository's own specification test failed.
Correction: npm/npx get the two symlink flags, `node` gets none, `nodeOptions()` keeps user flags,
takes the module name with a dropped code-loading flag, and adds the isolation flag only when the
command starts Node's runner (`node --test`, `npm test`). Moving that flag out of the requirement
exposed a second defect: detection matched the bare executable name, but the shell passes the
*resolved, quoted* path (`"…\\npm.cmd" run test`), so `node --test` ran without the workaround and
timed out at 240 s inside the container. Detection now matches the executable's base name, and the
full-path form has its own regression test.

**D-06 — one blocked run produced two evidence records.** Root cause: `evidenceOf` built one record
per execution and a second per `blocked` check whose id starts with `build-`; a cancelled or
unstartable command has both. Correction: a second record is built only for a check with no matching
execution, so planner refusals stay visible and started-but-blocked runs appear once. Every execution
now carries a unique `executionId` that is recorded in its evidence note, and retries stay separate.

**Namespace.** The last application-owned legacy header, `x-opencode-session`, is now
`x-openbots-session`. Remaining legacy names are the git snapshot artifacts, the v1 database import
source, and third-party/provider identifiers (`@opencode/*` service tags, `opencode-go`,
`opencode-cli`, `opencode-pty`).

**Not started in this pass.** Extending agent validation to runtime availability (disabled plugins,
unavailable tools) beyond the registry comparison; packaged-launcher verification; macOS; the JDK.

## 8. D2 namespace migration (this pass)

**Confirmed defect.** `packages/core/src/config/discovery.ts` still named only OpenCode paths, so an
OpenBots installation wrote and read `opencode.json(c)`, `.opencode/`, `/etc/opencode`,
`%ProgramData%\opencode` and `ai.opencode.managed.plist`. `test/config/config.test.ts` already expected
the OpenBots namespace and 21 cases failed against that source before this change.

**Canonical namespace now.** `openbots.json` / `openbots.jsonc` files, the `.openbots` project directory,
`/etc/openbots` (or `%ProgramData%\openbots`, `/Library/Application Support/openbots`) and the
`ai.openbots.managed.plist` profile. `openbots.json` loads before `openbots.jsonc`, and both load after
the legacy document in the same directory, so the canonical document wins a scalar conflict.

**Explicit legacy reads.** Nothing that was readable before is now unreadable, and no legacy file is
rewritten:

| Legacy source | Read as | Precedence |
| --- | --- | --- |
| `opencode.json(c)` beside a canonical document | configuration document | below the canonical document in that directory |
| project `.opencode/` directory | configuration document plus `Directory` entry (skills) | below the project `.openbots/` directory |
| system `opencode` directory | configuration document plus `Directory` entry | below the canonical system directory |
| `ai.opencode.managed.plist` | managed preferences | used only when no `ai.openbots.managed.plist` exists |
| `~/.config/opencode/skill(s)` | read-only skill source, `origin: external`, `editable: false` | loaded before OpenBots skills, so an OpenBots skill with the same id wins |

Writes go to the canonical namespace: `Config.configFile` still reuses an existing legacy global
document, while a new one is created as `openbots.jsonc`; a project legacy document is never a write
target.

**Home state is not project config.** The upward project walk skips the home directories
(`Global.home` and the platform home). `~/.openbots` holds application state (`plan`, `requirements`,
seeded skills), so a project kept under the home directory must not inherit it as project
configuration. This was measured: the host has `~/.openbots`, which produced an extra `Directory`
entry in two discovery tests until the walk was filtered.

**Other identifiers moved.** Test and fixture roots are `openbots-core-test-*`; the built-in guide is
`packages/core/src/plugin/skill/openbots.md` and describes OpenBots paths; the Plan directory is
`~/.openbots/plan` with the old `~/.opencode/plan` still writable so existing plans remain readable;
the report skill uses OpenBots names and paths; the desktop agent-settings spec reads the OpenBots
config directory.

**Validation.** `test/config/config.test.ts` 50 pass / 0 fail (including two new cases: a legacy
document below the canonical one, and a project `.opencode` directory that is read but never written).
`test/config/skill.test.ts` still proves legacy global skills are read-only and lose to an OpenBots
skill with the same id. The remaining `test/config/` failures are pre-existing (§5).

## 12. Final namespace verification (release gate)

`script/namespace-audit.py` classifies every `opencode` occurrence in 8,277 files: 0 unauthorized, 15,937
approved occurrences across documentation, external dependencies, published console content, legacy
compatibility, test fixtures, public aliases, provider identities, migration reads, release tooling and
recorded evidence. Full table and per-file exceptions: `doc/p0/NAMESPACE-AUDIT-REPORT.md`;
acceptance detail: `doc/p0/RELEASE-ACCEPTANCE.md`.

Repairs in this pass: app dictionaries and command text, app icon placeholders and theme preload keys
(both were reading names the writers never emit), TUI display strings and plugin ids, GUI extension
locale strings and storage keys, SSH bootstrap registration markers and state paths, CORS matcher name,
client fallback command, protocol API title, session-UI highlight names, stats/posts branding.

Regression evidence: `bun run check` 34/34; namespace check ok; config 273/277 with the three known
failures; skills 67; migration 9 and watcher 5 (new scenarios: fresh, read-only, large database,
interrupted resume, project conflicts); database 31 pass/2 skip; sandbox+agent 29; desktop unit 245/248
with `pwsh`/Electron-ESM environment failures; app and desktop builds exit 0. Decision: READY FOR MERGE
on Windows evidence, macOS Not Tested, pending explicit approval to merge.

## 13. Gate 1 upgrade safety (follow-up branch)

PR #124 was merged into `main` as `daef092d` at 2026-11-21T16:04:40Z, before this pass began; the
follow-up work continues on `fix/OB-p0-gate1` from that tree. Full evidence:
`doc/p0/GATE1-UPGRADE-SAFETY.md`.

| Item | Status |
| --- | --- |
| OB-F02 migration engine (confirmation, lock, WAL/SHM, hash + integrity verification, atomic status) | **VERIFIED** |
| OB-F02 server `status` / `apply` endpoints | **VERIFIED** (live server smoke) |
| OB-F01 startup detection | **VERIFIED** — boot logs the legacy counts and the apply route |
| OB-F01 desktop first-run prompt | **NOT IMPLEMENTED** — no client asks, so an empty desktop workspace is still possible |
| OB-F03 legacy header boundary and conflict rejection | **VERIFIED** |
| OB-F03 TUI still emitting `x-opencode-directory` | **FIXED** |
| OB-F14 namespace enforcement | **VERIFIED** — ok, 1,275 files, 23 rules |

Evidence: migration 15 pass; server header boundary 5 pass; core/protocol/server typechecks 0 errors;
`check:generated` exit 0; live server `status 200`, `apply 200`, unconfirmed `400`, legacy header `200`,
conflicting headers `400`. Core config suite 278 pass / 1 skip / 4 fail, all four reproduced on the
merged `main` tree. Gate 1 decision: **NEEDS FIXES** — the user-facing upgrade prompt is missing.

**Closure pass:** the first-run restore dialog now exists in the shared app (startup gate, dialog, Settings
entry), reusing the existing status/apply endpoints, `ConfigMigration` and `V1Migration.importHandoff`. Crash
testing found and fixed two further defects: a killed migration's lock blocked its own retry (Flock now
reclaims a dead owner's lock at once), and a resumed run treated its own byte-identical copy as a conflict
(identical targets are recognised as completed copies and gain an integrity record). The credential
promotion test was asserting the wrong event list and now passes 6/6. Verification: `bun run check` 34/34,
app build 0, app tests match `main` (977 vs 967 pass, same 15 environment errors), V1 37 pass, migration +
crash + credential + Flock 37 pass, server auth/headers 22 pass. Packaged desktop acceptance and screenshots
were not run.

Independent verification (PR #125 follow-up) confirmed three further defects, all fixed:

| Defect | Root cause | Correction |
| --- | --- | --- |
| `check:generated` failed on `main` | New HttpApi group shipped without regenerating the client SDK | `bun run generate` in `packages/client` |
| Copied `opencode-next.db` never imported | Boot recorded `migration.v1-v2` complete before the handoff existed; `run()` returned at its guard | `V1Migration.importHandoff()` used by the apply handler, with a regression test |
| Concurrent startup crashed on schema bootstrap | Two processes both read the schema as unapplied; only an in-process semaphore existed | `Flock` around `DatabaseMigration.apply` for file databases |

Real production scenarios: legacy upgrade 10/10, restart 4/4, fresh 3/3, conflict 6/6, two-process
concurrent startup 2/2 (both 200, one copy). Final tree: `bun run check` 34/34, core 128 pass, server 27,
sandbox 43, desktop splash 5, namespace ok, client generated ok. App E2E (`verify:local --all`) did not
complete and is not claimed.

Gate 1 closure (PR #126, `3f1fcdf9`) ran the four core `verify:local` groups to completion, which surfaced one
more defect caused by the restore UI: `lint:changed` reported 47 anti-slop findings (readable spacing and
unjustified assertions) in the added files, invisible to unit tests and `bun run check`. The deferral record
previously decoded through an asserted `JSON.parse` and the language select cast to `any`; both were replaced
with a `Schema.fromJsonString` decode and `SettingsSelect<Locale>`. `verify:local --group check` is now 3/0/0. The
remaining mirror failures are baseline on `main`: `unit-tests` 3 fails (`public event manifest` durability,
two `TaskPlan unified status model` cases), `search-core` 19 ripgrep cancellation timeouts (56 pass), and
`security-suite` 386 pass / 66 skip / 41 `tool-shell` fails.

## P0 final integration verification (2026-11-22)

See `doc/audit/release/FINAL-READINESS-REPORT.md` for the full matrix and evidence.

- D01–D03, D07, D08 and D17 are fixed with regression evidence (SCRIPT-DESKTOP-H,
  junction containment, `sandbox-drive` 20 pass, challenge-detection 40 pass).
- D04 is resolved on Windows: SCRIPT-RECOVERY-A and -B pass, and a settlement
  invariant now fails any execution that would publish success with a running
  tool. The stale-drive reclaim that froze the backend is also bounded.
- D05 is resolved for the tool result: interrupted and declined tools classify as
  `cancelled`, and SCRIPT-DESKTOP-D asserts it. Queue/history replay terminate
  through the existing user-interruption path; there is no separate cancelled
  tool state.
- D06 is resolved on Windows: SCRIPT-DESKTOP-A mounts Response Changes and its
  panel names the generated artifact; tool-only turns are anchored too.
- D10–D16 browser acceptance, D18 Google authentication and D19 macOS remain open
  or not tested.
- The script scenarios pass individually; a single serial run of all eight has an
  approval-card race after a cancelled run and is not claimed as green.
- D20 is infrastructure-blocked: all GitHub check runs fail before start with a
  billing annotation.

## Capability addition: built-in Codebase & Java Analysis skill (2026-11-22)

Shipped on `feature/OB-codebase-java-analysis` (see
`doc/audit/codebase-java-analysis/IMPLEMENTATION-REPORT.md`). It reuses the existing
Tree-sitter Java/Spring parser, code index, reference resolution, endpoint tool and
`build_verify`, and adds the missing `code_repository_overview` (Maven/Gradle modules,
configuration keys and duplicates, values never returned) plus the skill that
sequences them for the twelve analysis modes. Offered to Coding, Testing, Code Review,
Debugging, Security, Database and Business Analyst agents.

Evidence: 6 new tests pass, existing skill-registry 12 and Spring parser 7 pass,
`bun run check` 34/34 (57 s, exit 0). Desktop acceptance, `verify:local --all` and
macOS are NOT TESTED.

## 12. Gate-closure pass (2026-11-22)

- Base: `origin/main` `f2f13afc`; branch `fix/OB-p0-gate-closure`.
- Desktop gate blocker: Smart App Control (`VerifiedAndReputablePolicyState=1`) denies the
  unsigned sandbox launcher (`launcher_blocked`; direct exit 126). Script execution refuses
  safely; SCRIPT-RECOVERY-A cannot reach the script start. Gate 2 and Phase B are not
  accepted.
- Correction VERIFIED at unit level: `ScriptStore.sweep` now detects PID reuse using the OS
  process start time, so a crashed execution is reclaimed even when its old PID is alive.
  `script-store.test.ts` 12 pass, 0 fail; core typecheck clean.
- Drive pool: 14 mappings, ledger `[]`, none removed.
- macOS NOT TESTED; GitHub Actions remains infrastructure-blocked.
- Matrix: `doc/audit/security/GATE-CLOSURE-REPORT.md`.

## 14. Task, subagent and SDK lifecycle (WP-F06, 2026-11-22)

- Base: `origin/main` `645147e8`; branch `fix/OB-task-sdk-lifecycle`; worktree
  `.worktrees/OB-task-sdk-lifecycle`. All nine reported failures reproduce on unmodified `main`.
- FIXED (T1): `task-store.test.ts:564` failed because `beca0fbf` stopped counting a test run as a
  build check without updating the test added in `871e812a`. The verification task now records
  `bun run build` beside `bun test`; `task-store.test.ts` + `verification.test.ts` 23 pass / 0 fail.
- OPEN (T2): the three `subagent-lifetime` cases fail because a parent's run of the synthetic
  subagent notice now invokes planning (4 analysis + 2 decomposition LLM requests). The observer,
  cancellation and cleanup paths themselves behave correctly — exactly one notice is delivered.
- OPEN (T3/T4): `instances.test.ts` shows instances configured by plain session reads, and a failed
  configuration retried twice for one admission. Five SDK cases fail on that trace.
- No production code changed. Desktop workflow, repetition/resource loops, security suites and
  macOS were not run; `bun run check` still cannot run on this host and CI is billing-blocked.
- Release decision: **not ready**. Report: `doc/fix/task-agent-sdk-lifecycle/REPORT.md`.

## 15. Browser, popup and authentication stabilization (WP-F05, 2026-11-22)

- Base: `origin/main` `645147e8`; branch `fix/OB-browser-auth`; worktree `.worktrees/OB-browser-auth`.
  PRs #130 (`c0abdb8d`) and #132 (`03a31cb7`) are merged; no browser work package is outstanding
  on `main` other than this one.
- **F1 — the production pane is not under test.** Every browser E2E launches a 749-line harness
  (`e2e/browser/src/main.ts`) that reimplements the 794-line shipped pane
  (`gui-extensions/src/browser/pane.ts`); only `chromium.ts` and `popup.ts` come from production.
  The verification gap the brief names is real and remains OPEN.
- FIXED: `auth.test.ts` asserted the pre-rebrand partition prefix, so `bun test src/browser` failed
  on unmodified `main` (85 pass / 1 fail) → **86 pass / 0 fail**.
- FIXED: the back/forward/reload scenario clicked a fixture link that sat outside the ~340 px card
  view, so it never navigated (2/2 failed) → **2/2 pass** after scrolling the link into view.
- OPEN: typing + Enter intermittently fails to submit (*scenario 2*: 1 of 2 when repeated);
  one popup scenario fails only in the full suite and passes alone; packaged browser scenarios
  cannot run in a worktree without a packaged build.
- Browser E2E (harness): 53 pass, 1 skipped, 6 failed — five of the failures are the missing
  packaged artifacts, one is the flaky submit.
- Challenge detection: 40 tests pass; no CAPTCHA bypass, stealth or solver exists in the tree.
- NOT VERIFIED: production-panel behaviour, Google/Microsoft/Okta/SAML sign-in (no accounts),
  MFA/CAPTCHA intervention in the app, packaging, the 50×/20× repetition runs, macOS, CI.
- Release decision: **not ready**. Report: `doc/fix/browser-automation-authentication/REPORT.md`.

## 16. Multi-agent routing and verification completion (2026-11-24)

- Base: `origin/main` `9c1add58`; branch `feature/OB-multi-agent`; existing worktree `.w/r09f`.
- Reused the existing planner, scheduler, delegation, Agent Management, task history, verification,
  provider routing and fallback code. No second task queue, agent runtime or configuration store was
  added.
- **FIXED (routing):** `Planner.assign` sorted eligible specialists by agent id and took the first,
  so multi-task requests were assigned to `business-analyst` regardless of task text. Eligibility
  now keeps the existing permission, hidden/mode and model filters, then ranks with
  `AgentSelection.score` plus a task-type preference and a small generic-agent fallback. Ties stay
  deterministic.
- **FIXED (verification owner):** added the 13th built-in, `verification`, with read/evidence tools
  and a `testing` delegation target; added it to the orchestrator allow-list, App Agent Management,
  the desktop fixture list and the Electron agent list.
- **VERIFIED (Windows, this pass):** built-ins/catalogue/planner 42 pass; planner/scheduler/
  delegation/context/history/lifecycle 100 pass; model routing/fallback/transport/provider-health/
  capability selection/delegation 154 pass; production Electron plan suite 10 pass; Electron agent
  management and history 11 pass; `bun run check` 34/34.
- **PARTIAL:** full Settings Electron run was 33 pass / 1 fail; the failure is
  `browser-settings.spec.ts` failing to open the composer and belongs to the separate browser work.
- **NOT TESTED:** live paid providers and macOS (no host). Parallel execution, cancellation, project
  isolation and resource limits are verified against the real scheduler with scripted turns, not a
  live prompt/provider.
- Evidence and the detailed status table: `doc/architecture/multi-agent/WP-27-MULTI-AGENT-VERIFICATION.md`
  section 10. No duplicate defect IDs were created.
