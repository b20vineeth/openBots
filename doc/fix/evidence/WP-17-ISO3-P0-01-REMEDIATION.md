# WP-17-ISO3-P0-01 — Cross-Project Enumeration and Event Authorization

**IMPLEMENTATION: COMPLETE for the four covered surfaces.** `session.list`, `session.active`,
`session.log` and `/api/event` now compare the verified caller's project scope on the server before
any record, count, cursor, log line or event is produced. **Two adjacent enumeration surfaces found
during the inventory are NOT closed** (`/api/task`, `/api/experimental/session/stats`, findings
P0-01-A and P0-01-B) and the owner credential is still reachable by any local process (D-WP17-9), so
the release blocker stays open — see §7.

No UI, protocol declaration, generated client, schema, migration, dependency, session-move policy,
pairing or MCP change.

## A. Initial state

| Item | Value |
| --- | --- |
| Branch | `main` |
| HEAD | `de084ea chnages` (unchanged at the end of this package) |
| Runtime | Bun `1.4.4`, Windows 11 |
| Prerequisite — caller identity | **PRESENT.** `ServerAuth.Principal` (`local-owner` \| `paired-device` with signed `prj` claim), `ServerAuth.RequestAuthorization` per request (`packages/server/src/middleware/authorization.ts`), v2 claim codec (WP-17-ISO3-02A) |
| Prerequisite — project/session authorization | **PRESENT.** `ServerAuth.allowsProject`, `sessionLocationLayer`, `formLocationLayer`, project handlers (WP-PROJECT-MULTIROOT-06); D-WP17-7 approved 2026-10-29 |
| Prerequisite — revocation | **ABSENT** (Q-1 open: no per-credential registry). Scoped credentials expire by signed `exp` only |
| Modified before this package | 21 tracked paths from WP-PROJECT-MULTIROOT 02–07 (`packages/app/src/project-first/*`, `packages/app/src/settings/workspaces/*`, `packages/core/src/session/move.ts`, `packages/protocol/src/groups/session.ts`, `packages/server/src/{auth,routes}.ts`, `packages/server/src/handlers/{project,session}.ts`, `packages/server/src/middleware/{form,session}-location.ts`, `packages/core/test/{project-folders,session-move}.test.ts`) |
| Untracked before this package | 7 `WP-PROJECT-MULTIROOT-0*-*.md` evidence docs, `packages/app/src/project-first/collapse-context.tsx`, `packages/app/src/settings/workspaces/folder-availability.ts`, `packages/server/test/project-scope.test.ts` |
| Concurrent work | HEAD stayed at `de084ea`. One unrelated working-tree edit appeared during the run — `packages/app/src/shell/shell.tsx` (sidebar-collapse provider) — which belongs to the in-progress project-first work, not to this package; it was inspected, left untouched, and is not part of any result below. Every pre-existing modification and untracked file was preserved; nothing was reset, stashed, cleaned, committed, pushed or switched |

The earlier record (`WP-PROJECT-MULTIROOT-06-REMEDIATION.md` §6) named exactly this residue: 29
session endpoints, form routes and project routes were scoped, while the four store-spanning
surfaces still answered a scoped credential without a comparison.

## B. Root-cause analysis

| Surface | Handler (today) | Authorization before this change | Gap |
| --- | --- | --- | --- |
| `GET /api/session` (`session.list`) | `handlers/session.ts` → `Session.list` → `SessionStore.list`/`count` | credential only; the declaration carries no session middleware, and `?project=`/`?directory=`/`?projectV2=` are caller filters | the query spanned the whole `session_v2` table, so a scoped credential received every project's IDs, titles, paths, `total` and cursors |
| `GET /api/session/active` (`session.active`) | `handlers/session.ts` → `Session.active` → run coordinator | credential only | returned the set of every session this process is draining, with no ownership comparison |
| `GET /api/experimental/session/:id/log` (`session.log`) | `handlers/session.ts` → `Session.log` → `Bus.log` | **none beyond the credential** — the endpoint is the one session route that deliberately does not declare `sessionLocationMiddleware` (the SSE-failure test serves that same declaration) | a foreign session's durable log was streamed to any authenticated caller |
| `GET /api/event` (`event.subscribe`) | `handlers/event.ts` → `EventFeed` | credential only | one global `Bus` subscription encoded and fanned out every public event to every subscriber: foreign session IDs, titles, message text, tool output, project IDs and paths |

Secondary causes:

- **No enumeration predicate existed.** `allowsProject` answered a yes/no for one already-resolved
  resource; nothing turned a principal into a query filter or a set of readable projects.
- **Counts and cursors were computed from the same unscoped WHERE clause.** `Session.list` computes
  `total` with `store.count(filter)`; filtering rows after the fact would have left `total`, cursor
  anchors and page completeness describing the global collection.
