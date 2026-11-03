# OpenBots Editor Settings: Revised Component Mapping & Structural Architecture

This document supersedes all previous component mappings, defining the exact DOM structure, hierarchy, and presentation needed to achieve 100% fidelity with `doc/dark/code.html` and `doc/light/code.html` while preserving existing engine semantics.

---

## 1. Visual Hierarchy & DOM Layout

```
Electron Window (TitleBarOverlay)
└── .settings-root
    ├── .settings-sidebar (250px, fixed left)
    │   ├── .settings-sidebar-header (Logo & Search)
    │   ├── .settings-nav-groups (Category Headers & Nav Triggers)
    │   └── .settings-sidebar-engine-card (Local Engine v2.14.0, pulse dot, checkmark)
    └── .settings-content (pl-[250px], max-w-5xl centered)
        ├── .settings-tab-header
        │   ├── .settings-tab-header-glow (Dual radial blur)
        │   ├── .settings-breadcrumb (Top nav path)
        │   ├── .settings-header-metadata (ENGINE CONFIGURATION badge + Live Sync pill)
        │   ├── .settings-header-title-row (Title + "Reset to Defaults" button)
        │   └── .settings-header-description
        ├── .settings-section[name="general"]
        │   ├── .settings-section-title-row ("General Settings" + WORKSPACE DEFAULTS tag)
        │   └── .settings-bento-grid (grid-cols-1 md:grid-cols-2 gap-space-md)
        │       ├── .settings-card[card="language"] (1 col)
        │       ├── .settings-card[card="tabs"] (1 col, 2-button segmented control)
        │       ├── .settings-card[card="shell"] (1 col, Auto-detected default shell)
        │       ├── .settings-card[card="terminal"] (1 col, side vs bottom placement)
        │       ├── .settings-card[card="auto-accept"][data-span="full"] (2 col, Caution badge)
        │       ├── .settings-card[card="agent"] (1 col, purple icon, composer switch)
        │       └── .settings-card[card="follow-up"][data-span="full"] (2 col, steer vs queue select)
        ├── .settings-section[name="timeline"]
        │   ├── .settings-section-title-row ("Timeline & Checkpoints" + AUTO-SAVE ENGINE tag)
        │   └── .settings-timeline-hero-card
        │       ├── .settings-timeline-header (Title + "Snapshot Engine Ready" badge)
        │       ├── .settings-timeline-visualizer
        │       │   ├── .settings-granularity-buttons (Minimal, Balanced, Detailed)
        │       │   ├── .settings-progress-track (Continuous gradient fill + 3 node dots)
        │       │   └── .settings-dynamic-description (Info icon + reactive mode explanation)
        │       ├── .settings-timeline-highlight-row (Workspace file highlighting toggle)
        │       └── .settings-timeline-accordion (Collapsible advanced parameters: 5 presets + custom)
        ├── .settings-telemetry-strip (3-card grid: Worktrees, Engine status, Security Guard)
        └── .settings-sticky-footer (Config path code chip + "Save Changes" manual flush button)
```

---

## 2. Field-Level Component Specifications & Safe Engine Mappings

### 2.1 Language Card (`IDE Language`)
- **Container**: `bg-surface-container-low p-4 rounded-xl flex flex-col justify-between gap-space-md shadow-sm`.
- **Icon**: `translate` icon (18px, outline color).
- **Copy**: Title 13px semi-bold (`font-headline-sm`), description 12px regular (`font-body-sm text-on-surface-variant`).
- **Control**: Full-width `<Select>` button with custom chevron icon, active locale label.

### 2.2 Tabs Behavior Card (`Tabs Behavior`)
- **Container**: Same 1-column card container.
- **Icon**: `tab` icon.
- **Supported Options**: Evaluates `settings.appearance.tabLayout` supporting strictly `"horizontal"` and `"vertical"`.
- **Control**: 2-button recessed segmented control (`bg-surface-container-lowest p-1 rounded-lg`). Active button: solid primary fill with shadow; inactive button: ghost hover state.

### 2.3 Default Environment Card (`Default Shell Environment`)
- **Container**: 1-column card container with top-right status badge.
- **Badge**: `Auto-detected` pill in green tertiary container (`bg-tertiary-container/30 text-tertiary`) on the system auto shell.
- **Icon**: `deployed_code`.
- **Control**: Full-width runtime dropdown showing real detected OS shells (`/bin/zsh`, `bash`, `cmd`, `powershell`).

