# WP-R11 — defect tracker

## Current integration pass (2026-11-24)

Baseline `origin/main@9c1add58`, integration branch `feature/OB-r11-integration`, repair head `23165ba9`.
The entries below are current. The older `8a5c2039` section further down is retained as historical evidence.

### D-R11-09 — `plugin.install` authorizes with a client-asserted flag (P0, OPEN)

- **Class:** security / authorization — in-process third-party code.
- **Module:** `packages/server/src/handlers/plugin.ts:116`, `packages/core/src/plugin/management.ts:261`.
- **Reproduction:** send `plugin.install` with a package specifier and `approve: true` over the paired API.
  `management.ts:261` accepts it, installs the npm/Git package and resolves its server entrypoint into the
  server process.
- **Expected:** installation authorization decided in the backend from the project's approval policy, as
  `extension-repository/security.ts` `decide()` already does for the Git extension pipeline.
- **Actual:** the caller's own `approve` boolean is the only gate. No `Permission.CriticalCategory`
  decision, no project scope, no audit event. `management.ts:44` states that plugins run inside the server
  process with no per-plugin permission manifest.
- **Severity:** P0 for marketplace and third-party plugin readiness. Not a regression: no marketplace route
  consumes it.
- **Required fix:** route installation through `ExtensionSecurity.decide()` over
  `Permission.ApprovalSettings`, emit an audit event, keep `extension.execute` human-only. Recorded as P0-1
  in `MARKETPLACE-READINESS-REPORT.md`.

### D-R11-10 — marketplace repository has no catalog (P0, OPEN)

- **Class:** deliverable absence.
- **Evidence:** `openbots-marketplace` at `main@2f433e11` contains 6 files and 1 commit; every file is
  Markdown (`MARKETPLACE-*.md`, a 27-byte `README.md`). No catalog, index, manifest, schema, CI workflow or
  contribution guide.
- **Impact:** there is nothing for OpenBots to register as an official source and nothing to validate, so no
  public marketplace decision can be positive regardless of application-side work.
- **Required fix:** schema-validated catalog with versioned manifests, publisher and compatibility metadata,
  digest and provenance fields, and a CI validation job. Recorded as P0-5 in
  `MARKETPLACE-READINESS-REPORT.md`.

### D-R11-08 — automatic correction had no bound and no completion gate (RESOLVED in WP-FIX-09F)

- **Class:** verification/correction correctness — unbounded retry and false completion.
- **Cause:** `session/verification.ts` and `session/investigation.ts` hard-coded one correction cycle in
  both prose and code. There was no attempt ledger, no attempt limit, no repeated-failure detection and
  no stop vocabulary, so a second failure had no defined outcome. `TaskVerification.Report.reviewer`
  existed but nothing produced a review, and no severity above `error|warning|info` could represent a
  release blocker. Nothing connected a stopped loop or a review finding to the final decision, so
  `verified` stayed reachable after the loop had given up.
- **Correction:** `schema/correction.ts` and `schema/review.ts` add the missing contracts;
  `session/correction.ts` adds stable, credential-free fingerprints, an attempt ledger derived from
  durable evidence, bounded stop reasons (`attempts_exhausted`, `repeated_failure`, `cancelled`,
  `authorization_revoked`, `approval_required`, `unsafe_operation`, `root_cause_unknown`) and a
  completion gate; `session/review.ts` derives graded findings from real checks and scope;
  `session/task-store.ts` derives the whole chain from the same durable rows, and
  `session/verification.ts` can only be downgraded by it. Defaults are 3 attempts and 2 identical
  failures.
- **Verification:** the new `correction.test.ts`, `review.test.ts` and `build-java.test.ts` suites pass,
  the nine affected Core suites run 155 pass / 0 fail, and `bun run check` exits 0 across 34 tasks. Not
  verified in the packaged Electron app or on macOS.
- **Remaining risk:** the bounded loop is enforced at the engine and store level but is not yet driven
  by the scheduler, and its state is not yet shown in the To-Do or File Activity panels. Review and
  correction are therefore real but not yet user-visible end to end.

### D-R11-11 — delegated subagent sessions listed as top-level conversations (RESOLVED in WP-FIX-09G)

- **Class:** navigation / conversation-scoping defect (user-reported).
- **Module:** `packages/app/src/project-first/sidebar.tsx`, `packages/app/src/project-first/overview.tsx`.
- **Root cause:** delegation already uses a child session (`tool/plugin/subagent.ts:210` passes
  `parentID`), and `session/store.ts:124-128` filters by parent **only when the caller supplies
  `parentID`**. `Session.list` forwards the filter unchanged, and the sidebar and project overview
  omitted it, so child sessions were returned as conversation rows. The command palette and shell
  palette already passed `parentID: null`, which shows the omission was the defect.
- **Correction:** `top-level-sessions.ts` adds `topLevelSessionQuery()`, which assigns `parentID: null`
  last and drops a caller-supplied `parentID` from its type; the sidebar (preview, paging), the project
  overview preview and its newest-conversation lookup all use it.
- **Verification:** `top-level-sessions.test.ts` 3/3; `packages/app` typecheck clean; `bun run check`
  exit 0 (34/34); core task/replay/conversation suites 149/149.
- **Remaining:** no production Electron run, so the rendered list is unverified; a component-level
  assertion is still owed (see `WP-FIX-09G-REPORT.md` §8).

### D-R11-05 — quote draft appears in the wrong conversation (P0, OPEN)

- **Module:** Advanced Chat Navigation / OB-33 composer quote persistence.
- **Reproduction:** `packages/desktop`: `bunx playwright test --config e2e/quote/playwright.config.ts`.
  `OB33-E2E-05` adds a quote to the injection conversation, types `Draft with quote`, opens the source
  conversation, and waits for `[data-component="composer-quotes"]` to have count 0.
- **Expected:** the source conversation keeps its own empty draft; only the injection conversation carries the
  quote.
- **Actual:** a quote card for the source conversation's own user message appears asynchronously, while the
  injection conversation also holds the correct quote. The error counts 1 quote group for 30 s.
- **Evidence:** `packages/desktop/e2e/quote/artifacts/results/quote-OB33-E2E-05-a-quoted-b6e40--chat-switching-and-restart/`
  (`error-context.md`, `test-failed-1.png`); `R11-WINDOWS-REGRESSION.md`.
- **Correction attempted:** quote cards now read the editor's active draft; quote insertion captures the source
  session's draft explicitly; composer/story fixtures were updated. Unit 182/182 and typecheck pass, but the
  scenario still fails.
- **Remaining risk:** a user can be shown a quote draft that belongs to another conversation. Not a demonstrated
  authorization bypass, but a P0 navigation/data-scope defect.
- **Update 2026-11-24 (WP-FIX-01):** still **OPEN** and now measured as **intermittent**. Two full runs of the
  same production build (`03515e1f`) disagreed: run 1 was 15/15 green including `OB33-E2E-05`; run 2 failed the
  scenario after 30 s with an empty source editor and one quote card reading `How does the payment API charge a
  card?` — the source conversation's own message. The card comes back from the source conversation's persisted
  draft, so the defect is a draft-persistence race (more than one composer state flushing the same
  `Persist.serverScoped` prompt key), not quote rendering. Follow-up corrective work: make one composer state
  instance own a conversation key, or reject a flush from a state that is no longer live. See
  `WP-FIX-01-02-REPORT.md` §4.

### D-R11-06 — quote fixtures bypassed project roots (RESOLVED)

- **Class:** test infrastructure. Projects created without a root correctly block the composer with
  `Project Folder Required`, so three quote specs never reached their assertions.
- **Correction:** `createProjectAt(name, directory)` with a real temporary root in `quote.spec.ts`,
  `code-block.spec.ts` and `no-empty-updates.spec.ts`.
- **Verification:** the suites now reach the composer; 9 quote tests pass.

### D-R11-07 — pre-existing session-runner failures (RESOLVED 2026-11-24)

- Eight `packages/core` `session-runner` failures remained after the integration repair: `"cancelled"` vs
  `"aborted"` error types and injected capability context. They existed on the baseline; no assertion was weakened.
- **Root causes:** commit `db233e7b` replaced the established `aborted` tool-settlement type with `cancelled`,
  which no consumer reads; and `SessionContext.select` derived the capability selection from the latest
  *delivered* user message, which does not exist when the first request prepares context before
  `SessionInbox.promote`, so step 1 had no guidance and step 2 emitted a notice for the prompt already answered.
- **Correction:** `03515e1f` restores `aborted` for declined/interrupted tool calls and selects the earliest
  pending user prompt when none is delivered yet.
