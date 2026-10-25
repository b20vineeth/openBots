# OpenBots Editor Settings: Responsive Design Plan

This document specifies the responsive layout rules, container queries, and breakpoint behaviors across the entire OpenBots Settings system to support any Electron window size or operating system scaling.

---

## 1. Breakpoint Architecture

Settings responds dynamically to both window viewport dimensions and local content container widths:

```
┌────────────────────────────────────────────────────────────────────────┐
│ ≥ 1440px (Ultra-wide / Full Desktop)                                   │
│ Full Sidebar (250px) | 2-Column Bento Grid (Max 1024px) | Full Actions │
└────────────────────────────────────────────────────────────────────────┘
┌────────────────────────────────────────────────────────────────────────┐
│ 1024px – 1439px (Standard Desktop / Split Screen)                      │
│ Full Sidebar (250px) | 2-Column Bento Grid | Compact Footers           │
└────────────────────────────────────────────────────────────────────────┘
┌────────────────────────────────────────────────────────────────────────┐
│ 768px – 1023px (Compact Tablet / Narrow Desktop)                       │
│ Compact/Collapsible Sidebar | 1-Column Stacked Cards                   │
└────────────────────────────────────────────────────────────────────────┘
┌────────────────────────────────────────────────────────────────────────┐
│ < 768px (Mobile / Raycast Panel / Sidebar Dock)                        │
│ Hidden Sidebar (Drawer/Menu) | Full-width Stacked Controls             │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Detailed Breakpoint Specifications

### 2.1 Viewport ≥ 1440px (Ultra-wide Desktop)
- **Sidebar**: Fixed 250px width, sticky positioning, full category headers, and visible local engine telemetry card.
- **Main Content**: Max-width `1024px` centered within available space to prevent excessive horizontal stretching.
- **Bento Grid**: 2 columns (`grid-template-columns: repeat(2, minmax(0, 1fr))`), gap 12px.
- **Spanning Rows**: `[data-span="full"]` elements span both columns (`grid-column: span 2`).
- **Timeline Detail**: 3-button segmented control horizontally aligned, progress track spanning 100% width.
- **Dialogs & Modals**: Fixed width 480px, centered overlay.

### 2.2 Viewport 1024px – 1439px (Standard Desktop)
- **Sidebar**: Fixed 250px width, full navigation tree.
- **Main Content**: Expands smoothly to fill remaining width (`width: calc(100% - 250px)`), padding `24px 32px`.
- **Bento Grid**: 2 columns (`grid-template-columns: repeat(2, minmax(0, 1fr))`), gap 12px. Spanning cards span 2 columns.
- **Control Layout**: Dropdowns fit inside 50% card width without text truncation.

### 2.3 Viewport 768px – 1023px (Compact Desktop / Small Laptops)
- **Sidebar**: Collapsible or reduced width (200px), category labels visible, status card compact.
- **Main Content**: Padding `20px`.
- **Bento Grid**: Automatically collapses to **1 column** (`grid-template-columns: 1fr`).
- **Spanning Rows**: All cards become single-column naturally; no layout breakage.
- **Timeline Control**: Segmented buttons stack slightly or reduce padding, progress bar remains functional.
- **Page Header**: Action buttons ("Reset to Defaults") move below the subtitle or collapse to icon-only.

### 2.4 Viewport < 768px (Narrow Window / Docked Mode)
- **Sidebar**: Hidden from main viewport. Replaced by a top navigation drawer trigger (`SettingsNavigation` mobile dropdown/drawer) with active section label.
- **Main Content**: 100% width, padding `16px`.
- **Bento Grid**: 1 column, cards stack vertically with 10px gap.
- **Cards**: Flex-direction shifts to column on compact cards; toggles and selects occupy full width.
- **Timeline Control**: Segmented buttons stack as a vertical list or high-density tabs; gradient track scales to container width.
- **Action Footer**: Pinned to bottom with safe-area insets.

---

## 3. Container Query Specifications

In addition to window media queries, container queries (`@container`) ensure that components inside nested tabs, split panes, or floating sidebars adapt independently of the top-level Electron window.

```css
/* Container query root on settings content */
.settings-content {
  container-type: inline-size;
  container-name: settings-viewport;
}

/* Responsive grid driven by local container width */
@container settings-viewport (min-width: 640px) {
  .settings-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  .settings-card--full {
    grid-column: span 2;
  }
}

@container settings-viewport (max-width: 639px) {
  .settings-grid {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .settings-card--full {
    grid-column: auto;
  }

  .settings-card {
    padding: 12px;
  }

  .settings-tab-header-row {
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
  }
}
```

---

## 4. Overflow, Scrolling & Accessibility Management

1. **Independent Scroll Areas**:
   - The sidebar (`.settings-sidebar`) and the content canvas (`.settings-content`) have independent `overflow-y: auto` containers. Scrolling content does not move the sidebar navigation or engine status card.
2. **Horizontal Overflow Prevention**:
   - All flex and grid child elements specify `min-width: 0` to prevent long path strings, model names, or URLs from expanding containers and causing horizontal scrollbars.
   - Text truncation (`text-overflow: ellipsis`) applied to long file paths and model IDs.
3. **Touch & Keyboard Ergonomics**:
   - Minimum interactive touch target: `32px` height on desktop, `40px` on viewports <768px.
   - Focus outline: Consistent `2px solid var(--settings-border-focus)` with `2px` offset visible on all keyboard interactive elements (`Tab`, `Shift+Tab`).
