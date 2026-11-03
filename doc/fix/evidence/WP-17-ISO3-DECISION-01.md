# WP-17-ISO3-DECISION-01 — Formal Security Architecture Decisions (D-WP17-7, D-ISO3-6)

**Repository:** `D:\app\proj\openbots-dev`
**Date:** 2026-10-29
**Branch / HEAD:** `main` @ `2c904271c442eacaa1e4bb248bf44972bb4da7af`
**Mode:** DECISION DOCUMENTATION ONLY. No production code, schema, migration, protocol, generated client, test or dependency changed.
**Platform of the source evidence:** Windows 11 Home `10.0.26300`, Bun `1.4.4`, package version `2.1.4`.

**D-WP17-7: APPROVED (not yet applied) · D-ISO3-6: APPROVED (not yet applied) · ISO-3: OPEN**

> Scope note: this document records two decisions and their consequences. It does not implement them, does not change a token, route or schema, and does not claim that ISO-3 is resolved. §9 states exactly what is and is not authorised afterwards.

---

## 1. Approval authority and provenance

The task states the two decisions above as the product owner's decisions and instructs that they be recorded as approved only if the work package carries the product owner's authorisation and the repository's governance permits it. Both are checked here.

| Check | Result |
| --- | --- |
| Governance model in force | [DECISION-REGISTER.md](../planning/DECISION-REGISTER.md) §1: *"Documentation only. Strictly records actual approved status; no approvals invented."* |
| Established convention for a recorded approval | A decision counts as approved when the decision owner records it in the register with a provenance reference — `Q6` is the precedent (`APPROVED & APPLIED`, provenance = commit `ba76e99` + evidence file) |
| Separate approver-identity registry or signature mechanism | **None exists** in the repository. No file names an approver, defines an approval ceremony, or stores a sign-off artefact |
| Precedent for refusing an unrecorded approval | `WP-04-P2-05-02.md` §"Approval-by-implicit-means check" stopped because *"no commit, evidence file, queue entry or register row records a sign-off"*. The missing element there was the **record**, not a signature |
| Authority basis for this record | The product owner's instruction in work package **WP-17-ISO3-DECISION-01** (2026-10-29), naming both decisions and their full content |

**Conclusion:** governance permits recording these decisions, and this document plus the register row is the record that was previously missing. Two limits are stated plainly rather than papered over:

1. **An agent cannot cryptographically attest that it was instructed by the product owner.** The provenance chain is the instruction text plus this record. Anyone auditing approval later must treat the instruction as the source of authority; nothing in the repository can independently confirm it.
2. **A recorded approval is not a code review, a threat-model sign-off, or a security attestation.** It authorises implementation within the stated scope and no further.

---

## 2. Repository state

| Item | Value |
| --- | --- |
| Branch | `main` |
| HEAD | `2c904271c442eacaa1e4bb248bf44972bb4da7af` on entry; `1cb7969` at verification |
| Working tree | Left exactly as found. This phase adds one path and appends to four documents (§9.3). Nothing was reset, stashed, cleaned, committed, pushed or switched |
| Concurrent activity | Another thread committed `1cb7969 feat(app): simplify project menu and enhance edit project dialog` **during this phase**. It touches only `packages/app/*` and `packages/desktop/src/renderer/*`; every source file cited in §3 is byte-identical between the two commits (`git diff --stat 2c90427..HEAD` over them is empty), so the findings below hold at `1cb7969`. The `sidebar.tsx` edit flagged by the previous work package was that thread's and is now committed by it; this phase did not read it, change it, revert it or stage it |

---

## 3. Inputs verified in this phase

Read and reconciled: [WP-17-ISO3-01-ARCHITECTURE.md](./WP-17-ISO3-01-ARCHITECTURE.md) (§5, §6.2, §11, §12, §13, §14), [WP-17-ISO3-02-IMPLEMENTATION.md](./WP-17-ISO3-02-IMPLEMENTATION.md), [WP-17-ISO3-REMEDIATION.md](./WP-17-ISO3-REMEDIATION.md) §8, [WP-17-PLAN.md](../planning/WP-17-PLAN.md) §7–§8, [DECISION-REGISTER.md](../planning/DECISION-REGISTER.md), [MASTER-IMPLEMENTATION-TIMELINE.md](../planning/MASTER-IMPLEMENTATION-TIMELINE.md).

