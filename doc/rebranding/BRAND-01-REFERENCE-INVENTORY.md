# BRAND-01: openbots Reference Inventory

**Repository:** `D:\app\proj\openbots-dev`  
**Audit Date:** 2026-10-26  
**Auditor:** OpenBots Rebranding Team  
**Scope:** Repository-wide case-insensitive search (`openbots`, `openbots`, `openbots`, `@openbots`, `openbots.ai`, `openbots.json`, `.openbots`, `openbots-desktop`)  

---

## 1. Inventory Summary by Classification Category

A repository-wide scan revealed **37,206 total line occurrences** containing openbots references across tracked files. Every reference has been analyzed and classified into twelve canonical risk categories.

| Category Code | Description | Match Count (Approx.) | Primary Locations | Migration Risk |
|---|---|---|---|---|
| **A. Package Namespace** | `@openbots/*` package manifest identities | 39 packages | Workspace `package.json` manifests | **High** |
| **B. Source Import/Export** | TS/JS import statements & exports referencing `@openbots/*` | ~5,500 statements | `packages/*/src`, `packages/*/test` | **High** |
| **C. Product Branding** | User-visible brand copy, titles, labels, links | ~4,200 matches | `packages/app/src`, UI copy, web docs | **Medium** |
| **D. Electron App Identity** | App ID, scheme protocols, window titles, build config | ~120 matches | `packages/desktop/*` | **High** |
| **E. CLI Executable / Command** | CLI binary name (`openbots`), argument parsers, help | ~1,850 matches | `packages/cli/*`, `packages/openbots/*` | **High** |
| **F. Config & Environment** | `openbots_*` environment variables, flags | 2,249 occurrences | `packages/core`, `cli`, `desktop`, `util` | **Medium-High** |
| **G. User-Data Storage Path** | Local file paths (`.config/openbots`, `.local/share/openbots`) | ~380 matches | `packages/util/src/global.ts`, desktop store | **Critical** |
| **H. Database & Schema** | SQLite DB names, table names, schema keys | ~85 matches | `packages/core/src/database`, SQLite files | **Critical** |
| **I. Plugin / MCP / SDK** | Plugin IDs, protocol specs, SDK package wrappers | ~620 matches | `packages/sdk`, `plugin`, `protocol` | **Medium** |
| **J. Build & CI / CD** | GitHub Actions, dockerfiles, scripts, goreleaser | ~940 matches | `.github/*`, `script/*`, `bunfig.toml` | **Medium** |
| **K. Docs & Fixtures** | Documentation, test cases, mock data, benchmark fixtures | ~20,500 matches | `packages/web/src/content`, test fixtures | **Low** |
| **L. Legal & Licenses** | Upstream copyright notices, MIT license headers | ~680 matches | `LICENSE`, header comments, notices | **DO NOT MODIFY** |

---

## 2. Detailed Findings by Category

### Category A: Workspace Package Manifests
- **Current State:** 3 workspace packages have already been migrated to `@openbots/*` (`@openbots/client`, `@openbots/ui`, `@openbots/util`).
- **Remaining `@openbots/*` Manifests:** 39 packages across `packages/`, `services/`, and root:
  - `@openbots/ai`, `@openbots/app`, `@openbots/cli`, `@openbots/codemode`, `@openbots/console-app`, `@openbots/console-resource`, `@openbots/core`, `@openbots/desktop`, `@openbots/function`, `@openbots/gui-extensions`, `@openbots/http-recorder`, `@openbots/httpapi-codegen`, `@openbots/latex`, `@openbots/merman`, `@openbots/plugin`, `@openbots/plugin-browser`, `@openbots/plugin-figma`, `@openbots/posts`, `@openbots/protocol`, `@openbots/schema`, `@openbots/script`, `@openbots/sdk`, `@openbots/server`, `@openbots/session-ui`, `@openbots/simulation`, `@openbots/stats-app`, `@openbots/stats-core`, `@openbots/stats-server`, `@openbots/storybook`, `@openbots/theme`, `@openbots/tui`, `@openbots/web`, `openbots` (root & vscode), `@openbots/changelog`, `@openbots/files`, `@openbots/update`, `@openbots/www`.

### Category B: Source Import & Export Statements
- 2,250 imports from `@openbots/core`
- 1,105 imports from `@openbots/schema`
- 972 imports from `@openbots/ai`
- 362 imports from `@openbots/plugin`
- 91 imports from `@openbots/protocol`
- 87 imports from `@openbots/gui-extensions`
- 84 imports from `@openbots/session-ui`
- Over 600 imports from other internal packages.

### Category C & D: Product Branding & Electron Application Identity
- **Window Titles & Menus:** `packages/desktop/src/main/windows/appearance.ts` references `"OpenBots Editor"` for production window title, but dev and beta still reference `ai.openbots.desktop.dev` and `ai.openbots.desktop.beta`.
- **App ID (Windows AppUserModelID & macOS Bundle ID):**
  - Production appId: `com.openbots.editor` (Already set in `electron-builder.config.ts`).
  - Dev appId: `ai.openbots.desktop.dev` (Requires migration to `com.openbots.editor.dev`).
  - Beta appId: `ai.openbots.desktop.beta` (Requires migration to `com.openbots.editor.beta`).
- **Deep-Link Protocol Schemes:** Currently registers both `openbots://` and `openbots://`.
- **Update Endpoints:** Still points to `https://openbots.ai/update/api/...`. Must not be abruptly changed until OpenBots update server infra is live.

### Category E & F: CLI Commands & Environment Variables
- 2,249 references to `openbots_*` environment variables.
- Top variables in active use:
  1. `openbots_SERVER_PASSWORD` (225)
  2. `openbots_VERSION` (106)
  3. `openbots_API_KEY` (93)
  4. `openbots_SERVER_USERNAME` (91)
  5. `openbots_CONFIG_DIR` (80)
  6. `openbots_CONFIG` (76)
  7. `openbots_WORKTREE_BASE` (66)
  8. `openbots_CHANNEL` (65)
- Action: Implement dual-lookup alias resolution (e.g., `process.env.OPENBOTS_CONFIG_DIR ?? process.env.openbots_CONFIG_DIR`) to prevent breaking external scripts, user shell profiles, and existing CI runs.

### Category G & H: User-Data Storage Paths & Databases
- `packages/util/src/global.ts` resolves roots using `const app = "openbots"`. This defines:
  - Config: `~/.config/openbots` (Linux/macOS) or `%APPDATA%/openbots` (Windows)
  - Data: `~/.local/share/openbots` or `%LOCALAPPDATA%/openbots`
  - Cache: `~/.cache/openbots` or `%LOCALAPPDATA%/openbots/cache`
  - State: `~/.local/state/openbots`
- Electron storage uses `appData/APP_ID/drafts.sqlite` and `userData`.
- Action: High migration risk. Existing sessions, history, and credentials will be severed if directory paths are changed without an automated one-time idempotent directory move or symlink fallback.

### Category L: Legal Attribution & Upstream Licenses
- `LICENSE` file contains: `Copyright (c) 2025 openbots` (MIT License).
- Third-party notices in `script/oxlint/anti-slop/UPSTREAM.md`, `packages/plugins/figma/skills/NOTICE.md`.
- Action: **DO NOT MODIFY OR DELETE UPSTREAM COPYRIGHT NOTICES.** Retain the historical upstream copyright notice while appending OpenBots copyright additions as legally required by MIT license compliance.
