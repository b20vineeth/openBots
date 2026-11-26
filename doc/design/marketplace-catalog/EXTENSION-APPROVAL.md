# Extension installation authorization (MP-WP04)

Status: backend-enforced approval for every privileged extension operation. Installation remains the
only way code arrives; no Marketplace installation endpoint exists yet.

## Why

Two bypasses made "the dialog approved it" the only gate:

- **D-R11-09** — `POST /api/plugin/install` carried `approve: true` in its payload. The server believed
  the client's assertion, so any caller with the API credential could install a package that runs
  inside the server process.
- **M-02** — `SkillImport.install` copied a folder, ZIP, file or Git checkout straight into the skill
  root without reaching `ExtensionSecurity.decide()`, while `SkillManaged` went through the approved
  `ExtensionInstall` pipeline.

Both are closed by making the decision a backend record that the operation must spend.

## Lifecycle

| Step | Endpoint | What the backend decides |
|---|---|---|
| Request | `POST /api/plugin/approval`, `POST /api/skill/import/approval` | Re-inspects the source itself, then stores a `pending` row bound to a fingerprint |
| Answer | `POST /api/extension/approval/:id/decide` | Records `approved`/`denied` against the verified caller identity, once |
| Cancel | `POST /api/extension/approval/:id/cancel` | Withdraws a pending approval |
| Spend | inside install/update/uninstall/enable | Compares the fingerprint and marks the row `consumed` atomically |
| Evidence | `GET /api/extension/audit` | Returns the durable, credential-free trail |

The fingerprint is a sha256 over the canonical request: operation, kind, target, scope, source,
version, commit, digest, permission categories, dependencies, scripts and credential names. It never
contains option values, commands or credentials. A changed source, package version, local
`package.json`, options digest, permission set or dependency list therefore cannot reuse an approval;
it is refused with `CHANGED` and the approval stays spendable for the operation it really describes.

Rules enforced in `ExtensionApproval`:

- Expiry after 15 minutes, applied lazily when the record is answered or spent.
- Single use: the `consumed_at IS NULL` guard and the status transition are one statement, so two
  concurrent installations cannot both spend one answer.
- Project binding: a `project`-scoped approval (skills) cannot be spent from another project, and a
  paired device may only act on the project its signed claim names.
- Identity: an answer must name the caller; empty identities are refused. Handlers derive the caller
  from `RequestAuthorization` (`owner:<credential>` / `device:<credential>`), never from a payload.
- Global operations (plugins) always require an explicit approval — there is no project policy answer
  that can auto-approve them.

## Who may answer (MP-WP04A)

The approval record alone did not separate a person from the agent: the owner password reaches every
process the server hosts, so a caller holding it could request and answer its own operation. The
answer is now a **signature**, and the private key lives only in the desktop shell's main process.

| Piece | Where it lives | What it means |
|---|---|---|
| Private key | Electron main, memory + encrypted file | Signs an answer; never sent to the renderer, the server, the agent or a log |
| Public key | Server, `OPENBOTS_APPROVAL_AUTHORITY` | Verify only: it can check an answer and cannot produce one |
| Signed message | `openbots-approval-v1\n<id>\n<decision>\n<fingerprint>\n<signedAt>` | Covers the record, the decision and the reviewed content, valid for two minutes |
| Confirmation | `dialog.showMessageBox` in main, bound to the asking window | The person reads the target and fingerprint; the renderer cannot skip it |
| Recorded approver | `human:<sha256(publicKey)[:16]>` | Never the requester, so the trail shows who asked and what answered |

What this closes:

- A client field (`approved`, `approvedBy`, `role`, a header, a user-agent) proves nothing; the
  decision endpoint refuses anything without a valid proof (`403`, audited as `access.denied`).
- A paired-device or automation credential is refused before its answer can be recorded, even with a
  proof: answering is the owner's, and the proof is the second gate.
- A proof for another operation, another fingerprint, another installation's key, or one older than
  two minutes is refused.
