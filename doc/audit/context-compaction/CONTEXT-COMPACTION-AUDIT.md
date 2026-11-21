# Context compaction — existing implementation audit

Status: **audit only, no code changed.** Branch `docs/OB-context-compaction-audit`, based on
`origin/main` at `c30327ca`. User-facing contract: `services/www/src/docs/content/compaction.mdx`.

## Architecture

```mermaid
flowchart TD
  U[User prompt / inbox item] --> R[Session run loop]
  R --> C[SessionContext.load]
  C --> H[SessionHistory: summary + keepID + messages since]
  C --> L[LLM request]
  L -->|context overflow| O[isContextOverflowFailure]
  O --> K[SessionCompaction.compact reason=overflow]
  R -->|threshold reached| A[SessionCompaction.compact reason=auto]
  I[/compact inbox Compaction item/] --> M[SessionCompaction.compact reason=manual]
  R -->|nears threshold| P[precompute background summary]
  K --> S{providers.compaction}
  A --> S
  M --> S
  S -->|summary| Q[LLM summary request, keep.tokens verbatim]
  S -->|native| N[provider native context replacement]
  Q --> E[session.compaction.ended event]
  N --> E
  E --> D[(durable message: compaction completed + keepID / native.messages)]
  D --> H
```

Components: `packages/core/src/session/compaction.ts` (service), `session/context.ts` (request context),
`session/history.ts` (rebuild from a summary), `session/model-request.ts` (`compaction()` per provider),
`session/usage.ts`, `util/token.ts`, `tool-output.ts`, `packages/schema/src/{compaction,config/compaction,session-inbox,session-message,session-event}.ts`,
`packages/protocol/src/groups/session.ts` (`POST /api/session/:sessionID/compact`),
`packages/client/src/solid/usage.ts`, TUI `mini/footer.command.tsx` and `routes/session/index.tsx`.

## Execution flow

1. **Automatic.** The runner calls `compact({reason:"auto"})` near the threshold. `Settings.auto` defaults
   on, `Settings.buffer` keeps 15 % (at least 16k) free, `Settings.keep` keeps roughly 15 000 tokens
   verbatim.
2. **Overflow.** A provider "too long" rejection maps through `isContextOverflowFailure` to
   `reason:"overflow"`, and `SHRINK_STEPS = [0.85, 0.7, 0.5, 0.35]` retries against a shrinking share of
   the rejected request.
3. **Manual.** `POST /api/session/:sessionID/compact` admits a durable inbox compaction item: it steers by
   default, runs at the next safe point, merges with a pending request and is idempotent by `id`.
4. **Precompute.** Experimental `background_compaction` summarizes in the background as the threshold
   nears and holds the summary until it is due; unused summaries still cost tokens.
5. **Two modes.** `Provider.Compaction = summary | native`. A summary stores `text` plus
   `metadata.keepID`; a native compaction stores `native.messages`, replayed instead of the summary.
6. **Events.** `session.compaction.started/delta/ended/failed` project into `compaction` messages with
   `running/completed/failed` status.

## Capability matrix

| Capability | Status | Implementation | Backend | UI | Tests | Gap | Priority |
|---|---|---|---|---|---|---|---|
| Automatic compaction | IMPLEMENTED | `session/compaction.ts`, `config/compaction.ts` | Yes | implicit | `session-compaction.test.ts` | no app switch | P2 |
| Manual `/compact` | IMPLEMENTED (TUI) | `protocol session.compact`, `session-inbox.ts`, `tui/mini/footer.command.tsx` | Yes | **TUI only** | `session-compact.test.ts`, `plugin/session-compact.test.ts` | desktop has no action | P1 |
| Desktop compaction action | NOT IMPLEMENTED | endpoint exists; app never calls `session.compact` | Yes | No | none | wire command and button | P1 |
| Conversation summarization | IMPLEMENTED | `compaction.ts`, `toLLMMessages` | Yes | n/a | covered | — | — |
| Overflow detection | IMPLEMENTED | `isContextOverflowFailure`, `SHRINK_STEPS` | Yes | no feedback | covered | silent shrinking | P2 |
| Token estimation | PARTIALLY IMPLEMENTED | `util/token.ts`: `length / 4` | Yes | No | thin | not model-aware | P1 |
| Model context limits | IMPLEMENTED | `schema/model.ts`, `model-resolver.ts` | Yes | partial | config tests | not surfaced as usage | P2 |
| Safety buffer | IMPLEMENTED | `Settings.buffer` (15 % / ≥16k) | Yes | No | config tests | not configurable in app | P2 |
| Large tool output truncation | IMPLEMENTED | `tool-output.ts`, `util/process.ts`, `read-filesystem.ts`, codemode limits, browser limits | Yes | n/a | several | full text kept on disk | — |
| Historical recovery | IMPLEMENTED | durable messages, `keepID`/`native.messages`, `session/context.ts` | Yes | transcript keeps all | `session-compaction.test.ts` | summary is lossy by design | — |
| Repeated compaction | IMPLEMENTED | later compactions update from the checkpoint | Yes | n/a | covered | — | — |
| Context usage indicator | PARTIALLY IMPLEMENTED | `client/src/solid/usage.ts`, TUI `util/session.ts` | Yes | **TUI only** | client tests | desktop missing | P1 |
| Compaction progress | PARTIALLY IMPLEMENTED | message statuses and events | Yes | TUI yes | model tests | desktop status missing | P2 |
| Failure recovery | PARTIALLY IMPLEMENTED | `failed` status, `compaction.unavailable` | Yes | no retry UI | tests | no automatic retry | P2 |
| Original messages after compaction | IMPLEMENTED | additive compaction; stored history untouched | Yes | visible | history tests | — | — |

