# WP-17-ISO3-02A — Trusted Caller Identity & Request-Scoped Authentication

**Repository:** `D:\app\proj\openbots-dev`
**Date:** 2026-10-29
**Branch / HEAD:** `main` @ `1cb79691e6316767140dafbb3130997dffcb7300`
**Mode:** Phase A implementation only. No session authorization, project ownership, session move, MCP or UI change.
**Platform:** Windows 11 Home `10.0.26300`, Bun `1.4.4`, package version `2.1.4`.

**IMPLEMENTATION: COMPLETE (Phase A) · CALLER IDENTITY: PASS · ISO-3: OPEN**

> Scope note: Phase A establishes *who* is calling. It does not yet decide *what they may reach* — that is Phase B/C and was not started. `/api/session` is still an unfiltered store read, and a project credential still authenticates successfully; §10 states this explicitly so a green test run is not mistaken for isolation.

---

## 1. Repository state

| Item | Value |
| --- | --- |
| Branch | `main` |
| HEAD | `1cb79691e6316767140dafbb3130997dffcb7300` (unchanged through this phase) |
| Working tree | 59 dirty paths on entry, all preserved. Nothing was reset, stashed, cleaned, committed, pushed or switched |
| Paths this phase touched | 3 source, 2 existing tests, 1 new test, 1 new document (§3) |
| Concurrent edits | The tree is shared. `doc/fix/evidence/WP-17A-04.md`, `packages/*/script/publish.ts` and `packages/desktop/scripts/prepare.ts` were already modified and were not read for this work, reverted, or staged |

## 2. Prerequisites verified

| Check | Result |
| --- | --- |
| **D-WP17-7** approved | **YES** — [DECISION-REGISTER.md](../planning/DECISION-REGISTER.md) §4, recorded in [WP-17-ISO3-DECISION-01.md](./WP-17-ISO3-DECISION-01.md) §4 |
| **D-ISO3-6** approved | **YES** — same rows. Not used by this phase (it governs moves, Phase D) |
| Phase A authorized | **YES** — [WP-17-ISO3-DECISION-01.md](./WP-17-ISO3-DECISION-01.md) §9.1 lists Phase A (claim codec, pairing scope, legacy rejection) as authorised |
| **Q-1** (per-credential revocation) | **OPEN** — this phase therefore issues no paired-device credential (§7) |
| **Q-2** (`projectV2ID` reassignment) | **OPEN** — untouched |
| Architecture evidence | [WP-17-ISO3-01-ARCHITECTURE.md](./WP-17-ISO3-01-ARCHITECTURE.md) §§4–6, 10, 12–14; [WP-17-ISO3-02-IMPLEMENTATION.md](./WP-17-ISO3-02-IMPLEMENTATION.md) §11 |

## 3. Files changed

| Path | Change |
| --- | --- |
| `packages/server/src/auth.ts` | **rewritten** — v2 claim codec, `Principal`/`AuthorizationContext`, `RequestAuthorization` service, `authenticate`, `authenticateSecret`, `issue`, `signPayload`, `verify`. `authorized`, `issueSession`, `verifySession` and the `-v1` key derivation removed |
| `packages/server/src/middleware/authorization.ts` | `requestAuthorization` returns the verified context; the middleware provides it per request; `authorizedRequest` remains a boolean adapter for the pre-HttpApi gate in `process.ts` |
| `packages/server/src/handlers/server.ts` | pairing redemption consumes the code and issues **no** credential (§7). No protocol change |
| `packages/server/test/auth.test.ts` | **rewritten** — 7 tests over the codec and context |
| `packages/server/test/authorization.test.ts` | **new** — 5 real-HTTP boundary, concurrency and cookie tests |
| `packages/server/test/process.test.ts` | the real-server pairing test now asserts refusal, and keeps the cookie same-origin assertions using a directly issued credential |

No protocol file changed, so no `bun run generate` was required. No schema, migration, dependency, UI or core file changed.

## 4. Authentication flow

```text
HTTP request
  │
  ├─ Authorization middleware (packages/server/src/middleware/authorization.ts)
  │     ├─ ticket routes (PTY / persistent PTY / client MCP) and /auth/connect/:code → pass through, unchanged
  │     └─ requestAuthorization(request, config)
  │           ├─ credentialFromRequest: ?auth_token=, or Basic  (header wins; cookie is the fallback)
  │           │     └─ ServerAuth.authenticate
  │           │           ├─ username must equal the configured username
  │           │           ├─ secret === server password  → { kind: "local-owner", credentialId: "owner" }
  │           │           └─ otherwise verify(secret) → signed claim decides the scope
  │           └─ cookie fallback (same-origin only) → ServerAuth.verify
  │
  ├─ Some(context) → Effect.provideService(effect, ServerAuth.RequestAuthorization, context)
  └─ None          → 401 UnauthorizedError (+ Basic challenge for non-browser requests)
```

