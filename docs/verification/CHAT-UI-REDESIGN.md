# Chat UI redesign — increment 1

Scope: chat window, message cards, execution details, composer column, light/dark. This increment fixes
the measured layout defects and the one defect that made the chat surface impossible to render in
isolation at all. It does **not** restyle every message part; what is outstanding is listed in §5.

- Repository `D:/app/proj/openbots-dev`, branch `main`, HEAD `97a1ecbb`, `HEAD...origin/main` = `0 0`.
- `git fetch origin` reported nothing new. No existing uncommitted work was discarded; nothing was
  committed, merged or pushed.

## 1. Components in use

| Concern | Component |
| --- | --- |
| Transcript and rows | `packages/app/src/session/timeline/message-timeline.tsx`, `packages/session-ui/src/timeline/session-timeline-row.tsx` |
| Turn card, user/assistant surfaces | `packages/session-ui/src/components/session-turn.css` (`[data-component="session-turn"]`) |
| Message parts, tools, accordions | `packages/session-ui/src/components/message-part.tsx`, `tool-renderer.tsx`, `message-part.css` |
| Execution rows | `packages/session-ui/src/components/tool-status-title.tsx`, `tool-count-summary.tsx`, `tool-error-card.tsx`, `components/basic-tool.tsx` |
| Composer | `packages/app/src/session/composer/session-composer-region.tsx`, `packages/app/src/composer/editor/editor.tsx` |
| Tokens | `--ob-*` palette plus the v2 `--text-*`/`--background-*` layer, and the chat spacing tokens in `session-turn.css` |

## 2. Root causes found (measured in the running story)

1. **The chat surface could not render outside the router.** `ComposerQuotes` reads `useComposerState()`,
   but the story/preview composed the real `Composer` without `ComposerPersistenceProvider`, so the whole
   page died with "ComposerState context must be used within a context provider". This is also why the
   composer and dock component tests could not pass. The provider is route-backed, so it could not simply be
   mounted outside a router.
2. **Composer column mismatch.** The conversation column is `max-w-[840px]`, and its rows inset cards by
   `px-4 md:px-6` (24px), so cards occupy 792px. The composer dock was `max-w-[920px] px-3`, i.e. 896px of
   chrome: 104px wider than the column and visibly overshooting the cards on both sides.
3. **Primary action colour.** The send action used the composer's `submit` variant (near-black in light,
   white in dark) rather than the OpenBots brand red used by every other primary action.
4. **One response is several stacked cards.** A single assistant response renders as five
   `AssistantPart` rows (96 + 62 + 143 + 221 + 163 = 685px in the fixture), each with its own
   `session-turn-assistant-content` surface. Joined rows remove the top border and padding, which reads as
   one card, but the joins still carry each part's own bottom padding.
5. **Nested card chrome inside the answer.** Tool rows are accordions with their own border and fill. The
   apply-patch header pins its fill with
   `[data-component="accordion"][data-scope="apply-patch"] [data-slot="accordion-trigger"] { background-color: … !important }`,
   so a scoped override in the turn stylesheet cannot win; that fill is deliberate and left in place.

## 3. Changes

| File | Change |
| --- | --- |
| `packages/app/src/composer/persistence.tsx` | The route-backed context is now the named factory `createComposerPersistence()`, and the provider accepts an optional `preview` value of the same type. Production behaviour is unchanged; a preview can supply drafts without a router, tab or server. |
| `packages/app/src/session/story-model.tsx` | The story supplies `createMemoryComposerState()` through the provider, so the real composer renders again. |
| `packages/app/src/session/composer/session-composer-region.tsx` | Dock column `max-w-[920px] px-3` → `max-w-[840px] px-6`: the dock now shares the conversation column and its 24px gutters, so its border lands on the card edges. |
| `packages/app/src/composer/editor/editor.tsx` | Send action `variant="submit"` → `variant="primary"` (brand red `#dc2626`). |
| `packages/app/component-tests/chat-layout.spec.ts` | New: the dock may not exceed the conversation column and must share its centre; the send action must be brand red. |

Unchanged on purpose: message identity and ordering, virtualization, streaming, quote selection, tool
renderers, provider routing and the Knowledge Base.

## 4. Verification

| Check | Result |
| --- | --- |
| `bun run typecheck` (`packages/app`) | pass — no type errors in 1,751 files |
| `bun run lint:changed` | pass — 0 problems in 0 of 9 changed files |
| `bun run test:components -- chat-layout` | pass — 2/2 |
| Story renders | pass — chat transcript, cards and composer render in Storybook for the first time |

Measured after the change (988px-wide window): dock 840px, column 840px, dock centre within 8px of the
column centre; send action `rgb(220, 38, 38)`.

Screenshots: `docs/verification/ui/chat-before-light.png` (composer 896px, black send),
`chat-after-light.png`, `chat-after-dark.png`.

### Not verified

- **Electron/Playwright desktop suite: not run.** This host's desktop page never mounts
  `[data-component="composer-editor"]`, so the packaged-app flows (open conversation, send, model switch,
  quote, resize, theme switch) were not exercised.
- **Wide-window alignment was not captured**: the browser window available here is ~988px, so the 1440px
  layout was measured numerically but not photographed.
- **macOS: not verified** (Windows-only host).
- Neighbouring component specs remain red for pre-existing reasons unrelated to this change:
  `composer.spec.ts` (21 failures, fixture drift) and `inline-permission-card.spec.ts` (4 failures; its
  fixture no longer contains the `Target:` text it asserts). `session-question-dock` fails on its dock
  selectors. None of these were passing before this work either.

## 5. Remaining UI work

1. Collapse the per-part assistant cards into one response surface so joins stop adding padding, without
   changing row identity or virtualization measurements.
2. Give the execution accordions one deliberately flat treatment inside the answer card; the apply-patch
   fill needs a decision before its `!important` can be removed.
3. Reduce markdown and list margins inside assistant bodies (root `markdown.css` still carries its own
   paragraph rhythm next to the chat tokens).
4. Remove the remaining hardcoded colours listed in `UI-CONSISTENCY-AUDIT.md` §2.3, which also block
   correct light/dark rendering.
5. Verify the composer/column alignment at 1440px and on macOS once a desktop harness is available.
