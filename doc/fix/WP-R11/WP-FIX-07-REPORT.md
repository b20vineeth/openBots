# WP-FIX-07 — unified capabilities, skills, MCP, UTCP and discovery

Windows 11 x64, 2026-11-24. Results below were produced on this host in this pass.

WP-FIX-07 found **no defect in the audited surface**: the unified capability catalog, capability selection,
skills, MCP (stdio, HTTP, socket, OAuth, security), UTCP, OpenAPI connections and the marketplace
infrastructure all exist and their suites pass. What is missing is production evidence for those paths,
and this report does not convert unit coverage into a claim of end-to-end verification.

## 1. Baseline

| Item | Value |
|---|---|
| Baseline | `origin/main` = `75f02cc7` |
| Stacked base | `fix/OB-scheduler-background-execution` @ `f26c2f0f` (PR #184, unmerged) |
| This branch | `fix/OB-unified-tool-discovery` |
| Worktree | `.worktrees/OB-r11-fix` — reused; no install, no new worktree |

Reports reviewed: WP-FIX-01 … WP-FIX-06, `R11-FEATURE-INVENTORY.md`, `DEFECT-TRACKER.md`.

## 2. Existing components reused (nothing duplicated)

| Area | Source |
|---|---|
| Unified capability catalog | `core/src/capability.ts` (392 lines) — projects agents, registered tools, installed skills, MCP tools/servers, OpenAPI tools/connections and UTCP tools/connections into one `Capability.Catalog`, with per-project projections, denied-capability redaction and revision tracking. **It only reads; it registers nothing.** |
| Capability selection and guidance | `core/src/capability-selection.ts`, `core/src/capability-guidance.ts`, `core/src/agent-selection.ts` |
| MCP client and lifecycle | `core/src/mcp/{client,index}.ts`, `tool/mcp.ts`, `core/src/config/plugin/mcp.ts`, CLI `mcp add/auth/list/logout/resolve` |
| MCP OAuth | `mcp-oauth` path with state/PKCE handling, `oauth-page.test.ts` |
| UTCP | `core/src/utcp/connection.ts`, `core/src/openapi/{source,connection}.ts` |
| Skills | `core/src/skill.ts`, `skill/{discovery,import,export,managed,authoring,instructions}.ts`, seed skills under `skill/seed/*/SKILL.md` |
| Discovery and marketplace | `core/src/marketplace/{index,official,custom,aggregate,preview,smithery}.ts` |
| Context | `core/src/context-orchestrator` surface, `instruction-discovery.ts` |
| Permissions and risk | `core/src/permission.ts`, `session/requests/permission-card-model.ts` |

## 3. Confirmed defects

None found in the audited modules. No source change was made, so there is no implementation commit for
this work package — the deliverable is the audit result, the regression evidence and the recorded limits.

## 4. Results

```
packages/core: bun test mcp.test mcp-oauth mcp-security mcp-attach mcp-socket-client mcp-instructions \
               mcp-import-boundary oauth-page skill-discovery skill-import skill-export skill-managed \
               skill-assignments context-orchestrator instruction-discovery
  203 tests across 15 files — 202 pass, 1 skip, 0 fail, 14.0 s

packages/core: bun test capability capability-selection utcp-connection utcp-manual openapi-connection \
               openapi-source marketplace
  101 tests across 7 files — 101 pass, 0 fail, 2.0 s
```

Together: **304 tests, 0 failures**, covering capability projection and selection, MCP protocol/OAuth/
security/socket transport/instructions/import boundary, skill discovery/import/export/management/
assignment, UTCP connection and manual adapters, OpenAPI source and connection, and marketplace
aggregation.

## 5. Status

| Area | Status |
|---|---|
| Unified capability registry | PARTIAL — implementation + `capability.test.ts`; no production projection E2E |
| Capability identity and conflict resolution | PARTIAL — registry resolves collisions + suites |
| Skills Management, folder-based discovery | PARTIAL — `skill-*` suites pass; no production import/enable/execute E2E |
| Automatic/intelligent skill and tool selection | PARTIAL — `capability-selection.test.ts`; no production selection E2E |
| MCP management, stdio/HTTP discovery, execution | PARTIAL — 203 tests; no production MCP server E2E in this pass |
| UTCP management and adapters | PARTIAL — `utcp-connection`, `utcp-manual`; no production UTCP E2E |
| Dynamic configuration and authentication (OAuth, CLI) | PARTIAL — OAuth page + proof/key tests; no controlled provider flow |
| OB-ENV credential integration | PARTIAL — existing OB-ENV suites; not exercised for capability calls |
| Context provider integration | PARTIAL — `context-orchestrator.test.ts` |
| Context7 | **NOT IMPLEMENTED** (no `context7` module in `packages/*/src`); live retrieval BLOCKED |
| Discover Marketplace, marketplace trust | PARTIAL — `marketplace.test.ts`, `plugin-marketplace.test.ts`; no production catalog E2E |
| Extension lifecycle and isolation | PARTIAL — WP-FIX-03 runtime; installed executable extensions stay blocked |
| Project authorization, revocation | PARTIAL — capability projections are project-scoped; no revocation E2E |
| Untrusted output protection | PARTIAL — `mcp-security.test.ts`; no prompt-injection E2E |
| Multi-agent and scheduler integration | PARTIAL — through WP-FIX-05/06 |
| Production Electron E2E (scenarios A–P) | NOT TESTED in this pass |
| macOS | BLOCKED — no host |

## 6. Blockers and limits

1. **Context7 has no implementation** in this tree; the brief's Context7 fixture and live scenarios cannot
   pass. Reported as the next implementation gap rather than as a verification failure.
2. No production MCP/UTCP/skill E2E was executed in this pass; the existing `packages/app/e2e/regression`
   MCP dialog specs were not re-run here.
3. macOS unavailable; Actions blocked by account billing (separate from local results).
