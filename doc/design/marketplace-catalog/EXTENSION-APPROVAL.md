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
| Managed skill install/update | already gated | Reuses `ExtensionInstall` + `ExtensionSecurity.decide` |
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
- The plugin install handler builds its approval input from `plugin.source`/`options` only; a client
  cannot pass `actor` or `projectID`, because those fields do not exist in the request schema.
- Skill imports state their own source, revision and selection, and the backend compares them with
  what was approved before anything is written.
- Replaying a spent approval returns `CONSUMED`; a replayed HTTP install returns 403.

## Remaining limitations (explicitly not fixed here)

1. **Same-credential approval.** A caller holding the owner password can request and answer its own
   approval over HTTP. Separating "agent" from "human" needs per-role identity or a device-only
   approval policy, which belongs with the runtime isolation work.
2. **No package trust.** Digests are recorded but not verified against a release archive, and no
   publisher signature is checked. The catalog remains `trust: "schema-only"`.
3. **No process isolation.** Plugins still run inside the server process; a third-party Marketplace
   plugin must not be installable until isolation and package trust land (MP-WP05).
4. **Legacy local plugins.** A plugin added by hand to the configuration is discovered and loaded
   without an approval record. The enable path now requires one, but an already-enabled hand-added
   entry keeps running; containing that needs a migration decision.

## MP-WP05 dependencies

- Signature and archive-digest verification, and revocation enforcement, keyed to the fingerprint
  fields already stored.
- Runtime isolation for third-party plugins (process boundary, capability manifest).
- Discover UI and Marketplace install action, which must spend an approval like every other install.
