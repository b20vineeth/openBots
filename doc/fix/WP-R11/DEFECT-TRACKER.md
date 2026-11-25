# WP-R11 — defect tracker
## WP-FIX-09A — stabilization pass (2026-11-25)

Baseline `origin/main@91c817f2` (PR #183 already merged), branch `fix/OB-fix-09a-cli-startup`.
Full detail in `WP-FIX-09A-REPORT.md`. Identifiers below reconcile with the entries already in this
tracker; no defect is recorded twice.

| ID | Defect | Status | Root cause / note |
| --- | --- | --- | --- |
| D-R11-16 | CLI dies with `Cannot find module react/jsx-runtime` | **RESOLVED** | Bun reads the tsconfig of the invoking directory, so the root tsconfig decided the JSX runtime. React is not installed anywhere; the root config now names `@opentui/solid`. `packages/cli/test/startup.test.ts` pins both invocation paths. |
| FIX-09A-01 | Environment doctor fails in `verify:local` | **BLOCKED** | `pwsh` and `rg` are genuinely absent on this host. Checks left intact; remediation is documented in the report. Not a product defect. |
| FIX-09A-02 | 57 remaining lint diagnostics | **NOT REPRODUCED** | `bunx oxlint` exits 0 with 0 errors; `lint:changed` is clean. The earlier count was stale. |
| FIX-09A-03 | Three `@openbots/schema` test failures | **RESOLVED** | Stale fixtures: the retry reopen from `cd1df81c` and seven durable events added later. Contracts were correct; 195/195 pass. |
| FIX-09A-04 | MCP security test fails only in the full suite | **OPEN (intermittent)** | Reproduced: `mcp.test.ts:1121` failed in the second complete run and passed in the first, alone, and under `--only mcp`. A transport failure during the server restart is not classified as session expiry, so no reconnect is attempted. Analysis and recommended fix in the report §6. |
| FIX-09A-05 | WP-FIX-01/02 corrections missing from `main` | **VERIFIED** | `a0309950` and `97d00a9b` are ancestors of `origin/main`. No cherry-pick needed. |
| FIX-09A-06 | GitHub Actions billing blocker | **BLOCKED** | Private repo, no `gh`, unauthenticated API returns 404. Workflow and billing state could not be read from this host. |
| FIX-09A-07 | Background service startup blocked | **VERIFIED** | Start, status, duplicate prevention, authenticated scheduler health, stop and port release all pass without Electron. |
| FIX-09A-08 | PowerShell resolves `bun.ps1`, raising `PSSecurityException` | **RESOLVED (hardened)** | OpenBots already preferred `bun.EXE`; `PATHEXT` script shims and configured shim paths are now refused explicitly. Execution policy untouched. |
| FIX-09A-09 | Incomplete local verification pipeline | **PARTIAL** | 4 passed, 3 failed, 5 not run. `bun install --frozen-lockfile` repaired the `packages/stats/*` workspace link, so the typecheck stage now passes; the remaining failures are the two host prerequisites, eight pre-existing unit failures the repair unmasked, and the intermittent MCP race. |
| FIX-09A-10 | PR stack and stale HEAD risk | **PARTIAL** | #183 merged. #184/#185/#186 still lack `91c817f2`, so each needs to merge/rebase onto current `main` before review. |


## Current integration pass (2026-11-24)

Baseline `origin/main@9c1add58`, integration branch `feature/OB-r11-integration`, repair head `23165ba9`.
The entries below are current. The older `8a5c2039` section further down is retained as historical evidence.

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
harness); EXT-15 **PARTIAL / not delivered** (installed renderer bundles are stored and served but never
evaluated — `packages/app/src/runtime/extension/` loads built-ins only); EXT-16 **VERIFIED** (Windows;
macOS NOT TESTED). The gate-a roadmap uses these identifiers for different work packages; both readings
are recorded in the WP-FIX-03 report §7 and no duplicate defect record was created.

### Blocked gates carried forward

- EXT-08 production Electron permission E2E: **NOT TESTED** (no extension E2E harness exists).
- EXT-15 installed renderer host: **NOT IMPLEMENTED** (declarative/built-in renderer only).
- AppContainer packaging and signing: **NOT DONE** (development launcher only; see D-R11-13).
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