Three properties the shape enforces:

- **The context is built from the credential only.** `authenticate`/`verify` never receive the request, the session row or a header value, so there is nothing client-controlled to widen.
- **It is request-scoped.** It is provided with `Effect.provideService` inside the middleware's per-request effect; there is no module-level state, no `Ref`, and no cache. Concurrent requests cannot observe each other (§9).
- **Absence is explicit.** When no password is configured the server has no credential to verify, so the middleware stays a pure pass-through (`Authorization.of((effect) => effect)`) and **no principal is invented** — an `Option.none` is not an owner.

`process.ts` still calls `authorizedRequest` for the pre-HttpApi gate (fallback shell, early `/api/info`); that is now a thin `Option.isSome` adapter over the same single decode path, so the two gates cannot disagree.

## 5. Token format

```text
v2.<payload>.<mac>

payload = base64url(JSON{ exp, scp, prj?, cid })
  exp : integer unix seconds  — mandatory, `exp * 1000` must be in the future
  scp : "owner" | "project"   — mandatory, closed set
  prj : string                — required for "project", refused if present with "owner"
  cid : string, non-empty     — credential identity ("owner" for the owner)

mac     = base64url(HMAC-SHA256(K, "v2." + payload))
K       = HMAC-SHA256(serverPassword, "openbots-session-v2")
```

Implemented exactly as approved in [WP-17-ISO3-DECISION-01.md](./WP-17-ISO3-DECISION-01.md) §4.3: no new claim, no changed wire format.

Verification order, all fail-closed: three parts → prefix is `v2` → MAC over the signed prefix (constant-time compare) → claim decodes → claim is canonical → `exp` in the future → scope mapped to a principal. The `-v2` key domain means a `v1` signature can never validate as `v2`, and vice versa.

**Claim strictness.** The payload must be exactly `JSON.stringify` of its own parse. That rejects duplicate keys (one signed text must not mean two things), stray whitespace, and missing/extra/ill-typed fields. It does not reject key order, because reordering cannot change what a signed text means.

**Signing-key separation is load-bearing**, not cosmetic: the test suite proves that stripping the `v2.` prefix from a valid credential yields a two-part string that still authenticates nobody.

## 6. Legacy token rejection

A version 1 token was `<expires>.<signature>`: two parts, no scope, and therefore no way to say what it authorises. Every shape of it is refused:

| Presented | Result |
| --- | --- |
| Two-part token, as `Basic` password | **401** — not treated as owner |
| Two-part token in `?auth_token=` or the cookie | **401** |
| `v3.…`, four parts, empty payload, non-JSON, JSON array, signed-but-malformed claim | **401** |
| Non-canonical claim (duplicate keys, whitespace, unknown scope, `prj` on an owner claim) | **401** |

There is no "default to owner" path anywhere: a claim either names a scope or is rejected. Rotation of the server password still revokes every credential of every version, because the key is derived from it.

## 7. Pairing issuance is disabled

**This is a deliberate, temporary regression, and it has a cause.**

Q-1 (how a *single* paired credential is revoked) is unresolved and this work package was forbidden to implement a registry, registry file or epoch. Without one, a credential handed to a device can only be revoked by rotating the password — which signs out every device the owner has. Issuing one anyway would re-create, one version number higher, exactly the credential the approved decision refused: an unverified, unrestricted secret with no lifecycle.

So `GET /auth/connect/:code` now consumes the code and returns **401** with *"Pairing is disabled until per-device credential revocation is approved."* — for both the browser (HTML) and API (JSON) paths. No cookie is set, no token is returned, and the code is burned so a redeemed link cannot be retried. `POST /api/pair` still mints a 5-minute code (changing it would require a protocol change); the rough edge that a code now cannot be redeemed is recorded in §11.

The codec itself supports `scp: "project"` completely, which is what lets Phases B/C be built and tested with synthetic credentials while production issuance stays shut.

## 8. Compatibility

