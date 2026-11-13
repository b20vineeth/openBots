# Chat UI redesign — increment 2

One assistant response renders as one card, its tool activity sits inside that card without a
second outline, reply text uses one compact rhythm, and the processing label names the phase. The
assistant-card outline itself was fixed in `MESSAGE-CARD-BORDERS.md`; this increment finishes the
surfaces inside the card.

- Repository `D:/app/proj/openbots-dev`, branch `phase-1-verification`, HEAD `871e812a`
  (`test: verify phase 1 readiness…`), one commit ahead of `origin/dev`, `origin/main` at `97a1ecbb`
  is HEAD's parent.
- `git fetch origin` reported nothing new. Every pre-existing modification and untracked artifact
  was preserved; nothing was committed, merged or pushed.

## 1. Root causes found

| # | Cause | Evidence |
| --- | --- | --- |
| A | A reply is projected as several `AssistantPart` rows, one `session-turn-assistant-content` card each. | `fixed-and-passed`: five cards, 217/34/93/179/113px, borders only on the first top and last bottom after the previous increment. |
| B | Each tool draws its own outline **inside** the card: `bash-output` (0.5px border, 6px radius), the apply-patch `accordion-trigger` and `accordion-content` (1px border, 8px radius), `file-activity` (1px border, 12px radius). | Computed styles inside the card before this change: `bash-output` border `rgb(228,228,231)`, `accordion-trigger` border `rgb(228,228,231)` with `bg-base` fill, `file-activity` border `rgb(232,232,235)`. |
| C | The apply-patch header pinned its fill with `!important`, because the shared accordion rule (`[data-component="accordion"] [data-slot="accordion-item"] [data-slot="accordion-header"] [data-slot="accordion-trigger"]`, 4 attribute selectors) outranked the 3-selector scoped rule. | `message-part.css` apply-patch block. |
| D | Reply Markdown carried a documentation rhythm inside a compact card: `p` 8px, headings 20–28px top, lists 8/12px with a 32px indent, `pre` 12/24px. | Computed styles on a probe inserted into a real reply body. |
| E | Cascade layers make a turn-stylesheet override ineffective for `file-activity`: `session-turn.css` is imported into `layer(components)` while `file-activity.css` is imported unlayered by its component, and unlayered rules win regardless of specificity. | First attempt at the exemption in `session-turn.css` had no effect; moving it into `file-activity.css` applied it. |

## 2. Changes

| File | Change |
| --- | --- |
| `packages/session-ui/src/components/session-turn.css` | The reply card now owns tool chrome: accordion triggers lose their border and fill inside the card (they stay transparent on the card), expanded headers keep an opaque `bg-base` fill so sticky headers do not show content through, expanded accordion content keeps a 6px radius and transparent border, `bash-output` loses its border. Reply Markdown gets one compact rhythm scoped to `[data-slot="session-turn-assistant-content"]`: `p` 0/6, headings 14/6, lists 6/6 with a 22px indent, `li` 2px, `pre`/`blockquote`/`table` 8/8. |
| `packages/session-ui/src/components/message-part.css` | The apply-patch `!important` fill is replaced by a selector that names the header wrapper, so it matches the shared accordion specificity without `!important`. No second override was added. |
| `packages/session-ui/src/timeline/file-activity.css` | The file-activity strip drops its border inside an assistant card; the exemption lives here because this sheet is unlayered (see root cause E). It keeps its `layer-01` fill. |
| `packages/app/component-tests/assistant-card-borders.spec.ts` | Two new stories-as-tests: tool surfaces inside the card have no border and exactly one assistant header renders; compact Markdown rhythm is measured on a probe inside the real reply body. |

Unchanged on purpose: `AssistantPart` rows, row identity, ordering, virtualization, streaming,
quote selection, tool renderers and their state, the apply-patch diff rendering with its red/green
line indicators, shell command/output formatting, error and diagnostics colours, focus outlines,
the user-card surface, the composer column and the brand-red send action from increment 1.

