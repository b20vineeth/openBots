# P0-5 — Electron E2E intermittently never admits a prompt, and every launch leaks its profile

- Status: **Fixed in the test fixture; verified on Windows. macOS not verified.**
- Severity: P0 — the desktop suites fail intermittently, and each run accumulates an unremoved profile
- Affected packages: `packages/desktop` (E2E fixture and suite configuration only; no product code changed)
- Tracker: no tracker configured; this file is the record.

## Reported symptom (historical baseline)

Earlier verification reported `Execution E2E 6/6` and `Quote E2E 14/14`, with one unresolved item:

- an intermittent composer / prompt-admission timeout;
- a rerun that passed after a stray application process was cleared;
- individual scenarios passing while a full-suite run intermittently failed.

Those are historical reports, not measurements. Everything below was measured on this host.

## Reproduction

Host: Windows 10.0.26300 x64, Bun 1.4.4, Electron 44.9.1, 4 GiB-class machine.
Branch `phase-1-verification`, HEAD `958bed2a` (identical to `origin/main`).

| Run | Command (from `packages/desktop`) | Result |
| --- | --- | --- |
| 1 | `bunx playwright test --config e2e/execution/playwright.config.ts` | 6 passed (52.1 s) |
| 2 | `bunx playwright test --config e2e/quote/playwright.config.ts` | **1 failed, 1 skipped, 12 did not run** |

Run 2 reproduced the reported failure on its first scenario:

```text
[e2e-backend] launch id=fac4ae0b-396e-493a-a6ec-57f3e8903441 port=57673
[e2e-harness] send did not clear the composer
  x   1 e2e\quote\code-block.spec.ts:57:1 › code blocks name their language and keep the card layout (4.0m)
  -   2 e2e\quote\code-block.spec.ts:84:1 › code blocks number their lines and collapse only when long
```

The scenario asks one question, so it exercises exactly the reported path: composer readiness → submit →
request admission. It failed after 4.0 minutes, and the remaining tests of that serial file were skipped.

`[e2e-harness] send did not clear the composer` was printed by a wait whose failure was **discarded**:

```ts
await expect(editor())
  .toHaveText("", { timeout: 120_000 })
  .catch(() => console.log(`[e2e-harness] send did not clear the composer\n${logs.join("\n")}`))
```

So two minutes were spent, the fact that the composer still held its draft was logged as prose, and the run
continued into a 120 s admission poll that then expired. Nothing about the failure was recorded beyond that
line, which is why the earlier investigation could only describe it as intermittent.

## Confirmed causes

### 1. Typing was gated on a composer that cannot submit

`openNewSession()` waited for `[data-component="composer-editor"]`, and that selector matches **two** different
composers:

| Composer | `composer-editor` | `composer-model` | Submit |
| --- | --- | --- | --- |
| `PreparingComposer` (`packages/app/src/session/preparing-composer.tsx`) | present, editable | never rendered (`modelControlsVisible={false}`) | disabled (`canSubmit()` returns false when `draftOnly`) |
| The session composer (`packages/app/src/composer/composer.tsx`) | present, editable | rendered once `!model.loading` | enabled when the draft is non-empty |

