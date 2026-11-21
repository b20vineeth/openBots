# OpenCode → OpenBots namespace migration

Inventory, completed stages and remaining compatibility exceptions. The inventory was produced by a
repository-wide Python scan run through the authorized shell (its output is kept as local audit evidence
under `.audit/`, which is not tracked); totals below are from the pass that started this work, before any
edit. `script/check-namespace.ts` now performs the same scan for the runtime namespaces on every check.

## Inventory

13,176 occurrences of `opencode` (case-insensitive) in 1,091 text files at the start of the pass.

| Area | Occurrences | Class | Status |
|---|---|---|---|
| `packages/web/src` (docs site, 15 locales) | 8,819 | Page copy and translation strings | **Staged** — content migration, not identifiers |
| `doc/fix/evidence`, `doc/fix/baseline` | 1,510 | Recorded audit evidence | **Excluded** — rewriting would falsify evidence |
| `packages/app/src` | 479 | Product copy and identifiers | **Staged** |
| `packages/core/src` | 355 | Identifiers, paths, prompts | **Migrated** (except generated catalog and listed exceptions) |
| `packages/tui` (test + src) | 418 | Test fixtures and copy | **Staged** (test fixtures only) |
| `packages/server/test`, `packages/sdk/test`, `packages/app/e2e`, `packages/core/test` | 555 | Test fixtures and expectations | **Partially migrated** — every suite this pass touched |
| `packages/stats/*`, `packages/console/*` | ~300 | Internal package names, console i18n copy | **Package names migrated**; console page copy staged |
| `script/`, `sdks/vscode` | 160 | Release and publishing identity | **Compatibility** — see exceptions |

## Canonical namespace (applied)

| Existing | Applied |
|---|---|
| `@opencode/*` (internal workspaces) | `@openbots/console-app`, `@openbots/console-resource`, `@openbots/stats-{app,core,server}` — imports, dependencies and `bun.lock` |
| Effect service tags `"@opencode/..."` | `"@openbots/..."` (77 tags in 74 files) |
| `opencode.gitconfig` | `openbots.gitconfig`, with the include rewritten in existing snapshot stores |
| `index.opencode-*` | `index.openbots-*`, and stale legacy temporary indexes are swept |
| `.opencode-probe` | `.openbots-probe` |
| `opencode-pack.lock` | `openbots-pack.lock` |
| project state file `opencode` | `openbots`, reading the legacy name as a fallback |
| `OPENCODE_*` environment variables | `OPENBOTS_*` primary names with `OPENCODE_*` read as fallbacks (`PTY_BIN`, `PHOTON_WASM_PATH`, `PARCEL_WATCHER_PATH`, `NODE_PTY_PATH`, `LIBC`, `DISABLE_FREE_MODELS`, `DB`, `PRINT_LOGS`, `LOG_LEVEL`, `PTY_HANDOFF`) |
| `x-opencode-ticket`, `x-opencode-directory` | `x-openbots-ticket`, `x-openbots-directory` (client regenerated) |
| log file `opencode.log`, channel prefix `opencode-` | `openbots.log`, `openbots-` |
| OTLP `serviceName`/attributes `opencode.*` | `openbots`/`openbots.*` |
| `opencode-untracked-*` temp directories | `openbots-untracked-*` |
| `opencode-ui-snapshot-v1` format literal | `openbots-ui-snapshot-v1` |
| agent-identity prompt text ("You are OpenCode") | "You are OpenBots" in `gpt`, `gpt-astra`, `meta`, `kimi`, `trinity` |
| `${OPENCODE_TOOL_GUIDANCE}` placeholder | `${openbots_TOOL_GUIDANCE}` — the session replaces only the canonical token, so the old text was reaching the model verbatim |
| `~/.opencode/plan` write permission | canonical `~/.openbots/plan` only |
| legacy data/cache root adoption | **removed** — `Global.data` and `Global.cache` are canonical; legacy roots are read only by the migration |

## Defects found and fixed by the audit

1. **Legacy configuration edits did not reload.** Project `opencode.json(c)` files were never discovered
   (the walk only listed canonical names) and `.opencode` directories were only loaded, never watched.
   Discovery now reports canonical and legacy project roots separately, reads legacy documents below the
   canonical ones, and watches both the directories and the legacy document paths, so an edit reloads once
   through the same debounced path as any other change.
2. **Legacy plans stayed writable.** The Plan agent was granted `edit` on `~/.opencode/plan/*` alongside the
   canonical directory. Only the canonical directory is writable now; existing plans are read or migrated.
