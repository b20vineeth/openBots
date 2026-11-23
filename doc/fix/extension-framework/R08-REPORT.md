# WP-R08 — core extension framework and Common Services SDK

Branch `feature/OB-extension-sdk`, base `origin/main@8a5c2039`. Host Windows 11 x64, Bun 1.4.4.
Captured 2026-11-23. **This work package is not complete.** Gate A (consolidation) and the install-time half of
Gate B are delivered; Gates C–J are not.

## 1. Audit: what the extension host already is

`packages/gui-extensions` and `packages/desktop/src/main/extension` already form a working extension runtime. The
authoritative pieces, which this package reuses rather than duplicating:

| Concern | Authoritative component | State |
|---|---|---|
| Extension definition, `define`/`compose`, registries | `gui-extensions/src/sdk/{core,registries,main}.ts` (980/694/411 lines) | Implemented |
| Host APIs exposed to an extension | `gui-extensions/src/sdk/host-apis.ts` | Implemented |
| Manifest decode | `desktop/src/main/extension/manifest.ts` | **Partial — this package's subject** |
| Lifecycle (activate/deactivate, scopes, cleanup timeouts) | `desktop/src/main/extension/{host,lifecycle}.ts` + `lifecycle.test.ts` | Implemented |
| Install/remove, enable state, persistence | `extension/{manager,enable-state}.ts`, `storage/*` | Implemented (no compatibility gate) |
| Archive safety (traversal, size, paths) | `extension/archive.ts` | Implemented |
| Extension-scoped assets, embeds, menubar | `extension/{assets,embeds,presentation}.ts` | Implemented |
| Tools, skills, MCP, UTCP | existing core packages (`packages/core`) | Implemented, not exposed as one SDK facade |
| Authentication, OB-ENV credentials | existing Environment/auth services | Implemented, not exposed to extensions |
| Context retrieval | existing session context | No provider contract, no orchestrator |

The gap the brief names first is therefore not "there is no framework" but "the manifest cannot say what an
extension needs, and installation does not check it".

## 2. What this package changed

### Manifest (EXT-02)

`manifest.json` (`openbots.gui-extension/1`) gained optional declarations, all versioned by the existing schema
literal so an old manifest still decodes unchanged:

- `publisher`, `description` — install-time metadata.
- `compatibility.platforms` — `windows | macos | linux`; an empty list is refused rather than read as "anywhere".
- `compatibility.minAppVersion` — oldest build the extension runs on.
- `permissions` — `area.operation` names (`^[a-z][a-z0-9]*(\.[a-z0-9]+)+$`), at most 64, each named once. The
  manifest only *declares* them; the host decides what each admits.

All archive paths in a manifest (`renderer`, `main`, `style`) are now validated as relative, slash-separated and
free of `..` at decode time, so a bad path is rejected by `invalidManifest` instead of later by `invalidPath`.

### Installation gate (EXT-19)

`createManager` now receives the build it installs into (`{ platform, version }`; the host passes the same `os`
and `VERSION` it already uses for built-ins). `install` calls `compatibilityFailure` **before** writing anything,
so a refused archive leaves no partial install:

- wrong platform → `incompatiblePlatform`, message naming what it requires;
- older build than `minAppVersion` → `incompatibleVersion`;
- a build that cannot report its version refuses a `minAppVersion` requirement rather than assuming it satisfies it.

`compareVersions` compares numeric segments, so `2.0.9 < 2.0.20` and a pre-release suffix does not affect ordering.

### Surfacing declared permissions (EXT-16 groundwork)

`ExtensionInstalled` carries optional `permissions`, and the host fills it from the manifest (built-ins report an
empty list). Declarations are now visible to the renderer without any grant mechanism existing yet.

### Existing behaviour

`remove`, enable state, archive safety and lifecycle are untouched. `manager.test.ts` keeps its six enable-state
cases and its two legacy-declaration cases, now passing the host build.

## 3. Verification

| Command | Result |
|---|---|
| `packages/desktop`: `bun test src/main/extension` (5 files) | **62 pass, 0 fail** |
| `packages/desktop`: `bun check --no-script` | no type errors in 1,084 files |
| repo root: `bun run check` | **34/34 tasks successful**, 0 type errors |

`manifest.test.ts` (new, 16 cases):

- a minimal manifest decodes and imposes no requirement;
- publisher, compatibility and permissions survive decoding;
- rejects: unknown `schema`, capitalised id, absolute renderer path, missing imports, empty platform list, unknown
  platform, a permission without an area, a repeated permission;
