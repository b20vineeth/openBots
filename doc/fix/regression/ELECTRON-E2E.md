# WP-R11 Electron End-to-End Verification

Only the real desktop application is counted here. Component or mocked tests are not substituted.

## Executed

Command (from `packages/desktop`):

```
bun run test:e2e:lifecycle
```

This builds the Electron application (`electron-vite build`) and starts Playwright with
`e2e/lifecycle/playwright.config.ts` (`workers: 1`, serial, 300 s/ test). Each scenario boots a throwaway
profile, a real backend on a loopback port and the built Electron binary.

| Scenario | Assertion | Duration | Result |
| --- | --- | --- | --- |
| `lifecycle.spec.ts` — "a crashed application still ends its process, backend and profile" | Launched PID > 0; profile exists; `SIGKILL` the main process; PID gone within 30 s; harness close removes the profile; the backend port is bindable again | 2.3 s | **PASS** |
| `quit.spec.ts` — "a normal quit ends the application process by itself" | The application exits through its own quit path without an external kill | 0.98 s | **PASS** |

Run log: `evidence/2026-11-23/e2e-lifecycle.txt` (extract of the Playwright output). Full log kept at
`.r11-evidence/e2e-lifecycle.log` in the worktree, **not committed**. Playwright evidence artifacts are
written by the repository's `evidence-reporter` under `packages/desktop/e2e/lifecycle/artifacts`.

Both scenarios also exercised the Windows AppContainer ACL grant the packaged app needs
(`icacls *S-1-15-2-1:(OI)(CI)(RX)` on the Electron distribution).

## Not executed

The brief's remaining Electron workflow list was **NOT TESTED**; no screenshots or interaction evidence
is claimed for it:

1. project selection beyond the harness profile;
2. chat creation and model selection;
3. provider health and authentication;
4. task queue and Stop → Hold → Resume → Edit → Cancel UI;
5. build/test/script execution from the UI;
6. To-Do, File Activity and Task Replay consistency;
7. extension registration and permission enforcement through the UI;
8. built-in code intelligence from a chat;
9. browser tabs and managed popups;
10. Playwright browser automation driven from the app;
11. OAuth/SSO continuation (CAPTCHA/MFA was not encountered);
12. MCP and UTCP registration;
13. multi-agent routing and fallback;
14. restart and state recovery after a real task was queued.

Consequently, the acceptance statement "complete the real Electron Stop → Hold → Resume → Edit → Cancel →
Revert → Undo workflows" is **not satisfied** by this pass. The underlying behaviour has unit/integration
coverage (`session-execution` hold, `session-revert`), but the desktop workflow itself was not driven.
