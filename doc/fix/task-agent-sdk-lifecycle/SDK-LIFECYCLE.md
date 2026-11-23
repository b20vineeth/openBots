# SDK instance lifecycle — WP-R04

Branch `fix/OB-task-sdk-lifecycle`, base `origin/main@35f28a08`. Host Windows 10.0.26300 x64, Bun 1.4.4.
Captured 2026-11-22.

**Result: NOT FIXED in WP-R04 — fixed in WP-R09E.** Three defects are confirmed by reproduction and fully diagnosed, and
the fix requires a change to how the server's session middleware provisions instance services. An attempt was made and
reverted because it broke the request-scoped requirement typing the server is built on. Details below.

WP-R09E split the middleware into access and instance halves instead of removing the provision, which keeps the typing
intact; the five failures listed here now pass unchanged on `fix/OB-agent-sdk`. See `R09E-REPORT.md` §3.

## 1. Reproduction

```
packages/sdk: bun test test/instances.test.ts test/instances-lifecycle.test.ts
→ 1 pass, 5 fail
```

| Test | Failure |
| --- | --- |
| `Promise instances are lazy, share by key and Location…` | `configured` is non-empty after `sessions.get`, `sessions.list`, `message.list`, `sessions.context`, `sessions.inbox.list`; expected `[]` |
| `Promise instance configuration failure admits nothing…` | `configured` = `["healthy","retry","retry"]` after one failed admission; expected `["healthy","retry"]` |
| `… plugin setup failure …` | same trace shape |
| `… reconstruct callbacks for persisted Sessions only on a cold prompt` | configuration runs on reads before the cold prompt |
| `… plugin ID collisions reject admission and reconstruct on retry` | instance acquired for a read that needs no instance |

## 2. Root causes (each confirmed, not inferred)

**C1 — the session middleware acquires an instance for every session route.**
`packages/server/src/middleware/session-location.ts` ends with

```ts
return yield* effect.pipe(instances.provide(session), locationErrors)
```

and nearly every endpoint in `packages/protocol/src/groups/session.ts` declares that middleware, including
`session.get`. Its declared contract is `{ provides: LocationServices }`, so the endpoint's type requires the instance
services; providing them builds the instance layer, and `configure` runs. Reads that never touch an instance service pay
for one anyway.

**C2 — a failed build is attempted twice for one admission.**
Instrumenting the build:

```
console.error("R04CONFIGURE", input.key, new Error().stack)
```

produced three calls in the configuration-failure test: `healthy` once, then `retry` **twice** from the same build
function. `LayerMap` memoizes successful layers but not failures, so the middleware's acquisition and Core's own
acquisition (`packages/core/src/session/prompt.ts` → `instances.provide(request.session)`) both build. On success the
second hit returns the memoized layer and nobody notices; on failure the entry was invalidated and the second
acquisition re-runs `configure`.

**C3 — a failed attempt leaves no deduplication point.**
`Layer.tapCause(() => instances.invalidate(input)…)` clears the failed entry immediately, so there is nothing for the
second acquisition to join.

## 3. The attempted fix, and why it was reverted

Removing the provision from the middleware and letting handlers acquire instance services themselves:

```ts
export class SessionLocationMiddleware extends HttpApiMiddleware.Service<SessionLocationMiddleware, {}>()(…)
…
return yield* effect.pipe(locationErrors)
```

`bun check --no-script -b` in `packages/server` then reported `Request<"Requires", Service>` on essentially every
handler test — the middleware's provision is the sole discharge point for the endpoint requirements the whole API is
typed against (the server's tests, `packages/sdk/src/internal/host.ts` and the embedded request-services wiring all
depend on it). Fixing it properly means splitting one middleware into "validate + authorize" and "provision", then
re-typing every session endpoint and its handler; that is an architectural change to instance ownership, not a defect
patch, and it must be reviewed on its own. The change was reverted; `git status` is clean for `packages/server`.

## 4. Proposed design for the follow-up

1. `SessionAccessMiddleware` — resolves the session and enforces `ServerAuth.allowsProject`, provides nothing. Runs on
   every session route, so the authorization rule is unchanged.
2. `SessionInstanceMiddleware` — provides `LocationServices`, declaring `SessionAccessMiddleware` as a requirement so it
   cannot be used without the access check.
3. Endpoints that touch instance services (`session.permission.list`, `session.form.*`, prompt/exec/abort and the other
   instance-scoped ones) declare the second middleware; pure reads declare only the first.
4. `SdkInstances.layer` memoizes a failed build per key until the next explicit acquisition outside that request, which
   removes C2/C3 without caching a failure across requests (the retry test expects a second `configure`).

Until that lands, the five SDK failures stay open and the branch must not be described as SDK-stable.

## 5. What is verified about the SDK

- `instances-lifecycle.test.ts`: `a cancelled borrower cannot strand a later failed instance construction` — **pass**;
  cancellation releases the acquired resources and a later failure is not stranded.
- The SDK's own contract surfaces (`contract-identity`, `transport`, `promise`, `worktree`) were not re-run.