3. **A new installation kept writing into `~/.local/share/opencode`** (and `~/.cache/opencode`): `Global`
   adopted a pre-existing legacy directory. It no longer does; the migration copies data instead.
4. **PTY restart handoff was dropped.** The client exported `OPENCODE_PTY_HANDOFF` while the service read a
   differently-cased name, so a restarted service never received its terminals. Both sides now use
   `OPENBOTS_PTY_HANDOFF`, and the two older spellings are still read.
5. **The tool-guidance placeholder never matched** the prompt files, so `${OPENCODE_TOOL_GUIDANCE}` was sent
   to the model literally (see the table above).
6. **Snapshot stores created by an earlier release silently lost their Git settings.** The include pointed at
   `opencode.gitconfig`; the canonical file is now written *and* an existing include is rewritten in place.

## One-time migration

`packages/core/src/config/migration.ts` (exposed as `ConfigMigration`):

- Copies configuration documents, skills, plans, the V1 database handoff (`opencode-next.db`, the name the V1
  importer still reads) and a project's `.opencode` entries.
- **Copy only.** The legacy tree is the backup and is never modified or deleted; the status file records both
  legacy paths so the user can verify and then remove them deliberately.
- **Never overwrites.** An existing canonical target is reported as a conflict and skipped.
- **Idempotent and interruptible.** Each entry is copied to a temporary sibling and renamed; `sweep()` removes
  leftovers from a killed run, and a second run copies only what is still missing.
- Records its result in `<config>/namespace-migration.json` with the timestamp, copied paths, conflicts and
  backup locations.

Deleting legacy data remains a user action, after verification; the tooling never does it.

## Compatibility exceptions (enforced allowlist)

`script/check-namespace.ts` fails `bun run check` on any OpenCode reference in the runtime namespaces
(`packages/{core,util,server,protocol,cli,desktop,sdk,client}/src`, `script/`, `sdks/`) unless
`script/namespace-allowlist.json` records a reason. Current rules cover:

- public `OpenCode`/`OpenCodeClient`/`OpenCodeEvent` aliases exported by the client and SDK (the `openbots`
  aliases are exported alongside them);
- legacy paths and environment names the migration and read-only compatibility discovery address;
- identifiers owned by an external service or package: the Console integration id, `opencode-cli` OAuth
  client, `console.opencode.ai`/`models.opencode.ai`/provider referer hosts, the `@opencode-ai/pty` package,
  `opencode-go`, `opencode-pty`, `opencode-gitlab-auth`;
- the generated `models-dev/snapshot.txt` catalog and the upstream documentation links in the bundled skill;
- publishing and release tooling that addresses already-published repositories, npm packages and installer
  identities (`script/`, `sdks/vscode`);
- the network policy that blocks upstream-owned domains, and comments documenting these exceptions.

## Verification

| Check | Result |
|---|---|
| `bun run check` (lint + namespace + typecheck) | **34/34 tasks, exit 0** |
| `bun test test/config` (core) | 264 pass, 4 fail — the 3 known pre-existing failures (`ConfigAgentPlugin` V2, `ConfigNormalize`, `ConfigProviderPlugin`) plus one duplicate line |
| `bun test test/config/config.test.ts test/config/watch.test.ts test/config/migration.test.ts` | **57 pass, 0 fail** |
| `bun test test/git.test.ts` (core) | **16 pass, 0 fail** |
| `bun test test/pty-transport.test.ts` (server) | pass |
| `bun test test/solid-pty.test.ts test/promise-service.test.ts` (client) | **23 pass, 0 fail** |
| `bun test test/actions.test.ts test/protocol.test.ts` (simulation) | **24 pass, 0 fail** |
| `bun script/check-namespace.ts` | **ok** (1,272 files, 23 allowlisted rules) |
| `bun install --frozen-lockfile` | lock consistent; the pre-existing `@sentry/server-utils` link failure remains |

## Remaining work (staged, not silently skipped)

1. Website and product copy: `packages/app/src` (66 dictionaries), `packages/tui` and GUI extension
   strings are migrated. `packages/web/src` translations and the hosted console pages remain content
   work that needs translation and legal review; they are classified in `doc/p0/NAMESPACE-AUDIT-REPORT.md`.
2. Test fixtures are classified as `test-fixture` and are not shipped; no further action is required for
   the release gate.
3. Wiring the migration into an upgrade path (installer or explicit first-run prompt) — the mechanism exists
   and is tested, but nothing calls it automatically, and deletion of legacy data needs user approval.
4. macOS verification of the migrated config/skill watchers; only Windows was exercised here.
