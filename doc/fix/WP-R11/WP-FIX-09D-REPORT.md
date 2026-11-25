# WP-FIX-09D — Context7 version awareness and the state of capability discovery

## 1. Baseline

| Item | Value |
| --- | --- |
| Base | `origin/main` = `91c817f2` |
| Worktree | `D:\app\proj\openbots-dev` (reused; no clone, no reinstall) |
| Branch | `fix/OB-unified-capability-discovery-closure` |
| Disk | 252 G available before and after |

## 2. What already exists

Read from source before writing anything. Several P0 items are already implemented, and reimplementing them
would have created exactly the duplicate registries the scope forbids:

| Capability | Where | State |
| --- | --- | --- |
| Unified capability registry | `packages/core/src/capability.ts` (`CapabilityCatalog`) | Real. Aggregates registered tools, installed skills, MCP tools and servers, OpenAPI connections/tools, and UTCP connections/tools into one `Capability.Catalog`, with per-source revisions, source states, project filtering and permission projection. |
| Skill folder architecture | `packages/core/src/skill/{discovery,managed,export,import,seed}.ts` | Real. Discovery, managed install, atomic export, import, and a seed set of built-in skills copied through the normal importer. |
| MCP client | `packages/core/src/mcp/{client,index,stdio,socket-client,oauth,instructions}.ts` | Real, including stdio and socket transports, OAuth, server lifecycle (`add`/`connect`/`disconnect`/`remove`/`attach`), tools, prompts and resource catalog. |
| UTCP | `packages/core/src/utcp/{connection,manual,runtime}.ts` | Real. Manual validation, connection state, runtime invocation. |
| Context7 world knowledge | `packages/cli/src/acp/tool.ts` | **Display mapping only** — the tool names appear in two `switch` statements so the UI can classify them as `search` calls. There is no server registration, no retrieval, no configuration. |
| Authentication | `packages/core/src/mcp/oauth.ts` (543 lines) plus the extension auth framework delivered in WP-FIX-09B | Real OAuth machinery, not a stub. |

## 3. Confirmed gap

**Context7 is not implemented.** The grep for `context7` across `packages/` returns the ACP display mapping
and unrelated test fixtures only. There is:

- no Context7 server registration or configuration,
- no library identification or retrieval path,
- no version awareness,
- no configuration surface, status, or evidence record.

WP-FIX-09D's headline item is therefore genuinely missing rather than partially present.

## 4. What this change implements

### 4.1 Declared-version resolution — `packages/core/src/context7.ts` (new)

P0-12 asks that a documentation lookup use the dependency version the project actually declares instead of
whatever the newest release happens to be. That is OpenBots's own responsibility and needs no provider
contract, so it is what this package implements first.

`declaredVersion(directory, library)` reads, in priority order, `package.json`, `pom.xml`, `build.gradle`,
`build.gradle.kts`, `requirements.txt`, `pyproject.toml`, `go.mod`, `Cargo.toml` and `pubspec.yaml`, and
returns `{ version, source }` — the version plus the manifest that declared it, so a later retrieval can
attribute the figure rather than presenting a guess as fact.

Behaviour worth noting:

- A range is reduced to the version it starts at: `^2.1.0`, `~2.1.0` and `>=1.2.3 <2.0.0` report `2.1.0` and
  `1.2.3`. A non-version range such as `workspace:*` reports nothing instead of inventing one.
- Only a real declaration counts. A library named in `package.json` `scripts` or as the project `name` is not
  a dependency; a Maven `<artifactId>` inside a `<plugin>` block is not a dependency even when a
  `<dependency>` elsewhere uses the same artifact id.
- A Gradle coordinate without a version (managed by a BOM) declares nothing.
- The first manifest that names the library answers, so a repository carrying both `package.json` and a
  second manifest cannot report two different versions for one library.
- A project that does not declare the library returns `undefined`; the caller must then say the version is
  unknown rather than silently retrieving documentation for a different version.

### 4.2 One definition of the Context7 tool identities

`packages/core/src/context7.ts` exports `tools.resolve` / `tools.docs`, and
`packages/cli/src/acp/tool.ts` now uses them in both switches instead of repeating the two string literals.
This is the only place the names are spelled, which is what a future registration path needs.

Deliberately **not** added: an endpoint, an MCP request shape, or a response parser. The work package
forbids hardcoding an unverified Context7 contract, and inventing argument names that disagree with the
live server would be worse than having none.

## 5. Verification actually executed

| Command | Where | Result |
| --- | --- | --- |
| `bun test test/context7.test.ts` | `packages/core` | **9 pass, 0 fail**, 19 assertions |
| `bun run check` | repository root | **34/34 tasks**, exit 0 |

The tests run against real temporary project directories with real manifest files, not a mocked filesystem,
and cover every supported manifest, the plugin-versus-dependency distinction, the no-version Gradle case, the
manifest priority rule, and the unknown-library case.

## 6. Not delivered

Everything else in the work package remains open, and is listed so nothing reads as complete:

| Item | State |
| --- | --- |
| Context7 server registration, configuration screen, connection status | **NOT IMPLEMENTED** |
| Context7 live retrieval and source attribution (Scenario E) | **NOT RUN** |
| Context7 automatic invocation heuristic (P0-11) | **NOT IMPLEMENTED** |
| Intelligent tool and skill selection (P0-05/17) | **NOT IMPLEMENTED** — no ranking layer exists |
| MCP lifecycle/transport closure and recovery (Scenario G–I, T) | **NOT RUN** (existing code untouched) |
| UTCP invocation verification (Scenario J) | **NOT RUN** |
| Dynamic authentication and OAuth PKCE verification (Scenario K–M) | **NOT RUN** |
| Discover marketplace (P0-47) | **NOT REVIEWED in this package** |
| All production Electron scenarios A–Z | **NOT RUN** |
| macOS verification | **BLOCKED** — no host |

## 7. Blockers

| Blocker | Effect |
| --- | --- |
| Context7's current official MCP contract was not verified from a live session | Registering an endpoint and request shape from memory would violate the package's own rule; this needs a network-verified contract, which requires authorization to call the live service |
| No Electron capability harness | Scenarios A–Z cannot be automated here |
| No macOS host | macOS rows BLOCKED |
| No `gh`/token, private repo | PR cannot be opened from this environment |
| GitHub Actions billing | CI status unreadable |

## 8. Acceptance status

`PARTIAL`. The package's headline feature — built-in Context7 — is not delivered: what exists is the
version-awareness half, which is the part that can be implemented and verified without a live contract.
Intelligent selection, MCP/UTCP closure, dynamic authentication verification, Discover and every production
scenario remain open. The unified capability registry was already present and was not duplicated.