- **Verification:** `test/session-runner.test.ts` **236 pass / 0 fail**; `session-queue` + `session-runner`
  **252 pass / 0 fail**; capability/instruction/queue suites **87 pass / 0 fail**; root `bun run check` 34/34.

### D-R11-08 — merged log tool missing from inventory (RESOLVED)

- `code_log_analyze` was added to both expected lists in `packages/core/test/location-layer.test.ts`.
  Verification: 16 pass, 5 skip, 0 fail.

### D-R11-09 — stale generated client (RESOLVED)

- `bun run generate` in `packages/client` after Protocol/HttpApi merges; one generated type line committed.
  `check:generated` passes and root check is 34/34.

### D-R11-10 — quote scope read a lagging route composer (PARTIAL)

- Quote cards now consume the active editor draft and insertion addresses the session explicitly. The unit layer
  and typecheck pass; D-R11-05 still reproduces end-to-end.

### D-R11-11 — quote navigation helper could report the previous conversation (RESOLVED IN TEST)

- `openConversation` now asserts the header title after the click. No production behaviour was changed for this.

### D-R11-13 — AppContainer launcher absent (RESOLVED on this host, 2026-11-24)

The launcher was never missing by design; it had not been built. It compiles from the checked-in
`packages/core/native/windows-sandbox/launcher.cs` with the in-box .NET Framework compiler:

```
cd packages/core && bun run build:sandbox-launcher
sha256: 94609570229a8bf3d00704c2da8ee2c60d819ef386a2cf4c304dbf06bd0a6b3b
```

`bin/` is gitignored, so no binary was committed. `RuntimeSandbox.verify` now completes its live
self-test (`driver: windows-appcontainer`, `confinementVerified: true`). Measured consequences:

- `packages/core` `bun test test/build-run.test.ts` → **8 pass, 0 fail** (D-R11-01's premise no longer
  holds on a host with the launcher; the historical entry above is left as written).
- `packages/desktop` `bun test src/main/extension` → **132 pass, 0 fail** (was 110 pass / 2 skipped); the
  AppContainer execution test now runs instead of skipping.

Still open for release: packaged/signed launcher provisioning. Out of scope for this work package.

### WP-FIX-03 — extension runtime hardening (2026-11-24)

Three confirmed gaps closed, evidence in `WP-FIX-03-REPORT.md` §5–6:

1. `runtime.ts` read every mailbox frame before validating it; a bundle could make the trusted host
   allocate an arbitrarily large request. The size is now checked with `stat` first and an oversized frame
   is deleted unread, answered with a bounded `tooLarge` failure.
2. Privileged calls had unbounded concurrency (one scan could start every pending call). Now at most 8 run
   at once and the surplus waits for the next scan; the seen-name set is bounded.
3. Windows path rules accepted device names (`NUL`, `COM1`), alternate data streams (`name:stream`) and
   trailing dots/spaces, which Win32 resolves differently from the checked name. All three are now
   `invalidPath`.

New suites: `runtime/filesystem.test.ts` (8 tests) and `runtime/protocol.test.ts` (11 tests), both
launcher-independent so the host-side boundary is verified on any host.

Defect identifiers: EXT-14 **VERIFIED** (Windows, unsigned development launcher); EXT-08 **PARTIAL**
(host-side project scoping and live revocation verified, production Electron permission workflow has no
harness); EXT-15 **PARTIAL** (WP-FIX-09B delivered the declarative contribution contract and its
install-time validation — see `WP-FIX-09B-REPORT.md`; the window still renders built-ins only, so an
installed contribution is validated and stored but not yet shown); EXT-16 **VERIFIED** (Windows; macOS
NOT TESTED). The gate-a roadmap uses these identifiers for different work packages; both readings
are recorded in the WP-FIX-03 report §7 and no duplicate defect record was created.

### Blocked gates carried forward

- EXT-08 production Electron permission E2E: **NOT TESTED** (no extension E2E harness exists).
- EXT-15 installed renderer host: **NOT IMPLEMENTED** — the declarative contract, validation and
  permission binding exist (`packages/desktop/src/main/extension/ui.ts`), but the window renders
  built-ins only (`packages/app/src/runtime/extension/root.tsx`), so no installed contribution is drawn.
- EXT-08 production Electron permission E2E remains **NOT TESTED**: WP-FIX-09B extended the backend
  workflow and its unit coverage only, and added no Electron harness.
- AppContainer packaging and signing: **NOT DONE** (development launcher only; see D-R11-13).
- D-09C-01 **FIXED** (`fix/OB-scheduler-workflow-closure`): a late tick replanned from its stale slot,
  so a five-minute schedule left unrun for hours replayed its whole backlog one occurrence per ten-second
  tick, and the skipped occurrences were never recorded. Catch-up is now bounded to the claimed
  occurrence, skipped slots are persisted as `missed` runs, and replanning resumes from the present.
  See `WP-FIX-09C-REPORT.md`.
- Background scheduler execution with the application closed, notifications, checkpoints/revert, production
  document/artifact generation, Java semantic analysis, performance/soak, macOS: **BLOCKED / NOT RUN**.
- GitHub Actions fails at job start on the account payment/spending-limit condition: **BLOCKED**.

---

## Historical candidate `8a5c2039`

Candidate `8a5c2039` (unmodified `origin/main`), Windows 11 x64, 2026-11-23. Every entry was reproduced on this
candidate. Severity uses §38. "Class" separates a product defect from an environment limitation so a release
decision cannot hide one inside the other.

## D-R11-01 — build and test verification cannot execute

- **Class:** environment limitation, **not** a product defect. The product refuses correctly.
- **Module:** Build and Test Verification (REG-32 / INT-01), Secure Script Execution (REG-14).
- **Severity:** P0 impact on the release gate; correctness of the product's behaviour is unaffected.
- **Reproduction:** `packages/core`: `bun test test/build-run.test.ts` → 4 pass, 4 fail.
- **Expected:** a build command runs under verified confinement and its exit code is reported.
- **Actual:** the command is refused with `status: "blocked"`,
  `"No verified confinement driver is available: the AppContainer launcher is not verified: launcher_missing"`.
- **Root cause:** the AppContainer launcher ships with the packaged runtime; this host has no packaged artefacts,
  so no verified confinement driver exists. The runner fails closed rather than running unrestricted — the
  required security behaviour (SEC-R30).
- **Affected versions:** any unpackaged development checkout on Windows without the launcher.
- **Evidence:** `packages/core/test/build-run.test.ts` failure output; `doc/fix/WP-R11/REGRESSION-REPORT.md` §3.
- **Proposed correction:** none in code. Produce a packaged build (WP-13) or install the confinement launcher into
  the development runtime, then re-run REG-32/REG-14 and the §30 Workflow A/G steps.
- **Verification:** not possible until a launcher is available.
- **Remaining risk:** build/test/script verification is unproven end-to-end; it must not be reported as verified.

## D-R11-02 — the full core suite aborts without a summary

- **Class:** test-infrastructure defect (reporting), not a product defect.
- **Module:** regression harness for `packages/core`.
- **Severity:** P1 — it obscures results and makes a whole-package green/red signal impossible.
- **Reproduction:** `packages/core`: `bun test` with no filters.
- **Expected:** a final `Ran N tests` summary and a meaningful exit code.
- **Actual:** 4,460 pass / 176 fail reported, then exit code 3 with **no summary line**.
- **Root cause:** not established. The failing population is dominated by tests that spawn processes, need
  outbound network, or wait on sandbox/port timings; the run terminates before the summary is printed.
- **Affected versions:** this candidate.
- **Evidence:** `/tmp/r11-core.log` counts (4,460 pass, 176 fail) and exit code 3; `test/models.test.ts` fails
  10/18 in isolation, so at least part of the population is environment-blocked rather than load-induced.
- **Proposed correction:** none applied. It would need a per-file run harvest (the repository forbids running tests
  from the root, and sharding the suite is a separate tooling change), which was out of scope for this pass.
- **Verification:** targeted suites pass at the same SHA (109/109 across five core files).
- **Remaining risk:** the 176 failures are **not** individually triaged; only the sampled causes are classified.

## D-R11-03 — server suite failures are environment-bound

- **Class:** environment limitation.
- **Module:** Server integration suites (providers, CLI runtime, OAuth callbacks, VCS, plugins).
- **Severity:** P1 impact on the gate.
- **Reproduction:** `packages/server`: `bun test` → 145 pass, 19 fail.
- **Expected:** 170 pass.
- **Actual:** 19 fail; sampled causes are `Operation timed out after '2s'`, CLI runtime spawn from an absent
  `%LOCALAPPDATA%\openbots\cli\runtime`, filesystem-path assertions, and OAuth callback port availability.
