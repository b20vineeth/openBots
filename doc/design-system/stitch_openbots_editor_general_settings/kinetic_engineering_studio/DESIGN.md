---
name: Kinetic Engineering Studio
colors:
  surface: '#10131e'
  surface-dim: '#10131e'
  surface-bright: '#363945'
  surface-container-lowest: '#0b0e18'
  surface-container-low: '#181b26'
  surface-container: '#1c1f2a'
  surface-container-high: '#272a35'
  surface-container-highest: '#313440'
  on-surface: '#e0e1f1'
  on-surface-variant: '#c8c4d5'
  inverse-surface: '#e0e1f1'
  inverse-on-surface: '#2d303c'
  outline: '#928f9e'
  outline-variant: '#474553'
  surface-tint: '#c5c0ff'
  primary: '#c5c0ff'
  on-primary: '#281590'
  primary-container: '#8b82f6'
  on-primary-container: '#21068a'
  inverse-primary: '#584ebf'
  secondary: '#c6c0ff'
  on-secondary: '#2702a0'
  secondary-container: '#4130b7'
  on-secondary-container: '#b6b0ff'
  tertiary: '#f7bd42'
  on-tertiary: '#412d00'
  tertiary-container: '#ba8800'
  on-tertiary-container: '#382700'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#e4dfff'
  primary-fixed-dim: '#c5c0ff'
  on-primary-fixed: '#140067'
  on-primary-fixed-variant: '#4034a6'
  secondary-fixed: '#e4dfff'
  secondary-fixed-dim: '#c6c0ff'
  on-secondary-fixed: '#150066'
  on-secondary-fixed-variant: '#3f2db5'
  tertiary-fixed: '#ffdea4'
  tertiary-fixed-dim: '#f7bd42'
  on-tertiary-fixed: '#261900'
  on-tertiary-fixed-variant: '#5d4200'
  background: '#10131e'
  on-background: '#e0e1f1'
  surface-variant: '#313440'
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
    fontSize: 1.0625rem
    fontWeight: '600'
    lineHeight: 1.5rem
    letterSpacing: -0.015em
  title-md:
    fontFamily: Inter
    fontSize: 0.875rem
    fontWeight: '600'
    lineHeight: 1.25rem
    letterSpacing: -0.01em
  body-md:
    fontFamily: Inter
    fontSize: 0.875rem
    fontWeight: '400'
    lineHeight: 1.375rem
    letterSpacing: 0em
  body-sm:
    fontFamily: Inter
    fontSize: 0.8125rem
    fontWeight: '400'
    lineHeight: 1.25rem
    letterSpacing: 0em
  label-md:
    fontFamily: Inter
    fontSize: 0.8125rem
    fontWeight: '500'
    lineHeight: 1rem
    letterSpacing: 0.005em
  label-sm:
    fontFamily: Inter
    fontSize: 0.75rem
    fontWeight: '500'
    lineHeight: 0.9375rem
    letterSpacing: 0.01em
  label-xs:
    fontFamily: Inter
    fontSize: 0.6875rem
    fontWeight: '600'
    lineHeight: 0.875rem
    letterSpacing: 0.03em
  code-sm:
    fontFamily: JetBrains Mono
    fontSize: 0.75rem
    fontWeight: '400'
    lineHeight: 1.125rem
    letterSpacing: 0em
rounded:
  sm: 0.125rem
  DEFAULT: 0.25rem
  md: 0.375rem
  lg: 0.5rem
  xl: 0.75rem
  full: 9999px
spacing:
  gutter: 1rem
  gutter-desktop: 1.5rem
  margin: 1rem
  margin-desktop: 2rem
  space-2xs: 0.125rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 0.75rem
  space-base: 1rem
  space-lg: 1.25rem
  space-xl: 1.5rem
  space-2xl: 2rem
---

## Brand & Style

This design system establishes a high-performance desktop settings environment tailored for AI engineers, developers, and technical operators. Drawing cues from industry-standard IDEs and productivity tools like Linear, Cursor, and VS Code, the aesthetic prioritizes extreme functional clarity, spatial density, and effortless keyboard-driven navigation.

The design philosophy balances technical precision with editorial polish:
- **Quiet Power:** Controls step back until needed; content and logic take center stage.
- **Architectonic Structure:** Crisp, single-pixel hairline dividers replace heavy drop shadows. High layout structure creates an immediate sense of systematic order.
- **Developer Affordance:** Tight micro-typography, precise toggle micro-interactions, monospace code inputs, and predictable right-aligned interactive components produce an ergonomic desktop feel.

## Colors

The palette delivers deliberate contrast calibrated for extended development sessions in multi-monitor studio environments.

### Thematic Distribution
- **Dark Mode (Default):** Deep slate bedrock (`#101118`) provides zero-distraction grounding. The navigation bar sits at `#161821`, panels and modular cards lift gently to `#1B1E29`, and key lines rely on sharp `#323646` hairline borders. Primary interaction cues leverage radiant electric periwinkle (`#8B82F6`).
- **Light Mode:** Uses cool paper white canvas (`#F7F8FC`) layered with pure white (`#FFFFFF`) containers and fine-gauge steel borders (`#E2E5EE`). Accent interactions use the deeper violet (`#6558DC`).

### Semantic Accents
- **Destructive/Critical:** `#EF4444` (Dark mode: `#F87171`) for API key revoking, environment purges, or cache flushes.
- **Success/Verified:** `#10B981` (Dark mode: `#34D399`) for connected model runtimes and valid webhooks.
- **Warning:** `#F59E0B` (Dark mode: `#FBBF24`) for local model memory pressure warnings and fallback routes.

