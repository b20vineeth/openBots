# WP-17-ISO3-01 — Project Ownership & Session Authorization Architecture

**Repository:** `D:\app\proj\openbots-dev`
**Date:** 2026-10-29
**Branch / HEAD:** `main` @ `2c904271c442eacaa1e4bb248bf44972bb4da7af` (`refactor: begin OpenTunnel removal and consolidate core workspace & task audit baselines`)
**Working tree on entry:** 54 changed entries (44 modified tracked paths, 10 untracked entries) — all preserved. Nothing was reset, stashed, cleaned, committed, pushed or switched. This document is the only path added.
**Mode:** READ-ONLY INVESTIGATION + ARCHITECTURE DESIGN. No production code, schema, migration, test, dependency or permission changed.
**Platform of the source evidence:** Windows 11 Home `10.0.26300`, Bun `1.4.4`, Electron `44.9.1`, package version `2.1.4`.
**Implementation authorization:** NOT GRANTED.

**AUDIT STATUS: COMPLETE · ISO-3: OPEN · CALLER IDENTITY: MISSING · RECOMMENDED: Option A.**

> Scope note: §17 of the task authorises exactly one artifact. Only this document was created. No planning file, timeline, test, source file or schema was touched, and no WP-17/WP-17A status line was moved.

**Deliverable map** (task §16 item → section): 1→§1 · 2→§2 · 3→§3 · 4→§4 · 5→§5 · 6→§6 · 7→§7 · 8→§8 · 9→§9 · 10→§10 · **11→§12** (the task's own §11 session-move review is §11 here) · 12→§13 · 13→§14 · 14→§15 · 15→§16 · 16→§17 · 17→§18 · 18→§19. §20 records the verification performed and §21 is the final report.

---

## 1. Executive summary

A caller's authority and a session's identity are two different facts, and this server only has the second one.

Every request is authenticated by **one server-wide credential** — the password, or a pairing-issued HMAC token derived from it. That credential names a principal with no project scope: `authorized()` in [`packages/server/src/auth.ts:33`](../../../packages/server/src/auth.ts#L33) returns a boolean, `issueSession()` signs only an expiry ([`auth.ts:40`](../../../packages/server/src/auth.ts#L40)), and pairing codes carry no scope at all ([`packages/server/src/pairing.ts:10`](../../../packages/server/src/pairing.ts#L10)). On the resource side, ownership is fully modelled: `session_v2.project_v2_id` and `session_v2.project_id` are authoritative stored columns, and the project row holds the authorised folder set.

The comparison between those two halves is never made. A session ID in a URL is sufficient to read, mutate, export or delete that session:

- [`packages/server/src/middleware/session-location.ts:25`](../../../packages/server/src/middleware/session-location.ts#L25) resolves the session from `route.params.sessionID` and binds the request to **the session's own location** — no owner comparison exists to make.
- 13 of the 38 session-ID-addressed routes do not even pass through that middleware; their handlers call the global `Session.Service` directly ([`packages/server/src/handlers/session.ts:171`](../../../packages/server/src/handlers/session.ts#L171) `get`, `:190` `remove`, `:282` `move`, `:510` `context`, …).
- Store-wide surfaces bypass session addressing entirely: `GET /api/session` with no filter spans the whole database, `GET /api/session/active` lists every running session, `GET /api/event` streams every event, and `GET /api/project-v2` lists every project.

The existing regression suite **pins this behaviour as the contract**: [`packages/server/test/isolation.test.ts:104`](../../../packages/server/test/isolation.test.ts#L104) asserts that a request naming directory `beta` receives session `alpha` with HTTP 200, `:152` asserts the unfiltered list contains both projects, and `:120` asserts that a `PATCH` from `beta` renames `alpha`'s session. Re-run in this phase: **5 pass / 0 fail**. A passing suite here is evidence of the absence of isolation, not of its presence.

Four things must be said plainly, because they change what "fix" means:

1. **ISO-3 is not an authentication bypass.** An unauthenticated caller still gets 401 and writes nothing.
2. **It is not a free-form UUID guess.** Under the shipped desktop/CLI/TUI model, the only callers that exist already hold the same owner credential — so the practical exposure today is "any process that can read the owner credential", not "any anonymous client with a lucky UUID". The vulnerability becomes a genuine cross-project boundary the moment that credential is shared with a second party (LAN/VPN pairing, a second device, a shared machine account, a remote `--server` client).
3. **R-1 has since been fixed** in this tree — `FileAccess.resolve` now classifies containment on the    canonical target ([`packages/core/src/file-access.ts:142-160`](../../../packages/core/src/file-access.ts#L142-L160)), so the earlier "containment is lexical" statement in WP-17A.05 is outdated. The documented TOCTOU window remains open.
4. **A fix confined to `session-location.ts` cannot work**, because 13 session-ID routes never reach it and the three store-wide surfaces never name a session. This corrects the remediation recommendation recorded in `WP-17-ISO3-REMEDIATION.md` §8.2 ("the one place every session route already passes through") — that premise is false at this HEAD.

The recommended design is **Option A: a request-scoped authorization context**. It creates the missing half (a verified project claim on the credential), keeps stored state as the only source of truth for ownership, is enforced at every route boundary rather than at one middleware, and costs two already-performed indexed lookups per request. Its central, explicit decision is that there is **one owner credential with full scope and any number of scoped credentials with exactly one project**; holding the owner credential is an ownership-of-install property, never a consequence of knowing an identifier.

---

## 2. Current architecture

### 2.1 Verified repository state

| Item | Value |
| --- | --- |
| Branch | `main` |
| HEAD | `2c904271c442eacaa1e4bb248bf44972bb4da7af` |
| Modified | 44 tracked paths (docs, publish/build scripts, `packages/app/src/settings/{shell.tsx,servers/inventory*.ts}`, `packages/core/src/file-access.ts`, four core test files, `bun.lock`, `package.json`) |
| Untracked on entry | 10 entries (`WP-17A-05/06/07/08`, `WP-17-SECURITY-BLOCKER-CLOSURE.md`, `WP-17A-FINAL-HANDOVER.md`, `WP-PAIR-LAN-01B…`, `wp17a06/`, `wp17a08/`, `project-folders-security.test.ts`); this document is the 11th |
| Package version | `2.1.4` across root, `core`, `server`, `protocol`, `schema`, `desktop` |
| Runtime | Bun `1.4.4`, Electron `44.9.1` |

Prior evidence read and reconciled in this phase: `WP-17-CODE-REVIEW.md`, `WP-17A-05.md`, `WP-17A-06.md`, `WP-17A-07-RELEASE-READINESS.md`, `WP-17A-08-REMEDIATION.md`, `WP-17A-PLAN.md`, `MASTER-IMPLEMENTATION-TIMELINE.md`, plus the later closure records `WP-17-ISO3-REMEDIATION.md`, `WP-17-SECURITY-BLOCKER-CLOSURE.md`, `WP-17A-FINAL-HANDOVER.md`.

### 2.2 Request path, as it actually exists

```
Electron renderer (oc://renderer)
  │  fetch() with NO Authorization header                 [VERIFIED] security.ts:62-79
  ▼
Electron main (webRequest.onBeforeSendHeaders)
  │  adds Basic openbots:<sidecar password> only when
  │  frame.parent === null && isRendererUrl(frame.url)    [VERIFIED] security.ts:70-73
  ▼
Sidecar server  http://127.0.0.1:<random port>            [VERIFIED] process.ts:56
  │
  ├─ Authorization middleware: ServerAuth.authorized()    [VERIFIED] middleware/authorization.ts:86-99
  │     one server-wide principal, no project claim
  │
  ├─ Route dispatch (43 session endpoints, 8 project, event, pty, mcp)
  │     ├─ 20 routes → SessionLocationMiddleware → sessionInfo(id) → instances.provide(session)
  │     ├─  5 routes → FormLocationMiddleware    → same, plus a "global" escape hatch
  │     └─ 13 routes → handler → Session.Service (global store) directly
  │
  ├─ Location.Service = session's OWN location (or client-named directory)
  │     ProjectRoots.forSession(sessionID) → session.projectV2ID → project row → roots
  │
  └─ Tool execution (agent): FileAccess.resolve(location.directory ∪ project roots)
        Permission.assert(action, resources, sessionID, agent)
```

The parallel, non-Electron path is the same server:

```
CLI / TUI  --server <url>  +  openbots_PASSWORD                 [VERIFIED] cli/src/services/server-connection.ts:30-40
Browser    /auth/connect/:code → 30-day HMAC cookie/token      [VERIFIED] handlers/server.ts:36, auth.ts:40-44
MCP client /api/experimental/client-mcp?ticket=…               [VERIFIED] middleware/authorization.ts:88-95
```

### 2.3 Data model (authoritative ownership fields)

| Field | Location | Meaning |
| --- | --- | --- |
| `session.id` | `schema/src/session.ts:32` | Session identity; opaque `ses_…` |
| `session.projectID` | `schema/src/session.ts:38` | Legacy `Project.ID`, derived from the directory ([`project.ts`](../../../packages/core/src/project.ts) `resolve`) |
| `session.projectV2ID` | `schema/src/session.ts:39` (optional) | Project used by the project-first UI and by folder authorization |
| `session.location.directory` | `schema/src/session.ts:63` | The session's own working directory — **the effective internal filesystem boundary** |
| `project_v2.roots` / `default_root` | `core/src/project-v2.ts:66-67` | Authorised source folders (association set) |
| `session_v2.project_v2_id` | `core/src/session/sql.ts` | Projected ownership column |

`ProjectRoots.forSession` ([`project-roots.ts:56-72`](../../../packages/core/src/project-roots.ts#L56-L72)) reads the session row, then the project row, and fails closed to `{ projectID: undefined, folders: [] }` when either is missing. That is the correct shape for an authorization boundary — it is simply never consulted by the HTTP layer.

### 2.4 Existing authorization utilities

| Utility | Location | What it authorizes | Scope source |
| --- | --- | --- | --- |
| `ServerAuth.authorized` | `server/src/auth.ts:33` | "Is this a valid credential for this server" | server-wide |
| `Authorization` middleware | `server/src/middleware/authorization.ts:86` | Applies the above to every route except ticketed PTY/MCP and pairing links | server-wide |
| `SessionLocationMiddleware` | `server/src/middleware/session-location.ts:17` | Binds a request to **the session's** instance/location | the session's own row |
| `FormLocationMiddleware` | `server/src/middleware/form-location.ts:22` | Same, plus `sessionID === "global"` bypass | session row or request directory |
| `LocationMiddleware` | `server/src/location.ts:86` | Binds a request to a **client-named** directory | `location[directory]` query or `x-openbots-directory` header |
| `FileAccess` | `core/src/file-access.ts:139` | Target inside `location.directory` / legacy worktree / project root | stored session → project row |
| `Permission.assert` | `core/src/permission.ts` | Tool action against agent + session rules | session row, `location.project.id` |
| `PermissionSaved` | `core/src/permission/saved.ts:78` | Durable approvals keyed by `project_id` | legacy project of the **session's** directory |
| `SidecarCredentials` | `desktop/src/main/service/sidecar-credentials.ts:25` | Attaches the Basic credential to the renderer's own frame only | none (transport shaping) |

There is **no** function anywhere in the tree that compares a credential to a project. `grep` for a project claim returns only filters and placement.

---

## 3. Confirmed root cause

Three independent facts combine; any one of them alone would be survivable.

### 3.1 The caller half of the pair does not exist — **[VERIFIED]**

```ts
// packages/server/src/auth.ts:33-37
export function authorized(credentials: DecodedCredentials, config: Info) {
  if (Option.isNone(config.password) || credentials.username !== config.username) return false
  const password = Redacted.value(credentials.password)
  return password === config.password.value || verifySession(password, config)
}
```

`issueSession` ([`auth.ts:40-44`](../../../packages/server/src/auth.ts#L40-L44)) signs `String(expires)` and nothing else. `ServerPairing.issue` ([`pairing.ts:24`](../../../packages/server/src/pairing.ts#L24)) stores a bare one-time `true` in a 5-minute cache; `consume` returns `boolean`. So a pairing code exchanged for a 30-day token confers the **same principal** as the password (comment at `auth.ts:32` states this explicitly).

The only per-request project signals are `location[directory]` / `x-openbots-directory` ([`location.ts:69-76`](../../../packages/server/src/location.ts#L69-L76)) and the `?project=` / `?directory=` list filters. Both are caller-chosen. Using either as authorization would compare a client-supplied value with itself.

### 3.2 The session is resolved and then trusted — **[VERIFIED]**

```ts
// packages/server/src/middleware/session-location.ts:22-27
const route = yield* HttpRouter.RouteContext
const session = yield* sessionInfo(sessions, route.params.sessionID)
return yield* effect.pipe(instances.provide(session), locationErrors)
```

The lookup itself is correct (store, not request), and an unknown ID yields 404, so the failure is not "trusting a request body". It is that a **known** ID fails open: `instances.provide(session)` adopts the session's own location, so the request inherits exactly the authority it should have had to prove.

### 3.3 The middleware is not a choke point — **[VERIFIED, corrects the earlier record]**

`packages/protocol/src/groups/session.ts` registers **43** endpoints. Of these:

- **38** are session-ID addressed;
- **20** attach `sessionLocationMiddleware` (`fork`, `switchAgent`, `switchModel`, `update`, `prompt`, `command`, `skill`, `synthetic`, `shell`, `compact`, `wait`, `revert.stage`, `revert.clear`, `revert.commit`, `instructions.entry.{list,put,remove}`, `generate`, `interrupt`, `background`);
- **5** attach `formLocationMiddleware` (`form.{list,create,get,reply,cancel}`);
- **13** attach **neither**, and reach the global store directly: `session.get`, `session.remove`, `session.move`, `session.export`, `session.context`, `session.diff`, `session.inbox.{list,cancel,update}`, `session.log`, `session.message`, `session.environment`, `session.view`;
- **5** are not session-addressed at all: `session.list`, `session.stats`, `session.create`, `session.import`, `session.active` — of which `list`, `stats` and `active` are store-wide.

Consequently the prior remediation advice ("enforce in `sessionLocationLayer`, because every session route passes through it") would leave **13 routes plus four store-wide surfaces** unaddressed.

### 3.4 Consequences that are separate findings, not symptoms

| ID | Finding | Evidence | Status |
| --- | --- | --- | --- |
| **ISO3-F1** | No caller-to-project claim exists anywhere in the auth path. | `auth.ts:33-44`, `pairing.ts:10-11,24-31` | VERIFIED |
| **ISO3-F2** | 13 session-ID routes bypass the location middleware and read the global store. | `protocol/groups/session.ts` (counts above); `handlers/session.ts:171,190,282,149,510,523,540,550,560,609,631,197,181` | VERIFIED |
| **ISO3-F3** | Store-wide disclosure and subscription: unfiltered `session.list`, `session.active`, `session.stats`, `/api/event`. | `handlers/session.ts:61,74,162`; `event-feed.ts:48-68` (publish loop) with `handlers/event.ts:11-12` | VERIFIED (pinned by `isolation.test.ts:152`) |
| **ISO3-F4** | The whole project surface is unscoped: `GET /api/project-v2`, `/api/project-v2/:id`, `PATCH`, `archive`/`restore`, legacy `/api/project`. | `protocol/groups/project.ts:19-73`; `handlers/project.ts:31-45` | VERIFIED |
| **ISO3-F5** | Session→project membership is a mutable property of an HTTP call: `PATCH /api/session/:id { projectV2ID }` → `setProjectV2` → `ProjectChanged`. | `protocol/groups/session.ts:305-327`; `handlers/session.ts:263-266`; `core/src/session.ts:508-514` | VERIFIED (bounded, see §11.4) |
| **ISO3-F6** | `session.move` changes the effective filesystem boundary, does not update `projectV2ID`, and validates only the destination's *legacy* project. | `core/src/session/move.ts:69-93`; `core/src/session/projector.ts:483-497` | VERIFIED |
| **ISO3-F7** | `FormLocationMiddleware` bypasses the session row entirely when `sessionID === "global"`, binding to the request's own directory. | `middleware/form-location.ts:26-31` | VERIFIED (deliberate, undocumented escape hatch) |
| **ISO3-F8** | A 5-minute pairing code mints a 30-day token valid for every project on the server. | `auth.ts:40-44`, `handlers/server.ts:36` | VERIFIED |

### 3.5 What is *not* broken

Stated so the fix does not over-reach:

- Tool-level session scoping is correct and tested: `FileAccess` derives the folder set from the stored session's project (`project-roots.ts:61-70`), never from a request or model output.
- The canonical containment fix for R-1 is present ([`file-access.ts:142-160`](../../../packages/core/src/file-access.ts#L142-L160)).
- Stale folder approvals are re-resolved at mutation time ([`file-access.ts:231-247`](../../../packages/core/src/file-access.ts#L231-L247), H5-1).
- Subagents cannot widen scope: `parent?.projectV2ID ?? input.projectV2ID` with an explicit rejection of a differing ID ([`core/src/session.ts:313-320`](../../../packages/core/src/session.ts#L313-L320)).
- Structure around the local service is sound: the renderer never receives the sidecar password (`sidecar-credentials.ts:21-23`), credentials are attached only to the renderer's top-level frame, and navigation/devtools/permission handlers are locked down (`windows/security.ts:11-56,60-84`).

---

## 4. Trust-boundary diagram

```
┌─────────────────────────── LOCAL MACHINE USER (owner) ───────────────────────────┐
│                                                                                  │
│  ┌────────────┐   no credential        ┌──────────────────────────────┐          │
│  │  Renderer  │ ──────────────────────► │  Electron main               │          │
│  │  oc://     │ ◄── url, never secret ── │  adds Basic if top frame     │          │
│  └────────────┘                         └───────────┬──────────────────┘          │
│                                                     │ Basic owner                 │
│  ┌────────────┐   Basic from env                    │                             │
│  │ CLI / TUI  │ ────────────────────────────────────┤                             │
│  └────────────┘                                     ▼                             │
│                                          ┌───────────────────────────┐            │
│  ┌────────────┐   ticket (no credential) │ SIDECAR 127.0.0.1:<port>  │            │
│  │ MCP client │ ────────────────────────► │  Authorization = boolean  │  ← TRUST   │
│  └────────────┘                          │  NO project claim         │    BOUNDARY│
│                                          └────────────┬──────────────┘            │
│  ┌────────────┐   cookie (same-origin)                │                           │
│  │  Browser   │ ──────────────────────────────────────┤                           │
│  └────────────┘                                       │                           │
└───────────────────────────────────────────────────────┼──────────────────────────┘
                                                        │
                       ┌────────────────────────────────┴─────────────────────┐
                       │  ONE PRINCIPAL: "holds the server credential"        │
                       │  ── no claim, no project, no per-device identity ──  │
                       └────────────────────────────────┬─────────────────────┘
                                                        │
        ┌───────────────────────────────┬───────────────┴────────────────┐
        ▼                               ▼                                ▼
  session-ID routes              store-wide routes                project routes
  38 total                       /api/session (unscoped)          /api/project-v2/*
  ├ 20 + 5 via middleware        /api/session/active              all projects
  └ 13 direct to store           /api/event (all events)
        │                               │                                │
        └───────────────┬───────────────┴────────────────┬───────────────┘
                        ▼                                ▼
              STORED OWNERSHIP (trustworthy)     SESSION LOCATION (trustworthy)
              session.projectV2ID                session.location.directory
              project_v2.roots / default_root     ├─ FileAccess internal boundary
                        │                        └─ Instance / tool execution
                        └────────── never compared with the caller ──────────┘

  ✗ Missing edge: PRINCIPAL ──claim──► PROJECT. Nothing on the left can be
    compared with anything on the right, so every resource is reachable by
    every holder of the one credential.
```

The design target is one added arrow: `PRINCIPAL → (verified claim) → PROJECT`, compared against stored ownership **before** the session is provided to the request.

---

## 5. Caller identity model

### 5.1 Supported operating modes — verified

| # | Mode | Supported? | Evidence |
| --- | --- | --- | --- |
| 1 | Single-user local Electron app | **YES** (primary mode) | sidecar spawned on `127.0.0.1` (`process.ts:56`), credential in `service-local.json` (`background-service.ts:51-59`) |
| 2 | Multiple local projects, one user | **YES** | `project_v2` rows; project-first sidebar; `project-roots.ts` |
| 3 | Multiple application windows | **YES** | window registry persists a list and restores each (`windows/registry.ts:1-60`, `windows/index.ts:141-149`) |
| 4 | Local HTTP server reachable by other local processes | **YES** | CLI/TUI/`openbots serve`; loopback bind only by default |
| 5 | LAN / VPN pairing | **CAPABILITY PRESENT, DELIBERATELY DISABLED** | `--hostname` option (`options.ts:14`, `process.ts:56`), pairing endpoints (`protocol/groups/server.ts:57-78`); WP-PAIR-LAN-01B §1.4 records "network pairing remains strictly disabled" |
| 6 | Remote desktop → server | **YES (configuration-level)** | `--server <url>` + `openbots_PASSWORD` (`cli/src/services/server-connection.ts:30-40`); desktop server inventory (`app/src/settings/servers/`) |
| 7 | Multiple users / devices | **NO user model** | no user table; one password; a paired device is the same principal (`auth.ts:32-44`) |
| 8 | External CLI and MCP clients | **YES** | `server-connection.ts`; `mcp.clientToken` → ticketed `/api/experimental/client-mcp` (`middleware/authorization.ts:88-95`) |

### 5.2 Per-mode identity today

| Mode | Who the caller is | Identity established by | Authenticated by | Projects reachable | Sessions reachable | Server-side verification |
| --- | --- | --- | --- | --- | --- | --- |
| Desktop renderer | The local user | Electron main's frame check | Basic header injected for the top frame only | all | all | credential validity only |
| Desktop second window | same user | same | same credential | all | all | none distinguishing |
| CLI / TUI (managed) | local user | discovered endpoint file | Basic from credential file | all | all | credential validity only |
| CLI `--server` (remote) | whoever holds the password | URL + env password | Basic | all | all | credential validity only |
| Paired browser/device | whoever redeemed the code | one-time code → 30-day HMAC | cookie/token | all | all | credential validity only |
| MCP client | holder of a ticket | ticket minted by a credentialed call | ticket consumption | whatever the MCP server exposes | none directly | ticket only |
| Arbitrary local process | any process reading the credential file | filesystem access | Basic | all | all | credential validity only |

**Conclusion — CALLER IDENTITY MODEL: MISSING.** Not partially present: there is no field, header, token claim, header-derived scope, or server-side session→principal record anywhere. `localhost`, the port, the Electron window ID, a project ID, a session UUID and the `x-openbots-directory` header all fail the "sufficient proof" test and none of them is treated as proof today; the problem is that nothing else is either.

### 5.3 Designed identity model (single-owner, not multi-user)

This is deliberately **not** a user/account system. It distinguishes **scope of a credential**, which is a property the owner grants, not an identity the server invents.

| Principal | How established | Scope | Typical holder |
| --- | --- | --- | --- |
| **Owner** | The server password, or a token signed with the `scope: "owner"` claim | every project on this server | the local user; the desktop sidecar; the owner's own CLI |
| **Project-scoped** | A token whose signed claim carries exactly one `projectID` (+ its root-set fingerprint) | exactly that project's sessions and folders | a paired device, a LAN client, a per-project integration, a shared-machine secondary account |
| **Session-scoped** (optional, not required for ISO-3) | A token whose claim carries `projectID` + `sessionID` | one session | a delegated/embedded client |
| **Ticket** | Short-lived, single-use, bound to one connection | one PTY / one MCP channel | WebSocket upgrades that cannot set headers |

Rules that make this a boundary rather than a label:

1. **The claim is signed, never derived from the request.** `location`, `x-openbots-directory`, `?project=`, `?directory=`, a JSON body field or a model answer can never create or widen a claim. They remain placement and filters.
2. **Owner is the only unscoped principal.** Every other credential is scoped, and `scope` presence is mandatory in the signed payload; a token without a recognised scope is rejected (fail closed, no "default to owner" fallback).
3. **Rotation revokes everything.** Existing signing already derives the key from the password (`auth.ts:60-63`), so rotating the password invalidates owner and scoped tokens alike. Per-token revocation uses an epoch claim signed alongside `scope`, bumped per project when its folders change materially (see §7 revocation).
4. **Localhost is transport, not trust.** A loopback origin grants nothing; the credential does.
5. **The desktop stays owner.** The shipped single-user app is the owner of its own store. Splitting the desktop into per-project tokens is a *later hardening*, not a prerequisite for ISO-3 (see §10.4 and D-ISO3-2).

---

## 6. Session ownership model

### 6.1 What ownership consists of today

A session has three stored facts that matter:

```
session.location.directory  → the working directory AND the FileAccess internal boundary
session.projectV2ID         → the project whose roots extend that boundary (may be absent)
session.projectID           → legacy project derived from the directory (always present)
```

`ProjectRoots.forSession` uses `projectV2ID` only, and returns an **empty** folder set when it is absent or the project row is gone ([`project-roots.ts:61-63`](../../../packages/core/src/project-roots.ts#L61-L63)). That is fail-closed for folders, while the session remains fully readable over HTTP — an asymmetry the fix must remove.

### 6.2 Designed ownership rule

> A session is **owned by** `projectV2ID` when set, otherwise by the legacy `projectID` resolved from its stored directory. Authorization to mutate the relationship is a separate permission from authorization to use it.

| Decision | Rule | Rationale |
| --- | --- | --- |
| D-ISO3-3 | `projectV2ID` is the ownership key when present; legacy `projectID` is the fallback for pre-project-v2 rows | preserves every existing session; matches `ProjectRoots` |
| D-ISO3-4 | Access requires `claim.projectID == session.projectV2ID`. A `null`/absent `projectV2ID` is accessible to **owner only** | avoids silently granting an unassigned session to whichever scoped caller asks first |
| D-ISO3-5 | Missing project row (deleted/hard-removed) ⇒ deny scoped callers with 404, allow owner | stale sessions must not become public |
| D-ISO3-6 | Archived project ≠ revoked. Archiving keeps ownership and access | archive is a UI lifecycle, not an authorization event (`project-v2.ts` `archive`) |
| D-ISO3-7 | Folder authorisation is a **second, independent** decision: `target ∈ session.location.directory ∪ project.roots`, evaluated by `FileAccess` | §9 requirement; already implemented, must not be merged into the claim check |
| D-ISO3-8 | Denials answer **404 `SessionNotFoundError`**, never 403 | matches existing unknown-ID behaviour and avoids confirming existence |
| D-ISO3-9 | Session access is decided from stored state at the moment of use, never from a value captured earlier in the request or in an inbox item | revocation must take effect on the next operation (the H5-1 pattern) |

### 6.3 The four decisions a request must pass

```
1. Is the credential valid?                    ServerAuth.authorized        (exists)
2. Does its signed claim cover this project?   NEW: AuthContext.mayAccessProject
3. Does this session belong to that project?   NEW: AuthContext.authorizeSession
4. Is this target inside the session boundary? FileAccess.resolve           (exists, canonical)
```

Note the ordering constraint: **3 must precede 4**, because `FileAccess` starts from `location.directory` and a session that should not be reachable must never get as far as choosing a boundary.

---

## 7. Vulnerable entry-point inventory

Legend — *Caller identity*: "credential only" means the shared principal of §5.2. *Project scope*: "session's own" means the session row decides, with no comparison. All line references verified at HEAD.

### 7.1 Session-ID addressed, through `SessionLocationMiddleware` (20) — no ownership check

| Source | Entry point | Caller identity | Project scope | Session ownership | Authorization | Risk | Required correction |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `handlers/session.ts:206` (`session.fork`) | HTTP POST `/api/session/:id/fork` | credential only | session's own | none verified | credential | fork a foreign session into a copy the caller can then read in full | `authorizeSession` in middleware before `provide` |
| `handlers/session.ts:221` (`switchAgent`) | POST `…/agent` | credential only | session's own | none | credential | hijack a foreign session's agent (incl. permission-bearing agent) | same |
| `handlers/session.ts:230` (`switchModel`) | POST `…/model` | credential only | session's own | none | credential | model substitution / cost redirection on foreign session | same |
| `handlers/session.ts:239-276` (`update`) | PATCH `/api/session/:id` | credential only | session's own | none | credential | rename, re-permission (`permissions`), archive, **and re-home** a foreign session | same + `projectV2ID` requires owner or dual-scope (§11.4) |
| `handlers/session.ts:306` (`prompt`) | POST `…/prompt` | credential only | session's own | none | credential | drive execution in a foreign project; the agent then acts on that project's folders | same |
| `handlers/session.ts:343` (`command`) | POST `…/command` | credential only | session's own | none | credential | execute a foreign session's slash command callbacks | same |
| `handlers/session.ts:379` (`skill`) | POST `…/skill` | credential only | session's own | none | credential | activate a skill in a foreign session, resuming execution | same |
| `handlers/session.ts:398` (`synthetic`) | POST `…/synthetic` | credential only | session's own | none | credential | inject content into a foreign transcript | same |
| `handlers/session.ts:425` (`shell`) | POST `…/shell` | credential only | session's own | none | credential | run a shell command in a foreign session's directory | same |
| `handlers/session.ts:434` (`compact`) | POST `…/compact` | credential only | session's own | none | credential | destructive history compaction of a foreign session | same |
| `handlers/session.ts:454` (`wait`) | POST `…/wait` | credential only | session's own | none | credential | long-poll foreign execution (timing disclosure) | same |
| `handlers/session.ts:461` (`revert.stage`) | POST `…/revert/stage` | credential only | session's own | none | credential | **file changes** in a foreign project via revert | same |
| `handlers/session.ts:482` (`revert.clear`) | DELETE `…/revert` | credential only | session's own | none | credential | clobber a foreign staged revert | same |
| `handlers/session.ts:497` (`revert.commit`) | POST `…/revert/commit` | credential only | session's own | none | credential | commit a foreign revert (filesystem mutation) | same |
| `handlers/session.ts:571,578,586` (`instructions.entry.list/put/remove`) | GET/PUT/DELETE `…/instructions/entries[/:key]` | credential only | session's own | none | credential | read/write model instructions of a foreign session | same |
| `handlers/session.ts:594` (`generate`) | POST `…/generate` | credential only | session's own | none | credential | spend the owner's provider budget on foreign context | same |
| `handlers/session.ts:618` (`interrupt`) | POST `…/interrupt` | credential only | session's own | none | credential | deny-service a foreign running session | same |
| `handlers/session.ts:624` (`background`) | POST `…/background` | credential only | session's own | none | credential | background foreign blocking tools | same |

### 7.2 Session-ID addressed, **no** middleware (13) — direct global-store access

| Source | Entry point | Caller identity | Project scope | Session ownership | Authorization | Risk | Required correction |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `handlers/session.ts:171` (`session.get`) | GET `/api/session/:id` | credential only | none | none | credential | discloses title, project IDs, directory, metadata, permissions | attach an authorized-session resolver |
| `handlers/session.ts:190` (`session.remove`) | DELETE `/api/session/:id` | credential only | none | none | credential | destroys a foreign session and children (`Session.remove`) | same, before mutation |
| `handlers/session.ts:282` (`session.move`) | POST `…/move` | credential only | destination's legacy project | none | credential | relocates a foreign session; changes its filesystem boundary; `projectV2ID` unchanged | same + §11 validation |
| `handlers/session.ts:149` (`session.export`) | GET `…/export` | credential only | none | none | credential | full transcript exfiltration (incl. tool output, file contents captured in messages) | same |
| `handlers/session.ts:510` (`session.context`) | GET `…/context` | credential only | none | none | credential | full model context (largest disclosure surface) | same |
| `handlers/session.ts:523` (`session.diff`) | GET `…/diff` | credential only | none | none | credential | file diffs from a foreign project | same |
| `handlers/session.ts:540` (`inbox.list`) | GET `…/inbox` | credential only | none | none | credential | pending work disclosure | same |
| `handlers/session.ts:550` (`inbox.cancel`) | DELETE `…/inbox/:id` | credential only | none | none | credential | cancel foreign queued work | same |
| `handlers/session.ts:560` (`inbox.update`) | PATCH `…/inbox/:id` | credential only | none | none | credential | re-prioritise foreign queued work | same |
| `handlers/session.ts:609` (`session.log`) | GET `…/log` (SSE) | credential only | none | none | credential | stream every durable event of a foreign session | same |
| `handlers/session.ts:631` (`session.message`) | GET `…/message/:messageID` | credential only | none | none | credential | read one foreign message (the handler does not check that `messageID ∈ sessionID`) | same + message/session consistency check |
| `handlers/session.ts:197` (`environment`) | PUT `…/environment` | credential only | none | none | credential | **write** environment variables used by foreign shell commands (credential-injection primitive) | same |
| `handlers/session.ts:181` (`view`) | POST `…/view` | credential only | none | none | credential | mark foreign idle observed (minor) | same |

### 7.3 Form routes (5) — session check present, ownership absent, plus an escape hatch

| Source | Entry point | Caller identity | Project scope | Session ownership | Authorization | Risk | Required correction |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `handlers/form.ts` via `middleware/form-location.ts:35` (`form.list/create/get/reply/cancel`) | `/api/session/:id/form…` | credential only | session's own | none | credential | answer or cancel a foreign agent's pending question | `authorizeSession` |
| `middleware/form-location.ts:26-31` (`sessionID === "global"`) | same routes with literal `global` | credential only | **request directory** | **none — session row not read** | credential | binds to any directory the caller names; unrelated to any session | restrict to elicitations created by a credentialed session, or remove |

### 7.4 Store-wide surfaces (4) — no session ID required at all

| Source | Entry point | Caller identity | Project scope | Session ownership | Authorization | Risk | Required correction |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `handlers/session.ts:61` (`session.list`) | GET `/api/session` | credential only | **filter only** | none | credential | enumerate every session in every project (pinned by `isolation.test.ts:152`) | apply claim to `SessionStore.list`/`count` |
| `handlers/session.ts:162` (`session.active`) | GET `/api/session/active` | credential only | none | none | credential | enumerate every running session ID | filter by claim |
| `handlers/session.ts:74` (`session.stats`) | GET `/api/experimental/session/stats` | credential only | optional `?project=` filter | none | credential | aggregate activity/cost across all projects | force claim into the aggregation |
| `handlers/event.ts:11-12` + `event-feed.ts:48-68` (`event.subscribe`) | GET `/api/event` (SSE) | credential only | none | none | credential | live feed of every message/tool/state change in every project — the richest leak of all | per-subscriber project filter, or owner-only |

### 7.5 Project surfaces (8) — sibling boundary, same defect class

| Source | Entry point | Caller identity | Project scope | Authorization | Risk | Required correction |
| --- | --- | --- | --- | --- | --- | --- |
| `handlers/project.ts:32` (`projectV2.list`) | GET `/api/project-v2` | credential only | none | credential | every project name, roots, instructions | filter by claim |
| `handlers/project.ts:33` (`projectV2.get`) | GET `/api/project-v2/:id` | credential only | none | credential | **roots disclosure = the filesystem map of another project** | `authorizeProject` |
| `handlers/project.ts:34` (`projectV2.update`) | PATCH `…/:id` | credential only | none | credential | rewrite another project's roots/instructions/preferences | `authorizeProject` + owner for `roots` |
| `handlers/project.ts:42,45` (`archive`/`restore`) | POST `…/archive`\|`/restore` | credential only | none | credential | hide another project from its owner | `authorizeProject` |
| `handlers/project.ts:31` (`projectV2.create`) | POST `/api/project-v2` | credential only | n/a | credential | create a project over any absolute path (root is only canonicalised, `project-v2.ts:99-137`) | owner-only, or scoped claim must name a parent root |
| `protocol/groups/project.ts:19,73` (`project.list`, `project.update`) | GET/PATCH `/api/project…` | credential only | none | credential | legacy mirror of the same leak | same rule as `projectV2.*` |

### 7.6 Non-HTTP entry points

| Source | Entry point | Caller identity | Project scope | Session ownership | Authorization | Risk | Required correction |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `desktop/src/main/service/sidecar-credentials.ts:25-33` | Electron main → sidecar header injection | frame URL check | none | none | renderer top-frame only | correct as-is; remains the **only** thing that makes the renderer privileged — must not become the basis of project authorization | keep; do not extend |
| `desktop/src/main/windows/security.ts:62-84` | `onBeforeSendHeaders` | `frame.parent === null && isRendererUrl` | none | none | frame shaping | a second window shares the same privilege by design (§5.1 row 3) | document as owner-equivalent |
| `protocol/groups/mcp.ts:120,139` + `handlers/mcp.ts:73,92` | `mcp.clientToken` → `/api/experimental/client-mcp?ticket=` | ticket | none | n/a | credential at token time | a ticket grants the MCP surface of the whole server | bind ticket to claim; scope exposed tools |
| `protocol/groups/pty.ts`, `persistent-pty.ts` | PTY connect (ticket) | ticket | none | `Pty.Info` has no session | ticket | terminal access is not session-addressed and inherits full cwd reach | out of ISO-3 scope; record as dependent |
| `core/src/tool/plugin/shell.ts:117-161` | agent shell tool | session context | `FileAccess` (cwd + parsed `cd`) | session row | `Permission.assert` | once approved, the process is not confined (W-1) | see §16 |
| `core/src/tool/plugin/subagent.ts:138-151` | subagent dispatch | session context | inherits parent `projectV2ID` | parent linkage checked (`:161`) | `Permission.assert` | cannot widen scope; **cannot be scoped to a caller that does not exist** | inherit the claim via context (§10.3) |
| `core/src/mcp/client.ts:221,268` | MCP `roots/list` + stdio cwd | session context | one root = `location.directory` | session row | none | MCP server sees outside the folder boundary | N-4/F5-3 decision (not ISO-3) |
| `core/src/session/move.ts:69-93` | internal `SessionMove.move` | none (called by HTTP) | legacy project of destination | none | none | see §11 | §11 |

### 7.7 Summary

- **38** session-ID routes: **0** verify ownership.
- **4** store-wide surfaces: **0** are scoped.
- **8** project routes: **0** verify the caller's project.
- **1** form escape hatch with no session at all.
- The only correct layers are **below** the HTTP boundary: stored-state folder derivation, canonical containment, mutation-time re-resolution, and subagent inheritance. The design must therefore add enforcement **above** them without duplicating their logic.

---

## 8. Threat scenarios

Synthetic fixtures only (temp directories, `:memory:` databases, marker strings). None of these touch real user projects or credentials. "Current" is what this HEAD does, verified in source or by the pinned test.

| # | Scenario | Fixture | Operation | Expected after fix | Current | Test kind |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Another project's **known** session UUID | projects alpha/beta, one session each | scoped-beta `GET /api/session/:alphaId` | 404, empty body, no row read beyond the id | **200 + full record** (`isolation.test.ts:104`) | integration |
| 2 | Forged project identifier | same | scoped-beta `GET /api/session?project=alpha` and `?directory=<alpha>` | 404/empty; filter cannot widen | **returns alpha's session** (`isolation.test.ts:130`) | integration |
| 3 | Session belonging to a different project | same | `PATCH /api/session/:alphaId` from beta | 404, alpha byte-identical | **204, title changed** (`isolation.test.ts:120`) | integration + mutation probe |
| 4 | Stale session after project deletion | delete `project_v2` row, keep session | scoped `GET /api/session/:id` | 404 (D-ISO3-5); owner may still read | **200 for anyone**, and `ProjectRoots` silently yields no folders | unit + integration |
| 5 | Session moved into an unauthorized directory | alpha session; beta dir | `POST /:id/move {directory: beta}` | refused unless owner + destination-authorized (D-ISO3-6/§11) | **accepted**; directory becomes internal boundary, `projectV2ID` unchanged | integration |
| 6 | Subagent accessing a foreign project | parent in alpha | subagent tool with `sessionID` of a beta child | inherited scope refuses at admission | **refused today by linkage check** (`subagent.ts:161`), but only because no caller scope exists to inherit | unit |
| 7 | Terminal command selecting a foreign cwd | alpha session | agent `shell` with `cwd=beta` | `external_directory` approval naming beta, denial ⇒ no process | **already correct** (`shell.ts:124-146`); shell reach after approval stays open (W-1) | unit (existing) |
| 8 | MCP tool receiving a forged folder path | alpha session | MCP tool args naming beta | claim/root check at tool boundary; MCP still one root | **not enforceable today** — MCP is outside the boundary (N-4) | integration (blocked) |
| 9 | Removed folder still reachable via cached state | remove root after `resolve` | write via captured `Target` | re-resolve at approval ⇒ external gate | **already fixed** (H5-1, `file-access.ts:231-247`) | unit (existing) |
| 10 | Local HTTP client bypassing Electron | any local process with credential | raw `fetch` to `/api/session/:foreignId` | scoped credential cannot cross; only owner can | **full access** | integration |
| 11 | Unauthorized remote client | `--server` client with scoped token | any session route | 404 everywhere outside its project | **all projects** | integration |
| 12 | Queued operation after authorization revoked | admitted prompt in inbox; revoke file then execute | worker drains item | re-derive ownership/roots at execution; deny or reclassify | **executes** with whatever `location` was captured | unit + integration |
| 13 | Caller changes project context mid-execution | running agent in alpha; concurrent `PATCH projectV2ID`/`move` | tool call after change | step boundary re-reads stored ownership; inconsistent state fails closed | **no invariant**; `move` leaves directory and project disagreeing | unit |
| 14 | Authorized session, unauthorized filesystem op | alpha session | `read` beta file | external approval naming beta; denial ⇒ no content | **already correct** (canonical `resolve`) | unit (existing) |

Scenarios 6, 7, 9 and 14 are already covered by existing suites and are included to prove the new boundary does not regress them. Scenarios 1, 2, 3, 10 and 11 currently **pass as vulnerabilities** — writing them as passing tests today would encode the bug (as `isolation.test.ts` does).

---

## 9. Architecture alternatives

### 9.1 Option A — Request-scoped authorization context

Establish the caller's scope once at the request boundary, then pass a validated context through session resolution, handlers and tool execution.

```
Authorization middleware
  └─ verify credential → decode signed scope claim → AuthContext{ scope, projectID, epoch }
       └─ SessionResolver (shared): session = store.get(id)
            ├─ AuthContext.authorizeSession(session)   → 404 on mismatch
            └─ instances.provide(session)              → existing behaviour unchanged
       └─ List/feed handlers: filter by AuthContext
       └─ Tools: AuthContext flows in the invocation context (§10.3)
```

| Criterion | Assessment |
| --- | --- |
| Security guarantees | Every session-ID route can be gated by one resolver; store-wide surfaces need explicit filters (enumerated in §7.4), so completeness is auditable against a fixed list |
| Implementation complexity | Medium: token claim (small), one middleware + resolver (small), 13 route attachments (mechanical), 4 store-wide filters, 8 project routes, tool context plumbing. No new service in the layer graph |
| Compatibility impact | Low for single-user: the owner credential keeps full scope, so no UI, ID, folder or navigation change. Remote/pairing gains a scoped mode |
| Runtime overhead | ~1 HMAC verify (already performed) + 0 extra queries on session routes (session row already loaded; project row already loaded by `ProjectRoots` when tools need it) |
| Testability | High: the resolver is a pure function of (claim, session row, project row); no process, no clock, no services to stub |
| Local Electron | Unchanged behaviour, unchanged credential handling |
| Remote pairing | The natural home for a real scope: pairing issues a project-scoped token |
| Migration | None for storage (claim lives in the token). Existing tokens/credentials remain valid owner credentials |

### 9.2 Option B — Central authorization service

A shared `AccessControl` service exposing `decide({ principal, sessionID | projectID, operation })`, consulted by every handler, tool, feed and job.

| Criterion | Assessment |
| --- | --- |
| Security guarantees | Strongest *uniformity*: one decision point, one audit trail, easy to assert "no route bypasses it" if every caller is forced through it |
| Implementation complexity | Higher: new service + layer wiring in `routes.ts`, a second source of truth next to stored rows, and any missed call site is silently unguarded (same failure mode as today, just relocated). Feeds/streams cannot call a blocking `decide` per event without restructuring |
| Compatibility impact | Same as A for the UI; larger for the layer graph and for tests that build partial graphs |
| Runtime overhead | One extra service call per operation, plus a per-event decision on the event feed (the expensive part), unless the feed is filtered once per subscription |
| Testability | Good for decisions, weaker for integration: unit tests can stub `decide` and thereby "pass" while wiring is wrong |
| Local Electron | Same |
| Remote pairing | Same, and it makes future per-operation policy (e.g. "read-only device") easier |
| Migration | Same (no storage), but more wiring risk |

### 9.3 Option C — Process/store isolation (one server per project)

Recorded because it was recommended previously as the "boundary by construction" alternative. It removes the class rather than the instance: no shared store, so no cross-project read.

| Criterion | Assessment |
| --- | --- |
| Security guarantees | Very high |
| Implementation complexity | Very high: N sidecars, database-per-project or store partitioning, client multiplexing, per-project lifecycle/health, and a migration of every existing session row |
| Compatibility impact | High: project-first navigation must address a different origin per project; `session.move` becomes a cross-process operation |
| Runtime overhead | Highest: one Bun process (~302 MB measured per sidecar in WP-17A.06) per active project — directly at odds with the 4 GB target |
| Testability | Good but slow |
| Recommendation | Not now. Revisit only if multi-tenant hosting is ever a product goal |

### 9.4 Comparison and recommendation

| | A: request-scoped | B: central service | C: process-per-project |
| --- | --- | --- | --- |
| Closes cross-project read/mutate | Yes, when all 4 surface classes in §7 are covered | Yes, same condition | Yes, structurally |
| Completeness auditing | Fixed list of 38 + 4 + 8 call sites | One call site, but every route must call it | Structural |
| New indirection | None | One service | N processes |
| 4 GB friendliness | Best | Good | Poor |
| Migration | None | None | Large |

**Recommended: Option A.** Not because it is smaller, but because the decision needs exactly two inputs — a verified claim and the stored ownership row — and both are already in hand at the request boundary. Option B's single `decide()` does not remove the need to call it from all 50 surfaces (the failure mode being fixed), and it adds a second place where ownership can be computed differently from `ProjectRoots`. Option A keeps stored state as the only authority and makes the enforcement set an explicit, testable list.

---

## 10. Recommended solution

### 10.1 Signed claim

```
token = base64url(expires) + "." + base64url(scope) + "." + HMAC(key, expires + "." + scope)
scope = { v: 1, kind: "owner" }                       // only unscoped principal
      | { v: 1, kind: "project", projectID, rootsEpoch }
      | { v: 1, kind: "session", projectID, sessionID }
```

- Key derivation reused from [`auth.ts:60-63`](../../../packages/server/src/auth.ts#L60-L63) (password-derived), so password rotation revokes everything.
- Legacy two-part tokens (`expires.signature`) decode as `kind: "owner"` for backward compatibility, with a deprecation note — otherwise every existing paired device breaks on upgrade (see §13).
- Unknown `kind`, missing `v`, or a `projectID` that does not resolve ⇒ reject (no fallback to owner).
- `rootsEpoch` is a monotonic counter per project, bumped when `roots` changes; a mismatch forces re-verification of the project row instead of trusting a cached root set.

### 10.2 Enforcement points

| Layer | Change | Why there |
| --- | --- | --- |
| `middleware/authorization.ts` | Decode the claim into an `AuthContext` provided to the request | Only place every request already passes through; also the place that knows the credential |
| New: `server/src/middleware/session-authorization.ts` | `authorizeSession(id)`: load row → compare claim → 404 on mismatch → `provide` | One resolver for all 38 routes; keeps `session-location.ts` behaviour intact for placement |
| `protocol/groups/session.ts` | Attach the resolver to the 13 routes that lack it (and keep the 20) | Closes ISO3-F2 without touching handler semantics |
| `handlers/session.ts` (list/active/stats), `handlers/event.ts` | Apply claim to the query/subscription | Closes ISO3-F3 |
| `handlers/project.ts`, `protocol/groups/project.ts` | `authorizeProject(id)`; `roots` edits owner-only | Closes ISO3-F4 |
| `handlers/session.ts` (update) + `core/src/session.ts` | `projectV2ID` change requires owner **or** `source==claim ∧ dest==claim` | Closes ISO3-F5 |
| `core/src/session/move.ts` | Root-validated destination; explicit re-home path | Closes ISO3-F6 / F-2 (see §11) |
| `middleware/form-location.ts` | Restrict or remove the `"global"` hatch | Closes ISO3-F7 |
| `core/src/tool.ts` / invocation context | Carry `AuthContext` (or just the verified project id) into tool invocations | Makes subagents/MCP inherit a real scope instead of a non-existent one |

### 10.3 Tool and execution inheritance

Tools must not re-derive the caller. Two facts already come from stored state: `ProjectRoots.forSession` and `FileAccess`. What is missing is the *caller*, so:

- The invocation context gains `authScope: { projectID } | "owner"`, set when the tool context is built from the session, not from any tool argument.
- Subagents inherit it because they already inherit `projectV2ID` from the parent (`core/src/session.ts:313-320`); the added assertion is that the child's project equals the parent's scope.
- Queued items are **not** trusted to carry authority. Execution re-derives ownership from the session row (D-ISO3-9), so a revoked/de-associated folder or a re-homed session fails closed at the next step — the same shape as H5-1.

### 10.4 Where the design deliberately stops

- **No user/account system.** One owner, optional scoped credentials.
- **The desktop remains an owner.** Splitting the desktop into per-project tokens (D-ISO3-2) would convert a local single-user install into a multi-principal one; it is a follow-on, and it is what would make ISO-3 meaningful *between windows*, which is not a threat model this product has.
- **No change to `location.directory` semantics.** It stays the working directory and the internal tool boundary. Project roots stay a separate, extended boundary.
- **No new permission action for session access.** Sessions are not "approved" interactively; they are authorized structurally. Interactive approvals remain what they are (filesystem, shell, MCP, subagent).

---

## 11. Session move security (F-2 / G-4)

### 11.1 Current behaviour — **[VERIFIED]**

`SessionMove.move` ([`move.ts:119-155`](../../../packages/core/src/session/move.ts#L119-L155)):

1. `get(sessionID)` — 404 if absent (`:68-72`).
2. `resolveDestination` (`:74-103`): expands `~`, resolves relative to the session's current directory, requires the destination to exist and be a directory, then resolves the **legacy** project with `projects.resolve(directory)` (`:85`) and builds `{ location, projectID: legacyProject.id, subpath }` (`:86-90`).
3. Probes source availability (`:104-116`); if unavailable, publishes `Moved` immediately (`:140-147`); otherwise admits a `move` inbox item and wakes execution.
4. The projector applies `Moved` by updating `directory`, `path`, `project_id` and `workspace_id` — and **not** `project_v2_id` ([`projector.ts:483-497`](../../../packages/core/src/session/projector.ts#L483-L497)).

### 11.2 Why that is an authorization-boundary change

`FileAccess.resolve` decides "internal" from `location.directory` ([`file-access.ts:142-160`](../../../packages/core/src/file-access.ts#L142-L160)). Therefore:

- after a move, the **destination** is the session's internal boundary — no project root check, no approval;
- `projectV2ID` still names the **old** project, so `ProjectRoots.forSession` returns the old project's folders while the session works in a directory the old project does not own;
- the session therefore has **two** disagreeing notions of "authorized": its location (new) and its project (old), and both are internal boundaries.

That is not just a disclosure issue: an owner-initiated move is legitimate, but the same call is available to any credential holder, and nothing checks that the destination is inside the session's project. The prior record's description ("keeps `projectV2ID` and gains the destination as its internal boundary") is accurate.

### 11.3 Required validation (design, not implemented)

| Check | Rule |
| --- | --- |
| Source authorization | Caller must be authorized for the session's current project (or owner) |
| Destination authorization | Destination must be inside the session's project roots **or** inside another project the caller is authorized for |
| Relationship update | If the destination belongs to a different project, the operation is a **re-home**: `ProjectChanged` must be published with the destination `projectV2ID`, atomically with `Moved`, so location and project agree |
| Root containment | If the destination is outside every root of every project the caller can reach ⇒ refuse (`InvalidRequestError`) |
| Compatibility | A move inside the same project's roots keeps today's behaviour exactly, including the "unavailable source ⇒ immediate move" recovery path |
| Historical conversations | No rewrite: `time_created`, messages, snapshot ranges are untouched. `session.diff` already rejects ranges spanning a location change (`protocol/groups/session.ts` diff description), so history remains coherent |
| `projectV2ID` unassigned | Re-homing an unassigned session is owner-only |

### 11.4 The second re-home path

`PATCH /api/session/:id { projectV2ID }` → `setProjectV2` ([`core/src/session.ts:508-514`](../../../packages/core/src/session.ts#L508-L514)) is a **relationship mutation** with no caller check. It is partially bounded: `projectV2At` ([`session.ts:284-300`](../../../packages/core/src/session.ts#L284-L300)) requires the session's current location to be inside the target project's roots and rejects a project whose root set does not contain it. So it cannot be used to attach an arbitrary foreign-directory session to the caller's project, and it cannot detach a session to `null`'s benefit. But it *can*:

- unassign (`null`) a foreign session, silently stripping its folder authorization;
- move a session between two projects that legitimately share/overlap roots;
- be called by anyone holding the credential, which is the same defect class as ISO-3.

Required: owner, or a caller whose claim covers **both** source and destination project.

### 11.5 Must move be disabled until authorization exists?

**Recommendation: yes, until §11.3 lands — but as a credential requirement, not a feature removal.** Concretely: gate `POST /api/session/:id/move` and `PATCH { projectV2ID }` to the **owner** credential as an interim step (one branch each), because:

- the documented "missing-location recovery" flow (move a session whose directory vanished) is owner-initiated in practice;
- refusing it outright would break that recovery, which is why WP-17A.08 declined to harden it;
- owner-gating removes the scoped-caller attack without changing single-user behaviour at all.

This is a product decision (**D-ISO3-6**), and it is not implemented here.

---

## 12. Exact source files requiring changes

Ordered by the work packages in §17. No file listed here was modified in this phase.

### 12.1 Core (schema/protocol-adjacent), no schema migration

| Path | Change |
| --- | --- |
| `packages/server/src/auth.ts` | 3-part signed claim (`expires.scope.sig`); `issueSession({ scope })`; legacy 2-part decode as owner; reject unknown scope |
| `packages/server/src/pairing.ts` | `issue({ projectID })` / `consume(code) → scope`; scope carried into `issueSession` |
| `packages/server/src/middleware/authorization.ts` | Decode claim → provide `AuthContext`; keep ticket/pairing exemptions unchanged |
| `packages/server/src/middleware/session-authorization.ts` **(new)** | `authorizeSession(sessionID)` resolver; 404 on mismatch; wraps `instances.provide` |
| `packages/server/src/middleware/session-location.ts` | Call the resolver before `provide` (keep placement semantics identical) |
| `packages/server/src/middleware/form-location.ts` | Resolver + restrict/remove `sessionID === "global"` |
| `packages/server/src/location.ts` | No semantic change; `requestRef` stays placement-only (add a comment so it is never mistaken for authorization) |
| `packages/protocol/src/groups/session.ts` | Attach the resolver to the 13 unguarded routes; no payload/ID changes |
| `packages/server/src/handlers/session.ts` | Resolver for `get/remove/move/export/context/diff/message/environment/view/inbox.*/log`; claim filter for `list/active/stats`; owner-or-dual for `projectV2ID`; `message`↔`session` consistency |
| `packages/server/src/handlers/project.ts` | `authorizeProject` on get/update/archive/restore; owner for create and roots edits |
| `packages/protocol/src/groups/project.ts` | No shape change; document the authorization contract |
| `packages/server/src/handlers/event.ts` + `event-feed.ts` | Per-subscription claim filter (or owner-only feed) |
| `packages/server/src/handlers/server.ts` | `server.pair` issues a scoped code for a named project |

### 12.2 Core execution

| Path | Change |
| --- | --- |
| `packages/core/src/tool.ts` | Invocation context carries the verified scope |
| `packages/core/src/tool/plugin/subagent.ts` | Assert child project equals inherited scope (linkage check already exists at `:161`) |
| `packages/core/src/session/move.ts` | Destination root validation; atomic `Moved` + `ProjectChanged` for a re-home |
| `packages/core/src/session.ts` | `setProjectV2` accepts an authorization decision; no direct publishing from a route |
| `packages/core/src/session/runner/index.ts` (and `llm.ts` move handling) | Re-derive ownership at the step boundary; fail closed on location/project disagreement |
| `packages/core/src/project-roots.ts` | Expose the ownership key used by the resolver (no behaviour change) |

### 12.3 Client / desktop / generated

| Path | Change |
| --- | --- |
| `packages/client/**` | Regenerated only (`bun run generate` from `packages/client`) — required by `AGENTS.md` because `packages/protocol` changes |
| `packages/desktop/src/main/service/sidecar-credentials.ts` | No change; confirm it keeps sending the owner credential |
| `packages/app/src/settings/servers/*` | Surface a "this server rejected this project" state instead of an empty screen if a scoped credential is used |

**No change required** to: `packages/schema/src/session.ts`, `project-v2` tables, `session_v2.project_v2_id`, any migration, `FileAccess`, `Permission`, `PermissionSaved`, `MCP` (for ISO-3), or the sidebar/route structure.

---

## 13. Compatibility considerations

| Area | Impact | Assessment |
| --- | --- | --- |
| Project IDs | None — no ID is rewritten | PASS |
| Session IDs | None — same `ses_…` values, same rows | PASS |
| Existing conversations | None — reads/writes unchanged for the owner | PASS |
| Historical messages | None — no transcript rewrite; `session.diff` range rules already handle location changes | PASS |
| Project-first navigation (`Project → Conversations → Messages`) | None — no route or component change mandated | PASS |
| Multiple authorized folders | Preserved; folder authorization stays a separate decision from session authorization (D-ISO3-7) | PASS |
| Primary working directory | Preserved; `defaultRoot` untouched | PASS |
| Single-folder (legacy) projects | Preserved: `roots: [dir]` keeps working; legacy rows fall back to `projectID` ownership (D-ISO3-3) | PASS |
| Project switching | Preserved (owner scope is global) | PASS |
| Restart persistence | Preserved — claim lives in tokens, not in a new table | PASS |
| Electron main / renderer / preload | No change to the bridge surface; renderer still never sees the secret | PASS |
| Multiple application windows | All share the owner credential, so no behaviour change. They are **not** isolated from each other — record explicitly | PASS with caveat |
| CLI clients | Owner credential keeps working; `--server` with a scoped token gains correct restriction | PASS |
| Future LAN/VPN pairing | The design is where a scope finally exists; **not enabled/implemented here** | PASS (design) |
| Existing paired devices (30-day tokens) | Two-part tokens must decode as owner, or devices re-pair. Recommended: accept legacy for one release, log a deprecation | NEEDS DECISION |
| MCP / PTY tickets | Out of scope; must keep working unchanged. Do not attach project semantics to them in ISO-3 | PASS (unchanged) |
| Generated client | Regeneration is mandatory when `protocol` changes; large diff, no semantic client change | EXPECTED |

**No insecure fallback is introduced:** missing or unparsable scope on a *newly issued* token is a rejection, not owner. The only permissive path is the explicitly-named legacy token form, which is a migration window with a stated removal.

---

## 14. Migration requirements

| Item | Required? | Detail |
| --- | --- | --- |
| Database migration | **NO** | No new table/column. Ownership already exists (`session_v2.project_id`, `project_v2_id`, `project_v2.roots`) |
| Session backfill | **NO** | Sessions without `projectV2ID` are owned by legacy `projectID` (D-ISO3-3) and remain accessible to the owner; they stay inaccessible to scoped callers, which is the correct fail-closed default |
| Token migration | **YES (time-boxed)** | Existing 2-part tokens decode as owner; new issuance is 3-part. Removal in a later release |
| Config migration | **NO** | `ServerAuth.Config` keeps `{ password, username }` |
| Client regeneration | **YES** | `bun run generate` in `packages/client` after `protocol` changes (`AGENTS.md`) |
| Re-pairing of devices | **Only if** legacy tokens are refused — recommend accepting legacy during the window, so none | — |
| Data deletion | **NONE** | No project, session or folder row is created, duplicated or removed. Duplicate projects are explicitly forbidden by §8 of the task and are not part of this design |

---

## 15. Focused regression test plan

No test was written in this phase. The plan below is what implementation must produce; it distinguishes unit from real-server integration, and every denial case must prove **no protected data returned** and **no protected file modified**.

### 15.1 Unit (no server, no network)

| ID | Target | Case | Fixture |
| --- | --- | --- | --- |
| U1 | `auth.ts` claim codec | owner round-trips; project claim round-trips; wrong key/short MAC/expired/unknown `kind`/missing `v` all reject | in-memory config |
| U2 | `auth.ts` legacy tokens | 2-part token decodes as owner during the window; after removal it rejects | — |
| U3 | `pairing.ts` scope | `issue({projectID})` → `consume` returns that scope once, never twice; TTL expiry | fake clock via injectable `now` |
| U4 | `authorizeSession` resolver | owner→any session; project claim→own project; foreign→404; `projectV2ID=null`→owner-only; project row deleted→404; archived→allowed | `:memory:` DB + two temp dirs |
| U5 | `project-roots.ts` | unchanged behaviour for session with/without project; ownership key exposed matches `projectV2ID`/legacy fallback | `:memory:` |
| U6 | `move.ts` destination validation | inside roots → accepted; outside → refused; cross-project by owner → `Moved`+`ProjectChanged` atomically | temp dirs |
| U7 | `setProjectV2` authorization | owner allowed; dual-scope allowed; foreign denied; `projectV2At` root rule still rejects an out-of-root target | `:memory:` |
| U8 | subagent inheritance | child project must equal parent scope; mismatched explicit `projectV2ID` still a `ValidationError` | existing `tool-subagent` harness |
| U9 | revocation at execution | admitted item drains after root removal ⇒ reclassification/failure, no write | existing H5-1 pattern in `project-folders-security.test.ts` |

### 15.2 Real-server integration (`ServerFetch.make` + real HTTP handlers, temp fixtures)

| ID | Case | Asserts |
| --- | --- | --- |
| I1 | Scoped client reads own project | 200, correct session, `location.directory` intact |
| I2 | Scoped client requests foreign session by **known UUID** | 404 with `SessionNotFoundError` body; response contains no title, directory, project id or message count; DB row byte-identical |
| I3 | Scoped client lists sessions | only its project; `total` matches; cursor cannot escape (cursor carries filters — verify by tampering) |
| I4 | Scoped client reads `/api/event` | no foreign project event observed over a bounded window |
| I5 | Scoped client hits `/api/session/active` and `/experimental/session/stats` | only its project |
| I6 | Scoped client hits `/api/project-v2` and `/:foreignId` | list filtered; direct 404; `roots` never disclosed |
| I7 | Scoped mutation attempts: `PATCH`, `DELETE`, `move`, `prompt`, `shell`, `revert.commit`, `environment`, `inbox.cancel` | each 404; **zero side effects**: title unchanged, row present, no new shell job, env unchanged, inbox item still pending |
| I8 | Forged placement (`x-openbots-directory`, `?location[directory]`) with a foreign project's path | never widens; 404/unchanged |
| I9 | Forged filter (`?project=`, `?directory=`) | never widens; empty result |
| I10 | Owner credential | full access unchanged — the single-user regression gate |
| I11 | Unauthenticated | 401 and no row created (already covered) |
| I12 | Stale session (project row deleted) | scoped 404, owner 200, no crash |
| I13 | Restart persistence | after a fresh `ServerFetch` on the same file DB, ownership decisions are identical (claim independent of process state) |
| I14 | Existing contract update | `isolation.test.ts` must be **rewritten**: its placement cases stay, but the two cases that assert foreign 200/204 become expected-404 with the reason recorded. Leaving them green is the failure condition |

### 15.3 Electron bridge

| ID | Case | Asserts |
| --- | --- | --- |
| E1 | Renderer top-level frame only | credential attached only for `frame.parent === null && isRendererUrl` (existing `ipc-security`/`sidecar-credentials` coverage extended) |
| E2 | Second window | same owner scope, same store — recorded as intended, not as isolation |
| E3 | Renderer receives no secret | `ready()` payload contains `url` only |
| E4 | Foreign `Authorization` header preserved | header injection does not overwrite an explicit one (existing behaviour) |

### 15.4 Tool / execution (mostly existing suites, extended)

| ID | Case | Existing coverage |
| --- | --- | --- |
| T1 | `read`/`write`/`edit`/`patch` foreign project ⇒ external approval | `project-folders-security.test.ts` (20/22 cases) |
| T2 | Junction/symlink ⇒ canonical classification | `file-access-escape.test.ts` (R-1 fix) |
| T3 | Removed folder revoked on next call | H5-1 test 13 |
| T4 | Subagent cannot widen project | folder suite test 13 + `session.ts:313-320` |
| T5 | Scope carried into tool context (new) | new: invocation in a scoped session has `authScope.projectID == session.projectV2ID` |
| T6 | Shell different cwd ⇒ approval | `tool-shell` suite |
| T7 | MCP single root remains (documented limitation) | `mcp-security.test.ts` (unchanged) |

### 15.5 Evidence standard for denials

For every denied case, the test must record:

1. the response status and body tag (404 `SessionNotFoundError`), with no resource fields;
2. a before/after byte comparison of every fixture file the operation would have touched;
3. the absence of the mutation in the store (row, title, inbox, env, jobs);
4. for queued work, that no execution started (no new `llm.stream`, no shell spawn).

### 15.6 Gate

ISO-3 may be marked resolved only when: I2–I9 pass, I14 is rewritten accordingly, I10 (owner unchanged) passes, and `bun run test:security` is re-run with the new suite registered in `packages/script/src/security-suite.ts`. That is the WP-17 closure criterion, not this phase's.

---

## 16. Performance considerations (4 GB target)

| Concern | Design position |
| --- | --- |
| Per-request cost | The resolver adds 0 extra queries on the 38 session routes: the session row is already loaded, and HTTP does not load the project row. The HMAC verify already happens. A project-row read is needed only for `rootsEpoch` validation, and can be skipped when the claim's epoch matches the store's counter |
| Full project rescans | **None.** No directory walk, no git call, no index |
| Database initialisation | Unchanged — no new store, no second DB |
| Authorization cache | **None at first instance.** If measurement later justifies one, it must be keyed by `(projectID, rootsEpoch)` and invalidated by the existing `ProjectV2.Event.Updated` bus event — an epoch bump, not a TTL |
| Background services | **Zero added.** No watcher, no daemon, no scheduler |
| Session duplication | **Zero.** No copies, no shadow rows, no duplicate projects |
| Global filesystem indexing | **None** |
| Event feed | Filter **per subscription**, not per event: resolve the visible project set once when the SSE stream opens, then drop foreign events in the existing `publish` loop (`event-feed.ts:48-68`). Per-event DB lookups would be the one genuinely expensive mistake — explicitly forbidden by this design |
| List pagination | Claim filter composes with the existing `filterConditions` (`store.ts:95-112`), so SQLite still uses the same indexes; `count` gets the same predicate |
| Measured baseline (from prior evidence, not re-measured here) | `PATCH /api/project-v2/:id` 3–7 ms; whole process tree 946 MB with the sidecar at 302 MB (WP-17A.06, 15.7 GB host). No benchmark was run in this phase — none is claimed |

**Expected impact:** unmeasurable at the p95 for session routes (one already-performed HMAC verify plus an integer comparison); one extra indexed `project_v2` read only where `rootsEpoch` must be revalidated; and a *reduction* in event-feed work because foreign subscribers simply do not enqueue. The 4 GB acceptance row stays **NOT VERIFIED** — this host has 15.7 GB and no representative hardware was available.

---

## 17. Remaining WP-17 dependencies

| Finding | Severity | Status at this HEAD | Evidence | Blocks ISO-3? |
| --- | --- | --- | --- | --- |
| **ISO-3 / F5-2 / B-3** | High | **OPEN — verified unenforced** | §3, §7; `isolation.test.ts` 5 pass | is ISO-3 |
| **R-1 / F5-1 / D-WP17-1** | High | **FIXED in tree** (canonical containment); POSIX paths NOT VERIFIED on this host; TOCTOU open | `file-access.ts:142-160`; `file-access-escape.test.ts` | No |
| **F-2 / G-4** (session move) | High | **OPEN — verified** | §11; `move.ts:85`, `projector.ts:483-497` | Yes — same boundary, must ship together |
| **W-1 / F5-4** (shell not confined) | High | **OPEN** | `shell.ts:117-161` authorizes cwd + parsed directories only | No (separate reach problem) |
| **W-2 / F5-5** (command-keyed approvals) | Medium | **OPEN** | `shell.ts:141-147` `save` from parsed command resources | No |
| **N-4 / F5-3** (MCP outside boundary) | Medium | **OPEN — limitation** | `mcp/client.ts:221,268` one root, cwd = location | No; scoped-exposure decision deferred |
| **S-1 / B-4** (provider text in logs) | Medium | **OPEN** | `util/error-summary.ts` | No |
| **F-1 / R-5, C-1** (MCP collisions, raw errors) | Medium | **OPEN** | `tool/mcp.ts` | No |
| **B-1 / FL-1** (flaky MCP test) | High (test) | Earlier recommendation recorded; `client.ts:248-251` now matches 404 **and** the 400 text, which is the proposed fix — **not re-executed here** | `mcp/client.ts:245-258` | No |
| **B-2** (mutation matrix) | High (test) | OPEN | prior review | No, but the ISO-3 suite must include mutation probes |
| **F6-1** (Edit project blank) | High (UI) | FIXED and verified (WP-17A.08) | `settings/shell.tsx`, `inventory.ts` | No |

Decisions still unowned: **D-WP17-7** (this document is its decision input), **D-WP17-1** (TOCTOU position), and the refuse-vs-re-home decision for `Session.move` — recorded here as **D-ISO3-6**.

---

## 18. Implementation work-package breakdown

Not authorised. Each package below is independently reviewable and independently revertible.

| ID | Scope | Files | Depends | Exit criteria |
| --- | --- | --- | --- | --- |
| **ISO3-02** | Scoped credentials: claim codec, pairing scope, legacy-token window | `auth.ts`, `pairing.ts`, `handlers/server.ts`, unit U1–U3 | D-WP17-7 approved | codec tests green; no route behaviour changed yet |
| **ISO3-03** | Authorized-session resolver + 33 route attachments (20 existing + 13 new) | `middleware/session-authorization.ts`, `session-location.ts`, `form-location.ts`, `protocol/groups/session.ts`, `handlers/session.ts` | 02 | I1, I2, I7, I8, I10, I11 green; I14 rewritten |
| **ISO3-04** | Store-wide + project surfaces | `handlers/session.ts` (list/active/stats), `handlers/event.ts`, `event-feed.ts`, `handlers/project.ts`, `protocol/groups/project.ts` | 03 | I3–I6 green; event feed filtered per subscription |
| **ISO3-05** | Relationship mutations: move + `setProjectV2` | `core/src/session/move.ts`, `core/src/session.ts`, runner re-derivation | 03, D-ISO3-6 | U6, U7, U9, I7(move) green; atomic re-home |
| **ISO3-06** | Tool/subagent scope propagation | `core/src/tool.ts`, `tool/plugin/subagent.ts`, invocation builders | 03 | U8, T5 green; existing folder suites unchanged |
| **ISO3-07** | Closure: mutation probes, security-suite registration, evidence | `packages/script/src/security-suite.ts`, new test files, evidence doc | 03–06 | `bun run test:security` green; ISO-3 closure record |

Rough sizing (estimation, not measurement): 02 small; 03 medium (mechanical breadth, low risk); 04 medium (event feed needs care); 05 medium (product decision attached); 06 small; 07 small–medium. The prior record's "1–2 days" estimate covered only the token+middleware idea and is too small for the surface actually enumerated in §7.

---

## 19. Security acceptance criteria

ISO-3 is resolved **only** when all of the following are demonstrated with the evidence standard of §15.5:

1. **Scoped credential isolation.** For every one of the 38 session-ID routes, a scoped caller targeting a foreign session receives 404 `SessionNotFoundError`, with no title, directory, project ID, message, diff, inbox item or event in the response or stream.
2. **No identifier-based access.** Possession of a session UUID, a project ID, a message ID or a `location` value never grants access to a scoped caller — proven for all four.
3. **Complete surface coverage.** All 38 routes, the 4 store-wide surfaces, the 8 project surfaces and the form escape hatch are covered; a route-by-route checklist is attached to the closure record.
4. **Zero side effects on denial.** Every denied mutation leaves rows, files, environment, inbox and job state byte-identical (I7).
5. **Owner unchanged.** The single-user local desktop, CLI and TUI flows behave exactly as before (I10, E1–E4).
6. **Relationship integrity.** `move` and `setProjectV2` cannot leave `location.directory` and `projectV2ID` disagreeing, and both require authorization covering source and destination (U6, U7, I7).
7. **Revocation is prompt.** Removing a folder association or re-homing a session takes effect on the next operation, including queued work already admitted (U9).
8. **Stale and orphaned state fails closed.** Missing project row, `projectV2ID = null`, and an unavailable location all deny scoped callers (U4, I12).
9. **No fallback.** A credential with an absent, malformed or unknown scope is rejected; there is no code path that treats "cannot determine scope" as owner, other than the explicitly dated legacy token window.
10. **Backward compatibility.** Project IDs, session IDs, conversations, history, project-first navigation, multi-folder sets, primary folder, single-folder projects and restart persistence are unchanged, demonstrated by the existing suites plus a real relaunch.
11. **The vulnerable tests are rewritten, not left green.** `isolation.test.ts` placement cases survive; its foreign-access assertions must be inverted with a recorded reason.
12. **No regression in the layers that already work.** `project-folders-security` (22), `file-access*` (34+2 skip), `tool-{read,write,edit,patch,search,shell,subagent}`, `permission*` and `mcp-security` suites remain green.

---

## 20. Verification performed in this phase

| Check | Command | Result |
| --- | --- | --- |
| Branch/HEAD | `git branch --show-current`, `git rev-parse HEAD` | `main`, `2c90427…` |
| Working tree | `git status --porcelain` | 55 entries (44 M, 11 ??) after this document; 54 pre-existing (44 M, 10 ??) — unchanged |
| Isolation contract (current behaviour) | `cd packages/server && bun test ./test/isolation.test.ts` | **5 pass / 0 fail, 36 assertions** — including foreign read 200 and store-wide unfiltered list |
| Route inventory | `grep -c` over `packages/protocol/src/groups/session.ts` | 43 endpoints; 20 session middleware; 5 form middleware; 38 session-addressed; **13 unguarded** |
| Auth claim | source read `auth.ts:33-63`, `pairing.ts:10-31` | no project claim — verified |
| Containment (R-1) | source read `file-access.ts:139-230` | canonical containment present — verified fixed |
| Move | source read `move.ts:69-200`, `projector.ts:483-497` | no root check; `project_v2_id` unchanged — verified |
| Subagent | source read `session.ts:302-359`, `subagent.ts:120-190` | inheritance + linkage check present — verified |
| Shell | source read `shell.ts:117-161` | cwd/parse gating only — verified |
| MCP | source read `mcp/client.ts:210-280` | one `roots/list` entry, cwd = location — verified |
| Bridge | source read `windows/security.ts:60-84`, `sidecar-credentials.ts` | top-frame Basic injection only — verified |

Not run, deliberately: no typecheck, no lint, no full suite, no `test:security`, no app launch — no source file changed, and none of those checks would validate a document. The only executable check performed was the isolation baseline, because this document makes a factual claim about what that suite pins.

---

## 21. Final report

```text
================================================================================
WP-17-ISO3-01 — ARCHITECTURE REVIEW REPORT
================================================================================
AUDIT STATUS:                     COMPLETE
ISO-3 ROOT CAUSE:                 VERIFIED
CALLER IDENTITY MODEL:            MISSING (designed in §5; not implemented)
SESSION OWNERSHIP:                NOT ENFORCED
HTTP AUTHORIZATION:               FAIL
ELECTRON BRIDGE:                  FAIL (transport isolation PASS; caller
                                  authorization absent — the bridge only proves
                                  "the renderer frame", never "which project")
CROSS-PROJECT ISOLATION:          FAIL
SESSION MOVE SECURITY:            FAIL (verified: no root check, projectV2ID
                                  unchanged, destination becomes the boundary)
SUBAGENT AUTHORIZATION:           PASS (scope inheritance + linkage verified)
                                  — qualified: no caller scope exists to inherit yet
MCP AUTHORIZATION:                BLOCKED (tool-level permission gating PASS;
                                  boundary/scoped-exposure decision N-4/F5-3 open)
BACKWARD COMPATIBILITY:           ASSESSED (compatible; legacy-token decision open)
RECOMMENDED ARCHITECTURE:         Option A — request-scoped authorization context
REQUIRED SOURCE CHANGES:          20 files (server 14 — 13 existing + 1 new
                                  middleware; core 6) + regenerated client
SECURITY TEST PLAN:               COMPLETE (design) — 0 tests written
EVIDENCE:                         doc/fix/evidence/WP-17-ISO3-01-ARCHITECTURE.md
IMPLEMENTATION AUTHORIZATION:     NOT GRANTED
WP-17A RELEASE STATUS:            NOT READY unless independently revalidated
================================================================================
```

**Required source paths (exact):**

`packages/server/src/auth.ts` · `packages/server/src/pairing.ts` · `packages/server/src/middleware/authorization.ts` · `packages/server/src/middleware/session-location.ts` · `packages/server/src/middleware/form-location.ts` · **new** `packages/server/src/middleware/session-authorization.ts` · `packages/server/src/handlers/session.ts` · `packages/server/src/handlers/project.ts` · `packages/server/src/handlers/event.ts` · `packages/server/src/handlers/server.ts` · `packages/server/src/event-feed.ts` · `packages/protocol/src/groups/session.ts` · `packages/protocol/src/groups/project.ts` · `packages/core/src/session.ts` · `packages/core/src/session/move.ts` · `packages/core/src/session/runner/index.ts` · `packages/core/src/session/runner/llm.ts` · `packages/core/src/tool.ts` · `packages/core/src/tool/plugin/subagent.ts` · `packages/core/src/project-roots.ts` · `packages/client/**` (regenerated only, per `AGENTS.md`).

**Three statements this report will not soften:**

1. ISO-3 is **open**, and the suite that should catch it currently **passes because it asserts the bug**.
2. The previously recommended fix location (`sessionLocationLayer` alone) is **insufficient** at this HEAD — 13 session routes and 4 store-wide surfaces bypass it.
3. Under the shipped single-user model, the only principal that exists is the owner. The design fixes *authorization for scoped callers*; it does not (and should not, in this phase) pretend to separate two local windows that deliberately share one credential.

**STOP.** No implementation was performed. No ISO-3 remediation, migration, schema change, test, generated client or planning-file update was made. The next action is a decision on D-WP17-7 and D-ISO3-6, not code.
