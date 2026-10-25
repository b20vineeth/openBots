---
name: Mercury Desktop IDE
colors:
  surface: '#10131c'
  surface-dim: '#10131c'
  surface-bright: '#363943'
  surface-container-lowest: '#0b0e17'
  surface-container-low: '#181b25'
  surface-container: '#1c1f29'
  surface-container-high: '#272a33'
  surface-container-highest: '#32343f'
  on-surface: '#e0e2ef'
  on-surface-variant: '#c3c6d6'
  inverse-surface: '#e0e2ef'
  inverse-on-surface: '#2d303a'
  outline: '#8d90a0'
  outline-variant: '#434654'
  surface-tint: '#b4c5ff'
  primary: '#b4c5ff'
  on-primary: '#002a78'
  primary-container: '#004ac6'
  on-primary-container: '#b8c8ff'
  inverse-primary: '#1b55d0'
  secondary: '#d2bbff'
  on-secondary: '#3f008e'
  secondary-container: '#6001d1'
  on-secondary-container: '#c9aeff'
  tertiary: '#ffb68e'
  on-tertiary: '#532200'
  tertiary-container: '#8c3d00'
  on-tertiary-container: '#ffba94'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#dbe1ff'
  primary-fixed-dim: '#b4c5ff'
  on-primary-fixed: '#00174b'
  on-primary-fixed-variant: '#003ea8'
  secondary-fixed: '#eaddff'
  secondary-fixed-dim: '#d2bbff'
  on-secondary-fixed: '#25005a'
  on-secondary-fixed-variant: '#5a00c6'
  tertiary-fixed: '#ffdbca'
  tertiary-fixed-dim: '#ffb68e'
  on-tertiary-fixed: '#331200'
  on-tertiary-fixed-variant: '#763300'
  background: '#10131c'
  on-background: '#e0e2ef'
  surface-variant: '#32343f'
typography:
  headline-lg:
    fontFamily: Inter
    fontSize: 1.5rem
    fontWeight: '600'
    lineHeight: 2rem
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Inter
    fontSize: 1.25rem
    fontWeight: '600'
    lineHeight: 1.75rem
    letterSpacing: -0.015em
  headline-sm:
    fontFamily: Inter
    fontSize: 1rem
    fontWeight: '600'
    lineHeight: 1.5rem
    letterSpacing: -0.01em
  body-lg:
    fontFamily: Inter
    fontSize: 0.9375rem
    fontWeight: '400'
    lineHeight: 1.375rem
  body-md:
    fontFamily: Inter
    fontSize: 0.8125rem
    fontWeight: '400'
    lineHeight: 1.25rem
  body-sm:
    fontFamily: Inter
    fontSize: 0.75rem
    fontWeight: '400'
    lineHeight: 1.125rem
  label-lg:
    fontFamily: JetBrains Mono
    fontSize: 0.8125rem
    fontWeight: '500'
    lineHeight: 1.125rem
    letterSpacing: 0em
  label-md:
    fontFamily: JetBrains Mono
    fontSize: 0.75rem
    fontWeight: '500'
    lineHeight: 1rem
    letterSpacing: 0.01em
  label-sm:
    fontFamily: JetBrains Mono
    fontSize: 0.6875rem
    fontWeight: '500'
    lineHeight: 0.875rem
    letterSpacing: 0.02em
  code-block:
    fontFamily: JetBrains Mono
    fontSize: 0.8125rem
    fontWeight: '400'
    lineHeight: 1.375rem
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 0.75rem
  margin: 1rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 0.75rem
  space-lg: 1rem
  space-xl: 1.5rem
---

## Brand & Style

This design system establishes an exact, disciplined, and high-density interface tailored for AI-orchestrated desktop developer environments. Built to bridge system-level Electron desktop architecture with fast reactive SolidJS components and Tailwind CSS v4, the aesthetic pairs Material 3 tonal surface architecture with engineered desktop utility.

