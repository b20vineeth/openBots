---
name: Precision Engineering
colors:
  surface: '#faf8ff'
  surface-dim: '#d2d9f4'
  surface-bright: '#faf8ff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f2f3ff'
  surface-container: '#eaedff'
  surface-container-high: '#e2e7ff'
  surface-container-highest: '#dae2fd'
  on-surface: '#131b2e'
  on-surface-variant: '#434655'
  inverse-surface: '#283044'
  inverse-on-surface: '#eef0ff'
  outline: '#737686'
  outline-variant: '#c3c6d7'
  surface-tint: '#0053db'
  primary: '#004ac6'
  on-primary: '#ffffff'
  primary-container: '#2563eb'
  on-primary-container: '#eeefff'
  inverse-primary: '#b4c5ff'
  secondary: '#712ae2'
  on-secondary: '#ffffff'
  secondary-container: '#8a4cfc'
  on-secondary-container: '#fffbff'
  tertiary: '#006329'
  on-tertiary: '#ffffff'
  tertiary-container: '#007f36'
  on-tertiary-container: '#c7ffca'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#dbe1ff'
  primary-fixed-dim: '#b4c5ff'
  on-primary-fixed: '#00174b'
  on-primary-fixed-variant: '#003ea8'
  secondary-fixed: '#eaddff'
  secondary-fixed-dim: '#d2bbff'
  on-secondary-fixed: '#25005a'
  on-secondary-fixed-variant: '#5a00c6'
  tertiary-fixed: '#7ffc97'
  tertiary-fixed-dim: '#62df7d'
  on-tertiary-fixed: '#002109'
  on-tertiary-fixed-variant: '#005320'
  background: '#faf8ff'
  on-background: '#131b2e'
  surface-variant: '#dae2fd'
typography:
  headline-lg:
    fontFamily: Inter
    fontSize: 1.5rem
    fontWeight: '600'
    lineHeight: 2rem
    letterSpacing: -0.025em
  headline-md:
    fontFamily: Inter
    fontSize: 1.25rem
    fontWeight: '600'
    lineHeight: 1.75rem
    letterSpacing: -0.02em
  headline-sm:
    fontFamily: Inter
    fontSize: 1.125rem
    fontWeight: '600'
    lineHeight: 1.5rem
    letterSpacing: -0.015em
  body-lg:
    fontFamily: Inter
    fontSize: 0.9375rem
    fontWeight: '400'
    lineHeight: 1.5rem
    letterSpacing: -0.011em
  body-md:
    fontFamily: Inter
    fontSize: 0.875rem
    fontWeight: '400'
    lineHeight: 1.25rem
    letterSpacing: -0.006em
  body-sm:
    fontFamily: Inter
    fontSize: 0.75rem
    fontWeight: '400'
    lineHeight: 1rem
    letterSpacing: 0em
  label-md:
    fontFamily: Inter
    fontSize: 0.8125rem
    fontWeight: '500'
    lineHeight: 1rem
    letterSpacing: -0.005em
  label-sm:
    fontFamily: Inter
    fontSize: 0.6875rem
    fontWeight: '500'
    lineHeight: 0.875rem
    letterSpacing: 0.02em
  code-md:
    fontFamily: JetBrains Mono
    fontSize: 0.8125rem
    fontWeight: '400'
    lineHeight: 1.375rem
    letterSpacing: -0.01em
  code-sm:
    fontFamily: JetBrains Mono
    fontSize: 0.6875rem
    fontWeight: '500'
    lineHeight: 1rem
    letterSpacing: 0em
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 0.75rem
  gutter-compact: 0.5rem
  margin: 1rem
  margin-dock: 0.5rem
  space-xs: 0.25rem
  space-sm: 0.375rem
  space-md: 0.5rem
  space-lg: 0.75rem
  space-xl: 1rem
  space-2xl: 1.5rem
---

## Brand & Style

This design system is engineered for elite developer tools and native desktop environments running on Electron. The visual character merges architectural minimalism with high-density technical utility. It evokes surgical precision, trust, and absolute performance, rejecting decorative noise in favor of razor-sharp spatial rhythm and scannable visual hierarchies.

The aesthetic philosophy centers on:
- **Calibrated Density:** Interfaces balance information density with deliberate negative space, ensuring multi-panel IDE workflows remain legible under prolonged focus.
- **Micro-Contrast Structuring:** Structure is communicated via precise 1px hairline dividers and subtle tonal tiering rather than heavy elevation shadows.
- **Intentional Telemetry:** Saturated chromatic accents (compiler blue, synthetic intelligence purple, runtime telemetry green/amber/rose) are deployed strictly to signal system status, code execution, and automation intelligence.

