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

---

# WP-R08 continuation — capability grant table (this branch)

Branch `fix/OB-extension-sdk`, worktree `.w/r08`, base `origin/main@03ace4c6`. Host Windows 11 x64,
Bun 1.4.4. Captured 2026-11-23.

## 1. Prerequisites

- PR #155 is in `main` as `9978ded2`. The manifest metadata, compatibility declarations, install gate,
  archive-safety checks and the `ExtensionInstalled.permissions` surface described above are all
  present and were reused, not rewritten.
- The audit above still holds: permissions are **parsed, validated and shown**, but nothing grants or
  enforces them. That is the load-bearing gap, and it is what this branch starts.

## 2. Implemented: `capabilities.ts`

`packages/desktop/src/main/extension/capabilities.ts` is the grant table every later gate needs. It is
pure data plus pure functions, so storage and transport stay outside it:

| Function | Meaning |
| --- | --- |
| `load(text)` / `serialize(journal)` | decode a stored journal; unreadable or malformed text yields **no grants** (damage can only deny, never grant) |
| `pending(journal, id, declared)` | declared permissions nobody approved — the activation gate reads this |
| `grant(journal, id, permissions, at)` | additive, idempotent approval; one audit entry per real change |
| `revoke(journal, id, permission, at)` | immediate denial, audited |
| `assert(journal, id, permission)` | throws `Capabilities.Denied` (`code: "capabilityDenied"`) unless that exact grant is held |
| `history(journal, id)` | the audit trail for one extension |

Grants are keyed by extension id, so one extension's approval never authorizes another, and an update
that adds a permission leaves it `pending` while the previously approved ones stay granted — the
"no silent permission gain" rule is a property of the data model rather than a UI convention.

## 3. Verification

| Command (package directory) | Result |
| --- | --- |
| `packages/desktop`: `bun test src/main/extension` | **69 pass, 0 fail** (62 existing + 7 new) |
| `packages/desktop`: `bun run typecheck` | no type errors in 2,865 files |
| repo root: `bun run check` | **34/34 tasks successful**, lint 0 errors |

New cases (`capabilities.test.ts`): undeclared permission is pending and denied (EXT-T05); approved
permission is allowed and audited (EXT-T06); repeating an approval records one grant; an update that
adds a permission stays pending while old grants hold (EXT-T11); revocation denies immediately and is
audited (EXT-T07); a round trip preserves grants and a damaged journal grants nothing; one extension's
grant never authorizes another.

## 4. What this does and does not change at runtime

**Nothing calls `assert` yet.** The module is not wired into `createContext`'s `HostApis`, and there is
no approval surface, so no extension is enforced and none is blocked. Wiring enforcement first would
have shipped a lock with no key: every extension that declares a permission would stop activating with
no way to approve it. The next step is the approval path (IPC + Settings) and then the `HostApis`
proxy, in that order.

## 5. Tracker updates

| ID | State after this branch |
| --- | --- |
| EXT-16 permission management | **PARTIALLY IMPLEMENTED** — grant table, update detection, revocation and audit implemented and tested; no approval UI, no runtime enforcement, no project scoping |
| EXT-04 Common Services SDK | **NOT STARTED** |
| EXT-17 project-scoped authorization | **NOT STARTED** |
| EXT-08 / EXT-23 UI contributions | Existing embeds/menubar/settings contributions unchanged; no validated contribution schema added |
| EXT-20 updates and rollback | **NOT STARTED** |
| EXT-06 / EXT-07 configuration-first development and actions | **NOT STARTED** |
| EXT-11 / EXT-12 context provider contract and automatic retrieval | **NOT STARTED** |
| EXT-25 scheduler integration | **NOT STARTED** |
| Everything else | As recorded above; unchanged by this branch |

## 6. Remaining gaps, in dependency order

1. Permission approval path (IPC + Settings) and persistence of the journal beside enable state.
2. `HostApis` capability proxy so a call without a grant fails closed — EXT-T05/T06/T07 at runtime.
3. Common Services SDK facade over existing core services (EXT-04), which the proxy can authorize per
   service instead of per API method.
4. Configuration schema, declarative actions, UI contribution validation, update/rollback, context
   provider contract, scheduler surface — all still open.
5. Real application verification and macOS — not executed; macOS BLOCKED (no host).

---

# WP-R08 continuation — Skills Management visibility and export

Branch `feature/OB-skill-export` (`origin/main@9c1add58`). Existing `SkillManager` hid built-in and
read-only skills and the protocol had no export route. The continuation lists every discovered skill,
marks non-writable origins read-only, and adds a controlled folder export through
`packages/core/src/skill/export.ts` and `POST /api/skill/export`. The endpoint accepts only a path
that `Skill.Service` currently reports as discovered. Real-filesystem tests cover copy, standalone
conversion, overwrite refusal, unsafe destinations and missing sources. See
`R08-SKILL-EXPORT.md` for commands, results and the remaining Electron/macOS limits.