| Area | Result | Evidence |
| --- | --- | --- |
| Desktop renderer → Electron main → sidecar | **PASS (shaping unchanged)** — main still attaches `Basic openbots:<password>` for its own top frame only; `sidecar-credentials.ts` was not touched | `packages/desktop/src/main/service/sidecar-credentials.test.ts` — 2 pass |
| Owner over Basic | **PASS** — password → `local-owner` | `auth.test.ts`, `authorization.test.ts`, `process.test.ts` |
| CLI / TUI | **PASS** — they authenticate with the owner password over Basic, which is unchanged | `process.test.ts` real server; `cli.test.ts` |
| Embedded / no-password servers (workerd, simulation) | **PASS** — pass-through preserved, no principal invented | `workerd.test.ts` |
| Projects, conversations, folders, session data | **UNTOUCHED** — no schema, store or id change | diff limited to §3 |
| Pairing flow | **REGRESSED BY DESIGN** — see §7 | `process.test.ts` asserts the refusal |
| Electron runtime | **NOT VERIFIED** — no app launched; only the credential-shaping test was executed | §11 |
| Protocol / generated client | **UNCHANGED** — no `HttpApi` edit, no regeneration | `git diff` limited to §3 |

**Owner-credential limitation, restated rather than papered over:** the password lives in `service-local.json`, written `mode: 0o600` with an atomic rename (`cli/src/services/service-registration.ts:39`). That excludes other OS users, not other processes running as the same user, and on Windows the mode is subject to ACL inheritance rather than POSIX bits. No DPAPI/Keychain protection exists and none is claimed. That gap is proposed as **D-WP17-9** and was explicitly out of scope here.

## 9. Verification

| Check | Command | Result |
| --- | --- | --- |
| Codec / context unit tests | `cd packages/server && bun test ./test/auth.test.ts` | **7 pass / 0 fail**, 41 assertions |
| HTTP boundary, concurrency, cookie | `bun test ./test/authorization.test.ts` | **5 pass / 0 fail**, 32 assertions |
| Real server auth + pairing | `bun test ./test/process.test.ts` | **3 pass / 0 fail**, 138 assertions |
| Request-path regression | `bun test ./test/{isolation,fetch,cli,workerd,cors,handler-policy,client-mcp,request-tracing,session-instances}.test.ts` | **30 pass / 0 fail**, 275 assertions (23.7 s) |
| Desktop credential shaping | `cd packages/desktop && bun test ./src/main/service/sidecar-credentials.test.ts` | **2 pass / 0 fail** |
| Typecheck (bun) | `cd packages/server && bun run typecheck` | **No type errors in 1,324 files** (4.95 s) |
| Typecheck (tsc) | `cd packages/server && bun run typecheck:tsc` | **exit 0**, no diagnostics |
| Lint | `bunx oxlint` on the 6 changed files | **0 errors / 0 warnings** |

**Not run:** no repository-wide `bun run check`, no `test:security`, no Electron or TUI launch, no packaging. A full-suite run is outside this work package. Nothing above is claimed for a command that was not executed.

### What the tests prove

