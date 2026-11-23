# Implementation roadmap

Dependency-aware sequence for EXT-01…EXT-20. Complexity is relative (S = days, M = 1–2 weeks,
L = 3+ weeks of focused work) and assumes one engineer familiar with the codebase.

## 1. Dependency graph

```mermaid
flowchart TD
  EXT04[EXT-04 Common Services SDK] --> EXT02[EXT-02 Config engine]
  EXT01[EXT-01 Extension host and SDK] --> EXT07[EXT-07 Contribution registry]
  EXT01 --> EXT12[EXT-12 Security and permissions]
  EXT02 --> EXT05[EXT-05 Action engine]
  EXT02 --> EXT06[EXT-06 Data and CRUD engine]
  EXT03[EXT-03 Dynamic UI components] --> EXT06
  EXT07 --> EXT08[EXT-08 Sidebar and navigation]
  EXT07 --> EXT09[EXT-09 Slash commands and mentions]
  EXT05 --> EXT14[EXT-14 Environment Manager]
  EXT06 --> EXT14
  EXT05 --> EXT15[EXT-15 Knowledge Base]
  EXT11[EXT-11 Context provider gateway] --> EXT10[EXT-10 Context orchestrator]
  EXT10 --> EXT15
  EXT12 --> EXT13[EXT-13 Marketplace lifecycle]
  EXT13 --> EXT14
  EXT13 --> EXT15
  EXT14 --> EXT16[EXT-16 Data migration]
  EXT15 --> EXT16
  EXT16 --> EXT17[EXT-17 Testing and release]
  EXT13 --> EXT18[EXT-18 Developer CLI]
  EXT01 --> EXT19[EXT-19 External language runtime]
  EXT03 --> EXT20[EXT-20 Visual Studio]
```

## 2. Modules

| ID | Module | Depends on | Existing infrastructure | Required change | Proposed location | Risk | Complexity |
| --- | --- | --- | --- | --- | --- | --- | --- |
| EXT-01 | Extension host and SDK | — | `desktop/src/main/extension/*`, `gui-extensions/src/sdk/*` | manifest v2 (publisher, engines, permissions, contributes), dependency resolution, update/rollback | `packages/gui-extensions/src/sdk`, `packages/desktop/src/main/extension` | medium — the host is production code; changes must keep 12 built-ins working | M |
| EXT-02 | Declarative configuration engine | EXT-04 | Effect `Schema`, `manifest.ts` decode path | screen/navigation/action schemas, loader, reference resolution | `packages/gui-extensions/src/config` (new) | medium — schema creep; keep v1 minimal | M |
| EXT-03 | Dynamic UI component library | — | `packages/session-ui`, `packages/theme` | declarative props for form/table/list-detail, icon mapping from `IconName` | `packages/session-ui/src/declarative` (new) | low | M |
| EXT-04 | Common Services SDK | — | services in `COMMON-SERVICES-INVENTORY.md` | typed facades with capability tokens and audit | `packages/core/src/services` (new) | high — must not diverge from tool permissions | L |
| EXT-05 | Declarative action engine | EXT-02, EXT-04 | `task-scheduler`, `permission.ts`, Effect scopes | step execution, mapping, retry, timeout, approval checkpoints | `packages/core/src/actions` (new) | high — new execution surface | L |
| EXT-06 | Dynamic data and CRUD engine | EXT-02, EXT-03 | `kv`/`blob`, plugin storage | extension-scoped collections with schema, pagination, transactions | `packages/core/src/services/storage` | medium | M |
| EXT-07 | Unified contribution registry | EXT-01 | `sdk/registries.ts`, tool registry | cross-process index, namespacing, conflict rules, removal events | `packages/gui-extensions/src/sdk/registry` | medium | M |
| EXT-08 | Sidebar and navigation contributions | EXT-07 | `project-first/sidebar.tsx`, `shell/routes` | dynamic rail entries, route resolution, icon/order/visibility | `packages/app/src/shell/navigation` | medium | M |
| EXT-09 | Slash commands and mentions | EXT-07 | `composer/commands.tsx`, `editor/*` | command registry, argument grammar, mention providers | `packages/app/src/composer/registry` | low | S–M |
| EXT-10 | Automatic context orchestrator | EXT-11 | prompt assembly, runner budget | selection, ranking, dedupe, budget, citations, isolation | `packages/core/src/context` (new) | high — affects every prompt | L |
| EXT-11 | Context provider gateway | EXT-07 | plugin/instance scoping | provider contract, discovery, timeouts, caching | `packages/core/src/context/gateway.ts` | medium | M |
| EXT-12 | Extension security and permissions | EXT-01 | `permission.ts`, audit, `archivePath` | permission prompt, capability tokens, audit events, revocation | `packages/desktop/src/main/extension/security.ts` | high | L |
| EXT-13 | Marketplace lifecycle | EXT-12 | marketplace clients, install events | extension category, signatures, update, rollback, uninstall | `packages/core/src/plugin-marketplace`, `desktop/src/main/extension` | high | L |
| EXT-14 | Environment Manager extension | EXT-05, EXT-06, EXT-13 | core environment service | screens, profiles, import/export migrated out | new repository `openbots-environment` | medium | M |
| EXT-15 | Knowledge Base extension | EXT-05, EXT-06, EXT-10, EXT-13 | knowledge service, text extraction | index, ranking, citations, sync, screens | new repository `openbots-knowledge` | high — search quality | L |
| EXT-16 | Data migration and compatibility | EXT-14, EXT-15 | none (additive) | import steps, stale-index handling, rollback | `packages/core/src/migration` + extension code | medium | M |
| EXT-17 | Testing and release verification | EXT-16 | desktop E2E harnesses, verify:local | extension E2E, two-platform runs, security regression | `packages/desktop/e2e/extensions` | medium | L |
| EXT-18 | Developer CLI | EXT-13 | `packages/cli`, `packages/script` | scaffold, validate, pack, sign, install locally | `packages/cli` subcommand | low | M |
| EXT-19 | External language runtime | EXT-01 | none for non-TypeScript extensions | process isolation for non-TS extensions | `packages/desktop/src/main/extension/runtime` | high (security) | L |
| EXT-20 | Visual Extension Studio | EXT-02, EXT-03 | storybook, design system | visual schema authoring | `packages/app/src/settings/studio` | low urgency | XL |

