# WP-PROJECT-MULTIROOT-06 — Release Blocker Remediation

**IMPLEMENTATION: PARTIAL.** Two of the three P0 findings are now enforced where a project-scoped
credential can reach them, and the third is enforced except for the owner. Release is still **NOT
READY**: the P0 class I reported is "any owner-credential holder reaches any project", and that half
is untouched by design — it is D-WP17-9 (protecting the credential from other local processes),
which the approved decision defers and no code implements.

Phase 05 evidence was checked against source before any edit, and every finding below was
re-confirmed by reading the code or by a test that fails without the fix.

## 1. Repository state

| Item | Value |
| --- | --- |
| Branch | `main` |
| HEAD | `de084ea chnages` |
| Runtime | Bun `1.4.4`, Windows 11 |
| Pre-existing uncommitted | 11 app/core paths + 4 evidence docs + `folder-availability.ts` from Phases 02–05 |
| This phase's paths | §4 |
| Concurrent work | `@openuntnel` removal in `packages/cli` (from `2c90427`), untouched; it is the only failing typecheck task |

No reset, stash, clean, commit, push or branch switch.

## 2. Phase 05 finding inventory, re-verified

| ID | Claim | Re-verified | Root cause |
| --- | --- | --- | --- |
| P0-01 | Session routes compare no caller claim | **yes** — `session-location.ts` resolved by URL ID only; `authorizationLayer` produced a credential, not a project | no comparison existed downstream |
| P0-02 | `session.move` shifts the filesystem boundary across projects | **yes** — `move.ts` accepted any directory; projector rewrote `directory` but not `project_v2_id` | move had no scope input |
| P0-03 | Project V2 roots mutable by any credential holder | **yes** — project handlers had no scope check | same missing comparison |
| P1-01 | No file explorer | **yes** | absent feature |
| P1-02 | MCP advertises one root | **yes** — `roots/list` returns the session location | needs N-4/F5-3 + P0-01 |
| P1-03 | No in-flight revocation | **yes** — new calls re-derive, running work does not | no revocation policy |
| P1-04 | Subagent isolation lacks execution evidence | **yes** | no test |

One correction to Phase 05's own reasoning, found while fixing: **only 18 of 39 session endpoints
declare the session middleware.** The claim that "all session routes share it" (inherited from the
ISO-3 remediation table) was wrong; `session.get`, `remove`, `context`, `message`, `inbox.*`,
`form.*`, `export`, `diff`, `view` were unbound. That is why the first version of the fix passed its
unit tests while `GET /api/session/:id` still returned 200 for a foreign scoped session — a forced
failure in the middleware proved it never ran for that route.

## 3. What was implemented

### 3.1 One scope predicate — `packages/server/src/auth.ts`

```ts
export function allowsProject(authorization: AuthorizationContext | undefined, projectID: string | undefined)
```

The owner may act on any project (it is one install-wide principal); a paired device only on the
project its signed `prj` claim names, and on nothing when the resource belongs to no project. An
absent context means the server has no password, the open local server this codebase already
supports, and it stays exactly as permissive as before.

This is the piece Phase 02A could not supply: it issued and verified scoped credentials, but nothing
compared them to the resource.

### 3.2 Session scope enforcement — P0-01

- `packages/server/src/middleware/session-location.ts` — after resolving the session, compares
  `session.projectV2ID` against the caller and fails with **`SessionNotFoundError`**, the same answer
  an unknown ID gives, so a refusal cannot confirm that another project's session exists. The
  principal is read with `requestAuthorization(request, config)` rather than the middleware's service,
  because this middleware can run *inside* the authorization middleware and a scope check that
  silently found nothing would let every request through.
- `packages/server/src/middleware/form-location.ts` — same rule, for the form routes that declare
  their own middleware.
- `packages/protocol/src/groups/session.ts` — the session middleware is now declared on 11 more
  endpoints (`get`, `remove`, `move`, `context`, `diff`, `inbox.list`, `inbox.cancel`, `message`,
  `export`, `view`, …), taking bound coverage from 18 to 29 of 39. `bun run generate` was run from
  `packages/client`; the generated client is unchanged because middleware is server-side.

### 3.3 Session move confinement — P0-02

`packages/core/src/session/move.ts` gained an optional `within` list and a new
`Session.DestinationOutsideProjectError`, checked **before** the destination is stat-ed, so a refused
move cannot report whether a folder it may not reach exists. `handlers/session.ts` passes the
caller's project folders when the caller is a paired device and omits it for the owner.

Core takes the permitted set from its caller instead of resolving a principal itself: core has no
transport, and the transport is where the verified claim lives. The owner keeps its previous
behaviour (TUI relocation, and the missing-folder recovery flow in
`packages/app/src/session/composer/location-missing.tsx`) because the owner's move is an explicit
user action.

### 3.4 Project scope and folder ownership — P0-03

`packages/server/src/handlers/project.ts`: `projectV2.get/update/archive/restore` refuse a foreign
project with `ProjectV2NotFoundError`; `projectV2.list` is filtered to the caller's projects; and
`roots`/`defaultRoot` changes are **owner-only** (`ProjectV2ValidationError`, 400) for a paired
device. Without that last rule the project scope would be advisory: a scoped caller could attach any
directory on the machine to its own project and then read it.

`packages/server/src/routes.ts`: `ProjectRoots.node` is now exposed to handlers, because the move
check reads the caller's authorized folder set from the same resolver the tools use.

## 4. Files changed

