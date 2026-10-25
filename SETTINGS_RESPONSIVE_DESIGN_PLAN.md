# OpenBots Editor Settings: Revised Responsive Design Plan

This document specifies the responsive layout rules, container queries, and breakpoint behaviors across the entire OpenBots Settings system to support any Electron window size, split pane, or content width.

---

## 1. Container Width as Primary Driver

Rather than relying solely on the top-level Electron window dimensions (`window.innerWidth`), responsive reflow is primarily driven by **available content container width** using `@container (min-width: ...)` on `.settings-content`. This ensures that even when the user opens Settings inside a split editor pane or narrow side panel, cards reflow gracefully without clipping or overlapping.

```
┌────────────────────────────────────────────────────────────────────────┐
│ Container Width ≥ 900px (Desktop / Wide Pane)                          │
│ 2-Column Bento Grid | Full Spanning Rows | Full Segmented Controls     │
└────────────────────────────────────────────────────────────────────────┘
┌────────────────────────────────────────────────────────────────────────┐
│ Container Width 640px – 899px (Standard / Intermediate Pane)           │
│ 2-Column Bento Grid | Compact Footers | Scaled Progress Visualizer     │
└────────────────────────────────────────────────────────────────────────┘
┌────────────────────────────────────────────────────────────────────────┐
│ Container Width < 640px (Narrow / Stacked Pane / Mobile)               │
│ 1-Column Stacked Cards | Full-Width Selects | Vertical Segment Buttons │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Window Breakpoint & Sidebar Reflow

Top-level window width governs high-level structural visibility (Sidebar vs Drawer):

| Window Width | Sidebar Behavior | Content Inset | Navigation Trigger |
|---|---|---|---|
| **≥ 1024px** | Full 250px fixed sidebar visible. Category headers uppercase. Live engine card pinned to bottom. | `pl-[250px]` | Inline tab triggers. |
| **768px – 1023px** | Compact 200px sidebar or full 250px with auto-collapsing margins. | `pl-[200px]` / `pl-[250px]` | Inline tab triggers. |
| **< 768px** | Sidebar hidden from canvas. | `pl-0` | Mobile menu dropdown / drawer with back button and active tab title. |

---

## 3. Container Query Specifications for Settings Content

```css
/* Container root definition */
.settings-content {
  container-type: inline-size;
  container-name: settings-viewport;
  min-width: 0;
  width: 100%;
}

/* 2-Column Bento Grid: Active at container width >= 640px */
@container settings-viewport (min-width: 640px) {
  .settings-bento-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  .settings-card--full {
    grid-column: span 2;
  }

  .settings-card-header-row {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }
}

/* 1-Column Stacked Cards: Active at container width < 640px */
@container settings-viewport (max-width: 639px) {
  .settings-bento-grid {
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

  .settings-timeline-visualizer-buttons {
    grid-template-columns: 1fr;
    gap: 8px;
  }

  .settings-telemetry-strip {
    grid-template-columns: 1fr;
    gap: 8px;
  }
}
```

---

## 4. Multi-Viewport Verification Matrix

| Target Viewport | Target Device Profile | Primary Layout Expectation |
|---|---|---|
| **640 × 800** | Narrow split pane / Raycast panel | Top drawer navigation, 1-column stacked cards, full-width selects |
| **768 × 900** | Compact laptop / portrait tablet | Single-column cards, compact header, responsive timeline track |
| **1024 × 768** | Small display / standard laptop | 2-column Bento Grid, 250px sidebar, full header actions |
| **1280 × 800** | WXGA standard desktop | 2-column Bento Grid, centered 1024px content max-width |
| **1440 × 900** | Primary design benchmark (Reference) | Exact match with `doc/dark/screen.png` and `doc/light/screen.png` |
| **1920 × 1080** | Full HD ultra-wide | Centered content container, balanced ambient glow, no stretched cards |

---

## 5. Overflow & Accessibility Controls

1. **Zero Horizontal Overflow Guarantee**:
   - All flex, grid, and text containers enforce `min-width: 0` to prevent long file paths, locale strings, or runtime names from breaking out of containers.
   - Text truncation (`truncate`) applied to file paths with full path accessible via native tooltips.
2. **Keyboard Focus & Scroll Independence**:
   - The sidebar and content canvas scroll independently via `overflow-y: auto`.
   - Clear focus rings (`2px solid var(--settings-border-focus)`) with `2px` offset are visible on all interactive controls during keyboard navigation (`Tab` / `Shift+Tab`).