## Typography

The typography scale enforces information hierarchy within information-dense settings screens:
- **Inter** handles all structural headlines, field identifiers, and operational descriptions. It leverages negative tracking (`-0.025em` to `-0.01em`) on heading tiers to retain modern density.
- **JetBrains Mono** standardizes key strings, token names, API endpoints, keybindings, and inline variable tags.
- Primary section headers never exceed `1.5rem` (`24px`), reinforcing the desktop-native software scale rather than web-marketing proportions.

## Layout & Spacing

This design system uses a master-detail application layout:
- **Left Rail Navigation (Fixed):** Width locked at `240px` (expandable to `280px`). Contains categorized configuration domains (General, AI Providers, Telemetry, Keybindings, Automation Agents).
- **Settings Content Canvas:** Fluid width bounded by a maximum reading constraint of `860px` to maintain scannability across ultra-wide desktop monitors.
- **Settings Row Pattern:** Each setting uses a horizontal two-column distribution:
  - Left column: Title and contextual description (`60% - 70%` width).
  - Right column: Interactive element (Switch, Segmented Control, Input, Select) aligned flush right (`30% - 40%` width).

### Spacing Cadence
Compact 4px-baseline unit increments (`space-xs` = 4px, `space-sm` = 8px, `space-md` = 12px, `space-base` = 16px). Inter-row margins inside settings groups remain strictly at 12px (`space-md`) or 16px (`space-base`) to preserve high spatial density.

## Elevation & Depth

Visual hierarchy uses flat, high-definition structural planes with hairline borders rather than diffuse drop shadows:

1. **Surface 0 (Canvas):** Dark `#101118` / Light `#F7F8FC`.
2. **Surface 1 (Sidebar / Master Panel):** Dark `#161821` / Light `#FFFFFF`. Separated from canvas by a vertical 1px border.
3. **Surface 2 (Modular Cards & Field Containers):** Dark `#1B1E29` / Light `#FFFFFF`. Outlined by 1px solid border (`#323646` in dark mode, `#E2E5EE` in light mode).
4. **Surface 3 (Hover States & Select Triggers):** Subtle fill shift to `#222634` (dark) or `#F1F3F9` (light).
5. **Overlays & Dialogs (Modals / Popovers):** Elevated via `#1B1E29` with a subtle composite shadow (`0 12px 32px -4px rgba(0, 0, 0, 0.45)`) combined with an intensified 1px inner border (`#3F4458`) and a 40% alpha backdrop blur (`backdrop-blur-md`).

## Shapes

The shape vocabulary maintains technical discipline:
- **Base Components (Inputs, Buttons, Segmented Controls, Dropdowns):** `6px` radius (`roundedness: 1` scaled to 6px) to match standard IDE aesthetics.
- **Inner Elements (Toggle Knobs, Pills, Badges):** `4px` or full pill (`9999px`) for numeric counters and status dots.
- **Modal Dialogs & Card Containers:** `8px` (`rounded-lg`), retaining structural cohesion without visual softness.

## Components

### Buttons
- **Primary:** Filled accent (`#8B82F6` dark / `#6558DC` light), text `#FFFFFF`, height `32px`, horizontal padding `12px`, radius `6px`, font weight `500`. On hover, subtle luminance step-up.
- **Secondary / Ghost:** Height `32px`, transparent background, 1px border (`#323646` / `#E2E5EE`), text color secondary. On hover, background shifts to `surface_subtle` and text shifts to primary.
- **Destructive:** Border and text in `#EF4444`, surface transparent; active state takes 10% red tint.

### Segmented Controls
- Enclosed tracking container: 1px border, background `#161821` (dark).
- Height: `28px`.
- Active segment: Background `#1B1E29`, border `#323646`, text primary, crisp 4px radius with transition duration `120ms`.
- Inactive segment: Text secondary, transparent background.

### Switches
- Track: Width `34px`, height `18px`, radius `9999px`.
- Off state: Track fill `#262938` with 1px border `#323646`.
- On state: Track fill accent (`#8B82F6` / `#6558DC`).
- Thumb: Pure white circle, diameter `14px`, 2px margin from track edges, smoothly transitioning with `transform: translateX(16px)`.

### Input Fields & Keybinding Pickers
- Height `32px`, font size `13px`.
- Inset: Monospace representation for tokens and keybindings.
- Keybinding badge: Individual keys rendered inside a `code-sm` block with 1px border and 2px box shadow underneath to simulate a physical mechanical keycap.
- Focus state: Subtle 1px accent border with a 2px outer glow (`rgba(139, 130, 246, 0.25)`), zero native outline.

### Settings Group Card
- Container wrapping related options (e.g., "Inference Model Defaults").
- Flat `#1B1E29` surface, 1px `#323646` border, radius `8px`.
- Divided rows: Each option row is separated by a 1px internal border (`#262938`), eliminating redundant container nesting.

### Modal Confirmation Dialogs
- Centered on screen, fixed width `440px`.
- Backdrop: `rgba(0, 0, 0, 0.65)` with backdrop filter `blur(4px)`.
- Header: 16px title accompanied by Lucide warning/info icon (16px, stroked at 1.5px).
- Footer: Right-aligned button group with "Cancel" (Ghost) and explicit action (Primary or Destructive).