- **The event transport had no ownership model.** `EventFeed.publish` rendered one frame and offered
  it to every queue; there was no per-subscriber identity to compare against.

## C. Exact implementation

| File | Change |
| --- | --- |
| `packages/server/src/auth.ts` | `readableProjects(authorization)` — the single scope predicate: `undefined` means every project (owner or open local server), otherwise the signed project set. `allowsProject` is now expressed through it, so the two cannot drift |
| `packages/core/src/session/store.ts` | `ListInput.projectV2IDs` — server-controlled visibility applied as a WHERE condition (`inArray(session_v2.project_v2_id, …)`, `sql\`0\`` for an empty scope, branded at the SQL boundary). Because it is a condition, `list`, `count`, ordering and the cursor anchor all see only readable rows |
| `packages/core/src/session.ts` | `Session.list` accepts `authorizedProjectIDs` and applies it to both the page query and the total. It is **not** part of `ListFilter`, so a cursor cannot carry or restore it; visibility is re-derived per request |
| `packages/server/src/handlers/session.ts` | `session.list` resolves `readableProjects` from `ServerAuth.RequestAuthorization` and passes it inward; `session.active` resolves each active session's project and drops unreadable or unresolvable ones; `session.log` compares `info.projectV2ID` and refuses with `SessionNotFoundError` (the unknown-ID answer) |
| `packages/server/src/event-feed.ts` | `subscribe(caller)` records each subscriber's scope and credential expiry; `publish` resolves the event's project **once per event and only when a scoped subscriber is connected**, then delivers per subscriber. Unattributable events are withheld from scoped callers; an expired scope fails its subscription with `SubscriberExpiredError` |
| `packages/server/src/handlers/event.ts` | passes the verified caller into `feed.subscribe`; the owner/open server passes nothing and keeps the unfiltered feed |
| `packages/server/test/project-scope-enumeration.test.ts` | new — 7 integration cases (§D) |
| `packages/server/test/event-feed.test.ts` | 3 new unit cases for per-subscriber scope, fail-closed attribution and expiry; existing call sites updated to `subscribe()` |

### Enforcement points and strategy

- **Enumeration is a query, not a post-filter.** Visibility is a WHERE condition pushed into
  `SessionStore`, so `total`, `cursor.previous`/`cursor.next` and page contents are all derived from
  the same authorized row set. The caller's request filters are intersected with the scope, so
  `?projectV2=`, `?directory=`, `?project=` can only narrow. A cursor minted by another caller is
  re-scoped on arrival because `authorizedProjectIDs` never comes from the cursor.
- **Active sessions are bounded.** `Session.active` is this process's running drains; ownership is
  resolved with `SessionStore.get` per member at concurrency 8. A session whose project is unknown
  or unreadable is omitted rather than reported.
- **Session logs reuse the session answer.** `session.log` compares the resolved row's
  `projectV2ID` and answers `SessionNotFoundError`, identical to an unknown ID, before the stream is
  created — so no frame, no error detail and no duration difference discloses foreign existence.
- **Events are attributed from stored state, not payload trust.** `EventFeed` reads the session named
  by `data.sessionID` and takes its project from `session_v2`; the payload cannot assert its own
  scope. An event that names no session (global, owner-only, plugin RPC, unclassified) is
  unattributable and therefore withheld from every scoped subscriber — fail closed, no placeholder
  frame, and no subscriber-capacity consumption for withheld events.
- **Owner policy preserved.** `readableProjects` returns `undefined` for `local-owner` and for a
  server with no password, so both keep today's install-wide behaviour; nothing infers ownership from
  `localhost`, a header, a query parameter or a session UUID.
- **Cost.** The owner and the open local server pay nothing: the per-event ownership lookup only runs
  while at least one scoped subscriber is connected. Per-event cost is one primary-key read of
  `session_v2`; no cache was added on purpose, because a stale session→project mapping could deliver
  a foreign event after a session is re-homed.

## D. Security tests

New file: `packages/server/test/project-scope-enumeration.test.ts`. Every case runs against a real
`ServerFetch.make` server over a temporary SQLite database with the real authentication middleware;
credentials are minted through `ServerAuth.issue` exactly as a paired device would present them. Only
`SessionExecution` is replaced (it owns the meaning of "active" and a test cannot start real model
turns); every read surface under test is production code.

Fixture: Project **Alpha** root `…/frontend`, Project **Beta** root `…/backend`, sessions `A1…A3`
and `B1…B3` created in the interleaved order `A1, B1, A2, B2, A3, B3`.

