# Extension SDK proposal

Builds on what exists: `packages/gui-extensions/src/sdk` (definition, tokens, registries, bridges) and
`packages/desktop/src/main/extension` (manifest, manager, storage, lifecycle). Nothing here creates a
second runtime; every addition is a contract on top of that host.

## 1. Package format (`.obx`) — proposed, not final

```
extension.obx                     zip
  manifest.json                   openbots.extension/2 (below)
  main/index.cjs                  optional main-process bundle
  renderer/index.cjs              renderer bundle
  renderer/style.css              optional
  ui/screens.json                 declarative screens (optional)
  ui/navigation.json              sidebar contributions (optional)
  prompts/*.md                    prompt templates (optional)
  config/schema.json              JSON Schema for user settings (optional)
  assets/*                        icons, images
  checksums.json                  sha256 of every file above
```

`manifest.json` keeps the current validated shape and adds the fields the audit found missing. It stays a
plain object so the existing `decodeManifest` path keeps working.

```jsonc
{
  "schema": "openbots.extension/2",
  "id": "openbots.environment",
  "name": "Environment Manager",
  "version": "1.0.0",
  "publisher": { "id": "openbots", "name": "OpenBots", "key": "ed25519:<base64>" },
  "engines": { "openbots": ">=0.0.0-0", "extensionApi": "^2" },
  "dependencies": { "openbots.knowledge": "^1.2.0" },
  "permissions": ["secrets.read:project", "files.read:project", "storage.own"],
  "contributes": {
    "navigation": ["navigation.environment"],
    "screens": ["screens.environment"],
    "commands": ["commands.environment.open"],
    "contextProviders": ["context.environment"],
    "settings": ["settings.environment"]
  },
  "main": "main/index.cjs",
  "renderer": "renderer/index.cjs",
  "imports": { "renderer": ["solid-js", "@openbots/gui-extensions/sdk"], "main": ["effect"] }
}
```

Rules the host enforces (all already available primitives):

- `id` matches `^[a-z0-9][a-z0-9._-]*$` (`manifest.ts` pattern).
- Every path passes `archivePath()` — no `..`, no backslash, no drive letter (`manifest.ts`).
- `contributes` keys must exist in the shipped registry; unknown keys reject the install rather than being
  ignored silently.
- `permissions` are checked against the grant set the user approved; absence of a permission makes the
  corresponding service call fail with `PermissionDenied`, never a silent no-op.

## 2. Compatibility

| Field | Meaning | Behaviour on mismatch |
| --- | --- | --- |
| `engines.extensionApi` | SDK surface version (`^2`) | refuse install, explain the required version |
| `engines.openbots` | application version range | refuse activation, keep installed |
| `dependencies` | other extension ids + semver ranges | resolve before activation; a missing dependency leaves the extension `blocked`, never half-active |

Version resolution should reuse the semver logic already used by `packages/script` (`bun` semver in the
pre-push hook shows the pattern is available) rather than adding a dependency.

## 3. Services handed to an extension

An extension receives `ctx.services` only for the permissions it was granted. The facade is a thin adapter
over the services in `COMMON-SERVICES-INVENTORY.md`; every method is Effect-based so cancellation and
timeouts propagate, and every mutating call is audited with the extension id.

```ts
export interface ExtensionServices {
  readonly files: FilesService          // read/write/list/search/patch/diff/watch, project-scoped
  readonly prompts: PromptService       // register/render/submit templates
  readonly ai: AiService                // generate/stream/summarize/classify/cancel
  readonly storage: ExtensionStorage    // own-scoped CRUD, paginated
  readonly context: ContextService      // register a provider; ask the orchestrator
  readonly http: HttpService            // request through the network policy
  readonly notifications: NotificationService
  readonly tasks: TaskService           // create/transition/verify plans
  readonly events: EventService         // subscribe to a filtered event stream
  readonly audit: AuditService          // write an extension audit event
}
```

`ExtensionServices` is assembled by the host from the *same* Core services the tools use, so permission
enforcement, project scoping and audit cannot diverge between an agent tool and an extension call.

## 4. Contribution contracts

Reuse `Registry.define` (`sdk/core.ts`) and the existing registries (`Command`, `Panel`, `SettingsPage`,
`TitlebarItem`, `Link`). Add, in `gui-extensions/src/sdk/registries.ts`:

| Registry | Shape | Conflict rule |
| --- | --- | --- |
| `Navigation` | `{ id, label, icon: IconName, order, route, visible(ctx) }` | id unique; order ties resolved by extension id, documented order |
| `Screen` | `{ id, title, source: "ui/screens.json#/screens/<id>" }` | id unique; a screen referenced by two extensions is a manifest error |
| `SlashCommand` | `{ name, description, args?, run(ctx, args) }` | first registration wins; a later duplicate is reported, not overridden |
| `MentionProvider` | `{ trigger, list(query), resolve(item) }` | multiple providers allowed; results are grouped by provider |
| `ContextProvider` | `{ id, describe(), retrieve(query, budget) }` | multiple allowed; the orchestrator ranks across them |
| `Action` | `{ id, schema, perform(ctx, input) }` | id unique; actions are only callable from configuration owned by the same extension |

## 5. Lifecycle

```mermaid
sequenceDiagram
  participant M as Marketplace
  participant H as Extension host (main)
  participant S as Extension storage
  participant R as Renderer host
  participant U as User
  U->>M: install openbots.knowledge
  M->>H: archive + publisher signature + checksums
  H->>H: verify schema, paths, signature, engines, dependencies
  alt verification fails
    H-->>U: refused, reason (signature | path | version | dependency)
  else accepted
    H->>S: create own-scoped storage namespace
    H->>R: register contributions (navigation, screens, commands, providers)
    R-->>U: sidebar entry and screens appear
    U->>H: disable
    H->>R: dispose contributions, unregister tokens
    R-->>U: entries removed, open screens closed
  end
```

Disposal already exists in the SDK (`Extension.compose` disposal and token unregistration are covered by
`sdk/scope.test.ts`), so "disable removes contributions" is reachable without a new mechanism.

## 6. Security requirements on the SDK

1. No `import` outside the manifest allowlist; the host already enforces the list.
2. No direct filesystem, network or child-process API in the bundle: only `ctx.services`.
3. Secrets are resolved by id inside the host; a service returns a *use* handle, never a value, and never
   logs it.
4. Configuration cannot name an arbitrary module path or script; actions are ids registered by the owning
   extension.
5. Every service call is attributed to `(extensionId, projectId, sessionId)` for audit.
6. Signing is mandatory for marketplace installs; developer mode (unsigned) must be an explicit,
   clearly-labelled setting.

## 7. Open questions

- Publisher key distribution and revocation list — no PKI exists today; proposing Ed25519 keys published in
  the marketplace repository index.
- Whether main-process bundles should be allowed at all in v1, given there is no process isolation. A
  conservative v1 would ship renderer-only extensions plus declarative actions.
- How disable interacts with open sessions that hold extension-provided context (see
  `DATA-MIGRATION-PLAN.md`, "extension disabling").