## 3. Measurements (Storybook, 1200×900, light unless stated)

`current-session-terminal-work--fixed-and-passed` — five `AssistantPart` rows, one reply:

```
cards: 5, heights 217 / 34 / 93 / 179 / 113
top border:    1x visible (first card)             before: 5
bottom border: 1x visible (last card)              before: 5
radius:        "14px 14px 0 0", "0" x3, "0 0 14px 14px"
```

Nested borders inside the card, before → after:

| Surface | Before | After |
| --- | --- | --- |
| `bash-output` | 0.5px `border-base`, 6px radius | transparent |
| apply-patch `accordion-trigger` | 1px `border-base`, `bg-base` fill | transparent (opaque only while expanded and sticky) |
| apply-patch `accordion-content` | 1px `border-base` | transparent, 6px radius |
| `file-activity` | 1px `border-muted`, 12px radius | transparent |
| shell command/output separator (`bash-result`) | 1px `border-base` | kept — it separates a command from its output |
| message-action chip | 1px border | kept — it is a control, not a section |

Reply Markdown rhythm after the change (probe in the live reply body): `p` `0px 0 6px`, `h2`
`14px 0 6px`, `ul` `6px 0`, `padding-inline-start: 22px`, `li` `2px`, `pre` `8px 0`, `blockquote`
`8px 0`.

## 4. Verification

| Check | Result |
| --- | --- |
| `bun run typecheck` (`packages/app`) | pass — no type errors in 1,759 files |
| `bun run test:components -- assistant-card-borders.spec.ts chat-layout.spec.ts --workers=1` | 5 passed |
| `bun test --conditions=browser src` (`packages/session-ui`) | 351 passed, 0 failed |
| `bun test --conditions=solid src/session/timeline/working-phase.test.ts` | 11 passed |
| `bun run lint:changed` | 0 problems in 23 changed files |
| Storybook renders light and dark | pass (`globals=theme:dark`) |

Screenshots in `docs/verification/ui/`:

- `card2-after-multi-light.png` / `card2-before-multi-light.png` — five-part reply, one card
- `card2-after-multi-dark.png` / `card2-before-multi-dark-v2.png` — same reply, dark
- `card2-after-patch-expanded-light.png` — apply-patch rows flat inside the card
- `card2-after-shell-light.png` — shell command and output inside the card

The "before" captures re-apply the exact borders and Markdown rhythm this change removed, in the
same story and the same data, so the pair isolates this change.

## 5. Not verified

- **Electron/Playwright desktop E2E: not run.** The packaged app still cannot mount the composer on
  this host (`docs/issues/P0-4-project-activation-composer.md`), so open conversation, send, stream,
  quote, resize and theme switching were not exercised in the desktop build. Nothing in this
  increment makes that blocker worse or better.
- **Thinking indicator: verified by inspection, no screenshot.** The app's row lives in
  `message-timeline.tsx` (`data-component="session-working"`): the thinking phase renders
  `SessionProgressIndicatorV2` plus a shimmering `TextShimmer` labelled from
  `session.timeline.thinking` = "Thinking..."; tool and responding phases keep their own labels
  (`runningTools`, `responding`). The phase rule is covered by `working-phase.test.ts` (11 cases).
  The Storybook previews render `SessionTimeline` from `session-ui`, which does not include this row,
  so no rendered capture exists.
- **Grep/Read specific story** was not captured separately; the five-part reply covers grouped tool
  rows, and the shared accordion/basic-tool styling is what both use.
- **Very narrow and very wide windows** were measured earlier in the browser available here
  (~1200px); a 1440px capture and a mobile-width capture were not produced.
- **macOS: not verified** (Windows-only host).

## 6. Remaining work

1. Collapse the per-part card padding so the last part's bottom padding does not stack with the
   card's own, once a desktop harness can measure the result against the approved design.
2. Remove the hardcoded colours listed in `UI-CONSISTENCY-AUDIT.md` §2.3.
3. Verify the 1440px and mobile layouts and macOS once a desktop harness is available.
