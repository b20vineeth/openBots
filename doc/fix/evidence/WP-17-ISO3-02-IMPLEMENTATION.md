# WP-17-ISO3-02 — Request-Scoped Authorization & Project Isolation Implementation

**Repository:** `D:\app\proj\openbots-dev`
**Date:** 2026-10-29
**Branch / HEAD:** `main` @ `2c904271c442eacaa1e4bb248bf44972bb4da7af` (`refactor: begin OpenTunnel removal and consolidate core workspace & task audit baselines`)
**Working tree:** 44 modified tracked paths and 12 untracked entries were recorded at the start of the preceding architecture investigation; the tree measured at the end of this phase holds **50 modified tracked paths and 12 untracked entries**, of which 11 are pre-existing and one is this document. The delta is **not attributable to this phase**: `packages/app/src/project-first/sidebar.tsx` (+248/−28) appeared as modified during the session and is a concurrent edit in a shared checkout. It was not read for authorization purposes, not reverted, and not staged. Nothing was reset, stashed, cleaned, committed, pushed or switched by this phase, which added exactly one path.
**Mode:** Read-only verification of the implementation gate + current source. **BLOCKED before production changes.**
**Platform:** Windows 11 Home `10.0.26300`, Bun `1.4.4`.

**IMPLEMENTATION STATUS: BLOCKED · PREREQUISITES: PARTIALLY BLOCKED (D-WP17-7 and D-ISO3-6 not approved) · ISO-3: OPEN**

**Gate status update (2026-10-29):** both decisions are now **APPROVED** — [DECISION-REGISTER.md](../planning/DECISION-REGISTER.md) §4, recorded in [WP-17-ISO3-DECISION-01.md](./WP-17-ISO3-DECISION-01.md). See §11. This document is left as the record of the blocked attempt and none of its findings were rewritten; ISO-3 remains **OPEN** because no code exists.

> Scope note: §2 and §3 of the task make formal approval of **D-WP17-7** (credential model) and **D-ISO3-6** (session-move behaviour) a hard gate: *"If either decision is not formally approved in repository evidence, document the missing approval and STOP."* Neither is approved. §4 below records the search that establishes this. No production file, test, schema, migration, generated client, dependency or planning document was modified.

---

## 1. Repository state (recorded before any action)

| Item | Value |
| --- | --- |
| Branch | `main` |
| HEAD | `2c904271c442eacaa1e4bb248bf44972bb4da7af` |
| Modified tracked paths | **50 at end of phase** — docs, publish/build scripts, `packages/app/src/settings/*`, `packages/app/src/project-first/sidebar.tsx` (concurrent, not this phase), `packages/core/src/file-access.ts`, four core test files, `bun.lock`, `package.json` |
| Untracked | **12 at end of phase** (11 pre-existing + this document): `WP-17-ISO3-01-ARCHITECTURE.md`, `WP-17-SECURITY-BLOCKER-CLOSURE.md`, `WP-17A-05/06/07/08`, `WP-17A-FINAL-HANDOVER.md`, `WP-PAIR-LAN-01B…`, `wp17a06/`, `wp17a08/`, `project-folders-security.test.ts`, `WP-17-ISO3-02-IMPLEMENTATION.md` |
| Package version | `2.1.4` |
| Package manager / runtime | Bun `1.4.4` |

All uncommitted work was left untouched. `git status --porcelain` was re-checked after this document was written: the only entry this phase can account for is this file. The additional modified path (`sidebar.tsx`) is a concurrent change in the shared checkout and is explicitly **not** claimed, reviewed or reverted here.

---

## 2. Prerequisite documents read

- [WP-17-ISO3-01-ARCHITECTURE.md](./WP-17-ISO3-01-ARCHITECTURE.md) — the approved-input architecture investigation (921 lines, read fully)
- [WP-17-ISO3-REMEDIATION.md](./WP-17-ISO3-REMEDIATION.md) — the earlier BLOCKED remediation attempt
- [WP-17-CODE-REVIEW.md](./WP-17-CODE-REVIEW.md), [WP-17A-05.md](./WP-17A-05.md), [WP-17A-07-RELEASE-READINESS.md](./WP-17A-07-RELEASE-READINESS.md), [WP-17A-FINAL-HANDOVER.md](./WP-17A-FINAL-HANDOVER.md)
- [WP-17A-PLAN.md](../planning/WP-17A-PLAN.md), [WP-17-PLAN.md](../planning/WP-17-PLAN.md), [MASTER-IMPLEMENTATION-TIMELINE.md](../planning/MASTER-IMPLEMENTATION-TIMELINE.md), [DECISION-REGISTER.md](../planning/DECISION-REGISTER.md)

