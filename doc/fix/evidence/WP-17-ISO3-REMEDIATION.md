# WP-17.FIX-ISO3 — Cross-project session ownership enforcement (B-3 / D-WP17-7)

**Date:** 2026-10-28
**Repository:** `D:\app\proj\opencode-dev`
**Branch / HEAD:** `main` / `2e70336`, working tree dirty (132 entries, the earlier WP-03/04/09/17 work plus this
task). Nothing was staged, reverted, stashed or cleaned; no branch changed.
**Status:** **BLOCKED** — the vulnerability is confirmed and reproduced, but the server has **no
caller-to-project authorization boundary** to enforce against. Fixing it requires a decision on a new
authorization model (D-WP17-7), not a bounded code change.
**ISO-3:** **OPEN** · **B-3:** **BLOCKED** · **WP-17:** IN PROGRESS

---

## 1. Objective, and why this stops here

The task asked for the smallest fix that stops one authenticated client from reading, modifying, deleting or
executing another project's session by UUID. Its own Step 1 sets the condition for proceeding:

> *"If the application has no reliable caller-to-project authorization boundary, STOP and report BLOCKED with a
> minimal design recommendation. Do not invent one."*

That condition is met. The server authenticates **one** credential for **the whole server** — a shared
password or a pairing-issued session token derived from it — and every project lives in that one store. No
request carries a project claim, so there is nothing server-side to compare a session's owner against. The
only per-request project signal is the client-supplied `location`/`x-opencode-directory`, which the task
(§Step 1 "Important") and the codebase both treat as *placement*, not authorization.

Confirmed reproduction is in §3, the exact source of the gap in §2, and the design that would create the
missing boundary in §8. No production file was changed.

---

## 2. Root cause

### 2.1 Where the session is resolved (the missing check)

