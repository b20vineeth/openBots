# Clarification dialog — UI/UX redesign (P1)

**Status: implemented and merged.** Commit `8f082314`, merged into `main` by PR #96 at merge commit
`14589780`. The paragraph below records the state this report was written in and is kept as history;
section 8 records the verification that followed the merge.

> Branch `ui/OB-clarification-dialog`, based on `origin/main` @ `bf1c4bb8`. Working tree only: nothing
> committed, pushed or merged.

## 1. Root-cause findings in the existing UI

Read from `packages/app/src/session/requests/session-requirement-dock.tsx` (327 lines before the change).

| Symptom | Cause |
| --- | --- |
| Answer options read as secondary actions, not choices | Each choice was a `<button aria-pressed>` at `text-12-regular` (`px-2 py-1`, 6px radius) in a `flex-wrap` row. No radio semantics, no group, no roving focus, no arrow keys, and the click target was only the text. |
| "Other" was hard to identify | The only free-form entry was a single-line `TextInput` shown unconditionally under the choices, placeholder "Or describe your answer". It was not an option, so it competed with the choices instead of belonging to one, and a multi-line answer was impossible. |
| Questions and answers were hard to distinguish | Question, reason and answers were all 11–13px, and the only difference was `text-13-medium` versus `text-12-regular`. No numbering, no indicator; the required note was a trailing sentence in the same muted colour. |
| Poor separation, inconsistent spacing | Each question sat in `border-border-weak-base` (near-invisible against the panel), and the reason line, the suggestion note and the error each carried their own `flex-col gap-2` stack. |
| Primary action did not stand out | The footer used `Button variant="primary"`, whose token is `--v2-background-bg-accent`, not the OpenBots accent. The dialog had no accent at all. |
| No visual hierarchy in the header | No icon slot was passed, and `description` was the raw request text, so the dialog opened with no guidance about what to do. |
| Layout limits | `size="large"` caps the panel at `min(640px, …)` with `max-height: calc(100vh - 32px)`; no 85vh cap and no dialog-specific width. |

## 2. Files modified

- `packages/app/src/session/requests/session-requirement-dock.tsx` — dialog markup and answer model.
- `packages/app/src/session/requests/session-requirement-dock.css` — new, scoped to this panel only.
- `packages/app/component-tests/session-requirement-dialog.spec.ts` — two stories updated for the new
  interaction, four added.
- `doc/fix/clarification-dialog/*.png` — before/after captures (light and dark).

No other file, feature, workflow, payload or dependency changed.

## 3. Components and tokens reused

- `GlobalDialog` (`@openbots/ui/global-dialog`) — Kobalte overlay, focus trap, Escape handling, focus
  restoration, `aria-labelledby`/`aria-describedby`, header/body/footer slots, close button.
- `RadioGroup` / `RadioItem` (`@openbots/ui/radio`) — real radio inputs, roving tabindex, arrow-key
  selection; the row visuals are overridden in the scoped CSS, the component is untouched.
- `Textarea` (`@openbots/ui/textarea`) with its `invalid` state.
- `Button` variants `secondary` (Cancel) and `primary` (Submit), with only the primary's colour tokens
  re-pointed inside this panel.
- Theme tokens: `--ob-primary`, `--ob-primary-text`, `--v2-border-border-strong`,
  `--v2-background-bg-layer-01`, `--v2-overlay-simple-overlay-hover`, `--v2-text-text-*`,
  `--v2-border-border-focus`.

The accent is the shared `--ob-primary` (`#dc2626` in both OpenBots themes) rather than a hardcoded
`#DC0000`, per the brief's "unless OpenBots already provides equivalent shared theme tokens". Mercury
themes therefore keep their own accent instead of turning red.

## 4. What changed

- Header: question-mark icon in the accent tint, 18px-equivalent title, supporting description
  ("Please answer the required question(s) so work can continue."), aligned close button.
- Each question: red numbered chip, 14px semibold question, 12.5px muted reason, required asterisk in the
  accent, optional questions marked `(optional)`.
- Answers: one radio group per question, every option a full-width row (border, hover, accent border plus
  7% accent tint plus filled accent control when selected, 13px wrapping label). The whole row is the
  click target — the control is positioned inside the row and the label covers the rest.
- "Other": rendered as the last row of the same group; selecting it reveals a 3-row textarea inside that
  row (placeholder "Enter your answer or additional details..."), focuses it, keeps whatever text was
  typed when switching away and back, and only counts as an answer once it has non-empty text.
- Questions without choices keep a plain textarea as their only answer.
- Footer: live "N required answer(s) still needed" on the left, neutral Cancel request, solid accent
  Submit answers (white 13px semibold, 36px high, 8px radius, disabled until every required answer is
  valid, loading while saving, guarded against duplicate submission).
- Layout: 680px wide panel, `max-height: min(85vh, calc(100vh - 32px))`, scrolling body, header and footer
  always visible. Measured at 1280x720: panel 680x602, footer bottom at 665.

## 5. Verification