- platform mismatch is refused with `incompatiblePlatform`, the declared platform accepted;
- a newer `minAppVersion` is refused with `incompatibleVersion`, an equal or newer build accepted;
- an unknown build version plus a minimum is refused;
- version ordering: `2.0.9 < 2.0.20`, equal, major bump, pre-release suffix ignored.

No existing assertion was weakened or skipped.

## 4. Requirement tracker

| ID | State |
|---|---|
| EXT-01 architecture consolidation | **Partial** — audit complete (§1); no merge of the tool/skill/MCP registries into one platform registry |
| EXT-02 manifest schema | **Implemented** for metadata, compatibility, permissions; no configuration schema, actions, tool/skill/context declarations |
| EXT-03 lifecycle | Existing activate/deactivate/enable/disable reused unchanged; install/update/rollback lifecycle not added |
| EXT-04 Common Services SDK | Not started — no versioned facade over core services |
| EXT-05 TypeScript SDK | Existing `defineExtension`/`define` reused; no capability declarations or typed service interfaces added |
| EXT-06 configuration-first development | Not started |
| EXT-07 declarative action engine | Not started |
| EXT-08 dynamic configuration UI | Not started |
| EXT-09 shared authentication framework | Not started |
| EXT-10 OB-ENV integration | Not started — no credential references in extension configuration |
| EXT-11 context provider contract | Not started |
| EXT-12 automatic context retrieval | Not started |
| EXT-13 tool registration/discovery | Existing registry reused; extensions cannot register tools with permission metadata |
| EXT-14 skill registration | Existing folder-based skills reused; no extension-declared skills |
| EXT-15 MCP and UTCP integration | Existing services reused; no extension declarations |
| EXT-16 permission management | **Partial** — declarations parsed, validated and surfaced; nothing is granted or enforced |
| EXT-17 project-scoped authorization | Not started for extensions |
| EXT-18 execution isolation | Existing host/renderer split reused; unchanged |
| EXT-19 installation | **Implemented** for manifest, compatibility, archive safety, persistence, partial-failure avoidance; unsigned packages still only permitted by the existing development path |
| EXT-20 updates and rollback | Not started |
| EXT-21 dependency management | Not started |
| EXT-22 extension storage | Existing `extension/storage.ts` reused; no quotas or migration |
| EXT-23 UI contributions | Existing embeds/menubar/settings contributions reused; unchanged |
| EXT-24 event system | Existing bridge events reused; no general extension event subscriptions |
| EXT-25 scheduler integration | Not started |
| EXT-26 monitoring and diagnostics | Existing failure reporting reused; no activation duration or execution history |
| EXT-27 developer documentation | Not written |
| EXT-28 cross-platform verification | **Blocked** — macOS host unavailable |
| EXT-29 Discover infrastructure (P1) | Not started — deferred |
| EXT-30 language-independent bridge (P1) | Not started — deferred |

## 5. What was not executed

- Mandatory test scenarios: **EX-01…EX-04 pass** (valid manifest accepted, invalid rejected, incompatible version
  rejected, unsupported platform rejected). EX-05…EX-60 are not implemented because the features they test are not
  implemented.
- Stress programme (§38): **0 of 490 iterations**.
- Real application verification (§39): the desktop application was not launched for this package; no screenshots.
  Installing an extension that declares compatibility cannot be walked end to end until the install dialog shows
  the declarations.
- Packaged Windows (EX-58) and macOS (EX-59): **blocked** — no packaged artefacts, no macOS host.
- Built-in regression targets (§35, EX-53…EX-57): unchanged by this package and covered only by the package's own
  existing suites, not by a new application-level pass.

## 6. Next, in dependency order

1. **Gate A finish** — decide the one platform registry that tool/skill/MCP/context contributions register into, so
   Gate C has a single place to authorize against.
2. **Gate C** — the Common Services SDK: capability-checked service facade (`services.logger`, `services.http`,
   `services.storage`, …) plus the permission grant table EXT-16 needs. This is the load-bearing piece; every later
   gate consumes it.
3. **Gate D** — configuration schema on the manifest, schema-driven renderer, OB-ENV credential references.
4. **Gate E** — context provider contract and orchestrator, then tool/skill/MCP declarations.
5. **Gate F** — update/rollback and dependency resolution, building on the install gate added here.
