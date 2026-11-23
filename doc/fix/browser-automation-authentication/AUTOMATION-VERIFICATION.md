# Browser automation verification — WP-R05

Branch `fix/OB-browser-auth`, base `origin/main@e8211fdf`. Captured 2026-11-22.

## 1. Automation surface

| Layer | Location | Role |
| --- | --- | --- |
| Tool registration | `packages/plugin-browser/src/tools.ts` | one `browser` tool whose actions cover open, click, type, scroll, read, wait, screenshot |
| Authorization | `security.ts` (`projectID`, `controlFor`, `blockedRequest`) | per-project, per-tab ownership before an action runs |
| Serialization | `queue.ts` `createActionQueue(8)` | actions per tab run one at a time |
| Transfers | `files.ts` (`read`, `save`) | uploads and downloads through the existing filesystem policy |
| Page engine | `gui-extensions/src/browser/chromium.ts` | the real `WebContentsView` the agent drives |

## 2. Executed

| Suite | Command | Result |
| --- | --- | --- |
| Browser plugin units (tool registration, security, queue, transfers, tunnel, rpc) | `packages/plugin-browser`: `bun test test` | **91 pass, 0 fail**, 357 ms |
| End-to-end navigation, click, type, scroll, read, zoom through the real page engine | `packages/desktop` browser E2E (non-packaged) | **54 pass, 0 fail**, 1.4 min |

The E2E cases drive real input and real navigation in Electron; they are not DOM-only simulations.

## 3. Not executed

| Item | State |
| --- | --- |
| Agent-initiated automation against a production tab (T17) | **not run** — needs a live chat turn driving the tool |
| Automation cancellation mid-navigation, mid-click, mid-form-submit (T19) | **not run** |
| External agent bridge (Codex CLI, Claude Code, Copilot CLI) tab control (T18) | **not verified** — no bridge scenario executed |
| Screenshot capture into a project file | unit only |
| Download/upload end-to-end (T20/T21) | **not run** |
| Multiple concurrent automations across tabs | queue is unit-tested; no runtime scenario |

## 4. Cancellation

`queue.ts` cancels queued work and `tools.ts` propagates the interruption to the action, but no scenario exercised a
cancel during navigation, form submission or download. Because a cancelled form submission has an uncertain outcome, the
correct behaviour is to report uncertainty rather than retry; that policy is documented in the tool, **not tested**.
