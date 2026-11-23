# Gate A report — extension architecture and common services audit

**Gate A status: INCOMPLETE.** The audit covers all 28 areas with source-code evidence and produces every
requested document, but four pieces of mandatory evidence could not be obtained in this environment (listed
in §10). None of them is a finding in doubt; each is an area where the source alone does not settle the
answer. No implementation was started.

| Item | Value |
| --- | --- |
| Repository | `b20vineeth/openBots` |
| Worktree | `.worktrees/OB-gate-a` (isolated; all other worktrees untouched) |
| Branch | `docs/OB-gate-a-extension-audit` |
| HEAD | `645147e8` — `origin/main`, fetched 2026-11-22, no newer commits |
| Marketplace repository | `b20vineeth/openbots-marketplace`, `main` @ `2f433e11` (verified by `git ls-remote`; contents not cloned) |
| Source changes | none |
| Host | Windows 11, Bun 1.4.4 |

No commit, push or merge was performed. The fourteen analysis documents and this report are uncommitted in
the audit worktree, awaiting review.

## 1. Architecture summary

OpenBots is a layered TypeScript system: `schema` and `protocol` describe the wire, `core` owns domain
behaviour, `server` serves the HttpApi groups, `sdk`/`client` host and speak the API, and `app`/`desktop`/
`tui` present it. Durable state is SQLite through Drizzle, written only by projections fed from the event bus.

The decisive discovery for this programme: **a generic GUI extension host already exists in production**.
`packages/gui-extensions/src/sdk/core.ts` defines typed extension composition (`Extension.define`,
`Extension.compose`, `Registry.define`) with compile-time checks for missing providers, duplicate tokens and
duplicate extension ids; `packages/desktop/src/main/extension/manifest.ts` validates a versioned manifest
(`openbots.gui-extension/1`) and rejects path traversal; `manager.ts`, `lifecycle.ts`, `storage.ts`,
`enable-state.ts` install, activate, store per-extension state and disable; twelve built-in extensions
(`browser`, `terminal`, `file`, `review`, `details`, `debug`, `btw`, `ssh`, `wsl`, `updater`,
`microsoft-office`, `context`) use that host. Contribution points for panels, settings pages, menus,
titlebar items and links already exist in `sdk/registries.ts`.

```mermaid
flowchart TB
  subgraph Package[Extension package .obx]
    MAN[manifest.json]
    UI[screens.json / navigation.json / actions.json]
    RB[renderer bundle]
    MB[main bundle]
  end
  subgraph Desktop[Electron]
    HOST[Extension host: manifest, archive, storage, enable-state]
    SEC[Permission + audit]
    RENDER[App shell: sidebar, screens, palette]
  end
  subgraph Core[Core]
    REG[Contribution registry index]
    SVC[Common Services facades]
    DOM[Domain: tasks, knowledge, environment, agent, tools]
    DB[(SQLite projections)]
  end
  MAN --> HOST --> REG
  UI --> RENDER
  RB --> RENDER
  MB --> SVC
  SVC --> DOM --> DB
  SEC --> SVC
  RENDER -- events --> REG
```

## 2. Audited areas and disposition

| Area | Disposition | Verified state |
| --- | --- | --- |
| AUD-01 Environment | EXTRACT screens, RETAIN secrets | implemented, unit-verified |
| AUD-02 Knowledge Base | EXTRACT product, RETAIN contract | implemented, unit-verified; no embeddings |
| AUD-03 Plugins | ENHANCE host | implemented, tested |
| AUD-04 Skills | REUSE | implemented |
| AUD-05 MCP/UTCP | REUSE | implemented, tested |
| AUD-06 Marketplace | ENHANCE | MCP + plugin catalogues verified; no extension category |
| AUD-07 File tools | REUSE | implemented, tested |
| AUD-08 Prompt | ENHANCE | implemented; no template registry |
| AUD-09 AI runtime | REUSE | implemented, tested |
| AUD-10 Agents | REUSE | implemented; 3 subagent tests failing (WP-F06) |
| AUD-11 Sidebar | ENHANCE | compiled navigation |
| AUD-12 Composer | ENHANCE | fixed command switch |
| AUD-13 Context | ENHANCE | user-driven only |
| AUD-14 UI components | REUSE | shared SolidJS + tokens |
| AUD-15 Storage | ENHANCE | per-extension KV exists |
| AUD-16 Authentication | REUSE | provider OAuth/API keys |
| AUD-17 Credentials | RETAIN | values server-side; encryption internals NOT VERIFIED |
| AUD-18 Sandbox | RETAIN | permission gate + Electron sandbox |
| AUD-19 Projects | RETAIN | location-scoped and tested |
| AUD-20 Browser | REUSE | tested via harness (production pane gap, WP-F05) |
| AUD-21 Documents | ENHANCE | spreadsheet + Office preview; Word/PDF/OCR absent |
| AUD-22 Scheduler | REUSE | implemented |
| AUD-23 To-Do/File Activity | EXTRACT surfaces, RETAIN store | durable tasks; UI projection |
| AUD-24 Task Replay | REUSE | implemented |
| AUD-25 Notifications | REUSE | renderer-local |
| AUD-26 Code Mode | REUSE as base | sandboxed interpreter |
| AUD-27 Build/verification | REUSE | evidence-based verification |
| AUD-28 Platform | REUSE/ENHANCE | Windows verified only |