- **Root cause:** missing packaged CLI runtime resources, restricted outbound network, and port collisions; the run
  also shared 12 cores with the core suite, which lengthens the 2 s timeouts.
- **Evidence:** failure names and the sampled error texts in `doc/fix/WP-R11/REGRESSION-REPORT.md` §3 F-03.
- **Proposed correction:** none in product code; run unloaded on a host with the CLI runtime and network, then
  compare. The previously recorded count (13) and this count (19) must not be merged because the conditions differ.
- **Remaining risk:** an environment-dependent failure could mask a real regression; re-run required.

## D-R11-04 — package test scripts must be used

- **Class:** documentation/process defect.
- **Module:** `packages/gui-extensions` test invocation.
- **Severity:** P3.
- **Reproduction:** `bun test` in the package → 8 failures in `src/debug/memory-page.test.ts`; `bun run test` → 273 pass.
- **Root cause:** the script adds `--conditions=browser`; without it, browser-only Solid APIs throw during render.
- **Evidence:** both runs recorded in this pass.
- **Proposed correction:** none needed in code; this entry exists so future regression runs classify correctly.
- **Remaining risk:** none.

## Not defects

- The 8 `memory-page` failures first observed were caused by invoking `bun test` without the package script
  (D-R11-04), not by the product.
- No security-boundary bypass was found in the executed layers.

## WP-FIX-05 — production queue suite could not run

### D-R11-15 — three stale assumptions stopped the queue Electron suite

- **Class:** test-drift defect (no product defect found).
- **Module:** `packages/desktop/e2e/queue/queue.spec.ts`.
- **Severity:** P2 — the queue was unverified in production while its suite reported a fixture failure.
- **Reproduction:** `npx playwright test --config e2e/queue/playwright.config.ts` failed test 1 after 60 s.
- **Root causes:**
  1. The suite created its project through the dialog only; the product correctly refuses a new chat until
     a workspace folder is configured, so the composer never mounted.
  2. Its own composer helpers skipped the harness fixture-model guard, so a draft that fell back to a real
     provider accepted text and never started a turn.
  3. A finished To-Do checklist collapses, so its task text is absent until it is expanded.
- **Correction:** seed the project with a real root, type and submit through `app.type`/`app.send`, and
  expand the checklist before asserting its contents. No assertion was relaxed.
- **Evidence:** 6 passed, 0 failed, exit 0, 41.8 s; `doc/audit/screenshots/queue/`.
- **Remaining risk:** none observed; the suite now fails loudly if the composer is not on the fixture.

---

## WP-R00 — repository reconciliation (2026-11-25)

Baseline `origin/main@22f00cec`. Every entry below was re-verified against that baseline in this pass; none is
copied from an earlier report. See `doc/fix/WP-R00/WP-R00-RECONCILIATION-REPORT.md`.

### D-WP-R00-01 — `plugin.install` authorizes with a client-asserted flag (P0, OPEN — release blocker)

- **Class:** confirmed security defect. Re-confirmed on `22f00cec`.
- **Module:** `packages/server/src/handlers/plugin.ts` (`plugin.install` handler), `packages/core/src/plugin/management.ts`
  (`install` gates only on `input.approve`).
- **Evidence:** the handler passes `ctx.payload` unchanged to `PluginManagement.install`; `install` returns a
  `FORBIDDEN` failure only when `approve` is falsy. No `Permission.CriticalCategory` decision, no project scope,
  no audit event. `management.ts:44` states that plugins run in the server process with no per-plugin manifest.
- **Same defect as** `D-R11-09` above, kept as a separate ID because this pass re-measured it independently.
- **Fix owner:** WP-R08A. Until then third-party plugin installation stays policy-disabled for Marketplace use.

### D-WP-R00-02 — Marketplace has no product path (P0, OPEN)

`createMarketplace` and `createPluginMarketplace` have no caller outside their own modules and their tests; there
is no `packages/protocol` route and no marketplace component. Owner: WP-R08B.

### D-WP-R00-03 — a screenshot can never satisfy verification (P0, OPEN)

`core/src/tool/plugin/screenshot.ts` declares `verificationStatus: Schema.Literal("not_run")`, so every capture
reports `not_run` by construction. Owner: WP-R09A.

### D-WP-R00-04 — no Java semantic analysis (P0, OPEN)

No Eclipse JDT LS, no embeddings; `code-index` answers symbols/imports/references and bounded callers only.
Carried in `doc/fix/intelligence/R10-REPORT.md`. Owner: WP-R10A.

### D-WP-R00-05 — workflow automation does not exist (P0, OPEN)

No workflow service, store, route or UI; only single scheduled runs (cron/interval/once). Owner: WP-R09B.

### D-WP-R00-06 — local verification baseline (P0, PARTIAL)

See `doc/fix/WP-R00/WP-R00-VERIFICATION.md` for the exact stage verdicts on this host. Summary: root `check`
passes 34/34 uncached; the doctor fails on host tooling (`pwsh`, `rg`); the compiled-service smoke fails on its
plugin-discovery wait; the app E2E stage produced widespread retry-storm failures with no source change in
`packages/app`. None of these is attributed to a product regression without a clean-host re-run.

### D-WP-R00-07 — CI cannot run at all (BLOCKED — owner action)

Every job on `main@22f00cec` carries the annotation *"The job was not started because recent account payments
have failed or your spending limit needs to be increased."* All 20 jobs failed with an empty step list. This is
the account's Billing & plans state, not a workflow or source failure; no repository change can fix it.

### D-WP-R00-08 — stacked PR chain merged into its own branches (P0, FIXED — process)

#183–#186 each targeted the branch below it, so three of the four "merged" PRs delivered nothing to `main`
(`594bb263`, `2d90d1e1`, `a0724705` are not ancestors of `main`). Content was re-landed by #188/#189/#191 and the
WP-FIX-09 series; the one artefact never re-landed was the scheduler production E2E, recovered in WP-R00.
**Process rule:** every PR in a stack must be re-targeted at `main`, or the stack must be merged bottom-up into
`main`, before it is reported as delivered.

### D-WP-R00-09 — stale minify assertion (P2, FIXED)

`packages/desktop/electron.vite.config.test.ts` asserted that the main process minifies on a build. The config
deliberately leaves `main.build.minify` false because Rolldown's minifier renames a top-level module function into
the CommonJS shim banner's `require`, producing a chunk Electron cannot parse. The assertion contradicted a
documented product decision and failed on `main`. It now pins main to `false` in both modes and keeps the
build-only expectation for preload and renderer. Verified: `bun test electron.vite.config.test.ts` → 2 pass.

### D-WP-R00-10 — local lint walked every sibling worktree (P1, FIXED)

