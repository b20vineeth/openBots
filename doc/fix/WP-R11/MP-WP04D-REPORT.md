# MP-WP04D — Options validation, legacy activation authorization and PR closure

Branch: `fix/OB-unsigned-approval-opt-in`. Base: `origin/main` (`9741a0b9`, the merge of PR #203).
Scope: close the two source-level gaps MP-WP04C left open (installation options validation and legacy
external plugin activation), re-run local verification on the merged tree, and record what could not be
executed here.

Status: **PARTIAL** — every source-level acceptance criterion is closed and tested, but the packaged
Windows smoke (section 9 of the work package) and a real-browser approval session against an isolated
desktop-managed backend were not executed in this environment. Nothing in this document claims them.

## 1. Completion against the acceptance criteria

| Criterion | Result | Evidence |
| --- | --- | --- |
| Options validation restored and tested | PASS | `plugin-options.ts` + 7 unit tests, `packages/app` typecheck |
| Legacy external activation cannot bypass authorization | PASS | `activation-authorization.test.ts` (4 tests), `PluginSupervisor` gate |
| Approval lifecycle regression tests pass | PASS (source level) | `extension-approval.test.ts`, `approval-queue.test.ts`, `approval-request.test.ts`, `extension-authority.test.ts` |
| CLI approval continuation verified end-to-end | NOT RUN | wait window widened; typechecked only |
| Real-browser approval verified | NOT RUN | no browser session against an isolated desktop-managed backend was executed |
| Plugin inventory lifecycle verified | INSPECTED | bounded refresh reviewed; no new automated coverage |
| No branch-introduced regression | PASS | `bun run check` 34/34; targeted suites below |
| Full local verification rerun | PARTIAL | `verify:local` ran; see section 7 |
| Packaged Windows verification | NOT RUN | no artifact for this revision; `pwsh` absent |
| Security limitations documented | PASS | section 11 |
| Committed and pushed | PASS | section 13 |

## 2. Options validation: root cause and correction

**What was removed.** Commit `18a6b6da` dropped the client-side option-shape check from both dialogs in
`packages/app/src/settings/extensions/plugin-manager.tsx` while removing an `as` cast the anti-slop lint
rule rejects:

```ts
// configure
const parsed: unknown = text().trim() ? JSON.parse(text()) : {}
if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(language.t("…configure.invalid"))
// install
if (parsed !== undefined && (!parsed || typeof parsed !== "object" || Array.isArray(parsed)))
  throw new Error(language.t("…install.optionsInvalid"))
```

**Why it existed.** `Plugin.ConfigureInput.options` and `Plugin.InstallInput.options` are
`Schema.Record(Schema.String, Schema.Unknown)` (`packages/schema/src/plugin.ts`). A JSON array, a scalar
or `null` is not an option object, and the backend rejects it when it decodes the payload.

**Security impact.** Bounded, but real: the install path creates an approval record *before* the install
call, so an operator could be asked to sign a native dialog for an operation the backend can never
honour. It also turned a contract violation into a late `400` instead of an immediate, explained refusal,
and left `plugin.configure` relying entirely on transport decoding.

**Correction.** `packages/app/src/settings/extensions/plugin-options.ts` decodes the text with the same
schema the API states (`Schema.Record(Schema.String, Schema.Json)`) and returns either the parsed object or
a reason (`invalid-json` / `not-an-object`). Both dialogs refuse before any request is made and keep their
existing messages; blank input still means "no options", and `configure` still stores `{}`. Unexpected
properties and nested values are accepted unchanged, because the contract allows arbitrary JSON and the
server — not the client — owns the secret-key rule (`assertNoSecrets`, `OB-ENV`).

**Tests.** `plugin-options.test.ts`: valid object, nested/unexpected properties preserved, blank input,
empty object, malformed JSON, array/scalar/`null` refused, and a previously valid flat request parses
unchanged. The secret-key refusal stays covered by `packages/server/test/plugin-management.test.ts`.

## 3. Legacy plugin authorization

**Paths audited.** `ConfigPluginSource.scan` builds every external activation: `plugins: []` entries in any
config document (file, package spec, `-target`), and `plugin/`/`plugins/` directories discovered under each
config root (`PluginSourceDirectory.names`). `PluginSupervisor.resolve` then loads those operations through
`PluginModule.load`, which imports the module before activation. Built-ins (`PluginInternal`), SDK plugins
and instance plugins arrive as generations with no `source`.

**Gap confirmed.** Nothing consulted the approval store, so a hand-added config entry or a file dropped into
`plugin/` executed at startup, restart, config reload and directory watch — forever, not once.

**Correction.** `ExtensionApproval.approved()` returns the `source` of every `kind = 'plugin'` record in
status `consumed`; `PluginSupervisor` reads it once per activation and refuses any external operation whose
`describeTarget(target)` (or its parent directory) is absent, **before** `PluginModule.load`, so module-scope
code never runs. The entry is reported as `failed` with
"This plugin has no authorization record. Approve it in Settings → Plugins to run it.", which keeps it
visible and enable-able in the existing Plugins screen; enabling already requires a signed approval, and
consuming it is what makes the next activation succeed.

**Classification.**

| Kind | Runs without a record? | Why |
| --- | --- | --- |
| Built-in (`tool.*`, internal) | yes | shipped in this process, `source.type === "builtin"` |
| SDK / instance plugins | yes | provided by the host, no `source` |
| Installed package / folder | no | has a consumed `install` or `enable` record |
| Hand-added config entry | no | blocked until approved once (migration path above) |
| Bare file in `plugin/` | no | approving the containing folder covers it |
| Disabled (`-target`) | no | a remove operation, never loaded |
| Revoked/denied | no | records are per target; a denied record never becomes `consumed` |

**No data is deleted.** Configuration, plugin folders and previous approval rows are untouched; the change
only stops unsigned activation.

**Limitations.** The gate is target-scoped, not content-scoped: editing an already-approved plugin folder
does not require a new approval (the install approval's digest covers installation time only). Package
signature and digest verification, revocation UI and process isolation remain MP-WP05.

**Tests.** `packages/core/test/plugin/activation-authorization.test.ts`: a discovered plugin is refused and
its module-scope side effect never runs; the same file runs once `local:<file>` is authorized; an
unapproved configured package is refused; an authorized configured folder activates. The
supervisor/reload suites keep their own behaviour by replacing the approval service with an approve-all
stub (`test/fixture/extension-approval.ts`).

## 4. Approval lifecycle verification

| Scenario | Coverage |
| --- | --- |
| Submit, decide, consume, replay, expiry, project binding | `packages/core/test/extension-approval.test.ts` (55 assertions with the repository suite) |
| Unsigned answer, stale signature, foreign key, role assertion | `packages/server/test/extension-authority.test.ts` (2 tests) |
| Duplicate request, one dialog at a time, queue saturation, rate limit, release on throw | `packages/desktop/test/approval-queue.test.ts` (5 tests) |
| Fingerprint/record mismatch, field changes, authoritative dialog text | `packages/desktop/test/approval-request.test.ts` (4 tests) |
| Surface restart, shutdown, authority rotation, pending invalidation | NOT covered by a new automated test; the authority is sealed once per process (`approval-authority.ts`) and the surface is covered only by the Chromium E2E |
| Non-loopback peer, body limit, bearer token, headers/request timeouts | implemented in `approval-surface.ts`; exercised by the Electron E2E, not by a unit test |
| Credential redaction | `sanitize()` in the approval repository + audit tests |

No unsigned fallback was added anywhere; a request created under an authority that is no longer current
cannot be answered, because verification uses the sealed public key and the signed message includes the
fingerprint and timestamp.

## 5. CLI and browser integration

**CLI.** `packages/cli/src/commands/handlers/plugin/update.ts` waited 6 × 5 s = 30 s for a person to answer,
while the desktop surface allows 90 s. A dialog read for 40 s produced "still pending" and forced a re-run.
The wait is now 60 × 2.5 s = 150 s (surface window plus margin), the "Waiting…" line prints once, and
denial, cancellation, expiry and removal are still terminal refusals. This is a source-level change verified
by typecheck only; the CLI was not driven against a live desktop-managed backend in this environment.

**TUI.** No extension installation or approval workflow exists in the TUI; nothing was added or redesigned.

**Browser.** Not executed. A real-browser session needs an isolated backend started with
`OPENBOTS_APPROVAL_AUTHORITY` and `OPENBOTS_APPROVAL_SURFACE`/`..._TOKEN` from a desktop main process; no
such harness was run here, so browser results remain unverified. The fail-closed behaviour without a surface
is covered by `extension-authority.test.ts`.

## 6. Plugin inventory

`refreshInstalled` re-reads the inventory up to 25 times at 100 ms (bounded at 2.5 s) after an install, only
to let the configuration reload appear. The screen distinguishes `active`, `failed` (with the error text) and
`disabled`, and a blocked-for-approval plugin now lands in `failed` with an actionable message. No polling
was added or removed. Activation latency under slow or stalled plugin setup is covered by
`test/plugin-inventory.test.ts` in core, not by the UI.

## 7. Local CI

Before this work package (commit `c9458c48`, now `origin/main`): `bun run check` 34/34, `bun run
lint:changed origin/main` 0 problems.

After: `bun run check` 34/34; `bun run lint:changed origin/main` 0 problems in the changed files in scope.

`bun run verify:local --json .tmp/verify-mp04d.json --markdown .tmp/verify-mp04d.md` (log:
`.tmp/verify-local-mp04d.log`) exited 1, and every failure it reports is a known, previously recorded one:

| Stage | Result |
| --- | --- |
| 1 preflight | FAILED — `environment-doctor` exit 1 (`pwsh`, `rg` absent) |
| 3 lint, 3 lint-changed | PASSED |
| 4 typecheck | PASSED (117 s) |
| 5 unit tests | FAILED — `@openbots/app#test` only, on the three pre-existing cases below |
| 5 client/protocol/effect/sdk steps | SKIPPED — CI runs them on Linux only |
| 6 integration-session, integration-task-events, search-core | PASSED |
| 7 isolation (34 s), security suite (288 s) | PASSED |
| 8–12 build, desktop, e2e, packaged, cleanup | NOT RUN — not selected (WP-R01 groups), never reported as passed |

The failing app cases are exactly `permissionStatus > separates approval from the execution that follows it`,
`installer grants sandbox access without changing unrelated permissions` (needs `pwsh`) and `E2E backend
ownership > disposes the throwaway profile and frees its port`. The new options tests ran inside that same
package run and passed.

Targeted suites re-run on this tree:

| Command | Result |
| --- | --- |
| `packages/core` `bun test test/plugin/activation-authorization.test.ts` | 4 pass |
| `packages/core` `bun test test/plugin/supervisor.test.ts test/plugin/supervisor-reload.test.ts` | 16 pass, 1 fail (pre-existing, section 8) |
| `packages/core` `bun test test/extension-approval.test.ts test/extension-repository.test.ts` | 55 pass |
| `packages/server` `bun test test/extension-authority.test.ts test/plugin-management.test.ts` | 3 pass, 71 assertions |
| `packages/app` `bun test src/settings/extensions/plugin-options.test.ts` | 7 pass |
| `packages/app`, `packages/core`, `packages/cli` typecheck | pass |

The previously passing 5/5 Electron approval E2E and 21/21 migration tests were not re-run: no file they
cover changed (`packages/desktop` migrations and the E2E surface are untouched by this package).

## 8. Pre-existing failures

`origin/main` is now the merge of this branch, so the baseline tree is this tree minus the uncommitted
changes below. Each failure was reproduced on it.

| Failure | Evidence |
| --- | --- |
| `PluginSupervisor reload > applies organization integration changes to running external plugins` | reproduced with `packages/core/src/plugin/supervisor.ts` stashed (`git stash push -- …`, same command, same `error: pending`), so it is not caused by the activation gate |
| `packages/schema`: 3 failures (192 pass) — `public event manifest > derives durable definitions…`, `TaskPlan… > permits exactly the documented transitions`, `TaskPlan… > settled work never moves again` | re-run on this tree; unchanged sources, same failures as MP-WP04C |
| `packages/app` `permissionStatus > separates approval from the execution that follows it` | unchanged source; same as MP-WP04C |
| `packages/desktop` `E2E backend ownership > disposes the throwaway profile and frees its port` | unchanged source; same as MP-WP04C |
| `packages/desktop` installer suite | blocked: `pwsh` is not on PATH (`doctor`: FAIL) |
| Linux-only stages | not run on Windows (`verify:local` marks them skipped) |

`bun run doctor`: 14 pass, 3 warn, 2 fail — PowerShell Core and ripgrep are absent. Installing either needs
owner approval; neither is an application runtime dependency.

## 9. Skipped tests

66 integration/security cases skipped in earlier reports remain skipped for the same reason (they require
credentials, a packaged build or a platform this machine does not provide). No test was skipped, weakened or
suppressed to make this change pass; the new suites use real layers and real files.

## 10. Packaged Windows verification (D-WP-R00-23)

NOT RUN. No packaged artifact matches this revision, and building one needs the signing materials and
`pwsh`-based installer suite that are not present. Exact blocker:

```
bun run doctor → environment-doctor: FAIL — 2 fail (pwsh, rg not found)
```

Owner action: install PowerShell 7 (`winget install Microsoft.PowerShell`) and ripgrep, then run the
packaging workflow for this commit and execute D-WP-R00-23 against an isolated profile. Development-mode
Electron results are not a substitute and are not reported here.

## 11. Remaining security risks

1. **No process isolation.** Plugins still run inside the server process (MP-WP05).
2. **No package trust.** Digests are recorded, not verified against an archive, and no publisher signature
   is checked; the catalog remains `trust: "schema-only"`.
3. **Target-scoped activation authorization.** An approved folder can be edited without a new approval, and
   a bare file inside an approved `plugin/` folder is covered by that folder's record.
4. **Screen automation.** An agent that can drive the desktop UI can click the dialog a person would see;
   containment is MP-WP05.
5. **Unverified surfaces.** Real-browser and packaged Windows approval flows were not executed here, so
   their status is unknown rather than passing.

## 12. Changed files

- `packages/app/src/settings/extensions/plugin-options.ts` (new) — option-shape decoder shared by both dialogs.
- `packages/app/src/settings/extensions/plugin-options.test.ts` (new) — regression tests.
- `packages/app/src/settings/extensions/plugin-manager.tsx` — restore the refusal in configure and install.
- `packages/core/src/extension-repository/approval.ts` — `approved()`.
- `packages/core/src/plugin/supervisor.ts` — activation gate before module import.
- `packages/core/test/plugin/activation-authorization.test.ts` (new).
- `packages/core/test/fixture/extension-approval.ts` (new) — approve-all stub for unrelated suites.
- `packages/core/test/plugin/supervisor.test.ts`, `packages/core/test/plugin/supervisor-reload.test.ts` — use it.
- `packages/cli/src/commands/handlers/plugin/update.ts` — wait window and single progress line.
- Documentation: this report, `EXTENSION-APPROVAL.md`, `DEFECT-TRACKER.md`,
  `MARKETPLACE-READINESS-REPORT.md`, `R11-FEATURE-INVENTORY.md`, `WP-R00-VERIFICATION.md`.

## 13. Commits

On top of `c9458c48` (the head PR #203 merged), pushed to `origin/fix/OB-unsigned-approval-opt-in`:

| SHA | Subject |
| --- | --- |
| `b5904ec5` | fix(extension): restore installation options validation |
| `d3975500` | fix(security): enforce legacy plugin activation authorization |
| `ba660692` | fix(cli): wait as long as the approval surface allows a person |
| `079a5516` | docs(verification): record marketplace authorization closure |
| `5ce11412` | docs: record the local CI mirror result for MP-WP04D |

Remote branch tip after the final push: `5ce11412` (local and `origin` agree).

## 14. PR #203

**PR #203 is already merged.** `origin/main` is `9741a0b9 Merge pull request #203 from
b20vineeth/fix/OB-unsigned-approval-opt-in`, whose head is `c9458c48`. Local and remote branch tips were
`c9458c48` when this package started. New commits on this branch therefore cannot appear in #203 and no
merge of it is pending; a follow-up PR is required for this package's commits.

### Proposed follow-up PR (base `main`, head `fix/OB-unsigned-approval-opt-in`)

**Title:** Marketplace authorization closure: options validation and legacy activation

**Body:**

```
Closes the two source-level gaps MP-WP04C left open on top of #203.

1. Installation options are validated against the API shape again. The check was dropped
   while an `as` cast was removed, so an array, scalar or `null` could become a pending
   approval for a request the API rejects. `plugin-options.ts` decodes with
   Schema.Record(String, Json) before any request and keeps arbitrary/nested values.
2. A package or folder no longer executes without an authorization record. Activation reads
   ExtensionApproval.approved() (consumed `kind = plugin` records) and refuses an external
   target before PluginModule.load imports it. Built-ins, SDK and instance plugins are
   unaffected; a hand-added config entry or a file in plugin/ is listed as failed with
   "Approve it in Settings → Plugins", and enabling it through the signed flow authorizes the
   next activation. No configuration or plugin is deleted.
3. CLI `plugin update` waits up to 150 s instead of 30 s, matching the 90 s the desktop
   surface gives a person to answer.

Verification: bun run check 34/34; lint:changed 0 problems; new tests — 7 app, 4 core
activation-authorization, plus the existing approval lifecycle suites (55 core, 2 server
authority, 9 desktop). verify:local fails only on the known pre-existing cases (environment
doctor without pwsh/rg, three schema unit tests, app permissionStatus, app installer,
desktop E2E backend ownership). Packaged Windows (D-WP-R00-23) and a real-browser approval
session were not executed; process isolation and package trust stay with MP-WP05.
```

## 15. Merge readiness

The source-level corrections are ready to merge as a follow-up PR: 34/34 checks, 0 lint problems on changed
files, the new suites pass, and the one failing supervisor test is pre-existing and reproduced without the
change. Merge readiness for *release* remains blocked on section 10 (packaged Windows) and on the
unverified browser session.

## 16. MP-WP05 readiness

Not ready to start as "verified": process isolation, package trust and revocation are untouched, and the
packaged/browser verification gaps above must be closed first. The approval architecture MP-WP05 builds on
is unchanged and now also gates legacy activation.
