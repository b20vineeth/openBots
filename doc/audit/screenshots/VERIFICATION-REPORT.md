# Automated desktop screenshot evidence

Branch: `feature/OB-automated-screenshots`, integrated with `origin/main` `81e6eff9`. The evidence run was captured on `a7832112`; the docs-only commit `2869dccb` records it in the branch.
Host: Windows 11 x64 (`win32-x64`), Electron 44, Bun 1.4.4
Status: screenshot capture implemented and exercised against the real OpenBots desktop application.
macOS **NOT TESTED**.

Screenshots are real captures from the Electron renderer, a component inside it, the composited
window, or the built-in browser's own Chromium page. No screenshot in this report comes from a mock,
Storybook, or a hand-made image.

## Implementation

- `packages/desktop/e2e/support/evidence.ts` owns the run identity, directory layout, metadata,
  manifest, component/browser-tab capture, and credential masking.
- `packages/desktop/e2e/support/evidence-global-setup.ts` starts one run per Playwright invocation and
  gives every worker in that run the same ID.
- `packages/desktop/e2e/support/evidence-reporter.ts` copies Playwright's automatic failure
  screenshot into the same evidence tree with the test's case ID and failure message.
- Every desktop Playwright config enables the reporter, global setup, and
  `screenshot: "only-on-failure"`, so a failure leaves an image even when a scenario did not reach its
  explicit capture step.
- `createQuoteHarness().capture()` now writes run-scoped evidence. The suite directory is derived from
  the spec file and the test case ID from the test title, so existing tests gained evidence without
  per-call bookkeeping.
- The browser suite writes popup-window, popup-page, embedded-page, and composited-window images
  through the same module instead of its old ad-hoc artifact directory.

### Layout and metadata

```
doc/audit/screenshots/<feature>/<test-run-id>/
  manifest.json                 aggregate of every image in this feature run
  run.json                      run ID, started-at, commit, platform, CI/local
  <test-case>--<step>.png       the image
  <test-case>--<step>.json      sidecar for that image
```

Each sidecar and manifest entry records the test case ID, execution ID (the Playwright test execution;
the script tool's own `sc_…` identity remains in the application's recorded result), commit SHA,
platform, timestamp, outcome, feature, step, phase, source (window/component/browser-tab), and optional
note. A success and a failure are distinguished by `outcome`, not by the directory.

Several timestamped runs are retained because each Playwright invocation starts its own run. Early
validation runs are kept as they were produced; the matrix below links the run used as evidence for
each requirement.

### Credential protection

Explicit captures mask `input[type="password"]`, `[data-sensitive]`, and password/secret/credential/
API-key slots and components before the PNG is written. Metadata notes and execution labels pass through
redaction for Basic/Bearer credentials and `password=`, `secret=`, `token=`, `api-key=` values, and ANSI
escape sequences are removed. Tests use throwaway profiles and project workspaces. Automatic failure
images rely on the application's own masked credential controls; no test opens a credential page with a
revealed value.

## Captured acceptance matrix