### 2.4 Terminal Placement Card (`Terminal Placement`)
- **Container**: 1-column card container.
- **Icon**: `splitscreen_bottom`.
- **Supported Options**: Evaluates `settings.general.terminalPlacement` supporting strictly `"bottom"` and `"side"`.
- **Control**: Full-width dropdown with options: `Bottom Docked (Standard Workbench)` and `Side Split (Code & Bot Inspection)`. Does not inject unsupported choices.

### 2.5 Auto-accept Permissions Card (`Auto-accept Permissions`)
- **Container**: **Full-width 2-column spanning card** (`md:col-span-2 bg-surface-container-low p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-space-md shadow-sm`).
- **Icon**: `security` icon in red container (`p-2 rounded-lg bg-surface-container text-error`).
- **Badge**: `Caution` badge (`bg-error-container/40 text-error px-2 py-0.5 rounded-full font-semibold`).
- **Warning text**: Emphasized warning copy in `font-body-sm`.
- **Control**: Right-aligned toggle switch (44px × 24px) with thumb translation and active red/primary fill. Binds to `settings.permissions.autoApproveDefault()`.

### 2.6 Agent Switch Card (`Show Agent`)
- **Container**: 1-column card container with horizontal flex items-center justify-between.
- **Icon**: `smart_toy` in luminous purple secondary accent (`text-secondary`).
- **Copy**: Accurate label `"Show Agent"` / `"Switch between agents in the composer"`.
- **Control**: Right-aligned toggle switch. Binds to `settings.general.showCustomAgents()`.

### 2.7 Follow-up Proactivity Card (`Follow-up Proactivity`)
- **Container**: **Full-width 2-column spanning card** (`md:col-span-2`).
- **Icon**: `neurology` in electric blue (`text-primary`).
- **Control**: Right-aligned select dropdown (`w-full sm:w-72`) with 8px radius, mapping to `steer` vs `queue`.

---

## 3. Timeline Control: Complete 5-to-3 Safe Adaptation Strategy

### Architecture & Preservation Guarantee
openbots supports 5 discrete presets (`everything`, `detailed`, `compact`, `quiet`, `text-only`) plus arbitrary custom category combinations.

To achieve exact visual fidelity without losing any values:
1. **Primary Segmented Control**:
   - **Minimal**: Maps to `quiet`. Gradient fill width `16.6%`. Dot 1 highlighted.
   - **Balanced** (Default): Maps to `compact`. Gradient fill width `50%`. Dot 2 highlighted.
   - **Detailed**: Maps to `everything`. Gradient fill width `100%`. Dot 3 highlighted.
2. **Intermediate Presets**:
   - If the user currently has `detailed` active (intermediate between `compact` and `everything`), Dot 2.5 highlights or the visualizer shows 75% fill.
   - If the user currently has `text-only` active, Dot 0 highlights with a 5% fill.
3. **Advanced Parameters Accordion**:
   - Matches the reference `"Advanced Checkpoint & Diff Engine Parameters"` collapsible container.
   - Contains the full granular category controls (`shell`, `edit`, `thinking`, `subagents`, `notices`, `tools`).
   - If a custom combination is selected, an honest `Custom` badge appears on the visualizer, ensuring full transparency.

---

## 4. Reset to Defaults Scope & Safety Boundary

The `"Reset to Defaults"` action is strictly scoped to user preferences to prevent catastrophic data loss:

| Setting Category | In Reset Scope? | Reason |
|---|---|---|
| `general` (Timeline, Agent, Terminal placement, Follow-up) | **Yes** | Standard UI preferences restored to factory default. |
| `appearance` (Font size, fonts, tab layout) | **Yes** | Visual preferences restored to factory default. |
| `notifications` & `sounds` | **Yes** | Alert and audio preferences restored to factory default. |
| `keybinds` | **Optional** (Separate confirmation) | User-recorded keyboard shortcuts can be restored via `resetAll()`. |
| **Credentials & API Keys** | **STRICTLY EXCLUDED** | Never wiped by preferences reset. |
| **Connected Servers & Workspaces** | **STRICTLY EXCLUDED** | Never wiped by preferences reset. |
| **Project-Specific Permission Overrides** | **STRICTLY EXCLUDED** | Security policies preserved to avoid inadvertent exposure. |

---

## 5. Keyboard Shortcut Capture & Accessibility

On the `Shortcuts` screen:
- Key recording via `recordKeybind(event)` is preserved completely.
- Conflict detection and toast notifications via `notify({ title: conflict.title })` remain untouched.
- Shortcut keys (`kbd`) are styled with `JetBrains Mono` 10px, 4px radius, and precision hairline border `#2b3245`.
- Full keyboard focus navigation (`Tab`, `Shift+Tab`, `Space`, `Enter`, `Escape` to cancel) is strictly maintained.