## Findings

- **Original messages remain accessible.** Compaction adds a message and changes what the request loads;
  stored history is not rewritten, so search, navigation and quotes still see every message.
- **System and developer instructions** are rebuilt per request (instructions, skills, references, MCP,
  capabilities), so compaction cannot lose them.
- **Providers.** Compaction policy is per provider/model and implemented in provider plugins. Codex,
  Claude Code and Copilot are bridged as CLI agents, where the external runtime owns its own context and
  OpenBots only sees its output. Model switching and fallback follow the current model's `contextWindow`,
  but a mid-session switch has no re-evaluation test.
- **Task continuity.** Authoritative state lives outside model context: `session_inbox`, checklist rows,
  `TaskResult` evidence, change-set records, shell executions. A compaction cannot lose the checklist or
  approvals; in-flight tool executions are cancelled at a safe point, and subagent transcripts are
  summarized as text.
- **Token estimation is `length / 4`**, which ignores CJK, code density and tool JSON; overflow is only
  detected after a provider rejection.

## Security

- Session and project isolation ride on `x-openbots-session`, `x-openbots-project`,
  `x-parent-session-id`, affinity headers and `Location` scoping.
- **Confirmed defect (P1):** `session-compaction.test.ts > manual compaction summarizes short context
  instead of no-op` fails because the compaction request sends `x-openbots-client: opencode` and
  `User-Agent: opencode/unknown/unknown/opencode` while the test requires `openbots` — legacy branding
  reaching providers. It reproduces with the test run alone.
- Redaction happens at the tool and output layers before content reaches a summary prompt; the summary
  itself is model output and is not re-validated as instructions.

## Test results (run for this audit)

| Suite | Result |
|---|---|
| `session-compaction`, `session-native-compaction`, `session-compact`, `session-compaction-transport`, `config/compaction`, `plugin/session-compact` | 39 pass / 1 fail |
| Failure | `manual compaction summarizes short context instead of no-op` (header mismatch, reproduces alone) |

Not verified: token-estimation, persistence/recovery, provider switching, concurrent-session and desktop
UI suites — the expected file names do not exist under `packages/core/test`, so they were not run.

## Recommendations

- **P0** — remove the legacy `opencode` identifier from outbound request headers and add a regression test
  that fails on any legacy string in a request header.
- **P1** — add the desktop compaction action, usage indicator and status/failure surface by reusing
  `lastAssistantWithUsage` and `session.compact`; replace `length / 4` with a model-aware or conservative
  estimator plus a pre-flight overflow check.
- **P2** — settings for `auto`/`keep`/`buffer`, retry after failure, and a "what was summarized"
  disclosure.

## Acceptance criteria for implementation

1. No legacy identifier in outbound requests.
2. `/compact` reachable in the TUI and the desktop app, with visible running/completed/failed status.
3. One shared usage indicator in both clients.
4. Token estimate error bounded against a provider count on a fixed corpus.
5. Compaction never deletes stored messages.
6. System instructions and task evidence provably unchanged across a compaction.

## Files expected to change

`packages/core/src/session/compaction.ts`, `packages/core/src/util/token.ts`,
`packages/client/src/solid/usage.ts`, `packages/app/src/**` (command, indicator, status),
`packages/schema/src/config/compaction.ts`, and their tests.
