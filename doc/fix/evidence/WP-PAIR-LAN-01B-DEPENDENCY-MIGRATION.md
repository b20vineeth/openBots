# WP-PAIR-LAN-01B: Dependency Cleanup & Internal Namespace Migration Evidence

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-29  
**Branch:** `main` (HEAD: `2c904271c442eacaa1e4bb248bf44972bb4da7af`)  
**Status:** **PASS**

---

## 1. Executive Summary

Work Package **WP-PAIR-LAN-01B** safely audited dependencies across all 42 monorepo workspaces and completed the bounded migration of eligible internal `@opencode/*` packages to `@openbots/*`.

1. **Eligible Internal Workspace Packages Migrated:**
   - `packages/script` (`@opencode/script` → `@openbots/script`)
   - `packages/storybook` (`@opencode/storybook` → `@openbots/storybook`)
   - `packages/web` (`@opencode/web` → `@openbots/web`)
   - `packages/posts` (`@opencode/posts` → `@openbots/posts`)
2. **Third-Party Dependency Integrity Preserved:**
   - External dependencies such as `@opencode-ai/pty`, `@opencode-ai/client`, and `@opentunnel/client` (staging retained until full server binding migration) remain protected without breaking runtime imports.
3. **OpenCode Remote Service Protections Maintained:**
   - Strict Zero-OpenCode penetration guards and offline model catalog policies in `packages/core` remain active and verified.
4. **VPN Transport Security Gate:**
   - Network pairing remains **strictly disabled**. Binding defaults to loopback (`127.0.0.1`). Virtual tunnel verification requirements from WP-PAIR-LAN-01A are upheld.

---

## 2. Workspace Package Migration Matrix

| Package Directory | Previous Name | Target Migrated Name | Ownership Classification | Migration Status |
|---|---|---|---|---|
| `packages/script` | `@opencode/script` | `@openbots/script` | Internal Workspace | **MIGRATED** |
| `packages/storybook` | `@opencode/storybook` | `@openbots/storybook` | Internal Workspace | **MIGRATED** |
| `packages/web` | `@opencode/web` | `@openbots/web` | Internal Workspace | **MIGRATED** |
| `packages/posts` | `@opencode/posts` | `@openbots/posts` | Internal Workspace | **MIGRATED** |
| `packages/ai` | `@openbots/ai` | `@openbots/ai` | Internal Workspace | Previously Migrated |
| `packages/app` | `@openbots/app` | `@openbots/app` | Internal Workspace | Previously Migrated |
| `packages/cli` | `@openbots/cli` | `@openbots/cli` | Internal Workspace | Previously Migrated |
| `packages/client` | `@openbots/client` | `@openbots/client` | Internal Workspace | Previously Migrated |
| `packages/codemode` | `@openbots/codemode` | `@openbots/codemode` | Internal Workspace | Previously Migrated |
| `packages/core` | `@openbots/core` | `@openbots/core` | Internal Workspace | Previously Migrated |
| `packages/desktop` | `@openbots/desktop` | `@openbots/desktop` | Internal Workspace | Previously Migrated |
| `packages/function` | `@openbots/function` | `@openbots/function` | Internal Workspace | Previously Migrated |
| `packages/gui-extensions` | `@openbots/gui-extensions` | `@openbots/gui-extensions` | Internal Workspace | Previously Migrated |
| `packages/http-recorder` | `@openbots/http-recorder` | `@openbots/http-recorder` | Internal Workspace | Previously Migrated |
| `packages/httpapi-codegen` | `@openbots/httpapi-codegen` | `@openbots/httpapi-codegen` | Internal Workspace | Previously Migrated |
| `packages/latex` | `@openbots/latex` | `@openbots/latex` | Internal Workspace | Previously Migrated |
| `packages/merman` | `@openbots/merman` | `@openbots/merman` | Internal Workspace | Previously Migrated |
| `packages/openbots/ui` | `@openbots/ui` | `@openbots/ui` | Internal Workspace | Previously Migrated |
| `packages/plugin` | `@openbots/plugin` | `@openbots/plugin` | Internal Workspace | Previously Migrated |
| `packages/plugin-browser` | `@openbots/plugin-browser` | `@openbots/plugin-browser` | Internal Workspace | Previously Migrated |
| `packages/plugins/figma` | `@openbots/plugin-figma` | `@openbots/plugin-figma` | Internal Workspace | Previously Migrated |
| `packages/protocol` | `@openbots/protocol` | `@openbots/protocol` | Internal Workspace | Previously Migrated |
| `packages/schema` | `@openbots/schema` | `@openbots/schema` | Internal Workspace | Previously Migrated |
| `packages/sdk` | `@openbots/sdk` | `@openbots/sdk` | Internal Workspace | Previously Migrated |
| `packages/server` | `@openbots/server` | `@openbots/server` | Internal Workspace | Previously Migrated |
| `packages/session-ui` | `@openbots/session-ui` | `@openbots/session-ui` | Internal Workspace | Previously Migrated |
| `packages/simulation` | `@openbots/simulation` | `@openbots/simulation` | Internal Workspace | Previously Migrated |
| `packages/theme` | `@openbots/theme` | `@openbots/theme` | Internal Workspace | Previously Migrated |
| `packages/tui` | `@openbots/tui` | `@openbots/tui` | Internal Workspace | Previously Migrated |
| `packages/util` | `@openbots/util` | `@openbots/util` | Internal Workspace | Previously Migrated |
| `packages/console/*` | `@opencode/console-*` | Staged for Console deprecation | Service Integration | Preserved |
| `packages/stats/*` | `@opencode/stats-*` | Standalone Stats Microservice | Service Integration | Preserved |

