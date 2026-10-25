---
name: Syntactic Dark Precision
colors:
  surface: '#10131c'
  surface-dim: '#10131c'
  surface-bright: '#363943'
  surface-container-lowest: '#0b0e17'
  surface-container-low: '#181b24'
  surface-container: '#1c1f29'
  surface-container-high: '#272a33'
  surface-container-highest: '#32343e'
  on-surface: '#e0e2ef'
  on-surface-variant: '#c2c6d6'
  inverse-surface: '#e0e2ef'
  inverse-on-surface: '#2d303a'
  outline: '#8c909f'
  outline-variant: '#424754'
  surface-tint: '#adc6ff'
  primary: '#adc6ff'
  on-primary: '#002e6a'
  primary-container: '#4d8eff'
  on-primary-container: '#00285d'
  inverse-primary: '#005ac2'
  secondary: '#d0bcff'
  on-secondary: '#3c0091'
  secondary-container: '#571bc1'
  on-secondary-container: '#c4abff'
  tertiary: '#4edea3'
  on-tertiary: '#003824'
  tertiary-container: '#00a572'
  on-tertiary-container: '#00311f'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#d8e2ff'
  primary-fixed-dim: '#adc6ff'
  on-primary-fixed: '#001a42'
  on-primary-fixed-variant: '#004395'
  secondary-fixed: '#e9ddff'
  secondary-fixed-dim: '#d0bcff'
  on-secondary-fixed: '#23005c'
  on-secondary-fixed-variant: '#5516be'
  tertiary-fixed: '#6ffbbe'
  tertiary-fixed-dim: '#4edea3'
  on-tertiary-fixed: '#002113'
  on-tertiary-fixed-variant: '#005236'
  background: '#10131c'
  on-background: '#e0e2ef'
  surface-variant: '#32343e'
typography:
  headline-xl:
    fontFamily: Inter
    fontSize: 24px
    fontWeight: '600'
    lineHeight: 32px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Inter
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 24px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 20px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '600'
    lineHeight: 18px
    letterSpacing: -0.005em
  body-lg:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 20px
  body-md:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
  body-sm:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 16px
  label-md:
    fontFamily: JetBrains Mono
    fontSize: 12px
    fontWeight: '500'
    lineHeight: 16px
    letterSpacing: -0.01em
  label-sm:
    fontFamily: JetBrains Mono
    fontSize: 11px
    fontWeight: '500'
    lineHeight: 14px
    letterSpacing: 0em
  label-xs:
    fontFamily: JetBrains Mono
    fontSize: 10px
    fontWeight: '500'
    lineHeight: 12px
    letterSpacing: 0.04em
  category-header:
    fontFamily: Inter
    fontSize: 10px
    fontWeight: '700'
    lineHeight: 14px
    letterSpacing: 0.08em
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

This design system targets modern software engineers, robotic process automation architects, and AI workflow developers. The visual tone balances industrial developer utility with the frictionless polish of next-generation desktop tools like Linear and Raycast.

The core style is **Technical Modern Minimalism** augmented with high-density workspace controls:
- **Atmosphere:** Deep workspace charcoal surfaces, razor-thin structural dividers, purposeful focus states, and atmospheric accent luminescence.
- **Personality:** Precision-engineered, silent, ultra-responsive, and unencumbered by superfluous ornament.
- **Visual Hierarchy:** Hierarchy is structured primarily through subtle tonal elevation shifts, 1px boundary lines, and contextual pops of semantic color (electric blue for command primaries, luminous purple for generative and automated agent interactions).

## Colors

The palette is engineered exclusively for prolonged dark-mode immersion, reducing optic fatigue while preserving absolute legibility for syntax, telemetry, and dense tree views.

### Canvas & Structural Neutrals
- **Base Canvas (`#0F1117`):** The absolute background for root desktop shell, window frames, and gutters.
- **Sidebar & Inset Canvas (`#141720`):** Recessed background for activity bars, side navigation, and collapsible drawers.
- **Surface Elevation 1 (`#181B24`):** Editor canvas, main document background, terminal base, and grouped panel containers.
- **Surface Elevation 2 (`#1F2430`):** Cards, floating quick-pick panels, tooltips, flyout popovers, and table row selections.
- **Surface Elevation 3 (`#262C3B`):** Hover states, input backdrops, drag targets, and active tab indicators.
- **Borders & Dividers (`#2B3245`):** Structural 1px separation lines across panes, panels, and input frames.
- **Muted Borders (`#1E2333`):** Internal cell boundaries, list separators, and subtle inactive state strokes.

### Typography & Icons
- **Text Primary (`#F1F5F9`):** Command headers, primary code tokens, active tab labels, and primary inputs.
- **Text Secondary (`#94A3B8`):** Unfocused labels, navigation text, metadata, and breadcrumbs.
- **Text Muted / Shortcuts (`#64748B`):** Keyboard shortcuts, line numbers, disabled items, and timestamp markers.