| Requirement                 | Result                            | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Application startup         | Captured                          | [startup](application/20261122T0845Z-a783211/app-startup--application-startup.png)                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Main chat interface         | Captured                          | [main chat](application/20261122T0845Z-a783211/app-main-chat--main-chat.png)                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Script approval dialog      | Captured, pending/denied/approved | [pending](script-execution/20261122T0845Z-a783211/script-desktop-h-a-script-run-requires-approval-and-denial-prevents-every-side-e--script-approval-pending.png) · [denied](script-execution/20261122T0845Z-a783211/script-desktop-h-a-script-run-requires-approval-and-denial-prevents-every-side-e--script-approval-denied.png) · [approved](script-execution/20261122T0845Z-a783211/script-desktop-h-a-script-run-requires-approval-and-denial-prevents-every-side-e--script-approval-approved.png) |
| Script execution success    | Captured                          | [completed](script-execution/20261122T0845Z-a783211/script-desktop-a-a-successful-script-shows-its-execution-and-its-created-file--script-completed.png) · [created file](script-execution/20261122T0845Z-a783211/script-desktop-a-a-successful-script-shows-its-execution-and-its-created-file--script-file-activity-panel.png)                                                                                                                                                                         |
| Script cancellation         | Captured, before and after Stop   | [running](script-execution/20261122T0845Z-a783211/script-desktop-d-cancelling-a-running-script-reports-cancellation-without-a-stal--script-running.png) · [cancelled](script-execution/20261122T0845Z-a783211/script-desktop-d-cancelling-a-running-script-reports-cancellation-without-a-stal--script-cancelled.png)                                                                                                                                                                                    |
| Crash recovery              | Captured                          | [running before kill](script-recovery/20261122T0845Z-a783211/script-recovery-a-a-killed-application-s-abandoned-execution-is-reclaimed-on-res--crash-script-running.png) · [recovered after restart](script-recovery/20261122T0845Z-a783211/script-recovery-a-a-killed-application-s-abandoned-execution-is-reclaimed-on-res--crash-after-restart.png)                                                                                                                                                   |
| File Activity               | Captured                          | [response summary](script-execution/20261122T0845Z-a783211/script-desktop-a-a-successful-script-shows-its-execution-and-its-created-file--script-file-activity.png) · [file panel component](script-execution/20261122T0845Z-a783211/script-desktop-a-a-successful-script-shows-its-execution-and-its-created-file--script-file-activity-panel.png)                                                                                                                                                      |
| Response Changes            | Captured                          | [diff panel](file-activity/20261122T0845Z-a783211/ob-rc-02-the-summary-opens-the-response-panel-with-its-files-totals-and-recorded--response-changes-diff.png) · [component crop](file-activity/20261122T0845Z-a783211/ob-rc-04-the-panel-follows-the-themes-and-becomes-an-overlay-in-a-narrow-window--response-changes-panel-component.png)                                                                                                                                                            |
| To-Do Checklist             | Captured                          | [generated checklist](plan/20261122T0845Z-a783211/todo-e2e-01-a-complex-request-generates-one-automatic-checklist--todo-01-generated-dark.png) · [inline checklist](plan/20261122T0845Z-a783211/todo-e2e-10-the-checklist-stays-inside-the-assistant-turn-below-its-reply--todo-10-inline-checklist.png)                                                                                                                                                                                                 |
| Browser popup tabs          | Captured, window chrome and page  | [popup window](browser/20261122T0845Z-a783211/an-approved-window-open-opens-a-managed-popup-with-browser-chrome--popup-dark.png) · [popup Chromium page](browser/20261122T0845Z-a783211/an-approved-window-open-opens-a-managed-popup-with-browser-chrome--popup-page.png)                                                                                                                                                                                                                               |
| CAPTCHA verification notice | **Not captured**                  | The browser panel has challenge handling, but no desktop Playwright scenario mounts that panel. No substitute image was produced.                                                                                                                                                                                                                                                                                                                                                                            |
| Java Analysis results       | **Not captured**                  | No desktop acceptance scenario for the Java-analysis surface exists on this base.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Mermaid diagram preview     | Captured                          | [diagram component](application/20261122T0845Z-a783211/visual-mermaid--mermaid-diagram.png) · [in conversation](application/20261122T0845Z-a783211/visual-mermaid--mermaid-window.png)                                                                                                                                                                                                                                                                                                                   |
| Build and test results      | **Not captured**                  | No application surface or desktop acceptance scenario for build/test results exists on this base. The harness's own test output is not presented as an application screenshot.                                                                                                                                                                                                                                                                                                                               |
| Execution History           | **Not captured**                  | No desktop surface or scenario with that name exists on this base.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Security Audit              | **Not captured**                  | No desktop surface or scenario with that name exists on this base.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Task Replay                 | **Not captured**                  | The script-retention scenario proves retained execution evidence after restart, but no Task Replay surface exists on this base.                                                                                                                                                                                                                                                                                                                                                                              |

