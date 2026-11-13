# OpenBots UI Consistency — Phase 1 Audit (P0)

Status: **first increment complete; the global screen pass is not finished.** This report records what was
inspected, the root causes that were found, the changes that were made, and what is still outstanding.

- Repository: `D:/app/proj/openbots-dev`
- Branch: `main`, base commit `97a1ecbb5b0b60261c1854ad634b4c7641b9d053`
- Uncommitted work from earlier Phase 1 verification was left untouched. Nothing was committed, merged or pushed.

## 1. Architecture as found

The design system is `packages/openbots/ui`. No second system was introduced.

| Layer | Location | Notes |
| --- | --- | --- |
| OpenBots palette | `openbots/ui/src/themes/openbots-{dark,light}.css` | `--ob-*`, keyed by `[data-theme="openbots"]` + `[data-color-scheme]`. Brand red `#dc2626`. |
| v2 / Mercury token layer | `openbots/ui/src/styles/theme.css` | `--text-*`, `--surface-*`, `--background-*`, `--input-*`. Consumed by utility classes through `styles/tailwind/colors.css`. |
| Utilities | `styles/tailwind/*`, `utilities/*` | `text-text-base`, `bg-background-strong-base`, … the vocabulary used by `packages/app` and `packages/session-ui`. |
| Recipes | `recipes/*.css` | Shared button/dialog visual recipes. |
| Primitives | `actions/button`, `forms/*`, `overlays/dialog`, `overlays/popover`, … | `Button`, `TextInput`, `Field`, `Select`, `Checkbox`, `Radio`, `Tooltip`, `Dialog`, `GlobalDialog`. |
| Dialog host | `openbots/ui/src/context/dialog.tsx` | Stacked, portalled dialogs with focus trap, focus return and Escape ownership. |
| Popup surface | `openbots/ui/src/overlays/dialog/global-dialog.tsx` | "The one popup surface for OpenBots": variants form/confirmation/warning/error/information/permission/connection, sizes small→x-large, body that scrolls internally, footer slot. |

Screens live in `packages/app/src` (project-first/sidebar, session/, settings/, providers/, servers/,
plugins/, scheduler/, skills/), with the conversation timeline in `packages/session-ui`.

## 2. Root causes of the inconsistencies

### 2.1 Split theme resolution (fixed)

`--ob-*` switched on `[data-color-scheme]`, but the v2 token layer in `styles/theme.css` switched on
`@media (prefers-color-scheme: dark)`. `oc-theme-preload.js` resolves the user's choice once and always
writes `data-color-scheme` (mapping `system` to a concrete value), so on a dark desktop with the app set
to Light the surfaces came from the light OpenBots palette while every `text-text-*` utility resolved to
white. Measured before the fix: light story, white panel, `--text-base: rgba(255,255,255,0.618)`,
invisible labels.

### 2.2 The clarification surface bypassed the design system (fixed)

"Clarify Before Work Starts" was an inline `section` built from `DockShell`/`DockTray` with ad-hoc markup
(`rounded-[8px]`, hand-rolled choice buttons), while the other dialogs in the app use the shared dialog
surface. It also ignored `suggestedDefault` and `choices[].recommended`, had no field labels, no inline
validation, and no internal scrolling.

### 2.3 Outstanding, not changed in this increment

- 67 hardcoded hex colours remain in `packages/app/src` (`composer/quotes.css`, `project-first/sidebar.tsx`,
  `session/header/session-running-menu.tsx`, `session/multi-agent/multi-agent-card.tsx`,
  `session/timeline/selection-quote.css`, `session/timeline/welcome-screen.css`, `settings/*.css`,
  `settings/appearance/appearance.tsx`, …). They cannot follow either theme.
- Two button styling paths coexist (`recipes/buttons.css` and `actions/button/*`).
- Inline approval cards (`session/requests/inline-permission-card.tsx`) stay inline on purpose: they carry
  separate security semantics and must not become generic form submissions.

## 3. Changes in this increment

| File | Change |
| --- | --- |
| `packages/openbots/ui/src/styles/theme.css` | The v2 token block now applies under `&[data-color-scheme="dark"]` instead of `@media (prefers-color-scheme: dark)`, so the app's resolved appearance — not the OS preference — selects the tokens. |
| `packages/openbots/ui/src/overlays/dialog/global-dialog.tsx` | Optional `dataComponent` prop so a feature can expose a stable selector on the shared panel without displacing `data-slot`. |
| `packages/app/src/session/requests/session-requirement-dock.tsx` | The clarification is now a centred `GlobalDialog` (`variant="form"`, `size="large"` = `min(640px, 100vw - 32px)`) reusing the same scrim, focus trap, Escape handling, close button and internal body scroll as every other dialog. |
| `packages/app/src/session/requests/session-requirement-dialog.stories.tsx` | Server-free fixtures: default (choices + suggestion + optional), light, suggestions-only, long form. |
| `packages/app/component-tests/session-requirement-dialog.spec.ts` | Five interaction tests (below). |
| `docs/verification/ui/*.png` | Light/dark/validation evidence. |