- The keypair is created by the app and persisted through `safeStorage` (OS credential store). Where
  the platform cannot encrypt, the key is session-only and approvals are requested again after a
  restart rather than written in the clear.

Provisioning: the desktop main process sets `OPENBOTS_APPROVAL_AUTHORITY` to the base64url raw
Ed25519 public key before it starts the sidecar. A public key is not a credential, so inheriting it
through the environment grants nothing.

**A server with no usable key refuses, and there is no unsigned mode.** A sidecar that lost its key
must not quietly accept its caller's own answer, so a missing key and an unparsable key are both a
refusal (`403`, audited) whose reason names `OPENBOTS_APPROVAL_AUTHORITY` and sends the person to the
desktop app. Nothing can turn that into a downgrade: the key is read once when the server starts
(`ApprovalAuthority.seal`), so code running inside the process — a plugin, an integration — cannot
assign to `process.env` later and swap in a key it holds or delete the check.

**A client with no proof asks the desktop, which holds the key.** The renderer's confirmation comes
back over IPC, but a browser session, a fresh backend and a hand-started server have no such channel.
For those, the server asks a loopback approval surface (`OPENBOTS_APPROVAL_SURFACE` plus a token) that
the desktop main process opens before it starts the sidecar. The surface shows the same native
dialog, in the process that holds the private key, and returns a signature over the record the server
issued; the server verifies it exactly like a proof a client carried. The token authorizes asking for
the dialog and never signs anything, so it grants nothing an owner credential did not already allow.
With no surface configured the answer is refused (`403`, naming the variable) and the record stays
pending — never decided by the caller. A person dismissing the dialog withdraws the record as
`cancelled` instead of leaving it pending, so the app can ask again cleanly.

**The surface shows the record, not a label.** The request carries the full `ExtensionApproval.Request`
and the surface recomputes its fingerprint before showing anything; a record that does not hash to the
fingerprint being signed is refused (`409`). The same check runs for the renderer's IPC path, so a
requester inside the server — a plugin, an integration — cannot display a friendlier operation than
the one the person is approving. The dialog shows the operation, kind, target, source, commit, scope,
permissions, dependency and credential names.

**The surface is bounded.** It listens on `127.0.0.1` only and refuses a request whose socket is not
loopback, requires the bearer token (constant-time compare), caps the body at 8 KiB, drops a stalled
connection after 10 s of headers or 15 s of body, shows one confirmation at a time, joins a duplicate
request for the same approval to the dialog already open, queues at most four and refuses a burst
beyond six confirmations per 30 s (`429`). Closing the app refuses pending and later requests instead
of leaving them hanging. A refused, cancelled or unverifiable request is answered with a code the
server reports as a refusal; none of them produces a signature.

**CLI and TUI** request approvals but do not answer them. A shell command cannot prove a person
answered, and the terminal is exactly what an agent can drive. `openbots plugin update` creates the
record, waits up to 30 s for the desktop's answer while printing the pending id, and then continues
the update it requested; a denial, cancellation or expiry stops it, and a still-pending record is
reported so the person can approve and run the command again. The TUI has no extension installation
surface, so it requests nothing. Nothing in either surface can mint a proof.

## What is gated

| Operation | Approval | Notes |
|---|---|---|
| Plugin install | required | Replaces `approve: true`; npm/Git spec and options digest are bound |
| Plugin update | required per target | `plugin.update` takes `{ targets, approvals }` |
| Plugin uninstall | required | Destructive; bound to the configured target |
| Plugin enable | required | Enabling starts the plugin's code again |
| Plugin disable | audit only | Nothing runs afterwards |
| Plugin configure | audit only | Options cannot contain secrets (OB-ENV only); the change is recorded |
| Skill import (file/folder/ZIP/Git) | required | Bound to source, commit, scope, project and the exact skill names |
| Managed skill install/update | required | `ExtensionInstall` spends a server-issued record; there is no `approvedBy` field to assert |
| Direct config edit (CLI `plugin remove`, hand-edited config) | not applicable | A local administrative file edit; documented, not silently changed |

