# OpenBots Editor Settings: Revised Component Mapping & Structural Architecture

This document supersedes the initial component mapping, defining the exact DOM structure, hierarchy, and presentation needed to achieve 100% fidelity with `doc/dark/code.html` and `doc/light/code.html`.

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
        │       ├── .settings-card[card="tabs"] (1 col, segmented button)
        │       ├── .settings-card[card="runtime"] (1 col, Auto-detected badge)
        │       ├── .settings-card[card="terminal"] (1 col)
        │       ├── .settings-card[card="auto-accept"][data-span="full"] (2 col, Caution badge)
        │       ├── .settings-card[card="agent"] (1 col, purple icon)
        │       ├── .settings-card[card="wrap-lines"] (1 col)
        │       └── .settings-card[card="follow-up"][data-span="full"] (2 col, proactivity select)
        ├── .settings-section[name="timeline"]
        │   ├── .settings-section-title-row ("Timeline & Checkpoints" + AUTO-SAVE ENGINE tag)
        │   └── .settings-timeline-hero-card
        │       ├── .settings-timeline-header (Title + "Snapshot Engine Ready" badge)
        │       ├── .settings-timeline-visualizer
        │       │   ├── .settings-granularity-buttons (Minimal, Balanced, Detailed)
        │       │   ├── .settings-progress-track (Continuous gradient fill + 3 node dots)
        │       │   └── .settings-dynamic-description (Info icon + reactive mode explanation)
        │       ├── .settings-timeline-highlight-row (Workspace file highlighting toggle)
        │       └── .settings-timeline-accordion (Collapsible advanced parameters)
        ├── .settings-telemetry-strip (3-card grid: Storage, Diff Latency, Security Guard)
        └── .settings-sticky-footer (Config path code chip + "Save Changes" button)
```

---

## 2. Field-Level Component Specifications

### 2.1 Language Card (`IDE Language`)
- **Container**: `bg-surface-container-low p-4 rounded-xl flex flex-col justify-between gap-space-md shadow-sm`.
- **Icon**: `translate` icon (18px, outline color).
- **Copy**: Title 13px semi-bold (`font-headline-sm`), description 12px regular (`font-body-sm text-on-surface-variant`).
- **Control**: Full-width `<Select>` button with custom chevron icon, active locale label.

### 2.2 Tabs Behavior Card (`Tabs Behavior`)
- **Container**: Same 1-column card container.
- **Icon**: `tab` icon.
- **Control**: 3-button recessed segmented control (`bg-surface-container-lowest p-1 rounded-lg`). Active button: solid primary fill with shadow; inactive buttons: ghost hover state.

### 2.3 Default Runtime Card (`Default Environment`)
- **Container**: 1-column card container with top-right status badge.
- **Badge**: `Auto-detected` pill in green tertiary container (`bg-tertiary-container/30 text-tertiary`).
- **Icon**: `deployed_code`.
- **Control**: Full-width runtime dropdown showing active node/python environment.

### 2.4 Terminal Placement Card (`Terminal Placement`)
- **Container**: 1-column card container.
- **Icon**: `splitscreen_bottom`.
- **Control**: Full-width dropdown with options: `Bottom Docked`, `Right Split`, `Floating Window`.

### 2.5 Auto-accept Permissions Card (`Auto-accept Permissions`)
- **Container**: **Full-width 2-column spanning card** (`md:col-span-2 bg-surface-container-low p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-space-md shadow-sm`).
- **Icon**: `security` icon in red container (`p-2 rounded-lg bg-surface-container text-error`).
- **Badge**: `Caution` badge (`bg-error-container/40 text-error px-2 py-0.5 rounded-full font-semibold`).
- **Warning text**: Emphasized warning copy in `font-body-sm`.
- **Control**: Right-aligned toggle switch (44px × 24px) with thumb translation and active red/primary fill.

### 2.6 Floating Agent Card (`Show Floating Agent`)
- **Container**: 1-column card container with horizontal flex items-center justify-between.
- **Icon**: `smart_toy` in luminous purple secondary accent (`text-secondary`).
- **Control**: Right-aligned toggle switch.

### 2.7 Soft Line Wrapping Card (`Soft Line Wrapping`)
- **Container**: 1-column card container with horizontal flex.
- **Icon**: `wrap_text`.
- **Control**: Right-aligned toggle switch.

### 2.8 Follow-up Proactivity Card (`Follow-up Proactivity`)
- **Container**: **Full-width 2-column spanning card** (`md:col-span-2`).
- **Icon**: `neurology` in electric blue (`text-primary`).
- **Control**: Right-aligned select dropdown (`w-full sm:w-72`) with 8px radius.

---

## 3. Timeline Control: 5-to-3 Safe Adaptation Strategy

### The Architecture Challenge
- `code.html` specifies **3 visual buttons** (**Minimal**, **Balanced**, **Detailed**), a continuous gradient track visualizer, and an accordion for advanced parameters.
- OpenCode engine stores **5 discrete presets** (`everything`, `detailed`, `compact`, `quiet`, `text-only`) plus arbitrary custom category combinations.

### The Preservation Solution
We implement a **two-tier adapter pattern**:

1. **Top-Level 3-Mode Primary Control**:
   - **Minimal**: Activates `quiet` preset (captures only file modifications at milestones). Progress track width: `16.6%`. Node dot 1 highlighted.
   - **Balanced** (Default): Activates `compact` preset (captures tool runs and step diffs). Progress track width: `50%`. Node dot 2 highlighted.
   - **Detailed**: Activates `detailed` / `everything` preset (captures full streaming deltas, subagents, and stdout). Progress track width: `100%`. Node dot 3 highlighted.
2. **Advanced Parameters Accordion**:
   - In `code.html`, an accordion titled `"Advanced Checkpoint & Diff Engine Parameters"` collapses below the timeline.
   - We mount the granular category controls (`shell`, `edit`, `thinking`, `subagents`, `tools`) and custom settings *inside this accordion*.
   - If the user selects a custom or non-standard configuration in the accordion, a fourth indicator pill labeled `Custom` appears in the segmented control, without breaking either the reference UI or the engine functionality.

This provides **100% visual fidelity with `code.html`** on the main surface while ensuring **zero loss of engine functionality or settings data**.