| # | Case | Expected / asserted |
| --- | --- | --- |
| T01/T03 | "lists only the authorized project's sessions, with authorized totals and pagination" | Alpha credential sees `A1..A3` only, `total` 3; no Beta ID, title (`beta `) or path (`backend`) in the serialized body; interleaved global ordering leaves no foreign gap |
| T02 | same case, page size 2 | page 1 = 2 authorized rows, page 2 = 1, `total` 3 on both, third page empty with `total` 3, cursor-anchor continuity |
| T08 / cursor isolation | same case + "a forged project selection cannot widen the authorized scope" | an owner-minted cursor used by a scoped caller still yields 3 authorized rows; `?projectV2=<Beta>` → empty page, `total` 0; `?directory=<backend>` → empty page, `total` 0; cursor base64 does not contain Beta session IDs |
| T04 | "reports only the authorized project's active sessions" | active set `{A1, B1}` → Alpha sees `[A1]`, Beta sees `[B1]`, owner sees both |
| T05 | "serves a session's own log and refuses a foreign session's log" | foreign log → 404 `SessionNotFoundError` (same tag as an unknown ID); own log → 200 `text/event-stream` with its own session ID and no foreign ID; owner still reads the foreign log |
| T06 | "delivers only the authorized project's events to a scoped subscriber" | three concurrent subscriptions (Alpha, Beta, owner); Beta's `session.created` is published **first**, so its absence from Alpha's stream is ordering, not luck; Alpha sees only `A1`, Beta only `B1`, owner sees Beta's event |
| T10 | "refuses a missing, invalid or expired credential on every covered surface" | `401` for no credential, a foreign-signed v2 token, an expired scoped token and a wrong password on `/api/session`, `/api/session/active`, `/api/event` and `session.log` |
| T12 | "a credential whose project holds no sessions sees an empty authorized view" | list `[]` + `total` 0, active `{data:{}}`, event stream connects but carries no project data |

Unit cases added to `packages/server/test/event-feed.test.ts`:

| Case | Asserts |
| --- | --- |
| "delivers an event only to the scoped subscriber whose project owns it" | `ses_a` reaches `prj_a` only, `ses_b` reaches `prj_b` only, owner receives both in order |
| "withholds an event it cannot attribute from a scoped subscriber" | an event with no resolvable project is delivered to the owner and queued for nobody else (T15) |
| "ends a subscription whose scoped credential has expired" | stream fails with `EventFeed.SubscriberExpiredError` instead of continuing with stale privilege |

### Negative control (previously vulnerable behaviour)

Enforcement was temporarily removed in all three handlers (`session.list` scope argument,
`session.active` filter, `session.log` comparison, `feed.subscribe(caller)`) and the new suite was
rerun:

```
(fail) lists only the authorized project's sessions, with authorized totals and pagination
(fail) a forged project selection cannot widen the authorized scope
(fail) reports only the authorized project's active sessions
(fail) serves a session's own log and refuses a foreign session's log
(fail) delivers only the authorized project's events to a scoped subscriber
(pass) refuses a missing, invalid or expired credential on every covered surface
(fail) a credential whose project holds no sessions sees an empty authorized view
 1 pass / 6 fail
```

The authentication case legitimately still passes — it tests the credential gate, not authorization.
The production files were then restored from byte-identical copies and the suite was rerun green.

### Commands and results

| Command | Exit | Result |
| --- | --- | --- |
| `cd packages/core && bun typecheck` | 0 | 1,703 files, no type errors |
| `cd packages/server && bun typecheck` | 0 | 1,326 files, no type errors |
| `cd packages/server && bun test ./test/auth.test.ts ./test/authorization.test.ts ./test/isolation.test.ts ./test/project-scope.test.ts ./test/event-feed.test.ts ./test/sse-failure.test.ts` (before the change) | 0 | 29 pass / 0 fail |
| `cd packages/server && bun test ./test/project-scope-enumeration.test.ts` | 0 | **7 pass / 0 fail**, 108 assertions |
| same suite with enforcement removed (negative control) | 1 | 1 pass / 6 fail |
| `cd packages/server && bun test ./test/auth.test.ts ./test/authorization.test.ts ./test/isolation.test.ts ./test/project-scope.test.ts ./test/project-scope-enumeration.test.ts ./test/event-feed.test.ts ./test/sse-failure.test.ts ./test/process.test.ts ./test/fetch.test.ts ./test/task.test.ts` (final state) | 0 | **58 pass / 0 fail**, 523 assertions, 10 files, 17.2 s (an earlier run of the same set plus `handler-policy.test.ts` was 60 pass / 529 assertions) |
| `cd packages/core && bun test test/session-list.test.ts test/session-store.test.ts` | 0 | 6 pass / 0 fail |
| `bunx oxlint` on the 6 changed sources + 2 test files | 0 | 0 warnings, 0 errors |
| `bun run check` (repo root) | not run | known pre-existing failure at `@openbots/cli#typecheck` from the OpenTunnel removal (recorded in WP-PROJECT-MULTIROOT-06 §7); package-level typechecks above are the focused substitute |

