# WP-F06 defect tracker — task, subagent and SDK lifecycle

Branch `fix/OB-task-sdk-lifecycle`, base `origin/main@645147e8`, worktree
`.worktrees/OB-task-sdk-lifecycle`. Fixed = the reproduction now passes; Open = confirmed, not fixed;
Blocked = cannot be exercised on this host.

## T-series

| ID | Sev | Defect | Root cause | Fix | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | P1 | `task-store.test.ts:564` — verification reports `not_run` for the build check | `beca0fbf` removed `npm test`/`bun test` from the build-command pattern without updating the test added in `871e812a`, which recorded only `bun test` | The verification task records `bun run build` beside `bun test` | 12 pass/1 fail → **23 pass/0 fail** across the two task suites | Fixed |
| T2 | P1 | Three `subagent-lifetime.test.ts` cases fail on `llm.requests()` = 8, expected 2 | The parent's run of the synthetic subagent notice now invokes the planning pipeline (4 analysis + 2 decomposition requests), retrying because the fixture's plain-text fallback is not planner JSON | None — the underlying question (should a synthetic notice be planned at all?) is a product decision | Instrumented request trace in the report §3.2 | Open |
| T3 | P1 | `instances.test.ts` › lazy instances: `configure` runs during plain session reads | A session read resolves the instance through the SDK route layer, not through `Session.get` | None | Trace `get=["first:alpha"]` before any instance service is used | Open |
| T4 | P1 | `instances.test.ts` › failed configuration: `configure` runs twice for one admission | The failed `LayerMap` build is retried on the next access instead of memoizing the failure | None | `["healthy","retry","retry"]` where `["healthy","retry"]` is required | Open |
| T5 | P2 | The remaining three SDK cases fail on the same trace (`first:alpha`/`second:alpha` present early) | Same as T3 | None | Log in the report §3.3 | Open |

## Carried forward

| ID | Item | Status |
| --- | --- | --- |
| F04 P1 | Packaged startup registration-name fix (uncommitted) | Unmerged; no packaged run here |
| F05 F1 | Browser production pane untested | Open |
| F04 P8 | `bun run check` (oxlint) allocator failure on this host | Open |
| F04 D20 | CI blocked by a billing annotation | Open |

## Verification summary

| Area | Result |
| --- | --- |
| Task verification units | 23 pass / 0 fail |
| Subagent lifetime | 0 pass / 3 fail |
| SDK instances | 3 pass / 5 fail (plus `instances-lifecycle` 1 pass) |
| Desktop workflow | Not run |
| Repetition/resource loops | Not run |
| Security suites | Not run |
| macOS | Not tested — no host |