Source re-read at this HEAD for the two decisions:

| Claim | Evidence |
| --- | --- |
| The owner credential is a shared secret, not a scoped identity | `packages/server/src/auth.ts:33-38` — `authorized()` compares `username` to `"openbots"` and the password to config, or delegates to `verifySession`; returns a **boolean** |
| Issued tokens carry an expiry and nothing else | `auth.ts:40-44` — `expires` only; `SESSION_TTL_SECONDS = 30 * 24 * 60 * 60` |
| The token wire format is fixed at two parts | `auth.ts:46-48` — `if (parts.length !== 2) return false` |
| Signature is password-derived and domain-separated | `auth.ts:60-63` — key = `HMAC-SHA256(password, "openbots-session-v1")`, then `HMAC-SHA256(key, payload)` base64url. Rotating the password revokes every token |
| Pairing codes are unscoped and boolean | `packages/server/src/pairing.ts:10-31` — 5-minute `Cache`, value `true`, `consume → boolean` |
| Only the browser cookie path consumes v1 tokens | `handlers/server.ts:36` is the **only** `issueSession` caller; `middleware/authorization.ts:66-71` is the only cookie verifier; desktop/CLI/TUI authenticate with Basic (`sidecar-credentials.ts:31`, `service-probe.ts:96`) |
| The cookie is same-origin only | `middleware/authorization.ts:64-70` — cross-`origin` requests cannot use it |
| The owner credential is a `0600` registration file | `cli/src/services/service-registration.ts:39` — `writeFileString(temp, encoded, { mode: 0o600 })` then rename; read by `desktop/src/main/service/background-service.ts:51,92` |
| Session ownership is stored and trusted | `core/src/project-roots.ts:56-70` — `session.projectV2ID` → project row → roots; fails closed to an empty set |
| Session reads have no owner comparison | `server/src/middleware/session-location.ts:25-26` — resolves, then `instances.provide(session)` |
| A move changes the internal boundary without changing ownership | `core/src/session/move.ts:85` — `projects.resolve(directory)` (legacy project only), destination becomes `location`; the projector does not write `project_v2_id` |
| Containment is canonical (R-1 fixed, do not touch) | `core/src/file-access.ts` — canonical target classification |

---

## 4. Decision D-WP17-7 — Credential model

**Status: APPROVED (not yet applied), 2026-10-29.**
**Register row:** [DECISION-REGISTER.md](../planning/DECISION-REGISTER.md) §4.

### 4.1 Decision

Adopt **request-scoped authorization**: the server validates a credential, derives a scope from it, and compares that scope with stored ownership before any project or session resource is served.

1. **Local Electron runs as a trusted owner principal.** The owner is authenticated by the server password in the registration file. This is unchanged and is what keeps single-user behaviour identical.
2. **Paired devices get individually identifiable credentials.** Each pairing produces a distinct credential identity; no two devices share one.
3. **Paired credentials carry explicit project permissions.** A scoped credential names exactly the project(s) the owner granted it.
4. **Identity and scope are validated server-side** on every request. The signed claim is the only source of scope.
5. **Credentials expire and can be revoked.** Revocation takes effect on the next request, not at the next restart.
6. **No implicit authorization.** Localhost, a loopback address, a VPN or private IP, a session UUID, a project ID in a query, body or header, and the `x-openbots-directory` header never establish or widen authority.
7. **Fail closed.** If a credential, its scope, or the resources that scope depends on cannot be verified, the request is refused. There is no "default to owner" path anywhere.
8. **The owner credential is protected from unrelated local processes as far as the existing platform security model permits.** See §4.6 for the precise, verified limit of this requirement.

### 4.2 Scope model