## E. Regression verification

| Contract | Evidence |
| --- | --- |
| Owner workflows unchanged | `isolation.test.ts` (unfiltered list still spans the store for the open server; placement fidelity), `project-scope.test.ts` (owner still reaches every session/project and may move), new suite's owner assertions (list `total` 6, both active sessions, foreign log readable, owner event stream unfiltered) |
| Session API compatibility | No protocol change: `SessionsQuery`, response shape (`data`/`total`/`cursor`) and the `session.log` SSE contract are untouched, so the generated client is unchanged and `bun run generate` was not required |
| Pagination and ordering | `session-list.test.ts` and `session-store.test.ts` pass unchanged (paging in both directions, default limit, invalid cursor) |
| Session log transport | `sse-failure.test.ts` passes unchanged — the reserved SSE failure event still encodes, and the new check runs before the stream exists |
| Event consumer contract | `event-feed.test.ts` original 6 cases pass unchanged (single encode per event, per-subscriber overflow, internal-event filtering, encoding-failure disconnect); the frame format is byte-identical |
| Task Center projection | `task.test.ts` (4 cases) passes with the `SessionStore` signature change |
| Multi-root / move / settings | No file in that package was touched; `packages/core/test/session-move.test.ts` behaviour is unchanged |

## F. Remaining limitations and findings

1. **P0-01-A — `GET /api/task` (HIGH, OPEN, source-level).** `handlers/task.ts` seeds
   `TaskProjection` from `store.list({ limit: 100, order: "desc", archived: false })` with no scope
   and answers `projection.snapshot` unfiltered; `Task.Row` carries `projectV2ID`, session IDs and
   titles. A scoped caller can therefore enumerate completed sessions of other projects through the
   Task Center. Not reproduced at runtime because a row only exists for a session that reached an
   outcome, which a read-only test fixture cannot fabricate. A correct fix filters the snapshot per
   caller (bounded rows, no N+1 lookups) — that is a WP-09 contract change, outside this package.
2. **P0-01-B — `GET /api/experimental/session/stats` (MEDIUM, OPEN, source-level).**
   `SessionStats.get` accepts a client-supplied `project` (v1) and otherwise aggregates every
   session; a scoped caller can read counts, usage and tool reliability across projects. Not changed
   here: it is an aggregate/statistics contract, not one of the four covered surfaces.
3. **Revocation is expiry-only (T11 BLOCKED).** A subscription's scope is fixed when it is
   established and its signed `exp` is enforced at delivery; there is no per-credential revocation
   registry (Q-1 open), so an authorization *change* during a live subscription is not observed. The
   documented policy is expiry-bounded subscriptions plus a reconnect that re-authenticates. No
   mechanism was invented for this package.
4. **Owner credential reach (D-WP17-9, HIGH, unchanged).** Any local process that can read the
   owner secret reaches every project, so P0-01's release blocker is only partly about route scope.
   `readableProjects` deliberately keeps that principal install-wide.
5. **Cross-project writes are out of scope and unchanged.** `session.create` accepts any
   `projectV2ID` and `session.update` accepts `projectV2ID`, so a scoped caller can still place (or
   re-home) a session into a project it cannot read. Not a disclosure of existing data; D-ISO3-6 and
   the session-move policy were explicitly out of scope for P0-01.
6. **Unclassified events are withheld, not modelled.** Any event type without a session reference —
   including plugin `rpc.*`, TUI, installation, VCS and owner-global events — is invisible to scoped
   callers until it is classified. This is the intended fail-closed direction, but it means a future
   scoped event type must be attributed deliberately.
7. **Not verified.** No packaged Electron run, no live browser subscriber, no 4 GB performance
   measurement. The claim "no measurable owner-path cost" is structural (the ownership lookup is
   skipped when no scoped subscriber exists), not benchmarked.
8. **`session.log` check lives in the handler** rather than `sessionLocationMiddleware`, because the
   endpoint's declaration is served verbatim by `sse-failure.test.ts`, which cannot provide a
   service-providing middleware. The comparison uses the same predicate and the same error, but a
   future route added beside it must not assume the middleware covers it.

## Verdict

P0-01 (the four covered surfaces): **REMEDIATED**, with 7 integration cases and 3 unit cases green,
6 of 7 integration cases proven to fail without the enforcement. Release blocker: **still OPEN** on
P0-01-A, P0-01-B and D-WP17-9.
