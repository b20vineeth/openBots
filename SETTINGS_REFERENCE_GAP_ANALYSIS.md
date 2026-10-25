# OpenBots Editor Settings: Reference Gap Analysis

This document provides a line-by-line and component-by-component audit comparing the approved reference implementations (`doc/dark/code.html`, `doc/dark/DESIGN.md`, `doc/light/code.html`, `doc/light/DESIGN.md`) against the production Electron settings components in `packages/app/src/settings/` and shared UI modules in `packages/ui/`.

---

## 1. Executive Findings Summary

The redesign previously completed only added superficial approximations:
1. **Token Divergence**: Instead of applying the precision token system from `DESIGN.md`, the CSS re-mapped rows to generic `--v2-*` tokens (`--v2-background-bg-layer-01` = `#242424` dark, `#f2f2f2` light), completely missing the reference colors (`#10131c` canvas, `#181b24` card in dark; `#faf8ff` canvas, `#f2f3ff` card in light).
2. **DOM & Control Divergence**: The reference uses a responsive 2-column Bento Grid with explicit card spans, a 3-button segmented timeline control with gradient progress track, Material Symbols icons, and fixed top/sidebar structural hierarchy. The app used a single flex-wrap list, an unmodified range input slider, and generic SVG icons.
3. **Typography Divergence**: Missing JetBrains Mono accents on status badges, telemetry pills, and shortcut keys, and incorrect line heights/weights on section headings.

---

## 2. Structural & Architectural Audit

### 2.1 Navigation & Frame Shell

| Reference Feature (`code.html`) | Production App (`navigation.tsx`, `shell.tsx`, `early.ts`) | Gap Severity | Functional vs Visual Distinction |
|---|---|---|---|
| **Top App Header** (56px / `h-14`): Window control dots, OpenBots logo, breadcrumbs (`/ Settings / Preferences`), live sync pill. | Handled at Electron window level (`titleBarOverlay`) in desktop, no duplicate web breadcrumbs inside settings view. | **Medium** | *Visual adaptation*: Do not duplicate Electron OS window controls or frame titlebar. Instead, integrate the breadcrumb trail and Live Sync indicator into `SettingsPageHeader` below the window titlebar. |
| **Sidebar Container** (250px fixed width, background `#181b24` dark / `#f2f3ff` light). | `.settings-sidebar` (240px width, `background: transparent`). | **High** | *Visual styling*: Update `.settings-sidebar` width to 250px and bind scoped surface tokens for both themes. |
| **Sidebar Category Headers** (`ENGINE`, `WORKSPACE`, `AI`, `EXTENSIONS` in `font-category-header`, uppercase 10px). | Group headers render title in `12px` without uppercase tracking. | **Medium** | *Visual styling*: Update `.settings-nav-group-header` typography to 10px uppercase with letter-spacing `0.08em`. |
| **Sidebar Engine Status Card**: Bottom fixed card displaying active engine (`Local Engine v2.14.0-desktop`), pulse indicator, and checkmark. | Non-existent in production sidebar. | **High** | *Real backend integration*: Connect to real runtime engine version from `import.meta.env.OPENCODE_VERSION` and background service connection state; do not hardcode. |

### 2.2 Preferences Layout & Grid Structure

| Reference Feature (`code.html`) | Production Component (`general.tsx`, `settings.css`) | Gap Severity | Functional vs Visual Distinction |
|---|---|---|---|
| **Ambient Glow**: Dual radial blurs (`bg-primary-container/10` and `bg-secondary-container/10`). | Single CSS gradient `.settings-tab-header-glow` in `settings.css`. | **Low** | *Visual styling*: Enhance `.settings-tab-header-glow` with dual-color radial gradient matching `DESIGN.md`. |
| **Header Badge & Sync Pill**: `ENGINE CONFIGURATION` badge in JetBrains Mono + `Live Sync Active` pulsing dot. | Implemented via static HTML spans in `general.tsx`, but missing JetBrains Mono font family and true real-time sync state hook. | **Medium** | *Visual & Data*: Style with `font-family: var(--font-mono)` and bind status dot to real server connection telemetry. |
| **Bento Grid**: 2-column responsive grid (`grid-cols-1 md:grid-cols-2 gap-space-md`). | Wrap flex container (`[data-layout="cards"]`) where cards flex to 50% without proper grid alignment. | **High** | *Visual styling*: Replace flex wrap with CSS Grid `grid-template-columns: repeat(2, minmax(0, 1fr))` with 12px gutter. |
| **Spanning Cards**: Full 2-column span (`md:col-span-2`) for "Auto-accept Permissions" and "Follow-up Proactivity". | Uniform single-column width cards. | **High** | *Visual & Structure*: Add `data-span="full"` / `.settings-card--full` support to `<SettingsRow>` to span 2 columns on desktop viewports. |
| **Caution Alert Pill**: `Caution` badge (`bg-error-container/40 text-error`) with warning icon on auto-accept row. | Missing caution pill; plain text description. | **Medium** | *Visual enhancement*: Add badge slot to `<SettingsRow>` allowing contextual caution and beta indicators. |

### 2.3 Controls & Interactive Components

