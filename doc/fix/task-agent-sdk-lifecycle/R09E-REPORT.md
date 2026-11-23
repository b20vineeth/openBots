# WP-R09E — agent and SDK lifecycle stabilization

Branch `fix/OB-agent-sdk`, base `origin/main@f0ece921`. Host Windows 11 x64, Bun 1.4.4.
Captured 2026-11-23. Every number below comes from a run on this branch, not from an earlier report.

## 1. Result

The five SDK instance-lifecycle failures reported before this work package are fixed, and the duplicate
provider-request reduction is re-measured on the current candidate.

| Area | State |
|---|---|
| SDK instance lifecycle (AG-01…AG-03, AT-01…AT-05) | **Fixed and verified** |
| Internal message classification / duplicate AI requests (AG-06, AT-25, AT-26, §14) | **Verified, 2 requests measured** |
| Agent routing, fallback, provider health, subagent, investigation, replay, planning (AG-04…AG-23) | **Existing suites re-run on this branch**; no new implementation was needed |
| Stress programme (§26, 390 iterations) | **Not executed** |
| Real application verification (§27) and packaged builds (§30) | **Not executed** |
| macOS (§30, AT-49) | **Blocked — no host** |

## 2. Root cause

`SessionLocationMiddleware` did two jobs at once: it resolved and authorized the session, and it supplied
`LocationServices` to the endpoint by running `instances.provide(session)`. Because every session route declared
it, **every** session route built its location graph, and building the graph runs the location's `configure` and
plugin `setup`. Three consequences:

- **C1** — reads (`sessions.get`, `sessions.inbox.list`, `message.list`, …) paid for instance construction they never
  used; the `lazy` SDK test asserted no `configure` call and failed.
- **C2** — with the middleware acquiring `LocationServices` and Core's prompt path acquiring the same services
  (`packages/core/src/session/prompt.ts`), a *failed* build was attempted twice: `LayerMap` memoizes successes, not
  failures, so the retry test saw `configure("retry")` twice.
- **C3** — `Layer.tapCause(() => instances.invalidate(...))` cleared the failed entry immediately, leaving nothing for a
  second acquisition to join.

`doc/fix/task-agent-sdk-lifecycle/SDK-LIFECYCLE.md` §3 records why the obvious fix — deleting the provision from the
middleware — was reverted: the provision was the only discharge point for the endpoint requirement the whole API is
typed against, so every handler test failed to typecheck.

## 3. Fix

The middleware is split along the seam the report proposed, without re-typing the handlers:

- `SessionLocationMiddleware` now only resolves the session and compares the caller with the session's project. It
  provides the resolved session (`SessionAccess`) and nothing that builds a graph.
- `SessionInstanceMiddleware` provides `LocationServices`. It runs the same authorized-session resolution, reusing
  `SessionAccess` when a route declares both, so instance services cannot be reached without the authorization check.
- `packages/protocol/src/groups/session.ts` and `groups/permission.ts` declare the instance middleware on the routes
  that use instance services. These routes are access-only, because their handlers need no instance service:
  `session.list`, `session.get`, `session.message`, `session.inbox.list`, `session.stats`, `session.context`.
- `makeSessionGroup`, `makeApi`, `makeDefaultApi`, `Api` and the generated-client shape carry the extra middleware
  pair as two more generic parameters.

C2/C3 disappear with C1: a read no longer starts a build, so there is no second acquisition to duplicate. The retry
tests that assert a failed build is retried exactly once (`configured == ["healthy", "retry"]`) now pass unchanged —
no test was modified.

### Modified source files

```
packages/server/src/middleware/session-location.ts   split into access + instance middleware
packages/server/src/api.ts                           register both middleware identities
packages/server/src/routes.ts                        provide sessionInstanceLayer
packages/protocol/src/api.ts                         thread the access/instance generic pair
packages/protocol/src/client.ts                      generated-client middleware identity
packages/protocol/src/groups/session.ts             per-endpoint middleware placement
packages/protocol/src/groups/permission.ts          instance middleware for permission routes
```

## 4. Verification

| Command | Result |
|---|---|
| `packages/sdk: bun test test/instances.test.ts test/instances-lifecycle.test.ts` | **6 pass, 0 fail** (before: 1 pass, 5 fail) |
| `packages/sdk: bun test` | **39 pass, 0 fail** |
| `packages/protocol: bun test` | **9 pass, 0 fail** |
| `packages/server: bun test` | 150 pass, 14 fail — all 14 reproduce on the unmodified tree (13 in the full-suite baseline, plus `explains how to recover when both OpenAI OAuth callback ports are busy`, which fails identically with the changes stashed) |
| `packages/core` lifecycle/routing/fallback/health/investigation/replay/subagent/requirement/planner files | 84 pass, 1 fail; the failure (`subagent-lifetime` `evict=true`) passes 3/3 when the file runs alone, so it is load-sensitive |
| `bun run check` (repo root, 34 tasks) | **34/34 successful**, no type errors |

The five previously failing tests now passing, unmodified:

- `Promise instances are lazy, share by key and Location, and stay isolated between hosts`
- `Promise instance configuration failure admits nothing, preserves healthy instances, and can be retried`
- `Promise instance plugin setup failure admits nothing, preserves healthy instances, and can be retried`
- `Promise instances reconstruct callbacks for persisted Sessions only on a cold prompt`
- `Promise instance plugin ID collisions reject admission and reconstruct on retry`

## 5. Duplicate AI request comparison (§14)

Measured on this branch with `TestLLM` at the provider boundary, in all three `subagent-lifetime` scenarios
(child completed with and without location eviction, child cancelled). Every scenario produced **exactly 2**
provider requests:

| # | Request |
|---|---|
| 1 | child prompt — `[working directory changed to …]`, `Review the fixture` |
| 2 | parent — `<subagent sessionID="ses_…" state="completed">` |

No request carried the requirement-analyst preamble (`You are analysing one software request…`) or the
decomposer preamble. The earlier 8 → 2 result therefore still holds on the current candidate: the four analysis
calls and the two decomposition calls are gone, and the two calls that remain are the ones the workflow needs.
The trace came from a temporary copy of the test that logged the recorded requests; the copy was deleted and no
committed test was changed.

## 6. What was not executed

Recorded so this package is not mistaken for a full acceptance run:

- **Stress programme (§26)** — 0 of 390 iterations. No deterministic-provider loop was written.
- **Real application verification (§27)** — no desktop application was launched; no screenshots were captured.
- **Packaged Windows build / packaged smoke tests (AT-48)** — not executed.
- **macOS (AT-49, §30)** — no host; blocked.
- **Live-provider fallback and health runs** — not executed; no paid requests were generated.
- **GitHub Actions** — the account-level failure noted in earlier packages still applies (jobs fail with zero
  steps in ~2 s), so CI provided no signal for this branch either.

The remaining AG items that already have suites (routing, fallback, provider health, investigation, replay,
planning, permissions, subagent) were re-run rather than re-implemented; no defect surfaced in them on this
branch. Agent Management UI, routing decisions, Task Replay, self-review and autonomous investigation were **not**
inspected in a running application in this package.