Every prerequisite named in the task was present. **Architecture evidence is not missing.** The block is on decision approval, not on missing investigation.

---

## 3. The blocking finding: implementation authorization does not exist

### 3.1 D-WP17-7 — credential model

| Check | Result | Evidence |
| --- | --- | --- |
| Appears in the canonical decision register as approved | **NO** — `DECISION-REGISTER.md` records only `D-01…D-07` and `Q1…Q6`; `D-WP17-7` is not registered at all | [DECISION-REGISTER.md](../planning/DECISION-REGISTER.md) §2–§3 |
| Recorded status in the WP-17 plan | **"still open after WP-17.FIX-ISO3"** — recommendation documented, approval not granted | [WP-17-PLAN.md](../planning/WP-17-PLAN.md#L443) |
| Recorded as a closure blocker | **B-3, BLOCKED on D-WP17-7 approval** | [WP-17-PLAN.md](../planning/WP-17-PLAN.md#L407), [MASTER-IMPLEMENTATION-TIMELINE.md](../planning/MASTER-IMPLEMENTATION-TIMELINE.md) WP-17 row |
| Architecture doc's own authorization line | **`IMPLEMENTATION AUTHORIZATION: NOT GRANTED`** | [WP-17-ISO3-01-ARCHITECTURE.md](./WP-17-ISO3-01-ARCHITECTURE.md#L906) |
| Architecture doc's stated next action | *"The next action is a decision on D-WP17-7 and D-ISO3-6, not code."* | same document, closing paragraph |
| Work-package precondition | `ISO3-02` is gated on **"D-WP17-7 approved"** | [WP-17-ISO3-01-ARCHITECTURE.md](./WP-17-ISO3-01-ARCHITECTURE.md#L829) |

### 3.2 D-ISO3-6 — session moves

`D-ISO3-6` occurs in exactly one place in the repository: the architecture investigation's §11.5, where it is explicitly recorded as **an open product decision and not implemented**:

> *"This is a product decision (**D-ISO3-6**), and it is not implemented here."*

It is absent from the decision register, from `WP-17-PLAN.md` §8's decision table, and from every planning file. **No approval record exists.**

### 3.3 Consequence

The task's own §20 implementation sequence requires the credential model in **Phase A ("Establish verified authorization context")** and the refuse/re-home decision in **Phase D**. Both phases depend on the two unapproved decisions. There is no approved sub-scope that can be implemented in isolation without silently taking a decision on the owner/scoped distinction and on cross-project move semantics — exactly what §3 forbids.

**Per §2 and §3 this work package stops here.** Implementing the authorization context would itself decide D-WP17-7 (it *is* the credential model), and enforcing a move policy would decide D-ISO3-6.

---

## 4. Independent verification of current source status

Every claim below was re-verified in source at this HEAD, not carried forward from prior evidence.

### 4.1 ISO-3 / F5-2 — no caller-to-project identity — **OPEN (verified)**

```ts
// packages/server/src/auth.ts:33-38
export function authorized(credentials: DecodedCredentials, config: Info) {
  if (Option.isNone(config.password) || credentials.username !== config.username) return false
  const password = Redacted.value(credentials.password)
  return password === config.password.value || verifySession(password, config)
}
```

- `issueSession` (`auth.ts:40`) signs `String(expires)` only — two dot-separated parts, no scope.
- `verifySession` (`auth.ts:46-48`) rejects any token whose `split(".").length !== 2`. **Adding a claim is a wire-format change**, which is why it is a decision, not a local patch.
- `ServerPairing.issue` (`pairing.ts:24-27`) stores a bare `true` under a random code and `consume` (`pairing.ts:29`) returns `Effect<boolean>` — no project field anywhere in the pairing contract.
- `session-location.ts:25-26` still resolves the session from the store and immediately `instances.provide(session)` — no owner comparison exists to make.
- `setProjectV2` (`core/src/session.ts:508-512`) publishes `ProjectChanged` after only `projectV2At` root validation — no caller check.

### 4.2 Endpoint recount (task §8) — **no drift from the prior investigation**

Recounted at this HEAD against `packages/protocol/src/groups/session.ts`:

| Measure | Recount | Prior investigation | Verdict |
| --- | --- | --- | --- |
| `HttpApiEndpoint.*` registrations | **43** | 43 | match |
| Session-ID addressed (`:sessionID` in path) | **38** | 38 | match |
| `.middleware(sessionLocationMiddleware)` | **20** (lines 262, 279, 295, 319, 355, 375, 394, 417, 436, 456, 472, 488, 503, 512, 604, 624, 644, 663, 703, 719) | 20 | match |
| `.middleware(formLocationMiddleware)` | **5** (lines 748, 764, 779, 795, 811) | 5 | match |
| Session-addressed with **neither** middleware | **13** | 13 | match |
| Not session-addressed | **5** (`list`, `stats`, `create`, `import`, `active`) | 5 | match |

The 13 unguarded routes, confirmed by name at this HEAD: `session.export` (`:204`), `session.get` (`:230`), `session.remove` (`:243`), `session.move` (`:329`), `session.context` (`:516`), `session.diff` (`:529`), `session.inbox.list` (`:554`), `session.inbox.cancel` (`:568`), `session.inbox.update` (`:581`), `session.log` (`:673`), `session.message` (`:730`), `session.environment` (`:821`), `session.view` (`:835`).

The prior counts are accurate and the vulnerable surface is unchanged.

### 4.3 ISO3-F1 … ISO3-F8 — current status

| ID | Finding | Status at this HEAD | Evidence |
| --- | --- | --- | --- |
| **ISO3-F1** | No caller-to-project claim anywhere in the auth path | **OPEN** | `auth.ts:33-48`, `pairing.ts:10-29` |
| **ISO3-F2** | 13 session-ID routes bypass location middleware, read global store | **OPEN** | §4.2 |
| **ISO3-F3** | Store-wide disclosure: unfiltered `session.list`, `session.active`, `session.stats`, `/api/event` | **OPEN** | `handlers/session.ts`, `handlers/event.ts` (unchanged); pinned by `isolation.test.ts` |
| **ISO3-F4** | Project surface unscoped (`/api/project-v2*`, legacy `/api/project`) | **OPEN** | `handlers/project.ts` unchanged |
| **ISO3-F5** | `PATCH /api/session/:id { projectV2ID }` mutates ownership with no caller check | **OPEN** | `core/src/session.ts:508-512` |
| **ISO3-F6** | `session.move` changes the filesystem boundary, validates only the legacy project | **OPEN** | `core/src/session/move.ts:85` |
| **ISO3-F7** | `FormLocationMiddleware` `sessionID === "global"` bypasses the session row | **OPEN** | `middleware/form-location.ts:27-31` (comment now marks it "temporary", behaviour unchanged) |
| **ISO3-F8** | 5-minute pairing code mints a 30-day server-wide token | **OPEN** | `auth.ts:40`, `pairing.ts:24` |

No finding in ISO3-F1…F8 is closed, and none has regressed since the architecture investigation.

### 4.4 R-1 / F5-1 — canonical containment — **FIXED (re-verified)**

```ts
// packages/core/src/file-access.ts:123, 145, 150
const canonical = Effect.fn("FileAccess.canonical")(...)
const target = yield* canonical(absolute)
? canonical(boundary).pipe(Effect.map((resolved) => containsDirectory(resolved, target)))
```

Containment is now classified on the resolved target, matching `WP-17-SECURITY-BLOCKER-CLOSURE.md`. **This is unchanged by this work package and must not be modified** (task §14). The TOCTOU window recorded in that closure remains open and out of scope.

### 4.5 F-2 / G-4 — session move escapes project roots — **OPEN (verified)**

```ts
// packages/core/src/session/move.ts:85
const project = yield* projects.resolve(directory)
```

`resolveDestination` (`move.ts:74-103`) expands `~`, requires the destination to exist and be a directory, and then resolves the **legacy** project only. There is:

- no `projectV2ID` root-set check,
- no caller authorization check,
- no `ProjectChanged` publication alongside `Moved`, so `location.directory` (the internal `FileAccess` boundary) and `projectV2ID` (the folder-authorization owner) can disagree after a move.

`ProjectRoots.forSession` (`project-roots.ts:56-70`) still reads `session.projectV2ID` and fails closed to `{ projectID: undefined, folders: [] }` — correct shape, but never consulted by the HTTP layer.

### 4.6 W-1 / W-2, N-4 / F5-3, subagent — **status unchanged, out of ISO-3 scope**

| Finding | Status | Evidence |
| --- | --- | --- |
| **W-1 / F5-4** shell not confined after approval | **OPEN** | `tool/plugin/shell.ts:122-153`: cwd + every parsed `cd` are resolved and externally authorized, then the command runs unconfined |
| **W-2 / F5-5** approvals keyed by command | **OPEN** | `shell.ts:144` `save: parsed.commands.map((command) => command.save)` |
| **N-4 / F5-3** MCP outside the boundary | **OPEN (limitation)** | `mcp/client.ts:221` advertises exactly one root (`location.directory`); `:268` `cwd` = that directory |
| Subagent scope inheritance | **PASS (unchanged)** | child project derives from parent; no widening path exists |

These are separate findings. ISO-3 does not close them and this document does not claim otherwise (task §14, §16, §24).

---

## 5. Verification performed

| Check | Command | Result |
| --- | --- | --- |
| Branch / HEAD | `git rev-parse --abbrev-ref HEAD`, `git rev-parse HEAD` | `main`, `2c904271…` |
| Working tree preserved | `git status --porcelain`, `git diff --stat` | 50 modified + 12 untracked at end (vs 44 + 12 at the preceding investigation's entry); delta = this document + concurrent `sidebar.tsx`; nothing stashed/reset/committed |
| Isolation baseline (current behaviour) | `cd packages/server && bun test ./test/isolation.test.ts` | **5 pass / 0 fail, 36 assertions, exit 0** (1.34 s) |
| Endpoint recount | `grep -c` / `grep -n` over `protocol/src/groups/session.ts` | 43 / 38 / 20 / 5 / 13 — matches §4.2 |
| Auth claim | source read `auth.ts:33-63`, `pairing.ts:1-35` | no project claim — verified |
| Session resolver | source read `middleware/session-location.ts` | no ownership check — verified |
| Form escape hatch | source read `middleware/form-location.ts:27-31` | present — verified |
| Reassignment | source read `core/src/session.ts:508-512`, `:284-300` | no caller check — verified |
| Move | source read `core/src/session/move.ts:68-160` | legacy project only, no roots check — verified |
| Containment (R-1) | source read `core/src/file-access.ts:123,145,150` | canonical classification present — fixed |
| Ownership derivation | source read `core/src/project-roots.ts:56-70` | stored-state only, fail-closed — verified |
| Shell / MCP | source read `tool/plugin/shell.ts:122-153`, `mcp/client.ts:206,221,268` | unchanged — verified |
| Decision approval | `grep -rn "D-WP17-7\|D-ISO3-6\|ISO3-02\|IMPLEMENTATION AUTHORIZATION" doc/fix` | **no approval record** — blocker |

**The isolation suite passing is not evidence of isolation.** `test/isolation.test.ts` "a session keeps the placement it was created with, whatever location asks" and "listing is scoped by the filter, not by the requesting location" assert the *currently vulnerable* contract (foreign read served, unfiltered list spanning the store). Under task §18 those two cases must be inverted when the boundary lands — not left green. They were **not** modified here.

### Checks deliberately not run

- **No typecheck, no lint, no `bun run check`, no `test:security`, no full suite, no Electron launch.** No source file changed, so there is nothing for them to validate. The task forbids a full repository suite without separate approval (§23).
- **No security regression tests were written.** Task §18 requires 18 scenarios including real HTTP authorization boundaries; every one of them needs an authorization context that does not exist. Writing them now would encode a non-existent contract.
- **No destructive or synthetic security probing** was performed against user projects (task §19).

---

## 6. Required artifacts — state

| Artifact | State | Reason |
| --- | --- | --- |
| Authorization context (Phase A) | **NOT BUILT** | decides D-WP17-7 |
| `authorizeProject` / `authorizeSession` (Phase B) | **NOT BUILT** | depends on Phase A |
| Endpoint coverage (Phase C) | **NOT ENFORCED** — matrix in §4.2 | depends on Phase B |
| `projectV2ID` restriction + safe moves (Phase D) | **NOT ENFORCED** | decides D-ISO3-6 |
| Paired-device scope (Phase E) | **NOT BUILT** | decides D-WP17-7 |
| Regressions / compatibility (Phase F) | **BASELINE ONLY** | nothing to regress |
| Protocol / Server `HttpApi` change | **NONE** — `bun run generate` not required | no protocol change |

---

## 7. Before / after security behaviour

**Before this work package:** a known foreign session UUID is served with 200 for any holder of the server credential; `PATCH` returns 204 and mutates; `DELETE` returns 204; `session.move` relocates a session and makes the destination its internal boundary while `projectV2ID` still names the old project.

**After this work package:** **identical.** No behaviour changed, because no code changed.

---

## 8. Exact approvals required to unblock

Both must be recorded in repository evidence (a decision-register row or an explicit approval note), not assumed:

1. **D-WP17-7 — credential model.** Approve request-scoped authorization: one unscoped **owner** principal (the server password / Electron sidecar credential) plus individually scoped, revocable **project-scoped** credentials for paired devices. This also approves the token wire-format change (`expires.scope.signature` with a legacy two-part fallback) that `verifySession`'s `parts.length !== 2` currently forbids.
2. **D-ISO3-6 — session moves.** Approve **refuse-by-default** for moves that leave the session's authorized project roots, with **no automatic re-homing**, preserving existing sessions and their project relationships. (If re-homing is preferred instead, that is a different implementation and must say so.)

Also still unowned and needed before Phase D is complete: whether `PATCH { projectV2ID }` should be owner-only or dual-scope (source **and** destination).

---

## 9. Remaining WP-17 dependencies (unchanged by this document)

| Finding | Severity | Status | Blocks ISO-3? |
| --- | --- | --- | --- |
| **ISO-3 / F5-2 / B-3** | High | **OPEN — verified** | is ISO-3 |
| **R-1 / F5-1** | High | **FIXED** (canonical containment); TOCTOU + POSIX unverified | No |
| **F-2 / G-4** (move) | High | **OPEN — verified** | Yes — same boundary |
| **W-1 / F5-4** (shell reach) | High | **OPEN** | No |
| **W-2 / F5-5** (command-keyed approvals) | Medium | **OPEN** | No |
| **N-4 / F5-3** (MCP outside boundary) | Medium | **OPEN — limitation** | No |
| **S-1 / B-4** (provider text in logs) | Medium | **OPEN** | No |
| **B-1 / FL-1** (flaky MCP reconnect) | High (test) | OPEN per prior record; not re-executed | No |
| **B-2** (mutation matrix) | High (test) | OPEN | No, but ISO-3 closure needs mutation probes |

No WP-17 finding is closed, reclassified or downgraded here. No planning document was edited, because the task permits planning updates "only where appropriate and explicitly permitted" and no such permission was granted for a blocked attempt.

---

## 10. Final report

```text
================================================================================
WP-17-ISO3-02 — SECURITY IMPLEMENTATION REPORT
================================================================================
IMPLEMENTATION STATUS:            BLOCKED (decision approval missing — §9.1/§9.2)
PREREQUISITES:                    BLOCKED — documents all present; D-WP17-7 and
                                  D-ISO3-6 not approved
CALLER IDENTITY:                  NOT IMPLEMENTED (verified absent: auth.ts:33-48,
                                  pairing.ts:10-29)
PROJECT AUTHORIZATION:            NOT IMPLEMENTED
SESSION OWNERSHIP:                NOT ENFORCED (session-location.ts:25-26)
HTTP AUTHORIZATION:               FAIL (unchanged)
SESSION ENDPOINT COVERAGE:        0 enforced / 38 session-addressed
                                  (20 + 5 middleware without ownership check,
                                  13 with no middleware at all)
GLOBAL ENDPOINT ISOLATION:        FAIL (unchanged)
SESSION PROJECT REASSIGNMENT:     FAIL (unchanged; core/src/session.ts:508-512)
SESSION MOVE SECURITY:            FAIL (unchanged; core/src/session/move.ts:85)
ELECTRON COMPATIBILITY:           NOT VERIFIED (no code changed)
PAIRED DEVICE AUTHORIZATION:      BLOCKED (D-WP17-7 unapproved)
SUBAGENT AUTHORIZATION:           PASS (pre-existing inheritance; unchanged)
MCP AUTHORIZATION:                BLOCKED (N-4/F5-3 open; unchanged)
CROSS-PROJECT ISOLATION:          FAIL (verified: isolation suite still pins
                                  foreign 200 / unfiltered list)
PERMISSION REVOCATION:            PASS for folders (H5-1, unchanged);
                                  NOT APPLICABLE for credentials (none scoped)
ZERO-SIDE-EFFECT CHECKS:          NOT APPLICABLE (0 denials implemented)
FOCUSED TESTS:                    5 passed / 0 failed / 0 skipped
                                  (isolation baseline only; asserts current
                                  vulnerable contract)
TYPECHECK:                        NOT RUN (no source file changed)
LINT:                             NOT RUN (no source file changed)
FILES CHANGED:                    none in production code
                                  ADDED: doc/fix/evidence/WP-17-ISO3-02-
                                  IMPLEMENTATION.md
REMAINING BLOCKERS:               D-WP17-7 (credential model) not approved;
                                  D-ISO3-6 (session move) not approved;
                                  projectV2ID policy (owner vs dual-scope) unowned
EVIDENCE:                         doc/fix/evidence/WP-17-ISO3-02-IMPLEMENTATION.md
ISO-3 STATUS:                     OPEN
WP-17A RELEASE STATUS:            NOT READY until independently revalidated
================================================================================
```

**Three statements this report will not soften:**

1. **The gate is real, not procedural.** Implementing Phase A *is* deciding D-WP17-7: it requires choosing who is owner, who is scoped, and how the token wire format changes. No reading of the task allows that choice to be made implicitly by a code change.
2. **The prior counts are still accurate.** 43 / 38 / 20 / 5 / 13 reconciled exactly at this HEAD, so the implementation surface is not drifting — it is simply still unenforced.
3. **The passing isolation suite remains the main risk.** It reports 5 pass / 0 fail at this HEAD, and two of those cases assert the vulnerable behaviour. Any release decision that treats a green suite here as isolation would be wrong.

**STOP.** No production code, test, schema, migration, protocol, generated client, dependency or planning file was changed. The next action is a decision on **D-WP17-7** and **D-ISO3-6**, not code.

---

## 11. Addendum (2026-10-29) — decision gate satisfied

This addendum records a later decision. It does not alter §1–§10, which stand as the state measured at `2c90427` when this work package stopped.

| Item | Then (§3) | Now |
| --- | --- | --- |
| **D-WP17-7** — credential model | not approved, not in the register | **APPROVED (not yet applied)** — request-scoped owner + project-scoped credentials, `v2` signed claim, legacy v1 tokens rejected |
| **D-ISO3-6** — session moves | a single open mention in the architecture doc | **APPROVED (not yet applied)** — refuse-by-default outside the owning project's roots, no re-home, no `projectV2ID` change |
| Approval artefact | none existed | [WP-17-ISO3-DECISION-01.md](./WP-17-ISO3-DECISION-01.md); register §4 |

**Consequence for the prerequisite check in §2/§3:** the gate is satisfied, so **WP-17-ISO3-02 may begin**. It is authorised for Phases **A, B, C, D (move branch)** and **F**. It is **not** authorised for Phase **E** (per-credential revocation mechanism undecided — `Q-1`) or the Phase **D reassignment branch** (`PATCH { projectV2ID }` authority undecided — `Q-2`).

**What did not change:** ISO-3 stays **OPEN**; every finding in §4 remains open at this HEAD; the endpoint counts (43 / 38 / 20 / 5 / 13) are unchanged; `isolation.test.ts` still asserts the vulnerable contract and must be inverted, not deleted; and no production file, test, schema or protocol was modified by either work package.