## Colors

The palette establishes an ultra-clean, clinical canvas calibrated to reduce eye strain while preserving pin-sharp foreground contrast.

### Palette Roles
- **Canvas Base (`#f8fafc`):** The foundational application frame, gutter, and editor canvas background.
- **Surface Elevation (`#ffffff`):** Inspector docks, floating flyouts, contextual menus, modal dialogues, and active active tab bodies.
- **Structural Lines (`#e2e8f0`, `#cbd5e1`):** Sub-pixel and 1px dividers defining panel bounds, grid tracks, and docked panels.
- **Deep Slate Typography:** 
  - Text Primary (`#0f172a`): Code, headers, and active state labels.
  - Text Secondary (`#334155`): Metadata, structural tree node titles, and parameter labels.
  - Text Muted (`#64748b`): Disabled parameters, inline hints, and deactivated hotkey glyphs.
- **Semantic Accents:**
  - **Royal Primary (`#2563eb`):** Primary interactions, active code breakpoints, primary buttons, and cursor focus indicators.
  - **Intelligence Violet (`#7c3aed`):** AI automation workflows, copilot suggestions, machine synthesis tags, and predictive code blocks.
  - **Runtime Emerald (`#16a34a`):** Process validation, successful compilation, passing tests, and healthy agent states.
  - **Alert Amber (`#d97706`):** Syntax warnings, uncommitted state, deprecations, and compute rate-limits.
  - **Fault Rose (`#dc2626`):** Breakpoint errors, process termination, validation exceptions, and destructive actions.

## Typography

Inter handles all application framing, panel headers, controls, and body interfaces with tight tracking to ensure readability at compact desktop scales. JetBrains Mono is paired alongside for expression builders, code surfaces, terminal panes, telemetry values, and keyboard shortcut glyphs.

- **Tabular Numerics:** Enable `font-feature-settings: "tnum" 1` for all tree views, variable tables, memory counters, and execution profilers.
- **Hierarchy Rules:** Panel and window titles stay strictly within `headline-sm` or `label-md` to preserve vertical viewport space for visual workflows and canvas nodes.
- **Micro-labels:** Keyboard indicators, code badges, and runtime tags utilize `code-sm` or `label-sm` in uppercase with subtle letter-spacing for glanceable scanning.

## Layout & Spacing

The layout model is tailored for multi-pane Electron desktop environments using a docked workbench system rather than traditional marketing document flows.

### Architecture
- **Workbench Rails & Dockers:** Fixed sidebars, collapsible activity bars, top command palettes, and bottom telemetry trays.
- **Split View Pane Division:** Multi-window panes lock to a continuous 1px separator system (`#e2e8f0`) with resize grab regions overlapping by 4px on each side.
- **Density Tiers:**
  - *Standard Mode:* Uses `space-md` (8px) for component padding and `space-lg` (12px) for dock margins.
  - *Compact IDE Mode:* Drops tree nodes, list entries, and table rows to `space-xs` (4px) vertical padding for maximum line visibility.
- **Reflow & Window Constraints:** Minimum viewport width is 1024px. Below 1280px, secondary tool dockets collapse into floating side sheets or icon trays.

## Elevation & Depth

Visual hierarchy is maintained through crisp surface separation and hairline boundaries rather than high-spread blur shadows, maintaining a clean desktop-native feel.

### Layering Hierarchy
1. **Base Floor (L0 - `#f8fafc`):** Editor canvas, flowchart canvas background, and main window background.
2. **Structural Panels (L1 - `#ffffff`):** Activity bar, project explorer, node properties inspector, status bar. Separated by `1px solid #e2e8f0`. No box shadows.
3. **Interactive Floating Elements (L2 - `#ffffff`):** Node blocks, toolbars, pinned context ribbons. Rendered with `1px solid #cbd5e1` and an ambient shadow: `0 1px 3px 0 rgba(15, 23, 42, 0.05), 0 1px 2px -1px rgba(15, 23, 42, 0.05)`.
4. **Transient Overlays (L3 - `#ffffff`):** Command palette, autocomplete dropdowns, context menus, drag-and-drop node previews. Rendered with `1px solid #cbd5e1` and an elevated shadow: `0 10px 15px -3px rgba(15, 23, 42, 0.08), 0 4px 6px -4px rgba(15, 23, 42, 0.04)`.
5. **Modals & Dialogues (L4 - `#ffffff`):** Global preferences, package manager modals. Rendered with `0 20px 25px -5px rgba(15, 23, 42, 0.1), 0 8px 10px -6px rgba(15, 23, 42, 0.04)` over a translucent veil (`#0f172a` at 20% opacity).