| Check | Result |
| --- | --- |
| `bun run check` (repo gate, 34 tasks) | 34 passed, exit 0 |
| `npx playwright test --config playwright.components.config.ts session-requirement-dialog --workers=1` | 8/8 passed |
| Light and dark rendering | Captured, inspected (see below) |
| Submitted payload | Unchanged: `{ questionID, values: string[], skipped }` |

Stories covered: single required question, three questions with one optional, project-supplied
suggestion, long form that scrolls, Other requires text, arrow-key movement, deferred validation after
blur, cancel + Escape, optional skip.

Two existing stories were updated because the interaction genuinely changed: a `suggestedDefault` that
matches one of the choices now arrives as that choice already selected (previously it filled a text
field), and the deferred-validation story now uses a free-text question. Their behavioural guarantees
are still asserted.

Note: the component suite reuses a Storybook dev server on port 6006 when one is running. A stale server
from another checkout served old code and produced misleading failures; runs must be pinned to a known
server (`PLAYWRIGHT_STORYBOOK_PORT=6123`) or started fresh. The first navigation of a cold Vite server can
also abort once while it re-optimises dependencies.

## 6. Windows and macOS status

- Windows: verified visually at 1280x720 and 1280x900 in Chromium (Windows font stack, light and dark).
- macOS: **not verified** — no macOS host available. Nothing platform-specific was introduced (no fixed
  heights in text, no platform fonts, no hover-only affordances), but the macOS layout is unproven.
- Electron desktop suite: **not run** — it needs a packaged build. Only the component harness was exercised.

## 7. Remaining limitations

1. **Multiple-choice questions cannot be rendered as checkboxes yet.** `RequirementPrompt` exposes only
   `choices[]`, `essential` and `suggestedDefault` — there is no multi-select flag, and the brief forbids
   changing question generation or the answer payload. Single-choice radios are used. When the contract
   carries a multi-select flag, the same rows can switch to `CheckboxGroup` without touching the layout.
2. **Text casing kept.** The title stays "Clarify before work starts" and the actions "Cancel request" /
   "Submit answers" to match the rest of the product's sentence-case copy (and the existing tests) rather
   than the title-case strings in the brief.
3. **Enter vs newline.** Enter submits from anywhere in the form except a textarea, where it inserts a
   newline and Ctrl/Cmd+Enter submits.
4. **Exact pixel colours.** Screenshots are Chromium renders at device scale 1; the accent resolves to the
   theme token `#dc2626`, not the brief's `#DC0000`.

## 8. Verification after the merge

Verified on branch `fix/OB-clarification-dialog-verification`, based on `origin/main` @ `97c350b5`
(the repository state that contains the original implementation at `8f082314`, PR #96, merge `14589780`).

### Root causes of the intermittent component-test failures

1. **The run could attach to another checkout's server.** `webServer.reuseExistingServer` was enabled
   outside CI, so Playwright reused whatever answered on port 6006. In this workspace that was a
   Storybook server started from the primary checkout at a different commit: it served that commit's
   modules (the pages rendered the pre-redesign dialog: buttons instead of radio rows, the old "Or
   describe your answer" placeholder, no `data-question` attributes), and its Vite dependency
   re-optimization reloaded documents mid-run. The reload is what the browser reports as
   `net::ERR_ABORTED; maybe frame was detached?`.
2. **The preview was not ready when tests navigated.** Storybook answers HTTP on `/` before its
   preview bundle exists; on a cold start the first `iframe.html` navigations raced that build. When
   the build finished, Vite reloaded the document and aborted the navigation in flight.

### Changes

- `packages/storybook/playwright/config.ts`: `reuseExistingServer: false`, so a run never asserts
  against a server it did not start; `PLAYWRIGHT_STORYBOOK_PORT` runs the suite beside a long-lived
  server. A `globalSetup` is registered.
- `packages/storybook/playwright/global-setup.ts`: renders the first story entry before any test
  starts, waiting on one load with a deadline sized for a cold build (300 s) rather than polling and
  restarting the build.
- `packages/storybook/playwright/story.ts`: an aborted navigation (`ERR_ABORTED` / detached frame) is
  retried once, because the reload that caused it has finished by the time the error arrives; every
  other navigation failure surfaces immediately. No assertion was weakened, and no unlimited retry
  was added.

### Results

Five independent cold-server runs of the complete eight-test suite, each starting its own Storybook
on a free port, no retries (local configuration has `retries: 0`):

| Run | Passed | Failed | Skipped | Flaky |
| --- | --- | --- | --- | --- |
| 1 | 8 | 0 | 0 | 0 |
| 2 | 8 | 0 | 0 | 0 |
| 3 | 8 | 0 | 0 | 0 |
| 4 | 8 | 0 | 0 | 0 |
| 5 | 8 | 0 | 0 | 0 |

Before the change, the same five runs in the same workspace produced 18 passes and 22 failures, all
against the foreign server.

### Electron desktop

The Electron suite was **not run**: it needs a packaged desktop build, which this verification did not
produce. Every assertion in the eight tests still runs the real production component
(`SessionRequirementDock`) through the component harness, so behaviour is covered; the desktop shell,
window scaling and native focus handling are not. macOS remains **unverified** (no macOS host).