[`packages/server/src/middleware/session-location.ts:22-26`](../../../packages/server/src/middleware/session-location.ts#L22-L26):

```ts
return SessionLocationMiddleware.of((effect) =>
  Effect.gen(function* () {
    const route = yield* HttpRouter.RouteContext
    const session = yield* sessionInfo(sessions, route.params.sessionID)   // trusted lookup
    return yield* effect.pipe(instances.provide(session), locationErrors)  // no owner comparison
  }),
)
```

The middleware does the right lookup — the session is read from the store, never from the request — and then
binds the request to **that session's own location**. It never asks *who is calling* and never compares
`session.projectID` with anything. `sessionInfo` also answers `SessionNotFoundError` for unknown ids
([`packages/server/src/location.ts`](../../../packages/server/src/location.ts)), so a missing session fails
closed; a **known** session fails open, for any caller.

### 2.2 Why there is nothing to compare against

[`packages/server/src/auth.ts:33-36`](../../../packages/server/src/auth.ts#L33-L36):

```ts
export function authorized(credentials: DecodedCredentials, config: Info) {
  if (Option.isNone(config.password) || credentials.username !== config.username) return false
  return password === config.password.value || verifySession(password, config)
}
```

`authorized` is a binary server-wide gate. `issueSession` (auth.ts:40) signs only `expires`; `ServerPairing`
([`packages/server/src/pairing.ts`](../../../packages/server/src/pairing.ts)) stores a bare one-time code in a
`Cache` and has no scope field. The Authorization middleware
([`packages/server/src/middleware/authorization.ts:95`](../../../packages/server/src/middleware/authorization.ts#L95))
therefore admits the caller for every route with no identity beyond "holds the server credential".

`Session.Info.projectID` (schema `session.ts:40`, column `session_v2.project_id`, sql.ts:29) is authoritative
**ownership** data. So the resource side of the comparison exists; only the caller side does not.

### 2.3 What this is not

This is **not** an authentication bypass: an unauthenticated client still gets 401 and writes nothing
(verified in `packages/server/test/isolation.test.ts`, and re-run below). It is an **authorization** gap: one
credential is indistinguishable from another, so "project A client" and "project B client" are the same
principal. Enforcing against the request's `location` would only compare a client-supplied value with itself
and is explicitly *not* a fix.

---

## 3. Reproduction (pre-fix, isolated fixture)

Harness: real `ServerFetch` graph (`createRoutes` + HttpApi + `SessionLocationMiddleware`), in-memory database,
two temporary directories as two projects, **one** password credential used for every request. Throwaway file
under `.tmp` / `packages/server/test/iso3-probe.tmp.test.ts`, run and deleted; no fixture was added to the
suite because a passing suite must not pin "cross-project access is allowed".

Projects were distinct (`projectID` differs). All requests below used the same authenticated caller; the
`claiming …` label is the directory the request named, i.e. the only thing the caller controls.

| Operation on **Session B** (project beta) | claiming alpha | claiming beta |
| --- | --- | --- |
| `GET /api/session/:B` (details) | **200** | **200** |
| `GET /api/session/:B/context` (messages) | **200** | **200** |
| `GET /api/session/:B/inbox` | **200** | **200** |
| `GET /api/session/:B/background` | 404 (no background work — same from both) | 404 |
| `PATCH /api/session/:B` `{title:"hijacked"}` | **204** → title became **"hijacked"** | — |
| `POST /api/session/:B/interrupt` | **200** (idle no-op, accepted) | — |
| `POST /api/session/:B/view` | 400 `InvalidRequestError` (payload shape, not a denial) | — |
| `DELETE /api/session/:B` | **204** → next `GET` = **404 `SessionNotFoundError`** | — |

Session A (project alpha) was **unchanged** by all of it (`200`, title `"alpha session"`), which shows the
damage is confined to whatever UUID the caller names — a full read/modify/delete primitive across projects
with a single credential.

This is the same behaviour WP-17.05 pinned deliberately: `isolation.test.ts` "a session keeps the placement it
was created with, whatever location asks" asserts `foreignRead.status === 200` and that the foreign `PATCH`
returns 204. That test is correct about placement and is **not** evidence of isolation.

---

## 4. Trusted authorization context (what actually exists)

| Candidate | Trusted? | Carries a project? | Verdict |
| --- | --- | --- | --- |
| Server password (`ServerAuth.Config`) | yes | **no** | server-wide admin credential |
| Pairing token / session cookie (`issueSession`) | yes (HMAC over the password) | **no** | same principal as the password; used by browsers and paired devices |
| `x-opencode-directory` / `?location[directory]` | no — client-supplied | yes, but untrusted | placement only; the task forbids using it as authorization |
| `?project=`, `?directory=` on `session.list` | no | yes, untrusted | a *filter*, not a boundary ("listing is scoped by the filter, not by the requesting location") |
| `Session.Info.projectID` (store) | yes | yes | **ownership of the resource** — usable as the comparison's left-hand side |
| `Instance` per location | yes | yes | execution placement, not caller identity |

Net: the trusted caller side of any comparison does not exist in this codebase.

---

## 5. Source changes

**None.** No production file, protocol, schema, generated client, dependency or test was changed by this task.
The reproduction fixture was throwaway and is deleted (`git status --porcelain` is 132 entries, as before).

---

## 6. Endpoint coverage matrix

27 session paths are registered in `packages/protocol/src/groups/session.ts`; 20 handlers are bound to
`SessionLocationMiddleware`. Every session-scoped path resolves the session through that one middleware, so
they share the same missing comparison — the table records how each was classified, not a claim of individual
exploitation.

| # | Endpoint | Protection today | ISO-3 status |
| --- | --- | --- | --- |
| 1 | `GET /api/session/:id` (details) | credential only | **GAP FOUND** (exercised, 200) |
| 2 | `GET /api/session/:id/context` (messages/context) | credential only | **GAP FOUND** (exercised, 200) |
| 3 | `GET /api/session/:id/inbox` (+ cancel/change) | credential only | **GAP FOUND** (exercised, 200) |
| 4 | `PATCH /api/session/:id` (metadata) | credential only | **GAP FOUND** (exercised, 204, title changed) |
| 5 | `DELETE /api/session/:id` | credential only | **GAP FOUND** (exercised, 204, row gone) |
| 6 | `POST /api/session/:id/interrupt` | credential only | **GAP FOUND** (exercised, 200) |
| 7 | `POST /api/session/:id/view` | credential only | **GAP FOUND** (same middleware; 400 was payload shape) |
| 8 | `GET /api/session/:id/background` | credential only | **GAP FOUND** (same middleware; 404 = no work) |
| 9–20 | `/agent`, `/model`, `/command`, `/prompt`, `/generate`, `/compact`, `/fork`, `/move`, `/revert`, `/revert/stage`, `/revert/commit`, `/synthetic`, `/shell`, `/diff`, `/environment`, `/form`, `/form/:formID`, `/form/:formID/reply`, `/message/:messageID` | credential only | **GAP FOUND (not individually exercised)** — same middleware, same absent comparison; no per-endpoint denial path exists to exercise |
| 21–22 | `GET/POST /api/session`, `GET /api/session/active` | credential only, filter-scoped | **GAP FOUND** — unfiltered list spans the whole store (recorded contract); `/active` is not session-ID addressed |
| 23 | `GET /api/event` (event feed) | credential only | **GAP FOUND (related)** — server-wide subscription; a scoped fix must filter it too |
| 24 | shells (`/api/session/:id/shell`, shell list/remove) | session middleware for the session-scoped half | **GAP FOUND (related)** — inherits the session check, so it inherits the gap |
| 25 | PTY / persistent PTY | ticket + credential; **no session association** on `Pty.Info` | **NOT APPLICABLE** to ISO-3 (cannot be addressed by session ID) |
| 26 | session-linked jobs | job metadata, no session isolation | **NOT VERIFIED** (out of scope for this blocked task) |
| 27 | files / attachments | location-scoped by path, not by project | **NOT APPLICABLE** to ISO-3 (no session-ID path) |
| 28 | session move / fork across locations | credential only | **GAP FOUND** — a legitimate cross-project operation today; a scoped model must decide whether it needs the admin credential |

---

## 7. Verification performed

| Check | Command | Result |
| --- | --- | --- |
| Existing isolation baseline | `cd packages/server && bun test ./test/isolation.test.ts` | **5 pass, 0 fail** (36 assertions) — including the case that *asserts* the foreign read is served (200) |
| ISO-3 reproduction | throwaway `bun test ./test/iso3-probe.tmp.test.ts` | pass — table in §3; fixture deleted afterwards |
| Typecheck | not run | **NOT RUN** — no source file changed, so there is nothing new to typecheck. The package was last verified clean in WP-09.M10 (`1,320 files across 2 projects`) |
| Lint | not run | **NOT RUN** — for the same reason; the working tree's 92 pre-existing findings are unchanged |

**Zero-side-effect tests:** not applicable pre-fix — the point of the reproduction is that the side effects
*do* happen (title rewritten to "hijacked", session deleted, 404 after). They become mandatory acceptance
tests for the fix (§8, item 6).

---

## 8. Minimal design recommendation (D-WP17-7)

The gap cannot be closed in `session-location.ts` alone, because the middleware has no caller claim to read.
The smallest coherent model that creates one, without touching session storage, execution or project
architecture:

1. **Give pairing tokens a project claim.** `ServerPairing.issue({ projectID })` → `issueSession` signs
   `expires.projectID` (HMAC key already exists). The shared password stays an unscoped **admin** credential.
   Nothing else in the auth layer changes.
2. **Enforce in the one place every session route already passes through** —
   `sessionLocationLayer`, after `sessionInfo`: if the credential carries a claim and
   `session.projectID !== claim`, answer `SessionNotFoundError` (404, so existence is not disclosed, which is
   also what unknown IDs already do).
3. **Never derive the claim from the request.** `location`, `x-opencode-directory`, `?project=` and
   `?directory=` stay placement/filters; only the verified token may carry the scope.
4. **Close the side doors in the same change:** filter `GET /api/session` and `GET /api/session/active` by the
   claim, and filter the `/api/event` subscription (or require the admin credential for the unscoped feed).
   Otherwise the boundary is bypassed by reading the store or the stream instead of the session.
5. **Decide the admin cases explicitly:** `session.move` across projects, session import/export and the
   desktop's own multi-project use would need the admin credential under this model. That is a product
   decision, not an implementation detail.
6. **Acceptance (all mandatory, none currently possible):** foreign read/messages/patch/delete/interrupt
   refused with 404; same-project operations unaffected; forged `location`/`project` never widens scope;
   protected state byte-identical after each denial; no execution started; the list and event feed filtered;
   the existing `isolation.test.ts` placement cases updated to the new expected statuses with the reason
   recorded.

**Effort:** roughly 1–2 days including tests — but it changes the pairing/auth contract, so it needs approval
before code.

**Alternative (larger, boundary by construction):** one server process per project root, so there is no
shared store to reach across. That removes the vulnerability class without a token model, at the cost of a
process per project and a client that multiplexes servers.

**Not recommended:** comparing the session's project with the request's `location`. Both are values the caller
can choose or that merely describe placement; it would look like a fix and block nothing.

---

## 9. Remaining limitations

1. **No fix, so ISO-3 stays open.** Every session-scoped route remains reachable by any holder of the server
   credential, as reproduced in §3.
2. **Threat model matters for severity.** A single-user local server binds to loopback and the credential
   never leaves the machine, so the practical exposure is low; a server bound to a LAN address, or one whose
   pairing link is used by a second device, makes the gap real. That distinction belongs in the decision.
3. **19 endpoints were classified, not individually exercised** (§6 rows 9–20). They share the middleware and
   have no denial path today, so there is nothing further to observe until the boundary exists.
4. **Jobs and the event feed were not exhaustively audited** (rows 26 and 23) — recorded as `NOT VERIFIED`
   rather than claimed clean.
5. **One host, one package.** Windows 11, Bun `1.4.4`; no packaged build, no Electron run (not needed for a
   blocked authorization task).

---

## 10. Verdict

**ISO-3 is NOT resolved.** The reported vulnerability is real, is reproduced end to end on the real HTTP
middleware and handlers, and is *not* a bounded defect: the fix needs a caller-to-project identity that this
server does not have. B-3 stays **BLOCKED** on **D-WP17-7**, and WP-17 stays IN PROGRESS with its other
blockers (FL-1 determinism, the missing per-case mutation record, S-1 credential-in-log) untouched.

Preserved: no production change, no test added or altered, no dependency, no decision silently taken. The
only artifacts are this document and the WP-17/timeline status lines.
