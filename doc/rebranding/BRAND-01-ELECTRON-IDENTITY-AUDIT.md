# BRAND-01: Electron Application Identity Audit

**Repository:** `D:\app\proj\opencode-dev`  
**Package:** `packages/desktop`  
**Date:** 2026-10-26  

---

## 1. Identity Surface Audit

| Identity Dimension | Current Configured Value | Target OpenBots Value | Status & Assessment |
|---|---|---|---|
| **Product Name (Prod)** | `OpenBots Editor` | `OpenBots Editor` | **Already Set** |
| **Product Name (Dev)** | `OpenBots Editor Dev` | `OpenBots Editor Dev` | **Already Set** |
| **Product Name (Beta)** | `OpenBots Editor Beta` | `OpenBots Editor Beta` | **Already Set** |
| **Window Title** | `OpenBots Editor` | `OpenBots Editor` | **Already Set** (`appearance.ts:25`) |
| **AppUserModelID (Prod)**| `com.openbots.editor` | `com.openbots.editor` | **Already Set** |
| **AppUserModelID (Dev)** | `ai.opencode.desktop.dev` | `com.openbots.editor.dev` | Needs migration |
| **AppUserModelID (Beta)**| `ai.opencode.desktop.beta` | `com.openbots.editor.beta` | Needs migration |
| **macOS Bundle ID** | Matches `appId` | `com.openbots.editor` | Handled via `electron-builder.config.ts` |
| **Deep-link Schemes** | `["openbots", "opencode"]` | `["openbots", "opencode"]` | Dual registration active; keep `opencode://` as fallback |
| **Executable Name** | `OpenBots Editor` | `OpenBots Editor` | Verified |
| **Linux Desktop Entry** | `opencode-desktop.desktop` | `openbots-desktop.desktop` | Legacy desktop entry symlinked for taskbar pins |
| **RPM Package Name** | `opencode` (prod) | `openbots` | Transition needed on Linux package repos |
| **Update Server URL** | `https://opencode.ai/update/api/...` | `https://updates.openbots.ai/...` | **BLOCKER:** Keep existing endpoint until OpenBots CDN live |
| **Preload Script ID** | `oc-theme-preload` | `ob-theme-preload` | Safe to alias / rename |
| **Local Storage Theme ID**| `opencode-theme-id` | `openbots-theme-id` | Dual-read migration required |
| **Local Storage Scheme** | `opencode-color-scheme` | `openbots-color-scheme` | Dual-read migration required |

---

## 2. Desktop Identity Compatibility Risks

1. **Auto-Updater Continuity:**
   - Electron auto-updater uses `appId` and `update` provider configuration in `electron-builder.config.ts`.
   - Modifying update URLs before backend OpenBots update infrastructure is live will completely disable auto-updates for existing installations.
   - **Recommendation:** Maintain the dual update channel or proxy upstream updates during initial deployment.

2. **Windows Taskbar Pinning (AppUserModelID):**
   - Windows groups application taskbar icons and notifications using `AppUserModelID`.
   - Production is already set to `com.openbots.editor` in `electron-builder.config.ts`.
   - Dev (`ai.opencode.desktop.dev`) and Beta (`ai.opencode.desktop.beta`) must be safely updated to `com.openbots.editor.dev` and `com.openbots.editor.beta`.

3. **Linux Window Class & Desktop File:**
   - GNOME and KDE match running windows to desktop launchers via WM_CLASS.
   - `electron-builder.config.ts` maintains a hidden `opencode-desktop.desktop` entry. This must be preserved as a symlink to prevent breaking desktop launchers for users who upgraded.

4. **Deep-Link Protocol Registration:**
   - Both `openbots://` and `opencode://` are currently registered.
   - Keeping `opencode://` as an alias is necessary so legacy OAuth callbacks or extension triggers continue functioning.
