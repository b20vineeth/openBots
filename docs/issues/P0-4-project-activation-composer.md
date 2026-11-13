# P0-4 — The fixture project appears in navigation, but the app shows "No project selected" and never mounts the composer

- Status: **Open**, reproduced on this host before and after the verification commit (`871e812a`)
- Severity: P0 — no conversation can be started, and the app E2E suite cannot exercise any scenario
- Affected packages: `packages/app` (project selection, session route), `packages/desktop` (E2E harness)
- Tracker: no tracker configured; this file is the record.

## Symptom

`packages/app/e2e/regression/new-session.spec.ts` fails 14/14. The page never renders
`[data-component="composer-editor"]`; instead it renders the project landing fallback:

```
No project selected
Select or create a project from the sidebar to start chatting.
```

while the fixture project is visible in the sidebar. Reproduced against a fresh fixture server
(`PLAYWRIGHT_PORT=3100`), so it is not stale server reuse, and no app UI file had been changed at that point.

## Root cause (located, not yet patched)

The landing screen is a pure fallback rendered whenever no project is selected —
`packages/app/src/project-first/overview.tsx:92` `ProjectLanding`, copy from
`packages/app/src/runtime/i18n/en.ts:755`. The composer region only mounts inside the session screen, so an empty
selected-project state removes the composer entirely rather than degrading.

The selection is empty because project identity resolution does not distinguish the fixture directory: on this host
two distinct directories resolve to the same project, `global` (reproduced in P0-2:
`Expected: not "global"`). `packages/core/src/project.ts:358` `resolve()` walks upward to a VCS marker with no
boundary and falls back to `ID.global` (`project.ts:352`, `project.ts:381`), so a directory that is attributed to an
ancestor repository with no remote/root commit loses its own identity, and the sidebar entry and the selected
project disagree.

A separate, already-fixed defect blocked the same component on the preview surface: the Storybook composition
rendered the real `Composer` without `ComposerPersistenceProvider`, which crashed the whole page with
`ComposerState context must be used within a context provider`. That fix lives on this working tree (uncommitted,
`composer/persistence.tsx` + `session/story-model.tsx`) and is **not** the desktop E2E failure, which fails earlier,
at project selection.

## Affected components

- `packages/app/src/project-first/*` — project list, selection, landing fallback
- `packages/app/src/session/route.tsx`, `session-resolution.ts` — session creation requires a selected project
- `packages/core/src/project.ts` — `resolve` and the `ID.global` fallback (shared with P0-2)
- `packages/app/e2e/**` fixture setup and `packages/desktop` E2E harness

## Smallest safe correction

1. Fix the shared root cause first (P0-2 item 1–2): give each directory a stable, distinct project identity instead
   of collapsing to `global`. The desk E2E failure and the isolation failures are the same defect seen from two
   angles.
2. Then make selection explicit: when a project exists but none is selected, the workspace should enter the
   project's default conversation (or select the single project) instead of rendering a dead fallback; keep the
   fallback only for a genuinely empty project list.
3. Do not relax any E2E assertion. The suite's selector `[data-component="composer-editor"]` is the correct
   contract.

## Regression tests

Existing, currently failing: `packages/app/e2e/regression/new-session.spec.ts` (14 tests).

To add:

- selecting a project from the sidebar mounts the composer without a reload;
- a fixture project on disk resolves to its own project id, not `global`;
- with one project and no explicit selection, the workspace opens it;
- with zero projects, the landing fallback still renders and no composer appears.

## Acceptance criteria

- Project activation succeeds.
- The composer mounts after valid project selection.
- Session initialisation completes.
- All 14 app E2E tests execute their intended scenarios.
- No E2E assertions are relaxed.

## Evidence kept

- Failure recorded in `docs/verification/PHASE-1-VERIFICATION-REPORT.md` (app E2E §), with the fixture-server
  reproduction.
- Identity failure reproduced under P0-2 (`bun test test/isolation.test.ts` → `3 pass / 2 fail`).

## Resolution (2026-11-13)

Status: **partially verified — web app E2E only; real Electron desktop not run.**

### Root cause

