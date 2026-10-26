# BRAND-01: Runtime & User-Data Compatibility Plan

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-26  

---

## 1. User-Data & State Discovery

The system stores persistent user data across multiple operating-system directories:

### 1.1 CLI & Core Runtime Roots (`packages/util/src/global.ts`)
Configured through `roots(app)` where `const app = "opencode"`:
- **Config Directory:**
  - Linux/macOS: `~/.config/opencode`
  - Windows: `%APPDATA%\opencode`
- **Data Directory:**
  - Linux/macOS: `~/.local/share/opencode`
  - Windows: `%LOCALAPPDATA%\opencode`
- **Cache Directory:**
  - Linux/macOS: `~/.cache/opencode`
  - Windows: `%LOCALAPPDATA%\opencode\cache`
- **State Directory:**
  - Linux/macOS: `~/.local/state/opencode`
  - Windows: `%LOCALAPPDATA%\opencode\state`
- **Log & Repositories:**
  - Logs: `path.join(data, "log")`
  - Repos: `path.join(data, "repos")`
  - SQLite Database: `path.join(data, "opencode.db")` / `opencode-next.db`

### 1.2 Electron Desktop Data Roots (`packages/desktop`)
- `app.getPath("userData")`:
  - `path.join(app.getPath("appData"), APP_ID)`
  - Stores `drafts.sqlite`, window state (`window-*.json`), logs, and compile-cache.

### 1.3 In-Project Configuration Directories
- `.opencode/` in user workspaces (storing project agents, skills, and local configs).

---

## 2. High-Risk Compatibility Hazards

1. **Loss of Session History & Credentials:**
   - If `const app = "openbots"` is applied without automated migration, the application will initialize empty directories (`~/.local/share/openbots`).
   - The user will perceive all past conversations, active workspaces, custom agents, and stored credentials as lost.

2. **Environment Variable Precedence:**
   - Automation scripts, CI pipelines, and developer environments currently export `OPENCODE_*` variables (e.g. `OPENCODE_API_KEY`, `OPENCODE_SERVER_PASSWORD`, `OPENCODE_CONFIG_DIR`).
   - If changed abruptly to `OPENBOTS_*`, existing deployments will fail silently with missing credentials.

3. **Workspace In-Project Directory (`.opencode/` vs `.openbots/`):**
   - Projects checked into Git often have `.opencode/` folders.
   - If only `.openbots/` is scanned, user custom tools and agents will cease loading in existing repositories.

---

## 3. Idempotent Migration Architecture

To guarantee 100% data preservation and backward compatibility:

### 3.1 Dual Path Fallback with Auto-Migration
In `packages/util/src/global.ts`:
1. Check if `~/.local/share/openbots` exists. If so, use it.
2. If `openbots` directory does not exist, check if legacy `~/.local/share/opencode` exists.
3. If legacy directory exists:
   - Perform a non-destructive copy / symlink migration: create `~/.local/share/openbots` from `~/.local/share/opencode`.
   - Create a rollback marker `migration-from-opencode.json`.
   - Leave legacy directory intact or provide symlink for older tool compatibility.

### 3.2 Dual Environment Variable Resolution
Every core lookup must use dual resolution with OpenBots taking precedence:
```ts
const apiKey = process.env.OPENBOTS_API_KEY ?? process.env.OPENCODE_API_KEY
const configDir = process.env.OPENBOTS_CONFIG_DIR ?? process.env.OPENCODE_CONFIG_DIR
const serverPass = process.env.OPENBOTS_SERVER_PASSWORD ?? process.env.OPENCODE_SERVER_PASSWORD
```

### 3.3 In-Project Folder Discovery
In workspace project scanner:
```ts
const projectConfigDirs = [".openbots", ".opencode"]
```
Allow `.openbots/` to take precedence if present; fall back seamlessly to `.opencode/`.