Full evidence per area: `CURRENT-ARCHITECTURE-AUDIT.md` §3.

## 3. Reusable services

Twenty-six services inventoried in `COMMON-SERVICES-INVENTORY.md`. Sixteen are a **thin adapter** away
(File, AI, Browser, Terminal, Process, Git, Project, Chat, To-Do, Agent, Scheduler, Notification, Events,
Validation, Diagram, Authentication). Eight need **implementation change** (Prompt templates, Document
formats, Storage CRUD, Context/retrieval, Search unification, Workflow pause/resume, Audit extension events,
Database query surface). One is **new** in substance (authorized user-facing database queries).

## 4. Confirmed architectural dependencies

1. Every durable fact flows event → projection → SQLite; extension state must follow the same path or lose
   replay and restart recovery.
2. Location-scoped services (`makeLocationNode`/`makeGlobalNode`) are the isolation mechanism; an extension
   must receive scoped handles, never a global.
3. Tools are Core-owned and gated by `core/src/permission.ts`; declarative actions must enter through the
   same gate or permissions will diverge.
4. `archivePath()` is the only archive path validator; signatures and checksums do not exist and must be
   added without weakening it.
5. The marketplace has two aggregators (MCP, plugin) with the same shape; an extension category belongs in
   that pipeline rather than a third client.

## 5. Security risks

Fourteen risks with controls in `SECURITY-IMPACT-ANALYSIS.md`. The five that change the project's posture:

- Extension code runs in the renderer/main process today; process isolation is defence in depth, not a
  boundary, and v1 should ship without `main` bundles.
- Configuration must be non-executable (no expressions, no script paths), which the design enforces.
- Secrets stay in Core; an extension receives references, never values.
- Automatic retrieval is a new prompt-injection surface; retrieved text must be wrapped as untrusted data.
- Permission revocation must invalidate capability tokens and remove contributions immediately.

## 6. Environment and Knowledge Base recommendations

- **Environment**: retain credentials, secret resolution, project authorization and process injection in
  Core; extract screens, profiles, switching and import/export. Integrations keep working because resolution
  never leaves Core (`ENVIRONMENT-EXTRACTION-PLAN.md`).
- **Knowledge**: retain the `knowledge` tool, filters and scoping; extract screens, indexing, ranking,
  citations and background sync. Because no embedding path exists, hybrid search is new work, not reuse
  (`KNOWLEDGE-EXTRACTION-PLAN.md`).
- Both plans require a service seam (EXT-04) and a context provider contract (EXT-11) before extraction;
  otherwise the extraction would break normal chat.

## 7. Configuration-first feasibility

`DECLARATIVE-CONFIGURATION-DESIGN.md` §4 shows a CRUD extension needing **no TypeScript**, Environment
Manager needing TypeScript only for secret writing, process injection and import format, and Knowledge Base
needing code for ingestion and ranking. The end-to-end report generator (read file → retrieve knowledge →
render prompt → call model → write file → update task → File Activity → notify) is expressible entirely as
declarative steps over Common Services. That is the concrete feasibility claim of Gate A.

## 8. Required changes

**OpenBots core**: Common Services facades with capability tokens and audit (EXT-04), declarative config and
action engine (EXT-02/05), dynamic data (EXT-06), unified registry with navigation/commands/mentions
(EXT-07/08/09), context gateway and orchestrator (EXT-11/10), extension permissions and signatures
(EXT-12), marketplace extension category with update/rollback (EXT-13), extraction seams for the two
reference extensions (EXT-14/15), migration support (EXT-16).

**Marketplace repository**: extension entries with manifest metadata, publisher keys, version history and
checksums; a signing step in its release workflow; an extension category in the index.

## 9. Sequencing

`IMPLEMENTATION-ROADMAP.md` gives the dependency graph, six phases and per-module acceptance and coverage.
Critical path: EXT-04 → EXT-02 → EXT-05 → EXT-14/EXT-15; EXT-10 can run in parallel after EXT-11; EXT-16
requires both reference extensions.

## 10. Unverified evidence