`oxlint` uses its own `ignorePatterns` and did not inherit `.gitignore`. `.w/` was untracked and unignored, so a
root lint scanned 97 registered worktrees: 65,021 of the findings in one `verify:local` run came from `.w/`. The
run was slow and semantically wrong (it linted other branches' code). `.w/`, `.worktrees/`, `.audit/` and the stray
scratch directory are now ignored in both `.gitignore` and `.oxlintrc.json`.

### D-WP-R00-11 — recovered scheduler E2E did not meet current lint policy (P2, FIXED)

The recovered `schedule.spec.ts` predated the `anti-slop` rules (18 findings: untyped parameter, runtime `typeof`
narrowing, unjustified assertions, unsafe dictionaries, spacing). It was rewritten to the idiom the sibling
desktop suites already use (`createProjectAt(...) as { id?: string }` behind a `SAFETY:` justification, plus an
explicit throw), and `lint:changed` is now clean. No assertion was weakened: the run-state check still rejects
`queued`, and the slot/attempt invariants are unchanged.

### D-WP-R00-12 — compiled service smoke cannot discover a created plugin (P1, FIXED 2026-11-25)

Not a product defect and not a flake. The smoke wrote its plugin to `<root>/.openbots/plugins/smoke.ts` while
pointing the fixture's global configuration at `$XDG_CONFIG_HOME/openbots` (`<root>/config/openbots`); a file in
`<root>/.openbots/plugins` sits in no configuration discovery root, so a healthy service could never list it. A
probe against one profile per scenario showed the same plugin discovered in 2.2–2.5 s when placed under
`<root>/config/openbots/plugins`, both before startup and when created while the service ran, which also clears
plugin reloading of suspicion. `script/service-smoke.ts` now creates the plugin in the discovered directory.

Behind it sat a second, independent defect: the teardown called `fs.rm` with `maxRetries`/`retryDelay`, which this
runtime ignores, so a directory Windows holds for about ten seconds after the 263 MB service exits failed the whole
smoke even though no process survived. The removal is now an explicit bounded retry (30 s deadline, 250 ms
interval) that rethrows when the deadline passes, matching the Electron fixture's profile release. Verified:
`bun run script/service-smoke.ts` exits 0.

### D-WP-R00-13 — every Electron suite used the stale vendored dev sidecar (P0, FIXED 2026-11-25)

The fixture selected `resources/openbots-cli-dev.exe` whenever the app ran isolated. That binary is a Nov-17 build
with `openbots_VERSION`/`openbots_CHANNEL` baked in, so it ignored the fixture's `openbots_CHANNEL=local` and
registered `service-phase-1-verification.json` under the legacy `state/opencode/`, while the fixture waited for
`openbots/service-local.json` and timed out after 120 s ("Timed out waiting for the background service to start").
`packages/desktop/e2e/support/backend.ts` now resolves a caller CLI, else `openbots_DESKTOP_CLI_DEV`, else the
checkout's `packages/cli`, and always passes it to the app, so the vendored binary can no longer be picked. The
stale artifact itself is still in `resources/`; rebuilding it is a packaging task (D-WP-R00-15 territory), not a
test fix.

### D-WP-R00-14 — a failed teardown leaked the profile and produced the `EPERM` (P1, FIXED 2026-11-25)

The first pass reported `EPERM` on `removeProfile` as the scheduler failure. It was a symptom: `stopApplication`
threw first, so the service was never stopped and the still-locked profile could not be removed. `close()` now
stops a service it started even when `stopApplication` throws (rethrowing the error afterwards) and `dispose()`
releases the profile in a `finally`. The scheduler suite then passed 2/2 and reported `stopped=true
portReleased=true`.

### D-WP-R00-15 — packaged CLI build graph contains a Drive-only rendering input (P1, CLOSED — not reproducible)

WP-R00 reported `bun run script/verify-artifact.ts packages\cli\dist\cli-windows-x64` failing with *"Build graph
contains Drive-only rendering input: …/packages/simulation/src/frontend/png.…"*. Rebuilt from scratch in WP-R00B,
the artifact verifies (exit 0), the build's own `verifySimulationGraph` check passes, and
`packages/simulation/src/frontend` contains no `png.*` entry at all. The compiled SEA binary (252 MB) then passed
`packages/cli/script/service-smoke.ts` end to end: election, `401` without auth, project creation, plugin load,
graceful shutdown. The reported input was a stale artifact description from the WP-R00 audit, not a current
build-graph edge; there is no code defect to fix. Evidence: `doc/fix/WP-R00B/WP-R00B-REPORT.md` §2.

### D-WP-R00-16 — test fixtures leave temporary profiles behind (P2, FIXED in WP-R00B)

`verify:local` stage 12 listed `openbots-key-*`, `openbots-profile-*`, `openbots-mcp-output-*`,
`openbots-preview-*` and `openbots-window-state-*` directories created by the run's own tests that outlived it,
and the doctor counted hundreds of stale `%TEMP%\openbots-*` directories from earlier sessions.

`packages/script/src/resource-cleanup.ts` now plans cleanup on an ownership rule: an OpenBots-owned temporary
prefix, older than a threshold (24 h default), not referenced by a running process. `bun run clean:resources`
exposes it (`--apply`, `--age-hours=`, `--json=`), `verify:local` names that command on a cleanup failure, and
the measured run recovered **511 directories / 4212.3 MiB with 0 failures**, leaving 187 recent directories by
policy. Build output, Playwright results and `.audit/` evidence are deliberately out of scope: they are either
reproducible or required evidence, and deleting them automatically would be deletion without ownership.

### D-WP-R00-17 — `pwsh` and `rg` are absent from the host (P2, PARTIAL — owner action)

`packages/desktop/scripts/windows-installer.test.ts` requires `pwsh` for `Get-Acl` SDDL and fails with
`Executable not found in $PATH: "pwsh"`, which keeps `verify:local` stage 5 and the environment doctor red. `rg` is
absent from `PATH`; the server fetches a managed ripgrep at runtime, so search still works. No PATH, execution-policy
or security-policy change was made and no dependency was installed: install PowerShell 7 and expose `rg`.

WP-R00B verified the rest of the matrix and corrected one misreading: **Node ≥ 26.4.0 is not a runtime
requirement.** It is `NODE_VERSION` in `packages/cli/script/build-node.ts`, the release whose official SEA archive
the CLI build embeds; the runtime requirement is `engines.node >= 22.12.0` with `bun@1.4.4`. The doctor now reports
the pin as `node-build` instead of `ciNode`, so a host on Node 22/24 with a 26.4.0 build pin reads as satisfied.
Node, Bun, Git, Electron and native dependencies pass; `pwsh` and `rg` remain the only host gaps.

### D-WP-R00-23 — `GET /api/plugin` returns an empty list in the packaged desktop run (P3, FIXED in MP-WP02)

In the packaged Windows launch the bundled service logs `msg="loading plugin" … plugins\smoke.ts`, but
`GET /api/plugin?location[directory]=…` answers `{location, data: []}`. The plugin is loaded, so nothing is lost
functionally, but the API projection disagrees with the loader.

**Root cause (source-verified).** `Plugin.Service` is a location-scoped node whose `inventory` starts empty and
is published only when an activation batch settles. `plugin.list` was the only consumer that read the inventory
without awaiting `Plugin.awaitActivation`; every session entry point already waited. A request served by a fresh
location layer — the packaged smoke used its own profile and request directory — therefore read the registry
before the batch had settled.

**Correction.** `PluginManagement` now reads the inventory through one helper that awaits activation first, and
`install`, `remove` and `enable/disable` use the same read, so the projection cannot disagree with the loader.
The wait is the lifecycle's readiness latch: no sleeps, polling or unbounded waits, and an interrupted request
leaves activation untouched.

**Evidence.** `packages/core/test/plugin-inventory.test.ts` reproduces the race deterministically (the test fails
on the unfixed source and passes with the fix), and covers a failed activation, interruption of a waiting read
and the empty inventory. Regression run: 412 passing plugin tests, no new failures; `bun typecheck` clean in
`packages/core`.

**Not verified.** The packaged Windows launch was not re-run in this work package; the remaining check is the
WP-R00B smoke's `plugin.list` assertion against a rebuilt artifact.


### D-WP-R00-18 — the app E2E mock has no route for the namespace-migration status (P0, FIXED in WP-R00A)

`packages/app` `test:e2e:built` failed **548 of 549** tests. The dominant error, in 528 of them, was
`Error: Unmocked API request: GET /api/experimental/migration/namespace (add it to e2e/utils/mock-server.ts)`: the
app asks for the previous installation's upgrade state on every start, the mock API did not define
`namespaceMigration.status`, its 404 was treated as an unmatched route, and the route handler threw so the page
never reached a usable state. Every downstream assertion in every spec failed as a consequence, which is why the
suite looked catastrophically broken while the app itself was not.

WP-R00A added, against the real contract in `packages/protocol/src/groups/namespace-migration.ts`:

- `packages/app/e2e/utils/mock-api.ts`: `namespaceMigrationStatus` (`GET /api/experimental/migration/namespace`
  with the protocol's `directory` query) plus the two routes the suite then uncovered,
  `sessionDiff` (`GET /api/session/:sessionID/diff`) and `sessionQueue` (`POST /api/session/:sessionID/queue`
  with `{ held: boolean }`), and the `projectID` query the real `/api/environment/defaults` takes.
- `packages/app/e2e/utils/mock-server.ts`: a `MockNamespaceMigration` contract, the fresh-installation default
  (`phase: "none"`, `required: false`, zero counts) with a `namespaceMigration` seed for the `available`,
  `conflict`, `running`, `completed` and `failed` phases, and handlers for the three new routes. Strict
  unmocked-request detection is unchanged: an undefined route still answers 501 and throws.

The same change cleared the 46 pre-existing `anti-slop` warnings the files carried (`no-unknown-parameters`,
`no-unknown-returns`, `no-unsafe-dictionary-type`, `require-safety-comment-for-type-assertion`,
`no-array-filter-map`, `no-conditional-empty-object-spread`, 24 × `require-readable-spacing`) by naming the
environment, plugin-preview and migration contracts, removing the type assertions they made unnecessary, and
replacing the filter/map pair with `flatMap`. `bunx oxlint` on both files: **0 warnings, 0 errors**.

Result: 1 → **314 passed** of 549, with **0** unmocked-request errors (see §D-WP-R00-20 for the remainder).

### D-WP-R00-19 — Storybook component groups time out before the first story loads (P2, FIXED in WP-R00A)

`bun --cwd packages/session-ui test:components` and `bun --cwd packages/app test:components` failed in
`packages/storybook/playwright/global-setup.ts:21` with `page.goto: Timeout 30000ms exceeded`, although Storybook
printed `Storybook ready!` and a direct request for `/index.json` and for `iframe.html?id=…` answered 200 in under
a second on the same host. The navigation itself waits for the cold preview bundle, because the first iframe
request is what builds it and triggers Vite's dependency optimization, while the line after it budgets 300 s for
that same cold build. WP-R00A passes `{ timeout: 300_000 }` to that `page.goto`, so the navigation and the render
wait share one cold-build deadline.

### D-WP-R00-20 — the app E2E spec corpus drifted from the redesigned interface (P1, OPEN)

After D-WP-R00-18 the suite runs instead of aborting, and **314 of 549** tests pass; 235 still fail and **none**
of them for an unmocked route. The failures are assertions written against an older interface, not mock gaps:

- `home.spec.ts` (10) expects `[data-component="home-session-row"]` on `/`, but Home now opens the selected
  project's detail surface ("Project instructions", "Recent chats") and the session rows live only in the
  sidebar. The same spec still parameterises local, worktree, closed-worktree and unopened-worktree projects
  although `e0180b51` removed Worktrees from the interface, and expects `#opencode-v2-icon-monitor` /
  `-outline-worktree` on the session project trigger, which now renders one `folder` glyph.
- Sprite ids were renamed `opencode-v2-icon-*` → `openbots-v2-icon-*`; WP-R00A updated the three stale
  expectations it found (`home.spec.ts` ×3, `component-tests/timeline-detail.spec.ts` ×2,
  `session-timeline-reducer-projection.spec.ts` ×1) but the class recurs elsewhere.
- The rest are layout, screenshot and selector drift: 61 `element(s) not found`, 40 click timeouts, 30
  `toBeVisible`, 21 `toHaveText`, 20 `toHaveCount`, 14 `toHaveScreenshot`, spread over `timeline-stream` (20),
  `new-session` (13), `settings` (12), `session-header` (11), `mobile-timeline-scroll` (11), `session-queue` (10)
  and others.

A `fixture` change that made `mockStressTimeline` declare a v2 project was measured and **rejected**: it makes the
sidebar group correctly but switches every stress-timeline spec into project mode and takes unrelated suites down
with it (105 failures at 292 tests). Restoring the previous fixture left the failure count unchanged (101 at 290),
which is how this class was shown to be pre-existing rather than caused by the mock work.

Closing it needs a dedicated spec-refresh package that rewrites the expectations against the current Home, sidebar
and icon set, then re-baselines the screenshot assertions on a reference host. It is not a mock defect and must
not be papered over by deleting or `skip`ping the failing tests.

### D-WP-R00-21 — the Storybook component groups outran the one preview server (P1, FIXED in WP-R00A)

`packages/storybook/playwright/config.ts` left `workers` at Playwright's default (half the logical cores, six on
this 12-core host) while every worker page loads the whole preview bundle from the single Storybook dev server
that the same config starts, and that server compiles the module graph on demand. Pages therefore either kept an
empty `#storybook-root` (`Received: hidden` after 49 polls and 30 s) or rendered before their styles module had
applied (`toHaveCSS` reading `0px` where the stylesheet sets `16px`), and teardown then exceeded the 60 s test
timeout (`browserContext.close: Test ended`).

Evidence that pinned the cause to contention rather than to the components:

| Run | Scope | Workers | Result |
| --- | --- | --- | --- |
| `assistant-card-borders.spec.ts` alone | 3 tests | 1 | **3 passed / 0 failed** (20.2 s) |
| `assistant-card-borders`, `timeline-detail`, `websearch`, `session-question-dock` | 30 tests | 6 | 10 passed / **20 failed** (3.1 m) |
| the same four specs | 30 tests | 3 | 19 passed / **11 failed** (3.4 m) |
| `app test:components` | 172 tests | 6 (default) | 106 passed / **66 failed** (19.7 m) |
| `app test:components` | 172 tests | 3 | **148 passed / 24 failed** (7.6 m) |
| `session-ui test:components` | 154 tests | 6 (default) | 110 passed / **44 failed** (15.5 m) |
| `session-ui test:components` | 154 tests | 3 | **153 passed / 1 failed** (4.0 m) |

The fix caps the pages one preview server feeds (`PLAYWRIGHT_STORYBOOK_WORKERS`, default 3, still 2 on CI) and
leaves every assertion, timeout and mock as it was. After it the `#storybook-root` class disappears from both logs
(`Received: hidden` 46 → 0 in `app`, 42 → 0 in `session-ui`) and both suites finish faster, because the failures
were spending their deadlines instead of rendering.

### D-WP-R00-22 — the component spec corpus drifted from the redesigned components (P1, OPEN)

With D-WP-R00-21 fixed, the remaining component failures are assertions against older components, not
infrastructure. `component-tests/timeline-detail.spec.ts` (10) clicks
`getByRole("button", { name: "Advanced", exact: true })` while the redesigned accordion names itself
`Advanced Checkpoint & Diff Engine Parameters` (`packages/app/src/settings/timeline-detail.tsx:180`), and it
measures `margin-top: 16px` on `.timeline-scale`, which `timeline-detail.css` no longer sets.
`inline-permission-card.spec.ts` (4) expects the heading "Permission Required" where the card now renders
"Terminal execution". The rest are geometry and copy assertions in `chat-surface` (2), `composer` (2),
`websearch`, `chat-layout`, `button-foundation`, `dialog-foundation` and `chatgpt-connected-dialog`.
`packages/session-ui` is down to one: `markdown.spec.ts` pins inline-code height to `18px` and this host renders
`17px`.

This is the same spec-refresh package D-WP-R00-20 names, applied to the component corpus: rewrite the
expectations against the current components and re-baseline the geometry on a reference host. Skipping or
relaxing the assertions would hide the drift rather than close it.

### Closed by this reconciliation

- **Host Application Control now blocks two freshly written executables (2026-11-25, WP-R00B).** The NSIS uninstaller stub cannot execute (*"An Application Control policy has blocked this file."*), and the sandbox refuses agent-controlled commands because *"the AppContainer launcher is not verified: launcher_blocked"*. The second is the product failing closed — correct behaviour, not a regression — but it means the sandbox E2E suite cannot pass on this host. Both need the owner to allow the build path or sign the binaries; WP-R00B may not change OS security settings.
- **WP-R00B packaged runtime (2026-11-25)** closed D-WP-R00-15 (not reproducible: fresh artifact verifies and the compiled binary passes its smoke), closed D-WP-R00-16 (ownership-aware cleanup, 511 directories / 4212.3 MiB recovered, 0 failures), advanced D-WP-R00-17 (dependency matrix verified; the Node 26.4.0 pin is build-time only; `pwsh`/`rg` still absent), built and launched the packaged Windows desktop (`win-unpacked` 860 MB, smoke PASS: 401 unauthenticated, project created, plugin loaded, scheduler healthy, graceful shutdown), opened D-WP-R00-23 (`/api/plugin` empty in the packaged run), and produced the WP-R00C register of 260 residual failures. NSIS remains blocked by the host Application Control policy; macOS NOT TESTED.
- **WP-R00 stability closure (2026-11-25)** fixed D-WP-R00-12/13/14, diagnosed D-WP-R00-18/19, and measured every reachable verification stage:
  `bun run check` 34/34, scheduler E2E 2/2, production Electron suites 29/29 across scheduler, lifecycle, queue,
  plan, sandbox and browser-app. Remaining reds are D-WP-R00-15 (packaged CLI), D-WP-R00-16 (temp hygiene),
  D-WP-R00-17 (`pwsh`/`rg`), an unbuilt packaged desktop, and macOS as NOT TESTED.
- **WP-FIX-09F is delivered on `main`**, not planned: `ca6db891` adds `core/src/session/correction.ts` (bounded
  attempt ledger, stop reasons), `core/src/session/review.ts`, `schema/correction.ts`, `schema/review.ts`,
  `test/correction.test.ts`, `test/review.test.ts` and `test/build-java.test.ts`. The previous audit classified
  this package as unimplemented because it audited `0a4befa4`, which predates it.
- **Scheduler production E2E** (`packages/desktop/e2e/scheduler/`) is restored and wired to `test:e2e:scheduler`.

## MP-WP04 — extension authorization (2026-11-25)

### D-R11-09 — plugin installation authorized by a client `approve` flag (FIXED)

`Plugin.InstallInput` carried `approve: boolean`, and `PluginManagement.install` accepted it as proof
that a person had reviewed the package. The server now issues an approval record bound to the source,
resolved version, options digest and permission set; the installation spends it once, and update,
uninstall and enable each require their own. Evidence: `packages/server/test/plugin-management.test.ts`
(400 for the old payload, 403 for an unapproved enable/uninstall, 403 for a replayed install) and
`packages/core/test/extension-approval.test.ts` (single use, expiry, cancellation, project binding,
changed source/version/commit/permissions/dependencies, concurrent consumption, audit persistence).

### M-02 — `SkillImport.install` bypassed `ExtensionSecurity.decide()` (FIXED)

A folder, ZIP, file or Git import copied into the skill root without any backend decision, unlike the
managed installer. `SkillImport.install` now requires an approval guard and states the exact
operation it is about to perform; the handler supplies the guard from `ExtensionApproval`. Evidence:
`packages/core/test/skill-import.test.ts` — no approval is refused, the bound request names the
source/scope/selection, and a guard refusal leaves no directory behind.

**Residual limitation:** a caller holding the owner credential can still request and answer its own
approval over HTTP. Separating an agent from a person needs per-role identity, and third-party plugin
execution stays disabled until isolation and package trust (MP-WP05).

### MP-WP04A — self-approval by the requester's own credential (FIXED)

The MP-WP04 record could still be requested and answered by one credential, because the owner password
reaches every process the server hosts. A decision now requires an Ed25519 proof from the desktop main
process, which keeps the private key (encrypted with `safeStorage`) and shows the native confirmation;
the server holds only the public key. Requesting and approving are separate capabilities:
`owner` may request, `paired-device`/automation may request, and only a signed answer from the
protected surface decides. Proofs are bound to the approval id, the decision and the fingerprint, and
expire after two minutes.

Evidence: `packages/server/test/extension-authority.test.ts` — asserted fields, foreign fingerprint,
stale proof, foreign key, device credential all refused; the record stays pending; a signed answer is
accepted and recorded as `human:<key id>`; replay returns 409; `access.denied` is audited; a server
without an authority fails closed; and a local plugin whose files changed after approval is refused
with 409. `packages/core/test/skill-import.test.ts` proves the content digest changes with the bytes.
A server with no authority refuses, and so does one whose authority does not parse, so a sidecar that
lost its key cannot accept its caller's own answer; the key is sealed when the server starts, so
removing it from the environment at runtime does not downgrade the check. A client with no protected
surface of its own (a browser session) sends the decision unsigned and the server asks the desktop's
loopback approval surface, which shows the same native dialog and signs the answer; with no surface
the request is refused and the record stays pending, and a dismissed dialog withdraws it.

`packages/desktop/e2e/settings/extension-approval.spec.ts` runs the built application against its own
isolated backend and covers the four interactions: approving installs, dismissing installs nothing
and withdraws the record, code swapped between the request and the answer is refused with the changed
message, and a skill import is approved once. The native confirmation is the only thing the spec
replaces; the signature, the server check and the installation are the shipped paths.

**Residual limitations.** CLI and TUI cannot answer an approval (documented fail-closed; they direct
the person to the desktop app). A session-only key is used where the OS store cannot encrypt, so a
restart asks again. Screen automation against the native dialog, package digest/signature trust and
process isolation remain MP-WP05.

## MP-WP04C closure (2026-11-26)

Branch `fix/OB-unsigned-approval-opt-in` (PR #203). Details and verification evidence:
`doc/fix/WP-R11/MP-WP04C-REPORT.md`. Three authorization gaps are closed on top of the signed-approval
architecture:

- **Display spoofing.** The surface used to render a caller-supplied `target`. It now receives the
  full `ExtensionApproval.Request`, recomputes sha256 of its canonical form and refuses (`409`) unless
  that equals the fingerprint being signed, so the dialog always shows the record the answer covers.
  The same check guards the renderer's IPC path.
- **Unbounded surface.** Loopback-peer check, constant-time token compare, 8 KiB body cap, 10 s/15 s
  header and request timeouts, one dialog at a time, duplicate coalescing, four-deep queue, six
  confirmations per 30 s, and refusal once the app starts closing.
- **Legacy `approvedBy`.** Removed from `ExtensionRepository.Approval`; `ExtensionSecurity.decide` no
  longer takes an `approved` flag; `ExtensionInstall.install` requires `spend(demand)` supplied from
  `ExtensionApproval.consume`, so a future installation adapter cannot assert that a person approved.

CLI `plugin update` now waits for the desktop's answer (bounded, 6 × 5 s) and continues the update it
requested instead of dead-ending. Packaged Windows smoke (D-WP-R00-23) and the `pwsh`/`ripgrep` host
prerequisites remain open; see the report for the exact commands and results.

## MP-WP04D closure (2026-11-26)

Details and evidence: `doc/fix/WP-R11/MP-WP04D-REPORT.md`. Two source-level gaps are closed; packaged
Windows and real-browser verification remain open and are not claimed.

- **Installation options validation (regression from `18a6b6da`).** The dialogs parsed options JSON and
  sent whatever came back, so an array, a scalar or `null` became a pending approval record for an
  operation the backend can only reject. `plugin-options.ts` now decodes with the API's own shape
  (`Schema.Record(Schema.String, Schema.Json)`), refuses `invalid-json`/`not-an-object` before any request,
  and keeps arbitrary keys and nested values. Seven regression tests cover valid, missing, invalid,
  unexpected-property and backward-compatible requests; secret-shaped keys stay refused server-side.
- **Legacy plugin activation (limitation 4 of the approval design).** `PluginSupervisor` now reads
  `ExtensionApproval.approved()` (every `kind = 'plugin'` record in status `consumed`) and refuses any
  external operation whose target has no record, before `PluginModule.load` imports the module. Built-ins,
  SDK and instance plugins carry no source and are unaffected; a hand-added config entry or a file in
  `plugin/` is shown as `failed` with "Approve it in Settings → Plugins", and enabling it through the
  existing signed flow is what authorizes the next activation. No configuration or plugin is deleted.
- **CLI wait window.** 30 s was shorter than the 90 s the desktop surface allows a person; the command now
  waits up to 150 s and prints one progress line. Denial, cancellation, expiry and removal stay terminal.

MP-WP05 then refuses every external plugin for want of a streaming confinement driver; see
`doc/fix/WP-R11/MP-WP05-REPORT.md` and `doc/design/marketplace-catalog/PLUGIN-RUNTIME-ISOLATION.md`.

Pre-existing failures are unchanged and reproduced on the merged tree: one `PluginSupervisor reload` policy
case (fails with the activation gate stashed), the three `packages/schema` unit tests, the app
`permissionStatus` test, the desktop `E2E backend ownership` test, and the installer suite (no `pwsh`).

## MP-WP05 (2026-11-26) — external plugin execution fails closed

Branch `feature/OB-mp-wp05-plugin-runtime-isolation`. Details: `MP-WP05-REPORT.md` and
`doc/design/marketplace-catalog/PLUGIN-RUNTIME-ISOLATION.md`. **No isolated runtime exists**, so this
entry records a refusal, not an implementation:

- `SandboxDriver.Probe` reports `streaming`, and `SandboxGateway.plugin(probe)` is the single admission
  point for a plugin process. Both shipped drivers (AppContainer launcher, macOS VM helper) report
  `streaming: false` at this commit, so the admission is `deny`.

  **Corrected by MP-WP05A (below):** the claim in this entry that the launcher “is not even verified on
  this host” was an unbuilt-artifact symptom, not an operating-system policy block.
  `bun run --cwd packages/core build:sandbox-launcher` builds it and `WindowsSandboxDriver.verify()`
  returns `enforced: true`. The substantive half of this entry — no driver could host a long-running
  process — was correct and is what MP-WP05A fixed.
- `PluginSupervisor` classifies each generation (trusted built-in/SDK, authorized external, unapproved)
  and refuses an external plugin before `PluginModule.load` when it is unapproved or unhostable. The
  inventory shows `failed` with the exact reason; nothing is deleted.
- Consequence: third-party plugins cannot run at all in this build. That is the required fail-closed
  behaviour, not a regression to work around; the capability broker, runtime permissions, resource
  limits, runtime audit and Windows AppContainer demonstration remain open.

`bun run check` result for this branch is recorded in the report; the only failing test is the known
pre-existing `PluginSupervisor reload` policy case.

## MP-WP05A (2026-11-26) — verified streaming driver, in-process plugin path closed

Branch `feature/OB-mp-wp05-plugin-runtime-isolation`. Details: `MP-WP05-REPORT.md`.

- **Launcher verification was blocked by a stale artifact, not by policy.** Rebuilding from
  `native/windows-sandbox/launcher.cs` produced a launcher the driver verifies: `driver:
  "windows-appcontainer"`, `enforced: true`, protocol 2. No manifest, hash or self-test requirement was
  bypassed and no OS security policy was changed.
- **Streaming is now real and proved per artifact.** The launcher gained a relay mode (`--stream`,
  protocol 3) that hosts a long-running AppContainer child over three explicitly inherited pipes.
  Verification runs a second live self-test in which a confined `cmd` echoes a marker over the relay and
  exits with a chosen code; `capabilities.streaming` is true only when that passes.
- **In-process external plugin execution is closed.** A `session` admission now describes the driver, not
  the server process. `PluginSupervisor` refuses an external target with the isolated-worker reason and
  never calls `PluginModule.load`, so a streaming-capable driver alone cannot import third-party code
  into the privileged process (`plugin/activation-authorization.test.ts`).
- **Coverage consequence, recorded rather than hidden.** The external-plugin reload suite
  (`plugin/supervisor-reload.test.ts`) previously asserted helper-driven RPC reload of in-process external
  code — the path this package removed. It now pins the fail-closed contract (refusal re-evaluated on
  every trigger, no module-scope execution, trusted plugins unaffected). Worker-side reload semantics move
  to MP-WP05B with the worker.
- **56 `tool-shell.test.ts` failures were an artifact-state symptom, not a regression.** The first security
  run reported *"An agent-controlled command runs only inside verified confinement"* for agent-controlled
  shell cases, because `shell.ts` verifies the launcher lazily and the recorded artifact did not match the
  working source at that moment. Reproduced the baseline at `5b0fc022` with a launcher built from base
  source (the same case passes there), then rebuilt from the current source — `sourceDigest` and binary hash
  both match — and the full file passes 77/0 (63 skipped) with the security suite at 437/0. The same
  56-case signature is present in `doc/fix/security/54e7dd258455/` on an unrelated branch. Rebuild the
  launcher after changing `launcher.cs`; a mismatch is refused, never worked around.
- **Local verification (2026-11-26, `bun run verify:local`, 394 s):** 9 passed, 2 failed, 6 skipped
  (Linux-only), 12 not run (build/desktop/e2e/packaged/cleanup groups). `security-suite` **passes** (503
  cases, 437 pass, 0 fail, 66 skip, 200.7 s) and `isolation` passes (28 s). Failures are environmental and
  baseline: `environment` (`pwsh`, `rg` absent from `PATH`) and `unit-tests` (three `@openbots/schema`
  cases; `packages/schema` is untouched by this branch and diffs empty against `origin/main`).
- Unchanged: macOS has no verified streaming driver (**NOT TESTED**), the capability broker and runtime
  audit do not exist, and every external plugin is still refused, now for the isolated-worker reason.

## MP-WP05A (2026-11-27) — verification stabilization, no product change

Branch `docs/OB-mp-wp05a-verification-closure` from `3d3f8f6b`. Details: `MP-WP05-REPORT.md` §15.

- **Both dependencies are merged.** PR #202/#203 merged MP-WP04D (`fix/OB-unsigned-approval-opt-in`)
  and PR #204/#205 merged MP-WP05 into `main`; `origin/main` `3d3f8f6b` is content-identical to the
  package head `2ea92174` (`git diff 2ea92174..origin/main` is empty), so the reported 13-commit
  difference was simply the unmerged-MP-WP04D view and no longer exists.
- **The intermittent launcher failure is host code integrity, not the manifest.** The refused runs
  carry `launcher_blocked`, never `launcher_stale`: Windows'
  `Microsoft-Windows-CodeIntegrity/Operational` log records events 3077/3033 plus a Smart App Control
  block (3118) naming `native/windows-sandbox/bin/openbots-sandbox.exe` and the enterprise policy id
  `{0283ac0f-fff1-49ae-ada1-8a933130cad6}`. The launcher is compiled locally by the in-box `csc` and is
  unsigned, so each newly written image is evaluated again; when it is blocked, process creation returns
  `EACCES`, the driver classifies it `launcher_blocked`, and the sandbox suite reports 56 refusals that
  look like defects. Three consecutive rebuilds produced three different PE hashes and all three
  verified `enforced: true` with `streaming: {ok: true}` (2.0–2.4 s), while the image built minutes
  earlier was blocked — the decision is per image and per moment. Owner action: sign the launcher with
  the repository's Azure profile (`build:sandbox-launcher --sign`) or allow the build output; never
  disable the policy and never let the driver accept a blocked launcher.
- **Clean checkout proves the artifact is the only missing piece.** A fresh worktree at `3d3f8f6b` has
  no `native/windows-sandbox/bin` (gitignored); building it from source yields an artifact that verified
  6/6 in fresh processes with streaming enabled (first run 2.6 s for profile creation, then 0.49–0.60 s).
  A direct `bun run test:security` on Windows therefore needs the launcher build first; `verify:local`
  already performs that prerequisite for its security step, which is why CI and the local mirror differ
  from a bare suite run.
- **Three `packages/schema` failures are stale expectations, not a regression.** The durable-event list
  omits seven events added since, and the two `TaskPlan` cases contradict the documented retry exception
  (`failed`/`interrupted` → `ready`). `packages/schema` is untouched by this branch and identical to
  `9741a0b9`; the tests were classified, not edited, because deciding which side is authoritative belongs
  to the tasks/events owners.
- **Installing PowerShell 7 breaks 20 shell cases; it was uninstalled.** `tool-shell.test.ts` picks its
  interpreter with `Bun.which("pwsh") ?? Bun.which("powershell")` (line 786), so PowerShell 7.7.0
  replaces Windows PowerShell 5.1 for the whole suite; the security gate then reports 417 pass,
  20 fail — 16 *ordinary syntax reuses approvals* (legacy and native) returning a non-`Success` result,
  three *always allow* cases over their 15 s budget and one CodeMode parallel case over 3 s. The suite
  and the shell behaviour it pins are validated against PowerShell 5.1 only. The install was reverted to
  restore the environment this branch was verified in, and the gate returns to 437 pass, 0 fail. Owner
  work: make the shell tool and its suite correct under PowerShell 7, then add `pwsh` to the developer
  prerequisites.
- **Environment tools were installed, tested, and reverted.** `pwsh` 7.7.0 satisfies the gate but flips
  20 shell cases to failure, so it is uninstalled. `rg` 16.0.0 does not satisfy the gate at all: the
  doctor wants the managed binary the product downloads at runtime, not a `PATH` `rg`, so it is
  uninstalled as inert. The host's gate state is unchanged: 15 pass, 1 fail (`ripgrep` managed binary),
  3 warn (`windows-sdk`, `build-tools`, 288 stale temporary directories). macOS remains NOT TESTED.

## MP-WP05A (2026-11-27) — gate fixes: schema expectations and launcher preflight

Branch `fix/OB-mp-wp05a-verification`. Details: `MP-WP05-REPORT.md` §15.3 and §15.7.

- **The three `packages/schema` expectations now match the documented behaviour.** The durable-event list
  gained the seven events the manifest actually carries (`session.inbox.reordered.1`,
  `session.model.fallback.1`, `session.project.changed.1`, `session.task.changed.1`,
  `session.task.control.1`, `session.task.plan.created.1`, `session.task.plan.revised.1`), and the
  transition matrix gained the retry edges `task-plan.ts` documents (`failed`/`interrupted` → `ready`).
  The settled-work test keeps its guard and is renamed *settled work never moves again, except a person's
  retry*: `completed`, `cancelled` and `skipped` still never move, and only a failed or interrupted task
  reopens, only as `ready`. Nothing was relaxed for a green run. `bun test` in `packages/schema`: 195
  pass, 0 fail.
- **The security gate now preflights the launcher, so a code-integrity block is one result.** Before the
  sandbox suite runs, `packages/script/src/security-suite.ts` builds the launcher and starts it once
  (Windows only). Missing, unbuildable or refused (`EACCES`/`EPERM`/`EUNKNOWN`) marks the suite
  **blocked** with that single reason; a blocked suite makes the report `BLOCKED` and exits 2, which
  `verify:local` already renders as blocked rather than failed. A timeout counts as started because the
  launcher waits on stdin. Two tests in `security-suite.test.ts` pin the naming and the BLOCKED/exit-2
  outcome. Full gate after the change: 503 cases, 437 pass, 0 fail, 66 skip (215.0 s).
- **New baseline failure, untouched:** `@openbots/ai`'s recorded provider tests still expect
  *"hello from opencode"* although the product answers *"Hello from openbots."*
  (`packages/ai/test/provider/*.recorded.test.ts`). `packages/ai` has no diff against `main`; the
  recordings predate the rename and belong to the provider owners.

## MP-WP05A (2026-11-27) — launcher readiness, classification and gate convergence

Branch `fix/OB-mp-wp05a-verification`. Details: `MP-WP05-REPORT.md` §16.

- **One preparation workflow replaced the ad-hoc probe.** `launcher-prepare.ts` reuses a verified artifact,
  rebuilds a stale/invalid one under a lock (`launcher-lock.ts`, 5-minute stale takeover) and reports the
  driver's own reason otherwise. `security-suite.ts` and `verify-local.ts` both call
  `script/prepare-sandbox-launcher.ts`. Readiness is the driver's verification (identity, manifest, source
  digest, binary hash, protocol 2, allow/deny self-test, relay self-test); the "a timed-out probe counts as
  started" heuristic was removed.
- **Failure classes are no longer collapsed.** `spawnFailureReason` keeps the code
  (`launcher_blocked:EACCES|EPERM|EUNKNOWN`). `EACCES`/`EPERM` are reported as a permission failure;
  `EUNKNOWN` is reported as an unexplained refusal and asks for the CodeIntegrity log instead of asserting
  Smart App Control. `isolationMessage` and its gateway test were corrected accordingly.
- **The blocked path is proved end to end** against the real runner: exit 2, `BLOCKED`, one blocked
  `sandbox` suite, zero cases, no junit written, reason preserved, empty failure list.
- **Ripgrep provisioning repaired** in the doctor: it now looks in `%LOCALAPPDATA%\Microsoft\WinGet\Links`
  (the documented winget install location) before reporting the tool absent.
- **Recorded provider branding:** the shared transcript expectation now matches the three spellings the
  cassettes contain. One OpenAI cassette remains internally inconsistent (deltas say `OpenCode`, final text
  says `openbots`); re-recording needs the provider owners and no paid call was made.
- **PowerShell 7 remains a real defect, unfixed:** 16 approval-reuse cases and 4 timeouts under `pwsh`
  7.7.0. `pwsh` is left absent so the verified baseline stays reproducible; the shell-tool owner must make
  the pwsh path behave like 5.1 before the PowerShell matrix can be called green.

## MP-WP05A-RC (2026-11-27) — PowerShell, CodeMode, cassettes and the launcher lock

- **PowerShell 7 (fixed, `fix(shell)`).** `statSync` on the winget `pwsh.exe` App Execution Alias throws
  `EACCES`; the exception escaped shell selection and every `pwsh` case died before spawning. `stat` now
  falls back to `lstat`, so a visible-but-unfollowable alias counts as present. 77/0 under both 7.7.0 and
  5.1. Not an approval, scanner, quoting or sandbox defect.
- **CodeMode timeout (fixed by the same change, no deadline change).** The case was dying in the `stat`
  defect; the `verify:local` timeout was CPU contention from a concurrent `bun run check`. Idle standalone
  measurement: 3.28 s for two confined runs plus permission round-trips.
- **Recorded cassettes (fixed).** Three fixtures contained a legacy spelling; the OpenAI stream's deltas
  and final text contradicted each other. Fixtures corrected, `deltas.join("") === finish.text` preserved,
  `TRANSCRIPT` tightened to the current name only, provider suite 1371/0.
- **Launcher lock (hardened).** Ownership (`pid`/`host`/`nonce`) replaces the blind five-minute steal; dead
  owners are recovered immediately, live owners are never displaced, takeover is serialised and verified,
  release is owner-checked, and a running build refreshes its claim. 16 lock/preparation tests.
- **Status propagation (corrected).** Only an explicit exit 2 is blocked; an unknown suite name and any
  other preparation exit are failures. Covered against the real runner: blocked, build failure, silent
  crash, blocked-wording crash, unknown suite.
- **Remaining:** macOS streaming is still NOT TESTED (no host). Electron/Playwright suites were not run
  for this pass because no rendered surface changed (`packages/core/src/shell`, `sandbox` and `script`
  only).
## MP-WP05A closure (2026-11-27) — client SDK contract repair

- **API group mismatch (fixed, `fix(client)`).** `packages/httpapi-codegen` names a client group with
  `groupNames[group.identifier] ?? group.identifier`, and `packages/protocol/src/client.ts` was missing
  entries for `server.extension`, `server.catalog` and `server.namespace-migration`. The client therefore
  published those internal identifiers instead of short names. Mapped to `extension`, `catalog` and
  `namespaceMigration`, regenerated, and updated the app migration UI, the extension approval dialogs and
  `openbots plugin update`. Route registration, middleware and handler authorization are unchanged:
  `extension.approval.decide`/`cancel` still require `acting()` plus `approving()`, and a device credential
  still cannot answer an approval. Not a stale test list and not a missing registration — incomplete
  generation. The group test now derives its expectation from `ClientApi.groups` + `groupNames` and
  rejects any dotted key.
- **`Missing key at ["total"]` (fixture drift, not codegen drift).** `session.list` requires
  `total: NonNegativeInt` in the protocol, `Session.Service.list` returns it, the server passes it through
  and the generated `SessionsResponse` carries it. The mocked responses in `test/effect.test.ts`,
  `test/promise.test.ts` and `test/solid-data.test.ts` predated the field. Fixtures corrected; no schema
  was loosened.
- **Client suite (verified).** 245 pass, 4 skip, 0 fail across 249 tests; generation is deterministic
  across two runs and `check:generated` passes on the committed state.
- **CodeMode stability (verified, no timeout change).** Five back-to-back runs pass (2.86–3.84 s); two
  parallel `pwsh` spawns take 655–826 ms together versus 612–722 ms alone, so the calls are concurrent.
  Failures appear only when several `bun test` processes compile the same graph at once — environment
  contention, not a runtime defect.
- **Baseline.** The branch tree equalled `origin/main` before the work (same tree object), and every later
  failure was re-checked with this branch stashed: `@openbots/app` `test:browser` fails the same 8 cases
  and `packages/core/test/plugin` the same 413/52 without these changes.
- **Uncovered and fixed on the way:** `createIsolatedBackend().dispose()` never returned its `StopResult`,
  so the desktop E2E ownership teardown test always failed.
- **Remaining, not introduced here:** `@openbots/app` `test:browser` (8 expectation drifts, including
  `VITE_openbots_*` vs `VITE_OPENBOTS_*`) and the desktop suites that import an unprovisioned Electron
  module (3 unhandled `SyntaxError`s counted as 2 failures). macOS streaming remains NOT TESTED.
## Verification gate repair (2026-11-27, `fix/OB-verification-gate`)

All 21 CLI failures are fixed. Twenty were one production defect: `9b1c123c` replaced the release request
with an unconditional failure instead of pointing it at the update Worker this repository ships, which made
every package-manager and installer upgrade path unreachable; `release()` now calls
`/api/<channel>/<artifact>/<distribution>` again (33 pass, 0 fail). The twenty-first was a stale web-UI
test still expecting pairing links to mint a cookie after `WP-17-ISO3-02A` disabled them.

Ripgrep: the core test harness isolated `HOME`, hiding the verified cache production resolves, so 28 tests
reported ripgrep unavailable while the gate's own search step passed; the harness now supplies that cache
entry through the runtime's explicit-path seam (75 pass). The verification runner killed only its direct
child, leaving `bun test` trees running for 20+ minutes after interrupted gates, which is what produced the
earlier "contention" failures in unrelated packages; it now stops every descendant it started.

The gate is still red: a full sequential run failed `@openbots/core` with 148 failures in 9054 tests, 53 of them tracing to the standalone catalog decision (`ModelsDev.fetchApi` refuses any request without an
explicit URL) and the rest to this host's missing `python3`, unpinned Playwright browsers, and Linux-only
confinement suites; security had one 3-second timeout in `tool-shell`. Turbo's cached `core#test` result had
been hiding that suite. MP-WP05A stays PARTIAL, macOS stays NOT TESTED, and no assertion was weakened to
reach a green count.
