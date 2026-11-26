# MP-WP04C — Final authorization, security and verification closure

Branch: `fix/OB-unsigned-approval-opt-in` (PR #203). Base: `origin/main` at `aa08996a`.
Scope: close the remaining MP-WP04B gaps in the extension approval surface and the legacy repository
authorization, and record the verification that actually ran.

## 1. What was already in place (not rebuilt)

The signed-approval architecture from 788f25e0 is unchanged:

- The Ed25519 private key lives only in the Electron main process (`approval-authority.ts`), persisted
  through `safeStorage`; the sidecar learns only the public key through `OPENBOTS_APPROVAL_AUTHORITY`.
- `packages/server/src/approval-authority.ts` seals the authority once at startup, so runtime code
  inside the server cannot swap the key or remove the check.
- `extension.approval.decide` refuses an unsigned answer, a stale one, a foreign one, a device
  credential and a caller-supplied `approved`/`approvedBy`/role.
- `ExtensionApproval` records are single-use, project-bound, content-bound (fingerprint) and audited
  durably in `extension_audit`.

## 2. Closed in this work package

### 2.1 The dialog showed a caller-chosen label (display spoofing)

`ExtensionApproval.reach` used to send `approvalID`, `decision`, `fingerprint` and a free-text
`target`. The signature covered the fingerprint, so the *record* was safe, but a plugin running inside
the server could ask the surface to display a friendly name while the record described something else.

Now the request carries the whole `ExtensionApproval.Request`, and the surface recomputes
sha256(`canonical(request)`) — `ExtensionApproval.canonical` moved to `@openbots/schema` so both sides
share it — and refuses with `409` when it does not equal the fingerprint being signed. The native
dialog is built from that verified record only: operation, kind, target, source, version, commit,
scope, permissions, dependency names, install-script names, credential names and the approval id. The
same check runs on the renderer's IPC path, so neither transport can display an unverified operation.

### 2.2 The approval surface was unbounded

`packages/desktop/src/main/extension/approval-surface.ts` now:

- refuses a socket that is not loopback (the token alone is no longer enough if the peer is remote);
- requires the bearer token with a constant-time compare, and caps the body at 8 KiB;
- sets `headersTimeout`/`requestTimeout` (10 s / 15 s) and a per-request socket timeout;
- shows **one** confirmation at a time (`approval-queue.ts`), joins a duplicate request for the same
  approval to the dialog already open, queues at most four, and refuses more than six confirmations
  per 30 s with `429`;
- answers pending and later requests with a refusal once the app starts closing, instead of leaving a
  caller hanging across a shutdown;
- reports a refused/cancelled/unverifiable request as a code the server turns into a refusal, never a
  signature.

`approval-queue.test.ts` (5 cases) and `approval-request.test.ts` (4 cases) cover the queue, duplicate
coalescing, burst refusal, slot release, fingerprint verification and the rendered details.

### 2.3 The legacy repository pipeline trusted `approvedBy`

`ExtensionRepository.Approval.approvedBy` was a caller-supplied string that satisfied
`ExtensionSecurity.decide`, so any future adapter calling `ExtensionInstall.install` could assert that
a person approved. Removed:

- `packages/schema/src/extension-repository.ts`: no `approvedBy` field.
- `ExtensionSecurity.decide` takes `{ policy, plan }`; the `user_approved` reason is gone, because
  "a person said yes" is not an input a caller can supply.
- `ExtensionInstall.install` requires `spend(demand)`: the caller supplies it from
  `ExtensionApproval.consume`, and a missing, expired, already-used or changed record fails the
  installation before anything is written. `SkillManaged.install`/`applyUpdate` forward it.
- Tests updated, plus one that proves an installation whose spend throws writes nothing.

MCP registration and plugin installation were already behind `ExtensionApproval` in the HTTP handlers;
this closes the core API that a future Marketplace endpoint would have used.

### 2.4 CLI continuation

`openbots plugin update` created the approval but then failed without a continuation. It now waits up
to 30 s (6 × 5 s, bounded) for the desktop's answer, printing the pending id, then performs the update
it requested; denial, cancellation and expiry stop it with the recorded reason, and a still-pending
record is reported so the person can approve and re-run. The CLI still cannot sign anything.

## 3. Verification actually run

| Check | Command | Result |
|---|---|---|
| Canonical check (lint, namespace, all package typechecks) | `bun run check` | PASS — 34/34 tasks |
| Changed-file anti-slop lint | `bun run lint:changed origin/main` | PASS — 0 problems in 15 changed files |
| Server authorization suite | `packages/server`: `bun test test/extension-authority.test.ts` | PASS — 2 cases, 45 assertions |
| Approval lifecycle (single use, replay, expiry, cancel, project binding, changed content, concurrent consumption, unknown id, audit) | `packages/core`: `bun test test/extension-approval.test.ts` | PASS |
| Repository install authorization and managed skills | `packages/core`: `bun test test/extension-repository.test.ts test/extension-install-security.test.ts test/skill-managed.test.ts` | PASS — 89 cases |
| Approval queue and record verification (new) | `packages/desktop`: `bun test test/approval-queue.test.ts test/approval-request.test.ts` | PASS — 9 cases |
| Real desktop E2E (Electron main + renderer + isolated backend) | `packages/desktop`: `playwright test --config e2e/settings/playwright.config.ts extension-approval` | PASS — 5/5 |
| Database migrations (core) | `packages/core`: `bun test test/database-migration.test.ts` | PASS — 21 cases |
| Desktop migration registry freshness | `packages/desktop`: `bun run migration --check` | PASS |
| Generated client | not regenerated: no Protocol or server `HttpApi` change in this work package | n/a |

The E2E cases are the shipped path, not a fixture server: the production main process provisions the
authority, opens the loopback surface, signs the answer, the server verifies it against the record it
issued, and the install spends it once. Cases: authority provisioning, install after approval,
dismissal installing nothing, content swapped after signing refused, skill import approved once.

### Local CI mirror (`bun run verify:local`)

Run on this host before the lint fixes landed; the two branch-relevant items were then fixed and
re-verified separately.

| Stage | Outcome | Classification |
|---|---|---|
| 1 environment doctor | FAIL — `pwsh` and `rg` not on PATH | host prerequisite, unrelated to the branch |
| 2 dependencies | PASS | — |
| 3 lint | PASS | — |
| 3 lint-changed | FAIL at run time (anti-slop in changed files) → **fixed**, `lint:changed` now passes | branch-introduced, closed |
| 4 typecheck:tsc | SKIPPED — CI runs it on Linux only | platform |
| 5 unit tests | FAIL — `@openbots/schema#test` | pre-existing (see below) |
| 6 integration (session, task events, search) | PASS | — |
| 7 security suite (credentials, isolation, project scope, …) | PASS up to the point the run was read | — |

### Pre-existing failures, with evidence

`packages/schema` has three failing tests that this branch does not touch:

- `public event manifest > derives durable definitions from explicit definition durability`
- `TaskPlan unified status model > permits exactly the documented transitions`
- `TaskPlan unified status model > settled work never moves again`

Evidence: `git diff --name-only origin/main -- packages/schema` lists only `src/extension-approval.ts`
and `src/extension-repository.ts`; the tests and their sources (`task-plan-status`, `event-manifest`)
are byte-identical to `origin/main`. These are the failures already recorded in the MP-WP04B report.

## 4. Remaining limitations (not closed, not claimed closed)

1. **Same-user OS automation.** An agent that can drive the desktop UI (screen automation, accessibility
   APIs) can click the native dialog. Process and session isolation for the agent is MP-WP05 scope.
   This is unchanged by MP-WP04C.
2. **In-process plugins.** Plugins still run inside the server process and can call anything the server
   can. They cannot mint an approval (no key, sealed authority), but they share the process. Third-party
   Marketplace plugin execution stays disabled until MP-WP05 isolation lands.
3. **Standalone browser deployments.** A browser served by a backend with no desktop-managed surface
   cannot approve: the decision is refused (`403`, naming `OPENBOTS_APPROVAL_SURFACE`) and the record
   stays pending. That is the documented fail-closed behaviour; no insecure fallback was added.
4. **Signing-authority rotation.** The key persists through the OS credential store. If the store is
   reset, a new key is generated on the next start; a sidecar still holding the old public key refuses
   every answer until the desktop restarts it — fail-closed, but the person sees a refusal, not an
   automatic recovery.
5. **Legacy hand-added plugins.** A plugin added by hand to the configuration still loads without an
   approval record, as documented in `EXTENSION-APPROVAL.md`; containing it is a migration decision.
6. **Packaged Windows smoke (D-WP-R00-23)** was not executed in this work package: no verified packaged
   artifact matching this source revision exists on this host, and building one was out of the
   approved scope here. It remains open.
7. **pwsh / ripgrep** are missing on this host. Installing OS dependencies needs approval, so the
   environment doctor stays red and the Windows installer suite cannot run here.

## 5. MP-WP05 readiness

Not ready for MP-WP05 on two counts that this package did not (and was not asked to) solve: packaged
Windows smoke is unexecuted, and plugin isolation — the stated MP-WP05 dependency — is not implemented.
The authorization gap that blocked it (`approvedBy`, display spoofing, unbounded surface) is closed and
covered by tests.