- A valid owner password and a valid signed credential both authenticate; wrong password, wrong username, missing credential, `Bearer` instead of `Basic`, tampered MAC, extended expiry, unknown version, expired credential and every v1 shape are refused with `401` and an `UnauthorizedError` body.
- Claims cannot be widened without the key: editing `prj`, swapping `scp` to `owner`, or extending `exp` all fail the MAC. Forging a *correctly signed* but ambiguous claim (duplicate keys, `prj` on owner, unknown field, unknown scope, whitespace) is refused by the canonical check.
- **No cross-request leakage:** 40 concurrent requests alternating owner / project / wrong password / no credential / tampered were dispatched in parallel and each response matched its own request's expected status.
- **Zero side effects on refusal:** a 401 creates no session row (the isolation suite's own assertion) — refusals happen before any handler runs.
- The cookie is honoured only same-origin, and a tampered cookie is refused.

### Performance (measured, this host)

| Path | Cost |
| --- | --- |
| Owner password (all desktop, CLI and TUI traffic) | **0.19 µs/op** — one string compare, unchanged from before |
| Signed credential verify (HMAC + base64 + claim parse) | **7.11 µs/op** over 100,000 iterations |

The password path is the one every shipped client uses, so the added work is not on it. 7 µs is the worst case for a credential-bearing request and needs no cache, no extra query and no new process; nothing in this change touches the event feed, the store or the filesystem.

## 10. Remaining limitations

1. **ISO-3 is not fixed.** This phase authenticates. It does not authorize. A project credential currently reaches `/api/session` like an owner does, because Phase B (shared `authorizeProject`/`authorizeSession`) and Phase C (endpoint coverage, store-wide filters, event isolation) do not exist yet. The test that asserts a project credential gets `200` on `/api/session` is there to make that boundary visible, and it must be inverted in Phase C.
2. **No per-device revocation (Q-1).** Only password rotation.
3. **Pairing is unusable** until Q-1 lands (§7).
4. **`POST /api/pair` still mints unredeemable codes** — a rough edge, not a security issue.
5. **Owner credential at rest** is filesystem-only (§8).
6. **No-password servers provide no context.** Phase B must decide how that mode maps (implicit owner vs refuse) — it is not decided here, and inventing a principal for it would have been an unapproved authorization grant.
7. **Electron runtime not exercised.**

## 11. Q-1 / Q-2 status and Phase B follow-ups

| Item | Status |
| --- | --- |
| **Q-1** per-credential revocation + scoped TTL | **OPEN — unchanged.** Blocks repair of pairing and Phase E. Options remain: `paired_credential` table (schema approval), registry file, or a per-project epoch (coarsest). |
| **Q-2** `PATCH { projectV2ID }` authority | **OPEN — unchanged.** Blocks the reassignment branch of Phase D. |

**Phase B must:**

1. Build `authorizeProject`/`authorizeSession` reading `ServerAuth.RequestAuthorization` — the service is already provided per request, so no new plumbing is needed.
2. Decide the no-password mode explicitly (see §10.6).
3. Apply the fail-closed rules recorded as `Q-4`: unassigned (`projectV2ID = null`) and stale-project sessions are owner-only.
4. Take the denial status codes from `Q-3` (404 to conceal existence, 403 only where the caller already legitimately knows the resource).
5. Make the project credential test in `authorization.test.ts` expect its future refusal, and add the foreign-session matrix over real HTTP.

## 12. Final report

```text
================================================================================
WP-17-ISO3-02A — IMPLEMENTATION REPORT
================================================================================
IMPLEMENTATION:              COMPLETE (Phase A only)
DECISION APPROVAL:           VERIFIED — D-WP17-7 and D-ISO3-6 approved (register §4)
OWNER AUTHENTICATION:        PASS — password → local-owner; wrong/missing/other username → 401
V2 TOKEN VERIFICATION:       PASS — scoped claims, expiry, MAC, canonical claim, key domain
LEGACY V1 REJECTION:         PASS — every two-part shape refused, never assumed owner
REQUEST CONTEXT ISOLATION:   PASS — per-request Effect service; 40-request interleaved probe
ELECTRON COMPATIBILITY:      PASS for credential shaping; runtime NOT VERIFIED
CLI/TUI COMPATIBILITY:       PASS (owner password path unchanged; real-server test)
PAIRING ISSUANCE:            DISABLED — 401 on redemption; codec supports project scope
FOCUSED TESTS:               47 passed / 0 failed / 0 skipped
TYPECHECK:                   PASS (bun: 1,324 files, no errors; tsc -b: exit 0)
LINT:                        PASS (0 errors / 0 warnings on 6 changed files)
FILES CHANGED:               packages/server/src/auth.ts
                             packages/server/src/middleware/authorization.ts
                             packages/server/src/handlers/server.ts
                             packages/server/test/auth.test.ts
                             packages/server/test/process.test.ts
                             packages/server/test/authorization.test.ts (new)
                             doc/fix/evidence/WP-17-ISO3-02A-IMPLEMENTATION.md (new)
REMAINING BLOCKERS:          Q-1 (per-device revocation) → pairing disabled, Phase E blocked
                             Q-2 (projectV2ID authority) → Phase D reassignment blocked
                             Phase B/C not built → cross-project isolation NOT fixed
ISO-3 STATUS:                OPEN
WP-17A RELEASE STATUS:       NOT READY
================================================================================
```

**Three statements this report will not soften:**

1. **Identity is not authorization.** A signed project credential authenticates today and is still unrestricted; only Phases B and C change that.
2. **Pairing is broken on purpose.** Issuing a credential that cannot be revoked individually would have re-created the exact defect the program is closing, one version higher.
3. **The owner secret is protected by filesystem permissions only.** Same-user processes can read it; no OS-bound protection exists or is claimed.

**STOP.** Phase A is complete and verified. Phase B was not started.