## 3. Sequence (phases)

**Phase 1 — foundations (no user-visible change).** EXT-04 (services), EXT-07 (registry), EXT-12 (security
primitives), EXT-11 (gateway). Acceptance: existing suites green, services callable from a test extension.

**Phase 2 — declarative surface.** EXT-02, EXT-03, EXT-05, EXT-06, EXT-08, EXT-09. Acceptance: the CRUD
example of `DECLARATIVE-CONFIGURATION-DESIGN.md` runs as a real installed extension.

**Phase 3 — intelligent context.** EXT-10. Acceptance: automatic retrieval with citations, zero-provider
case unchanged, prompt-injection fixture treated as data.

**Phase 4 — lifecycle.** EXT-13, EXT-01 (manifest v2 completion), EXT-18. Acceptance: signed install,
update, rollback, uninstall from the marketplace.

**Phase 5 — reference extensions.** EXT-14, EXT-15, EXT-16 in that order. Acceptance: the extraction
acceptance criteria in both plans, on Windows and macOS.

**Phase 6 — hardening.** EXT-17 (full matrix), EXT-19, EXT-20.

## 4. Test coverage requirement per module

| Module | Unit | Integration | Desktop E2E |
| --- | --- | --- | --- |
| EXT-01/02 | schema decode, invalid manifests, reference errors | install → activate → contribute | install a package and see it |
| EXT-04/05 | service contracts, permission denial paths | action runs with/without approval | action visible in To-Do and File Activity |
| EXT-07/08/09 | conflict rules, ordering, namespacing | disable removes everything | sidebar appears/disappears |
| EXT-10/11 | ranking, budget, dedupe, failure isolation | prompt contains citations | chat shows retrieved sources |
| EXT-12/13 | signature/checksum/permission rejection | install/update/rollback | marketplace install flow |
| EXT-14/15/16 | migration, scoping, secret handling | uninstall keeps data | both extensions usable and removable |

## 5. Estimate and sequencing risks

- The critical path is EXT-04 → EXT-02 → EXT-05 → EXT-14/15; every other module can proceed in parallel
  except EXT-16, which needs both reference extensions.
- Highest technical risk: EXT-04 (permission parity) and EXT-10 (prompt cost and quality), both of which can
  regress existing behaviour if they leak into the current path.
- Highest schedule risk: EXT-15 (index and search quality) and EXT-19 (isolation), both open-ended.
