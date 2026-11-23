# WP-R11 Crash Recovery

## Verified

| Behaviour | How it was exercised | Result |
| --- | --- | --- |
| A crashed application leaves no orphan process, backend or profile | Real Electron: `SIGKILL` the main process, then the harness tears down; PID gone, profile removed, backend port bindable | **PASS** (`lifecycle.spec.ts`, 2.3 s) |
| A normal quit ends the application by itself | Real Electron `quit.spec.ts` | **PASS** (0.98 s) |
| A durable queue hold survives restart recovery | `packages/core`: `bun test test/session-execution.test.ts -t held` → "keeps a held conversation paused across restart recovery" | **PASS (1 test)** |
| A corrupt capability journal denies rather than grants | `packages/desktop`: `capabilities.test.ts` — `load("{not json")` ⇒ `{ grants: {}, audit: [] }`; malformed grant record denied | **PASS** |

## Not verified

The brief requires restart behaviour after a **real process termination with queued work**, and that
cancelled or paused tasks do not restart after application recovery. Neither was executed:

- No crash was injected while a task was queued or mid-step; only an idle application was killed.
- No cancelled task was left in the persisted store and then recovered.
- Incomplete task metadata recovery, checkpoint replay avoidance (A2) and duplicate-side-effect prevention
  were not exercised.

These remain **NOT TESTED** for WP-R11 acceptance. The execution-claim recovery design
(`SessionRunCoordinator`, durable claim release semantics) was reviewed in source only.