`type()` waited only for the editor and then typed, and `page.keyboard.type()` types into whatever holds focus.
The authoritative readiness signal already used by `send()` — and by the sibling copy of this flow in
`e2e/requirements/harness.ts`, whose comment states the contract ("a session that is still being prepared renders
a draft-only composer whose Enter and Send are no-ops") — is the composer that exposes its loaded model.

### 2. Every harness launch leaked its throwaway profile

`createIsolatedBackend` deliberately separates `close()` (keep the profile, for `restart()`) from `dispose()`
(stop, then remove). `e2e/quote/harness.ts` `close()` called `backend.close()`, so **no suite using the shared
quote/execution harness ever removed its profile**.

Measured on this host:

```text
$ ls -d /c/Users/Vineeth/AppData/Local/Temp/openbots-settings-e2e-* | wc -l
86
$ du -sm openbots-settings-e2e-* | awk '{s+=$1} END {print s}'
4654
```

86 abandoned profiles, **4,654 MB** total, 46–135 MB each (a profile is dominated by `home` 91 MB, `cache` 26 MB
and `session` 15 MB). Every launch therefore paid for a cold profile and added tens of megabytes that were never
reclaimed, on the same 4 GiB machine that was reporting timeouts.

### 3. Teardown treated a timeout as success and dropped its own handles first

`e2e/quote/harness.ts` `close()` and `restart()` cleared `application`/`page` **before** awaiting the backend
shutdown, so a failed stop left no handle, no PID and no way to retry. `support/backend.ts` `close()` raced
`app.close()` against 20 s and then sent `SIGKILL` without checking whether the process still existed (a recycled
PID is a target) or whether it exited (the timeout was the result).

That is why a "stray application process" looked causal: **the fixture never verified that the process it launched
had exited**, so a rerun that happened to succeed looked like it had been unblocked by the manual kill.

### 4. Shutdown of the application itself never completes (observed, not in this fix's scope)

Every teardown of a healthy launch reaches the bounded escalation:

```text
[e2e-backend] application pid=20660 did not quit within 20000ms; signalling it
```

`playwright-core` 1.60 `_browserContext.setCustomCloseHandler` calls `app.quit()` and then waits for the
application's own close event, so this is the application's `before-quit` path: `packages/desktop/src/main/lifecycle/index.ts`
prevents the default quit and awaits `prepareToRestart` (`Shutdown.run`), which never settles; the runtime
`ensure`s `app.quit()`, so a rejected effect would still quit — only a never-settling one hangs. The only
registered shutdown effect is `Extensions.stop`, which awaits the extension host's `dispose()`
(`packages/desktop/src/main/extension/index.ts`). This is a product-side defect with its own blast radius
(`quitAndInstall`, relaunch) and it needs its own change plus visual/behavioural acceptance, so it is **reported,
not patched** here. The fixture bounds it, records it, and no longer treats it as clean.

## Fix

Test infrastructure only: no product code, no assertion and no security control was changed.

| File | Change |
| --- | --- |
| `e2e/support/backend.ts` | `close()` bounds the app's quit, then follows **the launched PID** (exit code or OS process gone, not Playwright's promise), signals only a PID that still exists, escalates to that PID's tree on Windows, and **throws** if the process still runs. `dispose()` removes the profile with a bounded retry. |
| `e2e/quote/harness.ts` | `close()` disposes (stops + removes the profile) and drops its references only after shutdown succeeded; `restart()` closes before clearing; `type()` waits for the composer that exposes its loaded model; `send()`'s discarded 120 s wait became a 5 s note; a failed admission now throws a diagnostic naming composer text, submit control, application PID, fixture requests and renderer errors. |
| `e2e/requirements/harness.ts` | `restart()` closes before clearing its references (same defect, same mechanism). |
| `e2e/execution/playwright.config.ts`, `e2e/quote/playwright.config.ts` | `trace: "retain-on-failure"`, `screenshot: "only-on-failure"` in the existing `artifacts/` directory. |
| `e2e/lifecycle/playwright.config.ts`, `e2e/lifecycle/lifecycle.spec.ts` | **New:** E2E-11, a controlled crash (SIGKILL to the owned PID) that must still end the backend, release the port and remove the profile. |
| `e2e/support/backend.test.ts` | **New cases:** disposal removes the profile and frees its port; a second stop signals nothing. |
| `package.json` | `test` now runs `e2e/support/backend.test.ts` (it ran nowhere before); `test:e2e:lifecycle` follows the existing `test:e2e:*` convention. |

### Process ownership rules kept

- Only PIDs from this profile's registration, or the PID this fixture launched, are ever signalled.
- A signal is sent only when that PID still exists (no recycled-PID target).
- Windows escalation is `taskkill /PID <pid> /T /F`; no image-name killing, on any platform.
- A registration outside the profile, or a port that does not match it, still refuses to signal — unchanged.

## Verification (Windows)

| Check | Command (from `packages/desktop`) | Result |
| --- | --- | --- |
| Fixture ownership tests | `bun test e2e/support/backend.test.ts` | **6 passed, 0 failed** (25.3 s) |
| Typecheck | `bun run typecheck` | **clean**, 2,842 files / 2 projects |
| Execution E2E | `bunx playwright test --config e2e/execution/playwright.config.ts` | **6 passed, 0 failed** (50.6 s) |
| Quote E2E | `bunx playwright test --config e2e/quote/playwright.config.ts` | **14 passed, 0 failed** (2.5 m) |
| Lifecycle (crash) E2E | `bunx playwright test --config e2e/lifecycle/playwright.config.ts` | **1 passed, 0 failed** (15.6 s) |

Before the fix, the quote suite produced 0 passed / 1 failed / 1 skipped / 12 did not run on this host; after it,
14/14.

`code blocks name their language and keep the card layout`, the scenario that reproduced the failure, was then
run 20 times in separate launches; results are recorded in
`docs/verification/PHASE-1-VERIFICATION-REPORT.md` §20 with the exact iteration count.

### Not run

- macOS: no host available. Nothing is claimed from Windows results. The exact commands are in
  `docs/verification/PHASE-1-VERIFICATION-REPORT.md` §20.
- `requirements`, `plan`, `permission`, `settings`, `browser`, `tabs`, `spacing`, `file-activity`,
  `question-rail`, `navigation`, `ui-refinement`, `redesign`, `sidebar`, `splash`, `onboarding` desktop suites:
  only the shared fixture they depend on changed, and they were not executed in this pass.
- Security regression suite and app/web suite: unaffected by these files (no product or security code changed)
  and not executed in this pass.

## Remaining issues

1. `Shutdown.run` never settles on quit, so every healthy teardown ends in a bounded forced kill (20 s + signal).
   The fixture records it; the product side still needs its own fix.
2. The 20 abandoned profiles already on disk (4.6 GB) were left in place rather than deleted: removing them is a
   destructive action outside the repository. They are `%TEMP%\openbots-settings-e2e-*`.
3. macOS remains unverified for startup, cleanup, child-process termination, composer readiness and admission.
