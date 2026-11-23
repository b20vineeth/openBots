# Contribution registry design

## 1. What already registers contributions

| Mechanism | Location | Scope | Dynamic |
| --- | --- | --- | --- |
| Panel, settings page, titlebar item, menu item, server row, link handler | `gui-extensions/src/sdk/registries.ts` | renderer | yes, per extension |
| Command palette entries | `app/src/shell/commands/palette.ts`, `command.tsx` | renderer | partly (compiled list + palette search) |
| Keyboard shortcuts | `app/src/shell/commands/*`, desktop menu `desktop-menu.ts` | renderer + main | no |
| Slash commands | `app/src/composer/commands.tsx` (switch) | renderer | no |
| `@` mentions | `app/src/composer/editor/*` (project files) | renderer | no |
| Agent tools | `core/src/tool/service.ts` via plugin `ctx.tool.transform` | Core | yes, per plugin |
| Skills | `core/src/plugin/skill.ts` | Core | yes |
| Context providers | none | — | — |
| Background tasks | `core/src/job.ts`, `core/src/schedule.ts` | Core | yes |
| Application events | `core/src/bus.ts`, `session/event.ts` | Core + renderer bridge | yes |
| Extension tokens | `sdk/core.ts` `Extension.define/provide` | both processes | yes |

Two registries already exist and are healthy: the GUI extension registry (renderer) and the plugin/tool
registry (Core). Revealingly, `Extension.compose` already rejects duplicate extension ids and missing
providers at compile time (`sdk/core.ts:895`), so ownership rules are not new ground.

## 2. Proposed unified registry

One logical registry, two backing stores (renderer and Core), joined by the extension id and a
`ContributionID` of the form `<extensionId>/<kind>/<name>`.

```ts
export interface Contribution<Kind extends string, T> {
  readonly id: `${string}/${Kind}/${string}`
  readonly kind: Kind
  readonly extension: string
  readonly value: T
  readonly since: string          // extension version that declared it
}
```

| Kind | Backing store | Rendered by |
| --- | --- | --- |
| `navigation`, `screen`, `panel`, `settings`, `command`, `shortcut`, `mention`, `titlebar` | renderer registry | app shell |
| `tool`, `prompt`, `context`, `task`, `event`, `schedule` | Core registry | Core services; renderer reads projections |

## 3. Registration, conflict and ownership rules

1. **Namespace ownership.** An extension may only register ids under its own `<extensionId>/` prefix. The
   host refuses a foreign prefix at registration, before any contribution is stored.
2. **Single owner per singleton kind.** `navigation`, `screen`, `settings`, `command` and `shortcut` ids are
   unique. A duplicate is rejected with both owners named; the first registration is not silently replaced.
3. **Many-per-kind.** `mention`, `context`, `panel`, `tool` allow multiple entries; results are grouped by
   extension so a bad provider cannot shadow a good one.
4. **Authorization.** A contribution is visible only if `(extension installed, extension enabled, project
   authorised, permission granted)`. The visibility predicate is evaluated in one place and both stores use
   it, so the sidebar and the service agree.
5. **Dynamic removal.** Disabling or uninstalling walks the registry by extension id and removes every
   contribution, then closes any open screen owned by it. `sdk/scope.test.ts` already proves token disposal;
   the work is to make the app shell react to a removal event.
6. **Conflicts across kinds.** A `screen` referenced by a `navigation` entry of another extension is a
   manifest error unless the screen is marked `"shared": true`, in which case the owner is still the
   declaring extension and removal of the owner removes the entry.

## 4. Discovery and ordering

- Registration happens on activation, from the manifest's `contributes` block plus the renderer bundle's
  `Extension.define` — both already parsed by the host.
- Ordering for `navigation` uses `order`, then extension id, then declaration order; ties are stable so the
  sidebar does not reshuffle between restarts.
- The registry publishes a revision counter; the shell re-renders on revision change, which is the same
  reactive pattern the SDK already uses (`sdk/reactive.ts`).

## 5. What must not change

- Tool registration stays in Core behind `Tool.Service` and `permission.ts`; the unified registry is an
  index over it, never an alternate execution path.
- The desktop menu and global shortcuts remain host-owned; an extension can add a shortcut only if it is
  scoped to its own screen, so it cannot capture a system-wide chord.
- The existing `Command` registry shape stays source-compatible; new fields are optional.

## 6. Diagram

```mermaid
flowchart LR
  subgraph Package[extension.obx]
    M[manifest.json]
    R[renderer bundle]
    C[ui/screens.json + actions.json]
  end
  subgraph Main[Main process]
    H[Extension host]
    X[Core registry: tools, prompts, context, tasks]
  end
  subgraph Renderer[Renderer]
    U[Unified registry index]
    S[App shell: sidebar, screens, palette]
  end
  M --> H
  R --> U
  C --> U
  H --> X
  U --> S
  X -- projection/events --> S
```

## 7. Gap summary

- `Navigation`, `Screen`, `SlashCommand`, `MentionProvider`, `ContextProvider` are new registries with no
  existing counterpart (`EXTENSION-GAP-ANALYSIS.md` §2).
- Conflict and disposal rules have an existing implementation to copy for extension-local contributions and
  a working precedent in `Extension.compose`; no new abstraction layer is required.
- Cross-process indexing (renderer ↔ Core) is the only genuinely new mechanism.
