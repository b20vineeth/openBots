# WP-R11 — defect tracker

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