| File | Change |
| --- | --- |
| `packages/server/src/auth.ts` | `allowsProject` |
| `packages/server/src/middleware/session-location.ts` | session scope enforcement |
| `packages/server/src/middleware/form-location.ts` | same rule for form routes |
| `packages/server/src/handlers/project.ts` | project scope, owner-only folders |
| `packages/server/src/handlers/session.ts` | scoped move `within` |
| `packages/server/src/routes.ts` | expose `ProjectRoots` |
| `packages/protocol/src/groups/session.ts` | middleware on 11 more endpoints |
| `packages/core/src/session/move.ts` | `within` + `DestinationOutsideProjectError` |
| `packages/server/test/project-scope.test.ts` | new — 4 cases |
| `packages/core/test/session-move.test.ts` | +1 case |

No dependency, schema, migration, UI or generated-client change.

## 5. Regression tests

| Case | Asserts |
| --- | --- |
| own session reachable, foreign session refused | 200 vs 404, and unknown-ID 404 matches the refusal |
| refused delete leaves the row | 404 then owner sees the session |
| form route refuses a foreign session | 404 through the form middleware |
| foreign project unreadable/unrepaintable | 404 on GET and PATCH; victim name unchanged |
| project list is filtered | only the caller's project is listed |
| own project still renameable | 200 |
| folders are owner-only | 400 for the scoped caller, roots unchanged, 200 for the owner |
| move cannot leave the project | 400 to an outside folder, 204 to a subfolder, 204 for the owner anywhere |
| core move boundary | `DestinationOutsideProjectError`, location unchanged, nested move succeeds |

## 6. Verification

| Check | Command | Result |
| --- | --- | --- |
| Server auth/isolation/scope/process/SSE | `bun test ./test/auth.test.ts ./test/authorization.test.ts ./test/isolation.test.ts ./test/project-scope.test.ts ./test/process.test.ts ./test/sse-failure.test.ts` (`packages/server`) | **26 pass / 0 fail**, 279 assertions, exit 0 |
| Core multi-root + containment + search | `bun test test/project-folders.test.ts test/project-folders-security.test.ts test/project-v2-roots.test.ts test/file-access.test.ts test/file-access-escape.test.ts test/tool-search.test.ts` (`packages/core`) | **100 pass / 2 skip / 0 fail**, exit 0 |
| Core move | `bun test test/session-move.test.ts` | **17 pass / 1 skip / 0 fail**, exit 0 |
| App folder model + sidebar | `bun test --conditions=solid … src/settings/workspaces src/project-first` | **53 pass / 0 fail**, exit 0 |
| Edit Project DOM | `bun test --conditions=browser … ./test-browser/project-folders-view.test.tsx` | **11 pass / 0 fail**, exit 0 |
| Typecheck | `bun typecheck` in protocol, core, server, client, app | **144 / 1,703 / 1,325 / 171 / 1,641 files**, all exit 0 |
| Lint (touched files) | `bunx oxlint <10 paths>` | **0 warnings, 0 errors** |
| Canonical check | `bun run check` | lint **PASS**; typecheck **FAIL** at `@openbots/cli#typecheck` (`@opentunnel/client/effect`), unrelated and pre-existing |

**207 passed, 3 skipped, 0 failed.** The skips are the two Windows symlink cases and one
`Session.move` recovery case.

## 7. Finding status after remediation

| ID | Status | Why |
| --- | --- | --- |
| P0-01 | **PARTIALLY FIXED** | 29 session endpoints + form routes + project routes enforce scope. Still credential-only: `session.list` (unfiltered across projects), `session.active`, `/api/event` feed, `session.log` (experimental; excluded because the SSE encoder test serves that declaration and cannot stub a service-providing middleware) |
| P0-02 | **PARTIALLY FIXED** | Refused for project-scoped callers and verified. An owner-credential holder can still move a session anywhere, which is the same population D-WP17-9 is meant to shrink |
| P0-03 | **FIXED** | Scope on read/mutate plus owner-only folder changes, each with a regression test |
| P1-01…P1-04 | **STILL OPEN** | Out of this package's remediation scope; unchanged |
| P2-01…P2-05 | **STILL OPEN** | Unchanged |

Electron runtime: **NOT VERIFIED** (no packaged app launched). 4 GB performance: **NOT VERIFIED**
(no measurement; none claimed).

## 8. Remaining blockers

1. **P0-01 residual** — `session.list`, `session.active`, the event feed, and `session.log` still
   answer a scoped credential without a project comparison. `session.list` needs filtering that keeps
   pagination and `total` correct, which is why it was not done here.
2. **Owner credential** — reachable by any local process that can read it (D-WP17-9). This is what
   keeps P0-01 a release blocker even after every route is scoped.
3. **D-ISO3-6 in full** — refusing cross-project moves *for the owner* needs the explicit transfer
   flow the decision defers.
4. **MCP, file explorer, in-flight revocation, subagent execution evidence** — unchanged P1s.
5. **`@openbots/cli#typecheck`** fails repo-wide from the OpenTunnel removal, so `bun run check`
   cannot pass yet regardless of this work.

## 9. Release recommendation

**NOT READY.** Not because the multi-root feature is wrong — its persistence, UI, ownership,
discovery, search and per-folder approvals all still pass — but because the caller-to-project
boundary is now enforced in most places while the population that matters most (a local process
holding the owner secret) is unchanged, and three session-level read surfaces still lack the check.

The next step is not another multi-root package: it is filtering `session.list`/`active`/event feed
and then D-WP17-9, after which P0-01 can be closed honestly.
