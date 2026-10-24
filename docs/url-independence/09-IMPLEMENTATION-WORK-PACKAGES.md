# 09 — Implementation Work Packages

**Repository:** `D:\app\proj\opencode-dev`  
**Application:** OpenBots Editor  
**Status:** Implementation Work Package Specifications (Requires Approval)

---

## Overview

The migration to full external API independence is divided into six sequentially gated work packages. **No production code is modified until a work package is explicitly approved.**

---

## WP-URL-01: Runtime Endpoint Verification & Baseline Guardrails

- **Objective:** Establish automated regression tests verifying that no unexpected outbound HTTP calls occur during application startup and idle state.
- **Files Affected:**
  - `packages/desktop/test/network-guard.test.ts` (new test)
  - `packages/core/test/models-dev-offline.test.ts` (new test)
- **Proposed Implementation:**
  - Inject an HTTP interceptor / mock proxy during test execution to record every outbound network attempt during cold boot.
  - Verify that cold boot in offline mode completes successfully with zero unhandled exceptions.
- **Acceptance Criteria:**
  - Automated tests pass with network access disabled (`--offline` flag).
  - All local sidecar RPC calls pass over loopback.
- **Approval Gate:** **PENDING USER APPROVAL (Recommended for immediate execution).**

---

## WP-URL-02: Local-First Model Catalog

- **Objective:** Eliminate mandatory background polling to `models.opencode.ai/api.json` and empower users to define custom local models.
- **Files Affected:**
  - `packages/core/src/models-dev.ts`
  - `packages/schema/src/models-dev.ts`
  - `packages/app/src/components/settings/model-catalog-settings.tsx`
- **Proposed Implementation:**
  - Change default catalog loading strategy to load exclusively from the bundled snapshot (`packages/core/src/models-dev/snapshot.txt`) and user's local `~/.config/openbots/models.json`.
  - Add an on-demand "Check for Model Catalog Updates" action in settings rather than an unsolicited background loop.
  - Implement active probing for running local models on Ollama (`127.0.0.1:11434/api/tags`) and LM Studio (`127.0.0.1:1234/v1/models`).
- **Regression Risks:** Missing pricing data for newly announced models if user does not click refresh. Mitigated by bundled snapshot and user custom model config.
- **Approval Gate:** Requires completion of WP-URL-01.

---

## WP-URL-03: Provider & Console Independence

- **Objective:** Decouple OpenCode Console account dependencies and make Standalone Local Mode the default operating state.
- **Files Affected:**
  - `packages/core/src/plugin/provider/opencode.ts`
  - `packages/ai/src/providers/opencode.ts`
  - `packages/desktop/src/main/windows/deep-link.ts`
  - `packages/app/src/components/auth/login-dialog.tsx`
- **Proposed Implementation:**
  - Re-brand the "OpenCode Console" plugin as an optional "Team Cloud Sync" plugin.
  - Default application state to fully functional standalone mode; omit any mandatory login prompt on initial launch.
  - Support `openbots://` deep-linking schemes in parallel with legacy `opencode://`.
- **Regression Risks:** Breakage of enterprise SSO for legacy OpenCode accounts. Mitigated by maintaining the optional plugin for existing users.
- **Approval Gate:** Requires completion of WP-URL-02.

---

## WP-URL-04: Optional Integrations Migration (Web Search & MCP)

- **Objective:** Replace the OpenCode-proxied web search endpoint (`opencode.ai/api/websearch`) with direct user-configured search engines.
- **Files Affected:**
  - `packages/core/src/tool/plugin/websearch.ts`
  - `packages/core/src/websearch.ts`
  - `packages/core/src/mcp/oauth.ts`
- **Proposed Implementation:**
  - Add native adapters for **Brave Search API** (`api.search.brave.com`) and **DuckDuckGo Lite** (free local scraping).
  - Allow web search to be toggled off completely in settings.
  - Move remote MCP client metadata definition to a local config file.
- **Regression Risks:** Search results format mismatch. Mitigated by standardizing on `WebSearch.Result` schema.
- **Approval Gate:** Requires completion of WP-URL-03.

---

## WP-URL-05: OpenBots Update Infrastructure

- **Objective:** Establish OpenBots release channels and configure signed update checking.
- **Files Affected:**
  - `packages/desktop/electron-builder.config.ts`
  - `packages/cli/src/services/updater.ts`
- **Proposed Implementation:**
  - Update `electron-builder.config.ts` to point to the designated OpenBots release repository or static storage bucket once provisioned.
  - Implement an "Automatically check for updates" toggle in UI settings (default: off).
- **Approval Gate:** Requires live OpenBots distribution hosting.

---

## WP-URL-06: Final Cleanup & Release Verification

- **Objective:** Remove dead legacy code, conduct final air-gapped verification, and document release baseline.
- **Files Affected:**
  - Unused legacy scripts in `scripts/` and `services/`.
- **Acceptance Criteria:**
  - Full end-to-end coding session verified on an isolated Windows workstation with zero internet access using local Ollama.
  - Zero outbound connections captured by network monitor.