### 3.1 Dialog behaviour

- Header: title, one-line explanation (the request text), reasons list, close action while cancellation is permitted.
- Body: one block per question with a real `<label for>`, helper text (the question's reason), full-width input,
  `(optional)` marker, required note, recommended-choice note, and inline validation.
- Footer: `Cancel request` and `Submit answers`, plus a live region with `N required answers still needed`.
- Submission stays disabled only while a required answer is missing, a save is in flight, or the request is
  cancelled; entered values survive validation, because drafts are held outside the server model.
- Validation appears after the field is left, with `aria-invalid` and `role="alert"` wired through
  `aria-describedby`; nothing is reported while a person is still typing.
- Escape/backdrop/close: while answers are open this cancels the request (unchanged semantics). Once the
  request is cancelled the notice remains on screen for review and Escape/close simply puts the panel away.
- `aria-busy` on the body, `aria-live` on the count and loading text, focus trapped by Kobalte.

### 3.2 Smart defaults

`RequirementPrompt.suggestedDefault` now prefills the field, with the note "Filled in from this project: …".
`choices[].recommended` is shown as a suggestion; it is never preselected, so a suggestion cannot be submitted
without an explicit act. The client does not derive repository or branch information itself — it only displays
what the server supplied, so a release target is never inferred from the working branch. The
`requirement.get` / `requirement.answer` / `requirement.cancel` contract is unchanged (`expectedVersion`
still guards races).

### 3.3 Preserved contracts

The Electron keeper suite (`packages/desktop/e2e/requirements/`) still finds the same surface: selector
`[data-component="session-requirement-dock"]`, texts `N required answer(s) still needed`,
`This request was cancelled, so none of its work will run.`, `(optional)`, `Skipped`, buttons
`Submit answers` / `Cancel request` / choice labels, `aria-pressed` on choices, `data-question` rows,
and the `Or describe your answer` placeholder.

## 4. Verification

| Check | Command | Result |
| --- | --- | --- |
| App typecheck | `bun run typecheck` (`packages/app`) | Pass — no type errors in 1,750 files |
| UI typecheck | `bun run typecheck` (`packages/openbots/ui`) | Pass — 187 files clean |
| Lint (anti-slop, changed files) | `bun run lint:changed` | Pass — 0 problems in 0 of 4 changed files |
| Focused component tests | `bun run test:components -- session-requirement-dialog` | Pass — 5/5 |
| Light theme tokens | computed style in the running story | `--text-base: #6f6f6f` on a white panel (was white-on-white) |

Focused tests:

1. submission is held until every required question is answered, then the panel closes once the stored request is executable;
2. a required field is criticised only after it is left (`role="alert"`, `aria-invalid`, submit disabled);
3. optional questions can be skipped;
4. cancellation is recorded and the notice stays on screen; Escape then puts the panel away;
5. a long form scrolls inside the dialog rather than the page, and the panel stays within the viewport.

### 4.1 Checks that did not pass or could not run

- **Full app component suite: 65 passed / 89 failed.** This is the state of the suite on this host, not a
  regression from this change: re-running `button-foundation.spec.ts › keeps its semantic colors in both themes`
  against the unmodified `theme.css` fails identically, and `browser-pane.spec.ts` fails with
  `ctx.stores.authentication is not a function`. It cannot be used as a gate here.
- **Electron requirement E2E: not run.** On this host the desktop page never mounts
  `[data-component="composer-editor"]` ("No project selected …"), reproduced on a fresh fixture server, so the
  keeper suite cannot execute. It must be run on a working desktop before release.
- **macOS: not verified.** Windows-only host. Window controls, traffic-light safe areas and DPI were not inspected.
- Screenshots were captured from the production component in Storybook at 1280×860; other screens and
  small-window breakpoints were not captured.

## 5. Next steps

1. Run the Electron requirement suite on a working desktop and confirm the preserved selectors.
2. Replace the remaining 67 hardcoded colours with tokens, starting with `composer/quotes.css` and
   `session/timeline/welcome-screen.css`.
3. Apply `GlobalDialog` to the remaining popup-shaped surfaces (provider connection, model selection,
   scheduler/plugin/skill create-edit) and audit the chat screen's empty/loading/error states.
4. Verify light/dark and small-window layout screen by screen, on macOS as well as Windows.