## Shapes

The geometric framework applies strict rounding values tailored to developer ergonomics:

- **Interactive Controls (Inputs, Buttons, Tabs, Dropdowns):** Fixed at `0.5rem` (8px) border radius for compact, tactile visual targets.
- **Structural Containers (Canvas Nodes, Inspector Cards, Alert Panels):** Fixed at `0.75rem` (12px) border radius (`rounded-lg`), softening technical workflow graphs and floating configuration boxes.
- **Flyouts & Dialog Windows:** Configured with `0.75rem` (12px) to match high-level containers.
- **Badges, Status Indicators, and Execution Pills:** Styled with full continuous pill radius (`9999px`) to immediately differentiate telemetry status from interactive rectangular inputs.

## Components

### Buttons
- **Primary:** Solid `#2563eb` fill, `#ffffff` text, 8px radius. Hover: `#1d4ed8`. Active: `#1e40af`. Focus: 2px offset ring in `#2563eb`.
- **Secondary / Panel Outlined:** `#ffffff` fill, `#0f172a` text, 1px `#cbd5e1` border, 8px radius. Hover: `#f8fafc` background with `#94a3b8` border.
- **Ghost / Tool Bar Icon:** Transparent background, `#334155` icon/text. Hover: `#f1f5f9` fill. Active: `#e2e8f0`.
- **AI Action Button:** Subtle gradient or solid `#7c3aed` fill, `#ffffff` text, 8px radius. Hover: `#6d28d9`. Focus: 2px offset ring in `#7c3aed`.
- **Destructive:** White background with `#dc2626` text and border. Hover: `#dc2626` text, `#fef2f2` background.

### Input Fields & Expression Editors
- **Text & Number Inputs:** Height `32px` (compact) or `36px` (standard). `#ffffff` background, 1px `#cbd5e1` border, 8px radius, text in `#0f172a`.
- **Focus State:** 1px border transitions to `#2563eb` paired with an outer box-shadow: `0 0 0 1px #2563eb`.
- **Code Inputs & Expression Fields:** Rendered using `JetBrains Mono` at `code-md` scale, with syntax-tinted background cues or an optional left-hand language indicator badge.

### Node Cards (Automation Flowchart & Pipeline)
- **Container:** 12px radius, `#ffffff` background, 1px `#e2e8f0` border. Ambient drop shadow.
- **Header:** 8px vertical padding, border-b 1px `#f1f5f9`. Contains step category icon, node title (`label-md`), and status pill.
- **Selected State:** Border color upgrades to `#2563eb` with a 1px ring outline.
- **Executing State:** Active left border accent in `#2563eb` with animated progress line or emerald `#16a34a` completion dot.

### Chips & Telemetry Badges
- **Status Pills:** Height `20px`, 9999px radius, padding `2px 8px`. Font: `code-sm`.
  - *Success:* `#dcfce7` background, `#166534` text, 1px `#bbf7d0` border.
  - *Warning:* `#fef3c7` background, `#92400e` text, 1px `#fde68a` border.
  - *Error:* `#fee2e2` background, `#991b1b` text, 1px `#fecaca` border.
  - *AI Agent:* `#f3e8ff` background, `#6b21a8` text, 1px `#e9d5ff` border.

### Tree View & File Explorer Lists
- **Item Row:** Height `26px`, flex layout with icon, label (`body-sm`), and right-aligned shortcut.
- **Hover State:** Background `#f1f5f9`, border-radius 4px.
- **Active / Selected State:** Background `#e2e8f0`, text `#0f172a`, font-weight 500.

### Checkboxes & Radios
- **Size:** `16px x 16px`. Radius: 4px (Checkbox), 9999px (Radio).
- **Default:** `#ffffff` background, 1px `#cbd5e1` border.
- **Checked:** `#2563eb` background, `#ffffff` check glyph or inner dot, 1px `#2563eb` border.

### Command Palette (Quick Open / Omnibox)
- **Overlay Window:** Centered 640px width, 12px radius, `#ffffff` background, elevated L3 drop-shadow, 1px `#cbd5e1` border.
- **Search Header:** 44px height input, `headline-sm` font, seamless borderless input with a prompt icon.
- **Results List:** Divided by categories (Recent, Commands, Variables) with right-aligned keyboard shortcut badges in monospaced keys (`kbd`).