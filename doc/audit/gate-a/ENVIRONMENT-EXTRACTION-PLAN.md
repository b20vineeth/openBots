# Environment Manager extraction plan

## 1. What exists

| Layer | Path | Detail |
| --- | --- | --- |
| Service | `core/src/environment/environment.ts` | `@openbots/Environment` service, `node` via `makeLocationNode` (project/location scoped) |
| Profiles | `core/src/environment-profile.ts`, `schema/src/environment-profile.ts` | stored profile documents, selection per session |
| Variables | `core/src/environment-variables.ts` | variable definitions, secret references, resolution |
| Legacy/CLI | `core/src/cli-environment.ts`, `core/src/session/environment.ts`, `core/src/process/environment.ts` | process start merges the active environment into child processes |
| Protocol/server | `protocol/src/groups/environment.ts`, `server/src/handlers/*` | CRUD over HTTP for the app |
| Schema | `schema/src/environment.ts` | ids, scopes (global/project), variable kinds |
| UI | `app/src/settings/environments/{environments.tsx,environment-details.tsx,environment-format.ts,environments.css}` | list/detail screens, masking |
| Migrations | `20261109233656_ob-env-secure-environment-management`, `20261110000751_ob-env-environments-and-defaults` | tables/columns for environments and defaults |
| Tests | `core/test/{environment-profile,environment-variables,cli-environment}.test.ts`, `app/e2e/regression/environment-details.spec.ts`, `app/e2e/performance/timeline-stability/environment-matrix.spec.ts` | unit + desktop E2E |

## 2. Retain in core (security-critical)

| Capability | Why it stays | Path |
| --- | --- | --- |
| Credential storage | encryption boundary; every extension must resolve through it | `core/src/credential.ts`, `credential` table |
| Secret resolution | values are injected into processes and integrations server-side | `core/src/environment-variables.ts`, `core/src/process/environment.ts` |
| Authentication services | provider OAuth/CLI flows are core | `core/src/provider/`, `app/src/providers/connect/` |
| Project authorization | location scoping decides what an extension may read | `core/src/project.ts`, `LocationServiceMap` |
| Audit of approvals | `permission.ts` audit rows | `core/src/permission.ts` |

## 3. Extract into `openbots.environment`

| Capability | Today | After extraction |
| --- | --- | --- |
| Environment list/detail screens | compiled settings route | `ui/screens.json` + contributed navigation entry |
| User-defined variables | core CRUD UI | extension screens calling `storage.*` + `secrets.*` |
| Profiles and switching | `environment-profile.ts` UI | extension actions calling `environments.switch` service |
| Import/export | `environment-format.ts` (partial) | extension action with a versioned format |
| Environment-specific commands/context | none | contributed slash command and context provider |

The extension keeps `storage` of its own for non-secret metadata; the secret *values* stay in the core
credential store, referenced by id. This is the rule that makes extraction safe.

## 4. Service surface the extension needs (added to Core)

```ts
interface EnvironmentService {
  list(scope: "global" | "project"): Effect<Profile[]>
  save(profile: Profile): Effect<Profile>            // secrets by reference only
  switch(profileId: string, sessionId?: string): Effect<void>
  resolve(variableName: string): Effect<{ value: string } | { missing: true }>  // server-side only
  inject(shellId: string): Effect<void>              // what process/environment.ts does today
}
```

`resolve` is deliberately server-side: the renderer, including an extension's renderer bundle, never
receives a value.

## 5. Compatibility: integrations must keep working

| Integration | Depends on | Survives without the extension |
| --- | --- | --- |
| Jira / Azure DevOps | credential + environment variable resolution in Core | yes — resolution is Core |
| AWS CLI / SSO | `process/environment.ts` injection | yes — injection is Core |
| MCP servers | environment passed to spawned servers | yes |
| Providers | credential store | yes |

Acceptance test for the claim: disable (not uninstall) the extension, run the credential resolution and
MCP spawn suites, and confirm a project with a stored secret still authenticates.

## 6. Migration path (preserves encrypted data)

1. **Read-compat.** The extension reads today's tables through `EnvironmentService`; no schema change is
   required for extraction.
2. **Single writer.** During the transition Core keeps writing `kv`/`credential`; the extension writes
   through the same service, so both writers are the same code path.
3. **Disable.** Contributions disappear; the data stays. `EnvironmentService.resolve` keeps working, so
   existing projects keep launching with their environment.
4. **Uninstall.** Screens and navigation disappear; stored profiles remain until the user explicitly deletes
   them (see `DATA-MIGRATION-PLAN.md`).
5. **Reinstall.** The extension re-registers and reads existing profiles; no migration step.
6. **Ordering.** Ship `EXT-04`/`EXT-07`/`EXT-14` before removing any core screen, and keep the compiled
   settings route behind a flag until the extension is verified on Windows and macOS.

## 7. Risks

- **Secret leakage through configuration.** A profile screen that shows values would leak; masking stays in
  host code (§3 of `DECLARATIVE-CONFIGURATION-DESIGN.md`).
- **Project scoping drift.** The extension must call the scoped service, never the database, or it can read
  another project's variables.
- **Process injection ownership.** If injection moves into the extension, disabling it breaks running
  shells; it must stay in Core.
- **Historical chats** that used environment variables keep working because resolution is unchanged.

## 8. Acceptance criteria

- With the extension uninstalled, chat, tools, MCP, providers and shells resolve environments exactly as
  before (regression suites: environment-variables, cli-environment, MCP, provider connect).
- With it installed, every current screen function is available, plus import/export.
- No secret value is observable in the renderer, extension storage, logs or model context.
- Disable/uninstall/reinstall cycles preserve data; no destructive step without explicit user request.