Installation approval is **not** runtime permission: it says a person allowed this code to exist at
this path. It grants no sandbox, no process isolation and no capability beyond what the plugin API
already allowed.

## Durable audit

`extension_audit` is an ordinary table in the local database, so evidence survives restart without a
new service or remote store. It records `installation.requested|started|completed|failed`,
`approval.requested|granted|denied|expired|cancelled|consumed`, `permissions.changed`,
`update.requested`, `extension.enabled|disabled|removed` and `access.denied`, with the operation,
kind, target, project, actor, outcome and a sanitized detail. Detail text is scrubbed of
`token|secret|password|credential|authorization = value` shapes before it is written, and the table
is trimmed to the newest 2,000 rows. No secret, command line, or option value is ever stored.

## Closed bypasses

- A client-supplied `approve`/`approvedBy` is no longer accepted by any HTTP route.
- `ExtensionRepository.Approval` has no approving identity and `ExtensionSecurity.decide` takes no
  `approved` flag: the installer must spend a record through the approval service, so a future
  installation adapter cannot inherit a bypass by naming an approver.
- The plugin install handler builds its approval input from `plugin.source`/`options` only; a client
  cannot pass `actor` or `projectID`, because those fields do not exist in the request schema.
- Skill imports state their own source, revision and selection, and the backend compares them with
  what was approved before anything is written.
- Replaying a spent approval returns `CONSUMED`; a replayed HTTP install returns 403.

## Remaining limitations (explicitly not fixed here)

1. **Same-credential approval — closed in MP-WP04A.** The owner password can still request an
   approval and can no longer answer one; answering needs the signature only the desktop main process
   holds. Residual: an agent that can drive the desktop UI (screen automation) can click the native
   dialog a person would see, which process isolation (MP-WP05) is where to address.
2. **No package trust.** Digests are recorded but not verified against a release archive, and no
   publisher signature is checked. The catalog remains `trust: "schema-only"`.
3. **No isolated worker — fail-closed through MP-WP05A.** The Windows driver now verifies a real
   streaming relay (MP-WP05A), so the platform *can* host a long-running confined process; what is
   still missing is the isolated worker and the capability broker that would run a plugin in it
   (`doc/design/marketplace-catalog/PLUGIN-RUNTIME-ISOLATION.md`). Activation therefore refuses an
   authorized plugin before importing it, with the isolated-worker reason rather than the
   confinement one. No external plugin runs anywhere in this build, and a streaming-capable driver is
   explicitly **not** permission to import third-party code into the server process. A third-party
   Marketplace plugin must stay uninstallable until the worker, broker and package trust land.
4. **Legacy local plugins — refused by MP-WP04D, and unhostable in MP-WP05.** Activation now consults
   `ExtensionApproval.approved()` (every `kind = 'plugin'` record in status `consumed`) before
   `PluginModule.load` imports a module. A plugin added by hand to a configuration document, or dropped
   into a `plugin/`/`plugins/` directory, therefore does not run until it has been approved once; it is
   reported as `failed` with an actionable message and enabling it through the existing signed flow is
   the migration path. Built-ins, SDK and instance plugins carry no source and are unaffected. Residual:
   the record is target-scoped, so editing an already-approved folder does not require a new approval;
   content- and signature-bound activation belongs with MP-WP05's package trust work. MP-WP05A
   additionally refuses the activation because no isolated worker can host the process, so an approved
   legacy plugin is reported as `failed` with the runtime reason rather than started in-process — even
   on a host whose driver has verified streaming support.

## MP-WP05 dependencies

- Signature and archive-digest verification, and revocation enforcement, keyed to the fingerprint
  fields already stored.
- Runtime isolation for third-party plugins (process boundary, capability manifest).
- Discover UI and Marketplace install action, which must spend an approval like every other install.