Before/after capture is supported through the `phase` field. The Response Changes summary is captured
before opening the panel, and the panel after opening. A before/after _correction_ pair is not claimed
here because this run did not exercise a correction workflow.

## Automatic failure capture

The reporter produced a failure image without any test code calling a capture helper. For example, the
To-Do collapse assertion failed after 30 seconds and the reporter wrote:

[To-Do failure image](plan/20261122T0845Z-a783211/todo-e2e-02-the-checklist-reports-persisted-progress-and-collapses--failure.png)

Its sidecar records the failed test, the failure message, `outcome: "failed"`, `phase: "failure"`, the
platform, commit, and timestamp. The failure is also the only reason this image exists; nothing was
reconstructed after the run.

## Executed checks

| Check                                             | Result                                                                                                                    |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `bun run check` from the repository root          | **Passed** — 34 tasks, no type errors                                                                                     |
| `bun run build` in `packages/desktop`             | **Passed**                                                                                                                |
| `bun run e2e/browser/build.ts`                    | **Passed**                                                                                                                |
| Browser popup suite                               | **6 passed**                                                                                                              |
| Script execution: success, cancellation, approval | **4 passed**                                                                                                              |
| Script execution: retained evidence after restart | **Passed when run alone**; failed in the combined sequence because its approval card did not appear after the cancellation scenario |
| Script execution: main chat, Mermaid              | **2 passed**                                                                                                              |
| File Activity / Response Changes suite            | **5 passed**                                                                                                              |
| Script recovery suite                             | **2 passed**                                                                                                              |
| To-Do suite                                       | 2 passed, 1 existing failure, 7 not run after the serial failure                                                          |
| macOS                                             | **NOT TESTED** — no macOS host available                                                                                  |

### Observed failures and order interaction

- `TODO-E2E-02`: expects the finished checklist to have `data-open="false"`; the renderer keeps
  `data-open="true"`. The screenshot and failure sidecar record the state. This remains after the
  `origin/main` integration.
- `SCRIPT-DESKTOP-F`: passes alone, and its retained-evidence image is from that isolated pass. In the
  six-test combined run it ran after `SCRIPT-DESKTOP-D` and its script approval card never appeared, so
  the scenario failed before execution. The combined run's failure image and sidecar record it. This is
  a serial-order interaction in the existing script scenarios, not a capture failure.
- `SCRIPT-DESKTOP-A` previously failed on the older base after its real exit-0 execution because the
  compact summary was count-only. The merged `origin/main` scenario now asserts the opened panel, and
  the scenario passes. Its success, file-summary and panel images are from the merged run.

### Environment notes

- The Windows AppContainer launcher artifact was absent from this base checkout, so the application
  correctly refused script execution (`launcher_missing`). It was built from the checked-in source with
  `bun run --cwd packages/core build:sandbox-launcher` for the local acceptance run; the build output is
  not part of this change.
- The browser popup spec now uses the existing `allowElectronSandbox` helper. The new worktree's Electron
  install inherited an AppContainer ACE without the ALL APPLICATION PACKAGES grant and would not launch.
- The suite commands were run from `packages/desktop`, not the repository root, with a package-local
  `TMPDIR`/`TMP`/`TEMP`.

## Reproduction

```bash
# from packages/desktop
bun run build
TMPDIR="$PWD/.tmp" TMP="$TMPDIR" TEMP="$TMPDIR" \
  npx playwright test --config e2e/script-execution/playwright.config.ts -g "APP-MAIN-CHAT|VISUAL-MERMAID"
TMPDIR="$PWD/.tmp" TMP="$TMPDIR" TEMP="$TMPDIR" \
  npx playwright test --config e2e/script-recovery/playwright.config.ts
TMPDIR="$PWD/.tmp" TMP="$TMPDIR" TEMP="$TMPDIR" \
  npx playwright test --config e2e/file-activity/playwright.config.ts
```

Set `openbots_E2E_RUN_ID` to give several invocations one run ID; otherwise each Playwright invocation
gets its own timestamp/commit ID.