| Principal | Established by | Scope | Holder |
| --- | --- | --- | --- |
| **local-owner** | the server password (Basic), or an `scp: "owner"` token | all projects on this server | the local user, the Electron sidecar, the owner's own CLI/TUI |
| **paired-device** | an `scp: "project"` token with a signed project claim | exactly the named project | a paired browser/device, a shared-machine secondary client |

`principalId`/`credentialId` are identifiers, never secrets. The owner is a single stable principal (`owner`). A paired device's id is generated at pairing time and is what revocation, logs and audit refer to. Neither is derived from a request header, a socket address or a session ID.

### 4.3 Versioned credential format

The v1 token cannot carry scope — two dot-separated parts, no claim field — so the format must change. The approved format is:

```text
v2.<payload>.<mac>

payload = base64url(JSON{ exp, scp, prj?, cid })
  exp : integer unix seconds            — expiry, mandatory
  scp : "owner" | "project"             — mandatory; any other value is rejected
  prj : string                          — the projectV2ID; mandatory when scp="project",
                                          and rejected when present with scp="owner"
  cid : string                          — credential identity ("owner" for the owner)
mac     = base64url(HMAC-SHA256(K, "v2." + payload))
K       = HMAC-SHA256(password, "openbots-session-v2")     ← new domain separator
```

Four properties are deliberate:

- **The version lives in the signed prefix, not inside the payload.** `mac` covers `"v2." + payload`, so a token cannot be relabelled between versions; the version needs no independent validation and cannot drift from the encoding.
- **The domain separator changes.** `openbots-session-v2` is distinct from `openbots-session-v1`, so a v1 signature can never verify as v2 and a v2 signature can never verify as v1. This removes the downgrade path structurally rather than by a length check.
- **`scp` is mandatory and closed.** A token with no `scp`, or an unrecognised one, is rejected. `prj` on an owner token is a rejection, not ignored — it indicates a mis-issued or forged credential.
- **Password rotation still revokes everything**, because the key is still derived from the password.

Transport is unchanged: the same cookie name (`sessionCookieName`), the same Basic header, the same same-origin restriction on the cookie. Only the token string changes. `SESSION_TTL_SECONDS` (30 days) stays for owner tokens; a scoped credential's TTL is a parameter of the pairing flow (recommended 7 days, renewable by re-pairing) — see §7 Q-1.

### 4.4 Backward compatibility

This is the part the architecture document left as `NEEDS DECISION` (§13, "Existing paired devices (30-day tokens)"), and the task resolves it: *"Legacy credentials must not silently acquire unrestricted project access."*

| Credential presented | Verdict | Why |
| --- | --- | --- |
| Basic password | **owner** — unchanged | The shipped local architecture in item 1 of the decision; this *is* the owner secret |
| `v2.…` token, `scp: "owner"` | owner | Signed, scoped, expiring |
| `v2.…` token, `scp: "project"` | that project only | Signed, scoped, expiring |
| Two-part v1 token (`<expires>.<sig>`) | **rejected — 401** | It carries no scope and cannot be narrowed. Accepting it as owner would be exactly the "silent unrestricted access" the decision forbids |
| Unknown version prefix (`v3.…`), malformed segment count, bad base64url, bad MAC | **rejected — 401** | No forward-compatibility guessing |

**Impact of rejecting v1 tokens, measured rather than assumed:** `issueSession` has exactly one caller (`handlers/server.ts:36`, the pairing-code exchange) and `verifySession` is reached only from `authorized()` and the cookie path (`middleware/authorization.ts:66-71`). Desktop, CLI and TUI authenticate with the owner password over Basic, so **no shipped desktop, CLI or TUI workflow uses a v1 token**. The only affected population is a browser that completed pairing — and network pairing is deliberately disabled in this release train (`WP-PAIR-LAN-01B` §1.4). The cost of refusing legacy tokens is therefore a re-pair for a capability that is not enabled, and the benefit is that no credential in the system carries unverified full authority.