Project activation was not gated on project identity (P0-2 made no difference to it). The failing evidence was
the app E2E harness: `packages/app/e2e/utils/*` seeded client storage under the pre-rebrand `opencode.*` keys
(`opencode.window.browser.dat:tabs`, `opencode.global.dat:server`, `opencode.global.dat:language`,
`opencode.workspace.*`, `opencode-theme-id`, `opencode-color-scheme`) while the app reads `openbots.*`
(`packages/app/src/runtime/persistence/storage.ts`: `GLOBAL_STORAGE = "openbots.global.dat"`,
`WINDOW_STORAGE = "openbots.window"`). The seeded tab store never hydrated, so `DraftRoute`
(`packages/app/src/new-session/route.tsx`) found no draft tab, redirected to `/`, and the `/` route rendered
`ProjectLanding` — the "No project selected" screen — with no composer. The product code was never reached.

### Fix

- `packages/app/e2e/utils/app.ts`: storage keys moved to `openbots.*`; theme keys to `openbots-theme-id` /
  `openbots-color-scheme`; `workspaceKey` prefix renamed.
- `packages/app/e2e/utils/session-fixture.ts`, `packages/app/e2e/utils/timeline.ts`: same key rename.
- No product code, assertion, selector or gating behaviour was changed.

### Evidence

| Command | Result |
|---|---|
| `PLAYWRIGHT_PORT=3103 bun run test:e2e -- e2e/regression/new-session.spec.ts --workers=1` | 1 pass / 13 fail (was 0 pass / 14 fail; the composer-mounted scenario now passes) |
| `PLAYWRIGHT_PORT=3104 bun run test:e2e -- e2e/regression/project-sidebar.spec.ts --workers=1` | 12 pass / 1 fail, including "plus creates exactly one conversation in the project and opens it" |

The composer mounts (`[data-component="composer-editor"]` is editable) once a project owns the draft directory,
so the draft-route gating is correct: a draft with no owning project still renders `ProjectLanding` by design.

### Remaining failures (not activation)

- `new-session.spec.ts`: 13 failures are expectation drift against the uncommitted chat redesign — send button
  `background-image: none` where a gradient token is asserted, `[data-component="session-preparing"]` heading,
  and one pixel assertion on the dark panel's rounded corners.
- `project-sidebar.spec.ts`: 1 failure — the sidebar renders no `See all (8)` button.

### Not tested

- Electron desktop (Gate B): no desktop build/automation was run on this host, so desktop activation, restart
  restoration and the desktop E2E scenarios remain unverified. Gate B is **not** satisfied.

## Follow-up resolution (2026-11-13, real Electron)

Status: **fixed and verified in the Electron desktop application.**

### Product fix

The workspace entry route (`/`) rendered `ProjectLanding` unconditionally, so a profile that already owned projects
still started on "No project selected" and the composer never mounted until the user clicked the sidebar. The route
now uses `ProjectEntry` (`packages/app/src/project-first/overview.tsx`, registered in `shell/routes/routes.tsx`),
which reads the project inventory from the visible server and opens:

- the pinned project, else the project with the newest `time.active`;
- that project's newest conversation when it has one, otherwise the project screen (`New Chat` lives there);
- `ProjectLanding` only for a profile with no projects, or when the inventory cannot be read (fail safe, no target
  is invented).

The draft route's project-ownership gate is unchanged: a draft for a directory no project owns still shows the
landing screen with no composer.

### Electron evidence

`packages/desktop/e2e/sidebar/project-activation.spec.ts` drives the shipped renderer against an isolated backend
and the deterministic OpenAI-compatible fixture provider:

| Case | Result |
|---|---|
| first launch shows the project selection interface, no composer | pass |
| activates an existing project, opens a conversation, mounts the composer | pass |
| submits a prompt through the controlled provider and records the reply | pass |
| switches to a second project without leaking the previous conversation | pass |
| restores the last conversation, with the composer, after a restart | pass |

Run: `bunx playwright test --config e2e/sidebar/playwright.config.ts project-activation --reporter=list`
→ 5 passed / 0 failed.

Screenshots: `packages/desktop/e2e/sidebar/artifacts/activation-{empty,composer,message,switch,restart}.png`.

### Harness correction

`e2e/quote/harness.ts` waited for `/projects|welcome|settings|choose a project/i` in the page body before every
reload. That copy no longer describes the project screen or a restored conversation, so the readiness check was
replaced with the shell's own `[data-slot="titlebar-v2"]` marker. No assertion was relaxed: the wait still proves
the renderer booted before the next step runs.

### Remaining known failures (unchanged, not activation)

`e2e/regression/new-session.spec.ts` 13 failures and `e2e/regression/project-sidebar.spec.ts` 1 failure in the web
harness are expectation drift against the uncommitted chat redesign; the counts are identical before and after this
change.