| Item | Why it is missing | Impact |
| --- | --- | --- |
| Credential encryption internals (AUD-17) | the audit read the service surface, not the key derivation | Environment extraction cannot promise "unchanged security" until verified |
| Embeddings / vector search | no vector table or embedding call exists; absence is evidence, but the intended design is unknown | hybrid retrieval is planned as new work |
| Marketplace repository contents | repository not cloned (out of scope for the audit worktree) | `.obx` format stays unfinalised |
| macOS and Linux execution | no host | nothing claimed for either platform |
| Suites re-run | Gate A is read-only; no dependency install or test execution was performed in the audit worktree | test presence is reported as file counts, not as passing runs |

## 11. Verification commands and results

Read-only only; nothing installed, migrated or executed from the test suites.

| Command | Result |
| --- | --- |
| `git fetch origin && git rev-parse --short origin/main` | `645147e8` |
| `git worktree add .worktrees/OB-gate-a -b docs/OB-gate-a-extension-audit origin/main` | created at `645147e8` |
| `git ls-remote --heads https://github.com/b20vineeth/openbots-marketplace` | `main` @ `2f433e11` |
| `grep -rhoE 'sqliteTable\("[a-z_]+"' packages` | 18 tables listed in the architecture audit |
| `grep -rho 'process\.platform === "[a-z]*"' packages \| sort \| uniq -c` | 38 darwin, 9 linux comparisons across 223 files referencing `process.platform` |
| `find packages -name "*.test.ts*" -not -path "*/node_modules/*"` | core 435, app 209, desktop 54, gui-extensions 44, server 50, codemode 34, sdk 11, protocol 4, plugin 1 |
| `git status` in `packages` | clean — no source file modified |

## 12. Documents

All under `doc/audit/gate-a/` in the audit worktree:

`CURRENT-ARCHITECTURE-AUDIT.md`, `COMMON-SERVICES-INVENTORY.md`, `EXTENSION-GAP-ANALYSIS.md`,
`EXTENSION-SDK-PROPOSAL.md`, `DECLARATIVE-CONFIGURATION-DESIGN.md`, `CONTEXT-ORCHESTRATOR-DESIGN.md`,
`CONTRIBUTION-REGISTRY-DESIGN.md`, `ENVIRONMENT-EXTRACTION-PLAN.md`, `KNOWLEDGE-EXTRACTION-PLAN.md`,
`MARKETPLACE-INTEGRATION-PLAN.md`, `SECURITY-IMPACT-ANALYSIS.md`, `DATA-MIGRATION-PLAN.md`,
`CROSS-PLATFORM-ANALYSIS.md`, `IMPLEMENTATION-ROADMAP.md`, `GATE-A-REPORT.md`.

Diagrams: architecture (this report §1), dependency (roadmap §1), extension lifecycle (SDK proposal §5),
context retrieval (orchestrator §3), contribution flow (registry design §6).

## 13. Recommendation

Proceed to Gate B only after: (a) credential encryption is read and documented, (b) the marketplace
repository is reviewed, (c) the team accepts that process isolation is not the security boundary, and
(d) EXT-04 and EXT-11 are scoped as the first implementation steps, since the two reference extensions and
the whole declarative surface depend on them.

---

## 14. Completion pass (WP-R08 Gate A) — 2026-11-23

The branch was fast-forwarded from `645147e8` to `origin/main@25eda531` (16 commits, including WP-R03…R07) before this
pass, so nothing below rests on a stale tree. Evidence: `GATE-A-COMPLETION.md`.

| §10 item | Status now |
| --- | --- |
| Credential encryption internals (AUD-17) | **closed** — `packages/core/src/credential/envelope.ts`: AES-256-GCM, 12-byte nonce, 16-byte tag, SHA-256 key fingerprint, per-row AAD `${id}|${integrationID}|v1`, version fail-closed, timing-safe key compare, four named decrypt failures; 33/33 credential tests pass |
| Marketplace repository contents | **closed** — cloned at `main@2f433e11`: six documents (291 lines total), no `registry/`, `schemas/`, catalog, manifest, package, workflow or code; the extension package format is therefore unfinalised, not merely undocumented |
| Embeddings / vector search | **closed** — no embedding call, vector column or similarity index in `core`/`schema`; knowledge matching is in-code filtering over text (`knowledge-base.ts:93-118,239-241`) |
| Suites re-run | **closed for the two areas that matter first** — credential 33 pass / 0 fail (8.30 s), knowledge 23 pass / 0 fail (148 ms), run in the installed worktree at `14392ffa` because the audit worktree has no `node_modules`; full regression not run |
| macOS and Linux execution | **blocked** — no host |

Consequence for the recommendation in §13: (a) is satisfied, (b) is satisfied by review (the repository is design-only), and
(c)/(d) stand — process isolation is still not a security boundary, and EXT-04 (Common Services) plus EXT-11 (context
provider contract) remain the first implementation steps. Gate A is complete apart from cross-platform execution evidence,
which this host cannot produce.

No implementation was started. No source file was modified: `git status` in the worktree reports only `doc/audit/gate-a/`.