Rejected alternative: a one-release window accepting v1 as owner (the architecture document's recommendation). It was rejected because it creates precisely the state the decision forbids, it would have to be removed later anyway, and it buys compatibility for a disabled feature. If a real population of paired devices is ever discovered, the correct response is a documented re-pair step, not a silent widening.

### 4.5 Revocation

Two properties are required: revocation affects future requests, and it is per credential.

- **Password rotation** revokes every token of every kind immediately (key derivation). This already works and is the coarse control.
- **Per-credential revocation** needs server state, because an HMAC is stateless. Three options exist and the choice is **not yet made** (§7 Q-1): a `paired_credential` row (schema change, needs separate authorization), a persisted registry file alongside the registration file (no migration, new persistence surface), or a coarser per-project `epoch` claim (no per-device revocation).
- Whatever is chosen, **in-flight work must not inherit stale authority**: queued inbox items and running steps re-derive ownership from stored state at the step boundary, so a revoked credential or removed folder fails closed on the next operation. That re-derivation is already the H5-1 pattern and is not a new mechanism.

### 4.6 Owner-credential protection — verified limit

Requirement 8 is recorded as **met as far as the platform permits, with a stated gap**:

- The registration file is written atomically with `mode: 0o600` (`service-registration.ts:39`), so other OS users cannot read it.
- The renderer never receives the secret; Electron main attaches Basic only for its own top-level frame (`sidecar-credentials.ts:21-31`).
- **Gap:** `0o600` restricts *other users*, not *other processes running as the same user*. Any process under the user's account can read the registration file and act as owner. Closing that requires OS-bound secret storage (DPAPI / Keychain) or a peer-identity handshake on a named pipe — neither is in this decision's scope, and on Windows the mode is subject to ACL inheritance rather than POSIX bits. This is recorded as a dependency, not silently claimed as solved: proposed follow-on **D-WP17-9** (owner-credential at-rest protection).

### 4.7 Alternatives considered

| Alternative | Why not adopted |
| --- | --- |
| Session-scoped tokens instead of project-scoped | Narrower than needed for the paired-device case, and a session ID must never be a credential; project scope is the boundary that already exists in stored state |
| One server process per project root | Operational fragmentation; the desktop manages one background service; also fails the multi-window case |
| Accept v1 tokens as owner for one release | Forbidden by the decision (§4.4) |
| Derive scope from the request's `location`/`x-openbots-directory` | Comparing a client-supplied value with itself; establishes nothing |
| Full user/account system | Explicitly out of scope; this is credential scope, not identity management |

### 4.8 Acceptance criteria

- **A1** `authorized()` no longer returns a bare boolean: one function produces an authorization context or a rejection, and the Basic and cookie paths cannot diverge in scope.
- **A2** A v2 owner token grants full access; a v2 project token grants exactly its project; both expire.
- **A3** A two-part v1 token, an unknown version, a missing `scp`, an unknown `scp`, and a `prj` on an owner token are each rejected with 401 — proven by unit tests over the codec, not by inspection.
- **A4** No code path defaults to owner. Grep-verifiable: the only owner construction is the password comparison and an `scp: "owner"` claim.
- **A5** Revocation takes effect on the next request; a token issued before revocation fails afterwards.
- **A6** Concurrent requests cannot observe each other's context (context is per request, never module-global).
- **A7** No credential, signature, or token value appears in logs or error responses.
- **A8** Desktop, CLI and TUI behave identically to today (owner path unchanged) — the compatibility gate.
- **A9** Pairing issues a scoped credential for a named project and can never mint an owner credential.
- **A10** `packages/client` is regenerated (`bun run generate`) if and only if the `HttpApi` surface changes.

### 4.9 What this decision does not authorise

- Enabling LAN/VPN pairing, or any new network exposure.
- A user/account/login system.
- Splitting the desktop into per-project credentials (that is `D-ISO3-2`, still unrecorded).
- Any change to folder authorization, `FileAccess`, `Permission`, or R-1 behaviour.

---

## 5. Decision D-ISO3-6 — Session move policy

**Status: APPROVED (not yet applied), 2026-10-29.**
**Register row:** [DECISION-REGISTER.md](../planning/DECISION-REGISTER.md) §4.

### 5.1 Decision

**Refuse by default.** A session may be moved only within the authorization boundary it already has.

1. **Allowed:** a move whose destination is inside the session's owning project's permitted roots.
2. **Refused:** a move to any destination outside those roots — including a directory belonging to another project.
3. **`projectV2ID` is never changed by a move.** No implicit re-homing.
4. **No automatic re-homing of any kind**, including the "atomic `Moved` + `ProjectChanged`" variant the architecture document designed as an option.
5. **Location and ownership must not disagree.** After any permitted move, `location.directory` and `projectV2ID` must still describe the same authorized boundary; a move that would make them disagree is refused.
6. **Existing sessions and message history are preserved** — no rewrite, no row duplication, no ID change.
7. **Any future explicit cross-project transfer requires its own decision.** A move must never become a transfer by accident.

### 5.2 Behaviour matrix (after implementation)

| Destination | Owner | Paired device scoped to the project | Verdict |
| --- | --- | --- | --- |
| inside the owning project's roots | allowed | allowed | permitted — today's behaviour preserved exactly, including the "source directory vanished ⇒ move immediately" recovery path |
| a sibling project's directory | **refused** | refused | 409; no `Moved`, no inbox item, no location change |
| an unrelated directory outside every root | **refused** | refused | 409; same |
| a symlink/junction that resolves outside the roots | **refused** | refused | decided on the **canonical** target, consistent with R-1 |
| a folder removed from the project after session creation | **refused** | refused | roots are re-resolved at move time (H5-1 pattern), never taken from captured state |
| a session with no `projectV2ID` | legacy project directory | n/a (owner-only session) | kept fail-closed: the legacy project directory is the boundary |

Status code: **409** — a conflicting project relationship is an invalid state transition, and the destination is caller-chosen, so nothing is disclosed by answering precisely. (401/403/404 semantics for the *session read* path are a separate question; see §7 Q-3.)

### 5.3 Invariants the implementation must preserve

- **Validate before mutating.** `resolveDestination` must complete every check — existence, directory-ness, canonical containment, project ownership, roots freshness — before any inbox item is admitted or any event published. A refusal leaves the store untouched: no `Moved`, no `ProjectChanged`, no inbox row, no cancellation of pending items.
- **Ownership is read, not written.** `move` ceases to be a relationship mutation. `SessionEvent.ProjectChanged` is never published by a move.
- **The legacy `projectID` keeps following the directory** (it is derived), while `projectV2ID` stays fixed. Because both now stay inside the same root set, they cannot disagree about the boundary.
- **Authorization is a separate question from containment.** A move requires the caller to be authorized for the session's project (D-WP17-7) **and** the destination to be inside that project's roots. Passing one never implies the other.
- **`PATCH { projectV2ID }` is a different path** and is not covered by this decision — see §7 Q-2.

### 5.4 Alternatives considered

| Alternative | Why not adopted |
| --- | --- |
| Atomic re-home (`Moved` + `ProjectChanged` together), the architecture document's §11.3 design | It converts one HTTP call into a silent change of the session's filesystem authorization boundary, and it hands a scoped caller the ability to relocate a session into its own project. Explicitly forbidden by items 3, 4 and 7 |
| Owner-only gate as an interim (architecture §11.5 recommendation) | Still lets an owner move a session out of its project and leave location and ownership disagreeing; it fixes the credential half and leaves the relationship half |
| Disable `move` entirely | Breaks the documented "missing location recovery" flow, which is a real single-user workflow; "within your own project" is the narrowest rule that keeps it |
| Prompt the user for approval on a cross-project move | Creates an interactive permission for a structural relationship and contradicts "refuse by default"; if cross-project transfer is wanted it needs its own decision and UI, not a prompt |

### 5.5 Compatibility and risk

- **Within-project moves are unchanged**, so the recovery flow and the existing move UI keep working.
- **Cross-project moves become impossible.** Any user who currently relocates a session between projects loses that ability until an explicit transfer feature exists. This is the intended trade and must be surfaced in the UI as a refusal message, not a silent no-op.
- **The move handler's project resolution changes meaning**: it currently resolves the *destination's* legacy project (which is how a foreign directory could be adopted); it must instead validate against the *session's* owning project roots.
- No schema change, no migration, no message rewrite.

### 5.6 Acceptance criteria

- **B1** A move inside the session's roots succeeds and keeps `projectV2ID` byte-identical.
- **B2** A move into another project's directory is refused with no side effects (no `Moved` event, no inbox row, directory unchanged, project unchanged).
- **B3** A move to an unrelated directory outside every root is refused, same evidence.
- **B4** A symlink/junction whose canonical target leaves the roots is refused.
- **B5** After a root is removed, a move into the removed folder is refused at move time.
- **B6** A forged `projectID`/`workspaceID` in the request cannot select the destination boundary.
- **B7** A scoped caller cannot move a session at all outside its own project, and cannot move a session it does not own (404 per the read-path rule).
- **B8** The "source unavailable" recovery path still publishes `Moved` for an in-roots destination.
- **B9** No test asserts a cross-project move succeeds; the current accepted behaviour is inverted, not deleted.

---

## 6. Documentation correction: duplicate decision ID

The architecture investigation uses **`D-ISO3-6` twice** for two different rules:

| Location | Rule |
| --- | --- |
| `WP-17-ISO3-01-ARCHITECTURE.md:317` (§6.2 table) | "Archived project ≠ revoked. Archiving keeps ownership and access" |
| `WP-17-ISO3-01-ARCHITECTURE.md:622,819` (§11.5, §12 closing) | the refuse-vs-re-home decision for `Session.move` |

The move meaning is the one used in the cross-references (`:440` scenario 5, `:832` work package `ISO3-05`, and the ISO3-02 prerequisite), so **`D-ISO3-6` in this register and in this document means the session move policy**. The archive rule is a real, separate rule and is left unrecorded rather than silently renumbered; it is proposed as **`D-ISO3-10`** in §7 Q-6. The architecture document was **not** edited — it is the record of that phase and must not be overwritten.

---

## 7. Open questions

Recorded with a status so implementation is not blocked on ambiguity it can avoid — and not authorised by ambiguity it cannot.

| ID | Question | Status | Blocks |
| --- | --- | --- | --- |
| **Q-1** | How is a **single paired credential** revoked: a `paired_credential` table (schema change, separate authorisation), a registry file next to the registration file (no migration, new persistence surface), or a per-project `epoch` claim (no per-device revocation)? Also fixes the scoped TTL (recommended 7 days) | **OPEN — blocking** | Phase E (paired-device scope) only. Phases A–D do not need it |
| **Q-2** | May `PATCH /api/session/:id { projectV2ID }` reassign a session, and under what authority: owner-only, or dual-scope (caller authorized for **both** source and destination)? Neither decision covers it | **OPEN — blocking** | Phase D, reassignment branch only. The move branch is fully covered by D-ISO3-6 |
| **Q-3** | Denial semantics where the two source documents disagree: the architecture recommends **404 everywhere** (concealment); ISO3-02 §17 lists **403** for "authenticated caller lacks required authorisation". Resolution proposed here: **404** when answering would confirm the existence of a session/project the caller cannot reach; **403** only where the caller is already legitimately scoped to the resource and the *operation* is forbidden (e.g. a scoped caller editing project roots); **401** unauthenticated; **409** conflicting relationship | **OPEN — non-blocking**, recommendation standing; adopt unless overruled | Nothing. Needed before Phase C tests are written, but a coherent rule exists |
| **Q-4** | Do unassigned sessions (`projectV2ID = null`) and sessions whose project row was deleted become **owner-only**? | **DERIVED** from D-WP17-7 item 7 (fail closed): a scope that cannot be verified grants nothing, so scoped callers get 404 and the owner keeps access. No existing session loses access | Nothing |
| **Q-5** | What happens to `FormLocationMiddleware`'s `sessionID === "global"` escape hatch (ISO3-F7), which binds a request to a caller-named directory without reading any session row? | **OPEN — not covered by either decision** | ISO3-F7 closure; can be restricted (deny scoped callers) without a new decision |
| **Q-6** | Renumber the archive rule (`WP-17-ISO3-01-ARCHITECTURE.md:317`) to `D-ISO3-10` and record it | **OPEN — documentation** | Nothing |
| **Q-7** | Owner-credential at-rest protection (DPAPI/Keychain or peer-identity handshake) — proposed **D-WP17-9** | **OPEN — follow-on**, dependency of D-WP17-7 item 8 | Nothing in ISO-3; it limits, and does not invalidate, the owner model |

---

## 8. Verification performed

| Check | Command | Result |
| --- | --- | --- |
| Branch / HEAD | `git rev-parse --abbrev-ref HEAD`, `git rev-parse HEAD` | `main`, `2c904271…` |
| Decision IDs and conventions | `grep -rn "D-WP17-7\|D-ISO3-6" doc/fix --include=*.md` | both located; conventions confirmed (§1, §6) |
| Approval precedent | `grep -rniE "product owner\|sign-off\|approval authority\|approver" doc/fix` | no approver registry; sign-off recorded in documents |
| Token format | read `server/src/auth.ts` (67 lines, full) | 2-part, `expires`-only, `-v1` domain separator |
| Pairing contract | read `server/src/pairing.ts` (36 lines, full) | boolean, 5-minute cache, no scope |
| Token consumers | `grep -rn "issueSession\|verifySession\|sessionCookieName" packages --include=*.ts` | one issuer, two verifiers, all listed in §3 |
| Cookie path | read `middleware/authorization.ts:55-104` | same-origin enforced; pairing path exempt |
| Owner credential at rest | `grep -rn "0o600\|service-local" packages/{cli,desktop,client}` | `mode: 0o600`, atomic rename (`service-registration.ts:39`) |
| Move behaviour | read `core/src/session/move.ts` (full) | legacy project only; no roots check; no `ProjectChanged` |
| Ownership derivation | read `core/src/project-roots.ts` (full) | stored state only, fail-closed |
| Source claims still valid at the HEAD observed at verification | `git diff --stat 2c90427..HEAD -- auth.ts pairing.ts move.ts client/src service-registration.ts authorization.ts` | empty — no cited source file changed, so §3 holds at `1cb7969` |
| Concurrent commit scope | `git diff --name-only 2c90427..HEAD` | only `packages/app/*` and `packages/desktop/src/renderer/*` — outside this work package |

**Not run, and therefore not claimed:** no typecheck, lint, `bun run check`, `test:security`, full suite, or Electron launch. No source file changed, so there is nothing for them to validate, and a repository-wide suite is outside this work package.

---

## 9. Consequence: what is now authorised

### 9.1 WP-17-ISO3-02 authorization

**WP-17-ISO3-02 is AUTHORISED TO BEGIN**, with two named exceptions:

| Phase | Authorized? | Basis |
| --- | --- | --- |
| **A** — caller identity, claim codec, pairing scope, legacy-token rejection | **YES** | D-WP17-7 (§4), including the format in §4.3 and the compatibility rule in §4.4 |
| **B** — shared project/session authorization, session resolution | **YES** | D-WP17-7; the null/stale rules are DERIVED and fail-closed (§7 Q-4) |
| **C** — endpoint coverage, global endpoint filtering, event isolation | **YES** | D-WP17-7 items 4, 6, 7; use §7 Q-3 for response shapes |
| **D** — safe session moves | **YES** | D-ISO3-6 (§5), all of B1–B9 |
| **D** — `projectV2ID` reassignment | **NO — Q-2 open** | neither decision covers it |
| **E** — paired-device scoping | **NO — Q-1 open** | per-credential revocation mechanism undecided |
| **F** — regression, compatibility, real HTTP integration | **YES** | follows from A–D |

### 9.2 What remains closed

- ISO-3 is **not resolved**. No code exists; the vulnerability is unchanged and still verified open.
- WP-17A release status is **NOT READY**, unchanged.
- F-2/G-4 is decided but not fixed; W-1, W-2, N-4, S-1, F-1, C-1, B-1, B-2 are untouched by this work package.
- R-1 remains fixed and must not be modified.

### 9.3 Files changed by this work package

| Path | Change |
| --- | --- |
| `doc/fix/evidence/WP-17-ISO3-DECISION-01.md` | **added** — this document |
| `doc/fix/planning/DECISION-REGISTER.md` | updated — status vocabulary + §4 with both decisions + §5 open items |
| `doc/fix/evidence/WP-17-ISO3-02-IMPLEMENTATION.md` | updated — §11 addendum recording that the decision gate is satisfied (original findings preserved) |
| `doc/fix/planning/WP-17-PLAN.md` | updated — D-WP17-7 row and the B-3 status paragraph now point at the approval |
| `doc/fix/planning/MASTER-IMPLEMENTATION-TIMELINE.md` | updated — "Decision statuses" row |

**No production source file, test, schema, migration, protocol definition, generated client or dependency was modified.**

---

## 10. Final report

```text
================================================================================
WP-17-ISO3-DECISION-01 — DECISION RECORD REPORT
================================================================================
DECISION APPROVAL STATUS:
  D-WP17-7  APPROVED (not yet applied) — request-scoped credential model
  D-ISO3-6  APPROVED (not yet applied) — refuse-by-default session moves
APPROVAL PROVENANCE:   product-owner instruction, 2026-10-29; recorded in
                       DECISION-REGISTER §4. No approver registry exists in the
                       repository; this record is the previously missing artefact
DOCUMENTATION CHANGED: doc/fix/evidence/WP-17-ISO3-DECISION-01.md (added)
                       doc/fix/planning/DECISION-REGISTER.md
                       doc/fix/evidence/WP-17-ISO3-02-IMPLEMENTATION.md
                       doc/fix/planning/WP-17-PLAN.md
                       doc/fix/planning/MASTER-IMPLEMENTATION-TIMELINE.md
PRODUCTION CODE CHANGED: NONE
TOKEN FORMAT CHANGED:  NONE (v2 format specified, not implemented)
ROUTES CHANGED:        NONE
TESTS CHANGED:         NONE
REMAINING BLOCKING QUESTIONS:
  Q-1 per-credential revocation mechanism (blocks Phase E)
  Q-2 projectV2ID reassignment authority (blocks Phase D reassignment branch)
REMAINING NON-BLOCKING:
  Q-3 denial status codes (404 vs 403) — recommendation recorded
  Q-4 unassigned/stale sessions owner-only — derived, fail-closed
  Q-5 form "global" escape hatch — outside both decisions
  Q-6 duplicate D-ISO3-6 ID; archive rule to be renumbered D-ISO3-10
  Q-7 owner credential at rest (proposed D-WP17-9)
WP-17-ISO3-02 AUTHORIZED: YES for Phases A, B, C, D(move), F;
                          NO for D(reassignment) and E
ISO-3 STATUS:          OPEN (unchanged — no code exists)
WP-17A RELEASE STATUS: NOT READY until independently revalidated
================================================================================
```

**Three statements this report will not soften:**

1. **The decision gate is now satisfied, but the vulnerability is not.** ISO-3 stays OPEN; the next work package starts with an unenforced boundary, not a partially enforced one.
2. **Refusing legacy v1 tokens is the fail-closed reading, and it costs nothing shipped.** The measured consumer set is a paired browser cookie for a capability that is disabled, so the "compatibility" argument for grandfathering unrestricted tokens does not hold here.
3. **Owner-credential protection is best-effort, not proven.** `0o600` stops other OS users, not other processes under the same account; claiming item 8 as fully met would overstate the platform model.

**STOP.** No implementation was started. Two decisions are recorded; Phases A, B, C, D(move) and F of WP-17-ISO3-02 are authorised to begin when separately requested, and Q-1/Q-2 must be answered before Phases E and D(reassignment) respectively.
