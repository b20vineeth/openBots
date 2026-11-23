# AI request analysis — WP-R04

Branch `fix/OB-task-sdk-lifecycle`, base `origin/main@35f28a08`. Host Windows 10.0.26300 x64.
Captured 2026-11-22. Provider calls were measured with `TestLLM`, which records every request the runtime makes.

## 1. Why the request count matters

Each recorded request is a paid provider call. The brief's rule is not "reach the number the old test expected" but
"establish the number each workflow actually needs". A subagent workflow needs two calls and only two:

1. the child's call for the delegated prompt;
2. the parent's call after the child's completion notice.

Requirement analysis and task decomposition are additional calls that only a *user request* justifies.

## 2. Before and after traces

The trace below is the completed-child subagent case, instrumented at the `TestLLM` boundary (message text, model):

| # | Before | After |
| --- | --- | --- |
| 1 | requirement analysis ("You are analysing one software request…") | child prompt `Review the fixture` |
| 2 | requirement analysis retry (fixture answers plain text, not planner JSON) | parent on `<subagent sessionID=… state="completed">` |
| 3 | requirement analysis retry | — |
| 4 | requirement analysis retry | — |
| 5 | decomposition ("You are decomposing one software request…") | — |
| 6 | decomposition retry | — |
| 7 | child prompt `Review the fixture` | — |
| 8 | parent on `<subagent …>` notice | — |
| **Total** | **8** | **2** |

The four analysis calls came in two pairs: one pair for the parent's completion notice, one pair for the child's
delegated prompt (each retried once because the fixture's fallback model answers with plain text where the analyst
expects JSON). The two decomposition calls were the parent's notice being planned.

## 3. Per-workflow request budget (as verified)

| Workflow | Requests | State |
| --- | ---: | --- |
| Simple question | 1 | Not re-measured in WP-R04 (T02 not run) |
| Small correction with one task | 1–2 | Not re-measured |
| Complex request with a plan | 1 + analysis + decomposition + one call per task | Not re-measured |
| Parent with one background subagent | **2** | **Measured: 8 → 2 after the fix** |
| Parent with a cancelled subagent | **2** | **Measured: 4 → 2 after the fix** |
| Internal status event with no work | 0 extra | Verified by the same traces |

## 4. What was changed to get there

- `packages/core/src/plugin/internal-message.ts` classifies runtime-written messages; a subagent notice is internal, so
  neither plugin plans it.
- `RequirementPlugin` skips child sessions, so a delegated prompt is not analysed.
- Nothing was disabled for real user requests: analysis and decomposition still run when a user asks for work, and
  `plugin-planning-scheduler.test.ts`, `requirement.test.ts` and `requirement-analysis.test.ts` all still pass.

## 5. Gaps

- No real-provider measurement was made; the traces are fixture-driven, which is the only way to count deterministically.
- Token usage attribution (input/output per role) was not exercised; the existing provider telemetry was not modified and
  no new billing surface was added.