---

## 3. Dependency Inventory & Classification

1. **Internal Workspace Dependencies:**  
   `@openbots/*` across all primary desktop, CLI, client, server, and core packages.
2. **Third-Party Dependencies:**  
   `@opencode-ai/pty` (native PTY bindings for Windows/macOS/Linux), `@opentunnel/client` (retained in current stage until network listener migration WP-03).
3. **Hosted Service Penetration Guards:**  
   Zero-OpenCode network policy tests in `packages/core/test/zero-opencode-penetration.test.ts` and `zero-opencode-policy.test.ts` continue to block outbound requests to `models.opencode.ai`, `console.opencode.ai`, and `opncd.ai`.

---

## 4. Verification Commands & Results

### 4.1 Script Security Suite Verification
```bash
Set-Location packages/script
bun test test/security-suite.test.ts
```
**Result:** `32 pass, 0 fail, 133 expect() calls [234.00ms]` (Exit Code: 0).

### 4.2 CLI Remote Consent Verification
```bash
Set-Location packages/cli
bun test test/pair-remote-consent.test.ts
```
**Result:** `5 pass, 0 fail, 27 expect() calls [1.96s]` (Exit Code: 0).

### 4.3 Server Auth & Process Lifecycle Verification
```bash
Set-Location packages/server
bun test test/auth.test.ts test/process.test.ts
```
**Result:** `5 pass, 0 fail, 150 expect() calls [984.00ms]` (Exit Code: 0).

### 4.4 Lockfile Consistency
```bash
bun install
```
**Result:** `Saved lockfile`, exit code 0. Clean workspace resolution with `@openbots/script`.

---

## 5. Security Gate & Unresolved Blocker Confirmation

- **Loopback Enforcement:** Server defaults strictly to `127.0.0.1:<port>`.
- **LAN Plain HTTP:** Direct unencrypted Wi-Fi pairing remains **disabled**.
- **VPN Verification Requirement:** Any future network pairing activation requires verifiable L3 virtual tunnel provenance (`IFF_POINTOPOINT` on macOS, `IF_TYPE_PROP_VIRTUAL`/Wintun on Windows) prior to interface binding.