### Accents & Semantics
- **Command Primary (`#3B82F6`):** Standard execution commands, active link focus, multi-cursor indicators, and primary action buttons.
- **AI & Automation Accent (`#8B5CF6`):** Autonomous agent runs, prompt suggestions, copilot diff overlays, and generative node connections.
- **Success (`#10B981`):** Passing builds, active daemon status, deployed bots, and clean diff insertions.
- **Warning (`#F59E0B`):** Lint warnings, deprecation notices, resource thresholds, and pause states.
- **Danger (`#EF4444`):** Execution crashes, syntax errors, terminating actions, and git conflict warnings.

## Typography

The typographic hierarchy prioritizes density, optical balance, and absolute clarity at small scales. 

### Font Roles
- **Primary Interface Font (`Inter`):** Drives standard system copy, modals, menus, dialog titles, and list controls. It provides neutral, highly readable letterforms at sub-14px sizes.
- **Code & Metadata Font (`JetBrains Mono`):** Handles all inline code snippets, hotkey indicators (`⌘K`), line numbers, diff markers, hex codes, bot variable manifests, and dense log streams.

### Typographic Rules
- **Category Superheads:** Navigation headers (`GENERAL`, `WORKSPACE`, `AI`, `EXTENSIONS`) strictly enforce uppercase styling (`category-header`), tracked out by `0.08em` with a muted `#64748B` tone.
- **Monospace Alignment:** Keyboard shortcuts positioned to the right of menu labels must always render in `JetBrains Mono` at `label-xs` or `label-sm` with tabular numerals enabled.
- **Optical Crispness:** Smooth subpixel rendering (`-webkit-font-smoothing: antialiased`) must be active across all dark surfaces to prevent font weight degradation.

## Layout & Spacing

This design system uses a flexible, high-density desktop workbench architecture centered around dockable panes, fixed side rails, and multi-document tab zones.

### Layout Architecture
- **Activity Bar:** Fixed `48px` width on the far left for core navigation triggers.
- **Primary Sidebar:** Fixed `250px` default width (resizable between `200px` and `420px`), containing expandable accordions and nested tree lists.
- **Main Workspace / Canvas:** Fluid flex zone accommodating splits (horizontal and vertical), file tabs, script editors, and node-based bot canvases.
- **Auxiliary Drawer / Panel:** Bottom or right-docked terminal, output stream, and variable watch inspector (`height: 240px` default or `width: 320px`).
- **Modal Overlays & Command Palette (Raycast-style):** Centered floating overlay strictly set to `640px` width, anchored `15%` from the top of the viewport.

### Spacing Scales
- **Rhythm:** Built on a tight `4px` baseline unit (`space-xs: 4px`, `space-sm: 8px`, `space-md: 12px`, `space-lg: 16px`, `space-xl: 24px`).
- **Component Density:** List items, tree rows, and table cells enforce a compact `28px` to `32px` touch/pointer target height, maximizing vertical information density for developer productivity.

## Elevation & Depth

Visual depth is achieved through layered tonal planes combined with hairline borders (`#2B3245`) and subtle dark ambient drop shadows rather than heavy structural skeuomorphism.

### Depth Levels
- **Layer 0 (Recessed / Shell Base):** `#0F1117` — Bottom-most window container, empty state canvas, and editor gutters. No shadow, no border.
- **Layer 1 (Side Panels & Tabs):** `#141720` to `#181B24` — Framed with `1px solid #2B3245`. Borders act as the visual partition rather than shadows.
- **Layer 2 (In-Canvas Cards & Nodes):** `#1F2430` — Elevated surfaces inside the workspace (e.g., bot flow nodes, config widgets). Shadow: `0 2px 8px -2px rgba(0, 0, 0, 0.4), 0 0 0 1px #2B3245`.
- **Layer 3 (Popovers, Tooltips & Context Menus):** `#1F2430` — Shadow: `0 8px 24px -4px rgba(0, 0, 0, 0.6), 0 0 0 1px #2B3245`.
- **Layer 4 (Command Palette & Modal Dialogs):** `#181B24` with translucent backdrop overlay (`rgba(15, 17, 23, 0.75)` with `backdrop-filter: blur(8px)`). Shadow: `0 20px 40px -8px rgba(0, 0, 0, 0.8), 0 0 0 1px rgba(255, 255, 255, 0.08)`.

### Ambient Glows
For active focus, AI completions, or error debugging, components use subtle tinted ambient edge rings:
- **Default Focus:** `0 0 0 2px rgba(59, 130, 246, 0.35)`.
- **AI Focus:** `0 0 0 2px rgba(139, 92, 246, 0.4), 0 0 16px -2px rgba(139, 92, 246, 0.25)`.

## Shapes

The design system adopts a dual-tier geometry structure that differentiates high-level layout containers from compact interaction controls.

