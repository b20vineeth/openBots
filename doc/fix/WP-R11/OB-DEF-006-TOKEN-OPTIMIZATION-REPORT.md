# OB-DEF-006 — Token and context optimization: audit and budget policy

## 1. Baseline

| Item | Value |
| --- | --- |
| Base | `origin/main` = `91c817f2` |
| Worktree | `D:\app\proj\openbots-dev` (reused; no clone, no reinstall) |
| Branch | `fix/OB-token-optimization` |
| Disk | 252 G available before and after |

**Delivery route.** The repository forbids committing to `main`; every change goes `fix/* → pull request →
main`. This is delivered on a branch. The merge needs a pull request, which this environment cannot open
(no `gh`, no token, private repository). Nothing was pushed to `main`.

## 2. What the audit found

### Already implemented — reused, not duplicated

| Capability | Where | State |
| --- | --- | --- |
| Provider usage normalization | `packages/ai/src/protocols/{anthropic-messages,openai-chat,gemini,open-responses,bedrock-converse,cohere-chat,mistral-chat,google-*}`, `protocols/shared.ts` | Real. Each protocol maps its provider's reported usage (input/output/cached/reasoning) into one shape. |
| Provider prompt caching (WP-TOK-11) | `packages/ai/src/cache-policy.ts` + `test/cache-policy.test.ts` | Real and already well designed: an `auto` policy places breakpoints at the last tool definition, the first and last distinct system part and the conversation tail, so tool, base-agent, project and session prefixes stay reusable; manual hints are preserved and count against the four-breakpoint budget. |
| Response compaction | `packages/ai/src/protocols/utils/{responses-compaction,responses-checkpoint}.ts` + `test/compaction*.test.ts` | Real, for the Responses API continuation path. |
| Retry/fallback plumbing | provider packages and `provider-error.ts` | Present. |
| Capability registry and tool selection surface | `packages/core/src/capability.ts` (WP-FIX-09D audit) | Present. |

### Confirmed absent

- **No token counting or estimation anywhere.** A repository-wide search for `estimateTokens`,
  `countTokens` and `tokenEstimate` returns nothing. Nothing can answer "how big is this request" before
  it is sent.
- **No context budget policy.** No component decides which sections of a request may be carried, and
  nothing distinguishes droppable context from mandatory instructions.
- **No benchmark harness** for token consumption, and therefore no baseline.

These three absences are why the work package's 50–70 % target cannot be measured yet.

## 3. What this change implements

`packages/ai/src/token-budget.ts` (new) — the policy layer the request builder needs, as pure functions:

- `estimate(text, kind)` — tokens for one block, with prose at 4 characters per token and code at 3,
  because code tokenizes denser. The function is named `estimate` and documented as an estimate: only the
  provider reports measured usage, and the two are never conflated.
- `budgetFor(mode, window)` — the mode target (`economy` 8 000, `balanced` 16 000, `deep` 64 000) clamped
  by the model's own window. A window smaller than the target wins; the target never raises it.
- `plan({ sections, budget })` — the prioritisation rule:
  - 25 % of the budget is reserved for the reply, tool results and reasoning;
  - **mandatory sections are always kept**, because dropping a security or authorization instruction to
    save tokens is the one trade this policy never makes;
  - optional sections are taken in priority order and the rest are **dropped whole, never truncated**, so
    a caller can retrieve a dropped section later when the task genuinely needs it;
  - `expanded` and `reason` record that mandatory context alone exceeded the budget, which the work
    package asks to be recorded rather than hidden;
  - output keeps declaration order, so the caller's structure survives the ranking and two runs of the
    same input produce the same plan.

## 4. Verification actually executed

| Command | Where | Result |
| --- | --- | --- |
| `bun test test/token-budget.test.ts` | `packages/ai` | **9 pass, 0 fail**, 34 assertions |
| `bun run typecheck` | `packages/ai` | No type errors, 320/322 files |
| `bun run check` | repository root | **34/34 tasks**, exit 0, 48.5 s |
| `bun run lint:changed` | repository root | 0 problems (changed files are outside the anti-slop scope), exit 0 |

The tests cover: prose versus code estimation; mode targets clamped by a smaller window and an absent
window; keeping what fits while dropping the least important; dropping whole blocks rather than
truncating; mandatory context surviving an over-budget request with a recorded reason; mandatory context
that exactly fills the budget *not* being reported as an expansion; deterministic ordering for equal
priorities; and a zero budget keeping only mandatory sections.

## 5. What is **not** delivered

Named plainly, because the package's acceptance criteria are not met:

| Work package | State |
| --- | --- |
| WP-TOK-01 measurement and baseline | **NOT IMPLEMENTED** — no per-request token telemetry, no category breakdown, no baseline |
| WP-TOK-02 system prompt optimization | **NOT DONE** |
| WP-TOK-03 context management engine | **Policy only** — the decision function exists; nothing calls it, there is no compaction and no deduplication |
| WP-TOK-04 dynamic tool loading | **NOT DONE** |
| WP-TOK-05 on-demand skill context | **NOT DONE** |
| WP-TOK-06 source code intelligence | **NOT DONE** |
| WP-TOK-07 log and large-file preprocessing | **NOT DONE** |
| WP-TOK-08 multi-agent context optimization | **NOT DONE** |
| WP-TOK-09 deterministic local operations | **NOT DONE** |
| WP-TOK-10 retry loop optimization | **NOT DONE** |
| WP-TOK-11 provider prompt caching | **Already present**, not extended |
| WP-TOK-12 adaptive budgeting | **Targets and clamping only** — no settings, no task budgets, no pause-on-limit |
| WP-TOK-13 settings UI | **NOT DONE** |
| WP-TOK-14 monitoring | **NOT DONE** |
| Benchmarks and the 50–70 % target | **NOT MEASURED** |

**No token reduction figure is reported, because none was measured.** Producing one requires running real
workflows against real providers, which spends your AI credits and is exactly the kind of paid verification
the previous packages forbade me to perform without authorization. Inventing a percentage from a unit test
would be the fabrication the package explicitly rules out.

## 6. Blockers

| Blocker | Effect |
| --- | --- |
| Baseline and benchmarks need live provider calls | The 50–70 % target cannot be evaluated without authorization to spend credits, or a deterministic fixture provider |
| No Electron verification performed | No window was launched; no screenshots exist |
| No macOS host | macOS rows BLOCKED |
| Repository requires a pull request to reach `main` | Merge pending; no `gh`/token here |
| GitHub Actions billing | CI status unreadable |

## 7. Acceptance status

`PARTIAL`. The measured objective — a 50–70 % reduction — is **not achieved and not evaluated**. What
exists is the policy core that a request builder must consult before the reduction can be attempted, plus
an accurate statement of the infrastructure that was already in place.