| Reference Feature (`code.html`) | Production Component | Gap Severity | Functional vs Visual Distinction |
|---|---|---|---|
| **Select Dropdowns**: Native-styled rounded box with chevron, matching card width. | `@opencode/ui/select` popover button. | **Low** | *Visual styling*: Style `@opencode/ui/select` trigger to full-width card control with matching background (`#1f2430` dark, `#ffffff` light). Keep existing keyboard accessible popover functionality. |
| **Toggle Switches**: Modern pill switch (44px × 24px) with thumb translation and glowing active fill. | `@opencode/ui/switch`. | **Low** | *Visual styling*: Refine switch track colors and thumb elevation in `settings.css` without breaking accessibility. |
| **Timeline Detail Control**: 3-button segmented selector (`Minimal`, `Balanced`, `Detailed`) with gradient progress bar (`w-1/6`, `w-1/2`, `w-full`) and dynamic markdown explanation. | `TimelineDetailControl` (`timeline-detail.tsx`) rendering a 5-step native `<input type="range">`. | **Critical** | *Structural & Functional Alignment*: The reference explicitly uses 3 named modes. The app supports 5 preset steps (`off`, `commits`, `turns`, `steps`, `all`). Map 3 visual modes safely to engine presets (`Minimal` = `commits`, `Balanced` = `turns`, `Detailed` = `steps`/`all`) while preserving granular custom presets. |
| **Action Footer & Status**: Bottom bar showing config file path (`~/.openbots/config.json`) and "Reset to Defaults". | Non-existent; settings save silently via Solid store signals. | **Medium** | *Visual & Functional*: Add footer component displaying real platform config path dynamically (`/home/user/.config/opencode/...` or `%APPDATA%\...`); wire "Reset to Defaults" to a controlled confirmation modal. |

---

## 3. Screen-by-Screen Component Inventory

| Screen | Current Implementation File | Identified Gaps | Target Refactor Path |
|---|---|---|---|
| **1. Preferences** | `settings/general/general.tsx` | Flex cards instead of Bento grid; slider instead of 3-mode segmented control; missing caution badge on auto-accept; missing config footer. | Reorganize into Bento grid with full-width spanning rows and segmented timeline control. |
| **2. Appearance** | `settings/appearance/appearance.tsx` | Theme selection and density controls do not match reference card elevation; contrast borders missing. | Wrap theme pickers in unified SettingsCard components. |
| **3. Notifications** | `settings/notifications/notifications.tsx` | Flat list; switches misaligned with card boundaries. | Apply 2-column card grid to notification category toggles. |
| **4. Shortcuts** | `settings/keybinds/keybinds.tsx` | Kbd badges do not use JetBrains Mono 10px; row hover state lacks subtle elevation lift. | Apply `font-family: var(--font-mono)`, 10px sizing, and precision borders. |
| **5. Pairing** | `settings/experimental/experimental.tsx` / sub-panels | QR and device pairing view lacks technical terminal card frame. | Wrap pairing steps in card container with status telemetry pill. |
| **6. Projects** | `settings/workspaces/projects.tsx` | Table and card views lack `#181b24` surface depth and active project indicators. | Standardize project rows with badge indicators and consistent action icons. |
| **7. Worktrees** | `settings/workspaces/workspaces.tsx` | Branch tree visualization lacks hairline divider lines (`#2b3245`). | Apply hairline structural borders and mono badge branch tags. |
| **8. Providers** | `settings/providers/providers.tsx` | Provider grid cards lack branded active connection rings and telemetry pills. | Standardize provider cards with official SVG logos and status indicators. |
| **9. Models** | `settings/models/models.tsx` | Search filter and model inventory list do not align with reference search input specs. | Align model search bar and table rows to 32px height and precision typography. |
| **10. MCP Servers** | `settings/providers/extensions.tsx` | Subtabs use ad-hoc styling; server health dot lacks pulse animation. | Modernize subtabs to use segmented control style; pulse green dot for live connections. |
| **11. Plugins** | `settings/providers/extensions.tsx` | Action buttons lack primary/secondary button specs from `DESIGN.md`. | Update plugin toggle and action buttons to 8px radius and precision colors. |
| **12. Skills** | `settings/providers/extensions.tsx` | Inventory cards lack clean parameter descriptions and syntax tags. | Standardize skill inspector cards with syntax pills. |

---

## 4. Assets & Typography Audit

1. **Fonts**:
   - `Inter`: Already bundled as the primary sans font.
   - `JetBrains Mono`: Loaded by OpenCode core for code editors and TUI. Needs explicit CSS variable exposure (`--font-mono: 'JetBrains Mono', monospace`) for settings metadata badges and shortcut keys.
2. **Icons**:
   - Reference uses Google Material Symbols Outlined (`terminal`, `security`, `smart_toy`, `translate`, `tune`, `dns`, `memory`).
   - OpenCode bundles `@opencode/ui/icon` which contains custom SVG glyphs.
   - **Resolution**: Map all reference icons directly to equivalent bundled SVGs in `@opencode/ui/icon` (or provide inline SVGs where an exact semantic equivalent is missing). Do not add external Google Web Fonts dependencies.
