# OB-ENV secure environment management

OB-ENV stores operational configuration and credentials for Skills, Plugins, MCP servers, UTCP
providers, agents, and built-in tools. It is deliberately separate from the Knowledge Base:
notes and documentation belong in the Knowledge Base, while passwords, tokens, API keys, and
configuration values belong here.

## Where it lives

- Settings → **Environments** (the root tab named `environments`).
- API group `server.environment` (`/api/environment`).
- Service `EnvironmentVariables` in `@openbots/core/environment-variables`.
- Tables `environment_variable` and `environment_access_audit`.

## Variable types

| Type | Secret | Value validation |
| --- | --- | --- |
| `text` | no | non-empty string |
| `password` | yes | non-empty string |
| `api_key` | yes | non-empty string |
| `token` | yes | non-empty string |
| `secret` | yes | non-empty string |
| `json` | no | valid JSON |
| `boolean` | no | exactly `true` or `false` |
| `number` | no | finite number |

Keys must match `^[A-Za-z_][A-Za-z0-9_]*$` and may not exceed 128 characters. Keys are
case-sensitive and unique within one scope, project, and profile.

## Add, edit, and delete

1. Open **Settings → Environments**.
2. Choose **Add Variable** and fill in the key, type, value, optional description, scope, and
   profile. Project scope requires a project.
3. Use the row's edit action to change metadata. A stored secret is shown as **A secret value is
   configured.** and is not loaded into the form. Choose **Replace Secret** to supply a new value;
   editing only the description preserves the existing secret.
4. Use the row's delete action and confirm. The encrypted value is removed with the row and a
   delete audit entry is written.

Deleting a variable that a configured integration requires makes that integration report a missing
requirement on its next run; it never silently falls back to a different value.

## Secret handling

- Secret values are sealed with the existing AES-256-GCM `CredentialEnvelope` before they reach
  SQLite. Metadata responses return `value: null` for secrets.
- The envelope key comes from `CredentialKeyStore`: DPAPI on Windows, Keychain on macOS, and a
  permission-protected file on other platforms. If no key can be produced, secret writes fail
  closed instead of falling back to plaintext.
- The envelope authenticates `variable id | scope:project:profile | v1`, so a ciphertext replayed
  under another scope or identity cannot be opened. Moving a secret between scopes reseals it.
- Reveal is a separate API operation (`POST /api/environment/:id/reveal`). It requires an explicit
  confirmation in the UI, is recorded in `environment_access_audit`, and the UI re-masks after ten
  seconds, on blur, on tab hide, and on navigation. Revealed values are never written to local
  storage.
- Integration use (`resolve`) is separate from reveal and is also audited per secret.
- Secret values must not appear in prompts, logs, analytics, exports, or error messages. Use
  `${env:KEY}` references in integration configuration and resolve them inside the trusted runtime.

## Scopes, profiles, and resolution

- `global`: available to every authorized project.
- `project`: bound to one project and never resolved for another.
- `profile`: a named environment (`default`, `development`, `staging`, `production`, or a custom
  name). Profiles keep credentials for different environments from colliding.

Resolution order is: project value in the requested profile, then global value in the same
profile. A missing project value falls back to global only when a global value exists for that
profile; there is no fallback from `production` to `development`. A project match that cannot be
decrypted fails instead of falling through to a global value.

```ts
const { values, missing } = yield* EnvironmentVariables.Service.resolve({
  projectID,
  profile: "production",
  keys: ["JIRA_URL", "JIRA_API_TOKEN"],
})
```

`requirements()` checks presence using metadata only and returns `{ ok, found, missing }` without
any value. Call it before an integration runs and report missing names to the user.

## Integrations

The service exposes two trusted operations for runtime integrations:

- `requirements({ projectID, profile, required, optional })` for pre-flight checks.
- `resolve({ projectID, profile, keys })` to obtain only the approved keys. Never call it to dump
  the whole environment; pass an explicit key list.

Skills, plugins, MCP, and UTCP configurations should declare `${env:KEY}` references rather than
literal secrets. A resolved value goes only to the operation that needs it, never into a model
prompt. Subprocess MCP servers necessarily receive the environment variables they are started with,
so only start trusted servers and grant them the names they declare.

> Current status: the storage, CRUD, scopes, resolution, requirement-check, and audit layer is
> implemented and tested. The MCP, UTCP, Skill, Plugin, and agent runtimes do not yet call the
> broker automatically; they must be wired to `resolve`/`requirements` before this feature can be
> considered integration-complete.

## Import and export

`POST /api/environment/import` accepts `format: "dotenv" | "json"`.

- `.env` input supports comments, `export KEY=value`, single and double quotes, and `\n` in double
  quotes. Unreadable lines reject the whole file.
- JSON input accepts either an object of key/value pairs or a list of
  `{ key, value, type?, description? }`.
- Types are inferred without inventing secrets: key names containing `PASSWORD`, `SECRET`,
  `TOKEN`, `API_KEY`, `PRIVATE_KEY`, `ACCESS_KEY`, or `CREDENTIAL` become secrets; JSON-looking
  values become `json`; `true`/`false` become `boolean`; numeric values become `number`; everything
  else is `text`.
- Duplicates are skipped unless `overwrite: true` is passed. Invalid keys and values are reported
  per entry and are not stored.
- Imported secrets go through the same sealing path as manually created variables.

`POST /api/environment/export` returns names, types, descriptions, and non-secret values. Every
secret is exported with `value: null`; an export never undoes encryption. An encrypted backup
format is not part of this implementation.

## Knowledge Base separation

The Knowledge Base rejects text that matches high-confidence credential patterns and points the
user at the credential store. Notes may reference a stored credential by ID using the
`credential-reference` content type, but a reference is not a value and retrieval never resolves
it. OB-ENV does not read or write Knowledge Base tables.

## Troubleshooting

- **Secure credential storage is unavailable**: the OS key store could not produce a key. Unlock
  the Keychain or check that the data directory's `credential-key.json` is readable, then retry.
  Existing secrets cannot be opened without the original key.
- **A variable already exists in this scope**: keys are unique per scope, project, and profile.
  Choose another key, profile, or scope.
- **A project is required**: project-scoped variables must name a project; global variables must
  not.
- **An integration reports a missing variable**: call `requirements` and add the named keys, or
  switch to the profile that defines them.
- **A revealed secret disappeared**: reveal is intentionally temporary. Reveal again or read the
  value through an authorized integration.

## Platform limitations

- Windows uses DPAPI (`ProtectedData`, current user) for the key and is exercised by the desktop
  verification run.
- macOS uses Keychain through the `security` command. It is implemented but has not been verified
  in this change on macOS hardware.
- Linux has no platform secret service in this build; it uses a mode `0600` key file and reports
  `protected: false` through `probe()`. Do not treat Linux file-permission storage as equivalent to
  an OS secret store.