### Radius Distribution
- **Small Controls (`8px`):** Inputs, buttons, segmented controls, quick-pick items, dropdown lists, and badges.
- **Structural Cards & Floating Panels (`12px`):** Workflow cards, inspector widgets, floating command bars, and dialog panels (`rounded-lg`).
- **Modal Containers & Root Windows (`16px`):** Command palette shell, onboarding overlays, and detached floating windows (`rounded-xl`).
- **System Badges & Status Indicators (`9999px`):** Execution tags, state pills, and telemetry counts.
- **Document & Editor Tabs:** `6px` top-left and top-right radii, transitioning seamlessly into the active editor boundary line.

## Components

### Buttons
- **Primary:** Background `#3B82F6`, text `#FFFFFF`, border `transparent`, radius `8px`, height `32px` (standard) or `26px` (compact). Hover: `#2563EB`. Active: `#1D4ED8`. Focus: `2px` ring `#3B82F6` with `2px` offset.
- **AI / Smart Action:** Background `rgba(139, 92, 246, 0.15)`, text `#C4B5FD`, border `1px solid rgba(139, 92, 246, 0.35)`, radius `8px`. Hover: `background: rgba(139, 92, 246, 0.25)`, border `#8B5CF6`.
- **Secondary / Ghost:** Background `transparent`, text `#94A3B8`, border `1px solid #2B3245`. Hover: background `#1F2430`, text `#F1F5F9`.
- **Icon Utility Button:** Height and width `28px`, radius `6px`, background `transparent`, icon fill `#94A3B8`. Hover: background `#262C3B`, icon fill `#F1F5F9`.

### Input Fields & Search Bars
- **Base Style:** Background `#181B24`, border `1px solid #2B3245`, radius `8px`, text `#F1F5F9`, placeholder `#64748B`, height `32px`, padding `0 10px`.
- **Focus State:** Border `#3B82F6`, box-shadow `0 0 0 2px rgba(59, 130, 246, 0.2)`.
- **Command Palette Input:** Height `48px`, font size `15px`, borderless base inside the floating modal with a bottom divider `1px solid #2B3245`, paired with an inline search icon (`#64748B`) and `ESC` badge.

### Sidebar Navigation & Category Groupings
- **Container:** Width `250px`, background `#141720`, border-right `1px solid #2B3245`.
- **Category Header:** Height `24px`, padding `8px 12px 4px`, font `category-header`, text `#64748B`, text-transform `uppercase`.
- **Sidebar Nav Item:** Height `28px`, border-radius `6px`, margin `1px 8px`, padding `0 8px`, text `#94A3B8`, font-size `13px`. Icon size `16px`. Hover: background `#1F2430`, text `#F1F5F9`. Active/Selected: background `#262C3B`, text `#F1F5F9`, icon fill `#3B82F6`. Includes optional right-aligned hotkey badge or counter.

### Cards & Workflow Nodes
- **Surface:** Background `#1F2430`, border `1px solid #2B3245`, border-radius `12px`, padding `16px`.
- **Interactive Card:** Transitions on hover with border `#3B82F6` (or `#8B5CF6` for AI nodes) and a subtle box shadow elevation shift.

### Document & Workbench Tabs
- **Tab Bar:** Height `36px`, background `#0F1117`, border-bottom `1px solid #2B3245`.
- **Tab Item:** Height `35px`, background `#141720`, border-right `1px solid #1E2333`, padding `0 12px`, text `#94A3B8`, font-size `12px`.
- **Active Tab:** Background `#181B24`, text `#F1F5F9`, border-bottom `2px solid #3B82F6`, border-top-left-radius `6px`, border-top-right-radius `6px`. Close icon appears on hover or active state.

### Chips & Badges
- **Status Badge:** Pill-shaped (`radius: 9999px`), padding `2px 8px`, font `label-xs`.
  - Emerald: Background `rgba(16, 185, 129, 0.12)`, text `#34D399`, border `1px solid rgba(16, 185, 129, 0.25)`.
  - Amber: Background `rgba(245, 158, 11, 0.12)`, text `#FBBF24`, border `1px solid rgba(245, 158, 11, 0.25)`.
  - Red: Background `rgba(239, 68, 68, 0.12)`, text `#F87171`, border `1px solid rgba(239, 68, 68, 0.25)`.
- **Keyboard Shortcut Pill (`Kbd`):** Height `18px`, min-width `18px`, padding `0 4px`, border-radius `4px`, background `#262C3B`, border `1px solid #2B3245`, font `JetBrains Mono` (`10px`), text `#94A3B8`.

### Checkboxes & Radios
- **Checkbox:** `16px x 16px`, radius `4px`, background `#181B24`, border `1px solid #2B3245`. Checked: background `#3B82F6`, border `#3B82F6`, white checkmark glyph.
- **Radio:** `16px x 16px`, radius `9999px`, background `#181B24`, border `1px solid #2B3245`. Checked: border `#3B82F6`, centered inner circle `6px` in `#3B82F6`.