The visual style blends **Modern Technical Minimalism** with **Tonal Surface Hierarchy**:
- **Workstation Rigor:** Utilitarian, predictable, and information-dense. Visual adornments are suppressed in favor of high-contrast syntax cues, clear surface boundaries, and explicit state signaling.
- **AI Dual-Core Accentuation:** A deliberate distinction separates core IDE interactions (anchored by an authoritative engineering blue) from autonomous machine intelligence capabilities (signaled through specialized electric purple accents).
- **Desktop System Native:** Respects native desktop framing, including integrated Electron title bars, traffic light accommodations, and persistent multi-pane split workflows.

## Colors

The system uses an intentional dual-palette architecture specifically balanced for sustained, low-fatigue engineering sessions across both color modes.

### Surface and Foreground Tokens

#### Light Mode
- **Canvas / Background:** `#FAF8FF` (Cool high-clarity canvas)
- **Sidebar / Navigation Pane:** `#F2F3FF`
- **Card / Surface Container:** `#FFFFFF`
- **Elevated / Hover Overlay:** `#E2E7FF`
- **Text Primary:** `#131B2E`
- **Text Secondary / Muted:** `#64748B`
- **Border / Hairline Dividers:** `#CBD5E1`

#### Dark Mode (Default)
- **Canvas / Background:** `#10131C` (Deep void base minimizing glare)
- **Sidebar / Navigation Pane:** `#181B24`
- **Card / Surface Container:** `#181B24`
- **Elevated / Hover Overlay:** `#272A33`
- **Text Primary:** `#E0E2EF`
- **Text Secondary / Muted:** `#9CA3B8`
- **Border / Hairline Dividers:** `#2B3245`

### Semantic Roles & Accents
- **Core Operations (Primary):** `#004AC6` (Light) / `#ADC6FF` (Dark) for selection indicators, active tabs, commit triggers, and focus rings.
- **AI Intelligence (Secondary):** `#7C3AED` (Light) / `#C084FC` (Dark) for copilot prompts, generative diff highlights, model selector tokens, and autonomous agent statuses.
- **Security & Critical Errors:** `#BA1A1A` (Light) / `#FFB4AB` (Dark) for runtime crashes, breaking config discrepancies, and unauthorized credential alerts.
- **Warning & Advisory (Tertiary):** `#B45309` (Light) / `#FBBF24` (Dark) for performance warnings, rate limits, and uncommitted changes.

## Typography

The typography strategy separates reading and analytical inspection.

- **Inter** handles user experience ergonomics: setting labels, navigation structures, dialog copy, and documentation sections. Its geometric clarity maintains legibility at dense sub-14px desktop UI scales.
- **JetBrains Mono** serves technical evaluation: configuration properties, environmental key-value pairs, memory/token telemetry, short status tags, and model metadata.

### Typographic Guardrails
- Settings panel titles never exceed `headline-lg` (`24px`).
- Dense table rows and inline properties utilize `label-md` or `body-md` (`12px` - `13px`) to ensure high density without clipping descenders.
- Monospace font weights are restricted strictly to `400` (code) and `500` (metadata tags). Avoid heavy weights in monospaced glyphs to prevent spatial clogging.

## Layout & Spacing

This design system runs on an ultra-compact, high-density layout system tailored for Electron desktop windows. Content flows through a multi-pane fixed and split view layout rather than standard responsive consumer-web grids.

### Pane Architecture
- **Desktop Window Frame:** 38px fixed height with seamless Electron drag region (`-webkit-app-region: drag`), integrated window traffic light controls on the leading edge (left on macOS), and embedded inline breadcrumbs or settings search in the non-drag center.
- **Navigation Sidebar:** Fixed width (`220px` to `280px`), vertical tab arrangement, pinned section dividers, and collapsible group states.
- **Settings Workspace:** Fluid pane structured into categorized master-detail configurations with a persistent right-hand contextual preview or JSON inspector when required.

### Spatial Rhythm
- Base layout increment is 4px. Component internal padding favors vertical compactness (`space-xs` and `space-sm`) to maximize visible settings per viewport.
- Section boundaries and card groupings use `space-lg` (`16px`) to `space-xl` (`24px`) separation, ensuring clarity between disparate configuration domains.

## Elevation & Depth

