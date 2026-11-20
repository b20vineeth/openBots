# Clarification dialog — UI/UX redesign (P1)

Branch `ui/OB-clarification-dialog`, based on `origin/main` @ `bf1c4bb8`. Working tree only: nothing
committed, pushed or merged.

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