This design system avoids heavy shadows, skewing instead toward flat, high-precision tonal layering informed by Material 3 surface containment and 1px structural borders.

### Elevation Hierarchy
1. **Base Floor (Canvas):** Lowest level. Background of the main viewport.
2. **Structural Panes (Sidebar / Inset Panels):** Outlined with a continuous 1px border (`#2B3245` dark / `#CBD5E1` light). No shadow.
3. **Resting Cards:** Flat surfaces aligned strictly via 1px border definitions.
4. **Interactive Hover / Focused Rows:** Achieved entirely via tonal fill shift (`#272A33` in dark mode, `#E2E7FF` in light mode) rather than elevation movement or blur adjustments.
5. **Floating Overlays (Command Palettes, Popovers, Context Menus):** `elevation-floating` using a sharp 1px border paired with a low-opacity technical ambient shadow: `0 4px 16px rgba(0, 0, 0, 0.35)` in dark mode, `0 4px 16px rgba(19, 27, 46, 0.08)` in light mode. No diffuse spread.

## Shapes

The design system implements a strict dual-radius rule:

- **Compact Controls (`8px` / `0.5rem`):** Applied to buttons, text input fields, dropdown triggers, checkboxes, segmented controls, and inline code pills. This radius strikes a balance between professional desktop structure and contemporary ergonomics.
- **Structural Containers (`12px` / `0.75rem`):** Applied to cards, modal dialogues, floating command palettes, context panels, and terminal preview containers (`rounded-lg`).
- **Fully Rounded Elements (Pill):** Strictly reserved for dynamic status badges (e.g., active model status, live ping indicators) and keyboard shortcut glyphs.

## Components

### Buttons
- **Primary:** Background in primary blue (`#004AC6` light / `#ADC6FF` dark), high-contrast text (`#FFFFFF` on light, `#10131C` on dark). 8px radius, height 32px (compact) or 36px (default). Monospace accelerator hint if applicable.
- **AI Action Variant:** Background in secondary purple (`#7C3AED` light / `#C084FC` dark) for invoking model generation, index rebuilding, or AI diagnostics.
- **Secondary / Ghost:** Transparent background with 1px border (`#2B3245` dark / `#CBD5E1` light). On hover, tint background with `elevated` token.

### Cards & Grouping Containers
- 12px border radius, 1px border.
- Flat appearance without resting drop shadows.
- Nested sections inside cards separated by 1px horizontal hairline rules. Header title uses `headline-sm`, subtitle uses `body-sm` muted text.

### Inputs & Selectors
- Height: 32px for compact desktop density.
- Border radius: 8px.
- Border: 1px standard border token. Active focus: 2px offset-free outline using primary blue accent (`#ADC6FF` dark / `#004AC6` light).
- Typography inside input: `label-md` (`JetBrains Mono`) for tokens/paths/keys, `body-md` (`Inter`) for natural language text.

### Chips & Badges
- **Configuration Tag:** Monospaced `label-sm`, 4px padding-x, 8px radius, subtle background tint matching the elevated token.
- **AI Capability Badge:** Purple outline with 10% alpha fill of secondary purple, displaying model tags (e.g., `gpt-4o`, `claude-3-7-sonnet`).
- **Status Dot:** 6px circular indicator paired with a trailing label (Green: connected, Amber: throttling, Red: offline/revoked).

### Checkboxes, Switches & Radio Controls
- Controls must strictly measure 16x16px (checkbox/radio) or 32x18px (toggle switch).
- Checkbox uses 4px border radius; Radio is fully circular.
- Active states immediately paint with primary blue; toggle thumb transitions within 150ms using a clean ease-out curve.

### Lists & Key-Value Grids
- Density: Table and list rows are pinned to 32px height for ultra-dense data display.
- Hover: Instant tonal transition to elevated surface color.
- Split key-value row layout: Label on the left in `body-md`, input control or value display docked on the right in `label-md`.

### Desktop Window Titlebar
- Height: 38px.
- Left edge reserved for window controls (12px circles spaced by 8px, or Windows/Linux equivalent).
- Center holds the project title and active environment pill. Right side provides direct access to global AI model quick-switchers and settings commit/sync status.