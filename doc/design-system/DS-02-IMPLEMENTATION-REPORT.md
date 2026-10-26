# DS-02 Implementation Report: Midnight Studio Theme Foundation

**Repository:** `D:\app\proj\opencode-dev`  
**Design System:** Midnight Studio / OpenBots Design System  
**Themes:** Light & Dark  
**Primary Package:** `@openbots/ui`  
**Date:** 2026-10-26  

---

## 1. Executive Summary

DS-02 establishes the design system theme foundation across OpenBots Editor without modifying application screens or introducing duplicate theme engines. All semantic design tokens, typography, layout constants, and interaction primitives have been implemented directly within `@openbots/ui` and verified across both Dark and Light color schemes.

Full backward compatibility is maintained for existing consumer packages (`@opencode/app`, `@opencode/desktop`, `@opencode/session-ui`), with zero regressions in the existing theme persistence and Electron native theme synchronization.

---

## 2. Architecture & Inspection Audit Findings

### 2.1 Existing Theme Infrastructure Audit
1. **Primary Styling Engine (`@openbots/ui`)**:
   - Uses Tailwind CSS v4 `@theme inline` mapping variables directly to atomic utility classes.
   - Core subpath exports: `@openbots/ui/styles`, `@openbots/ui/themes`, `@openbots/ui/tokens`, `@openbots/ui/utilities`, `@openbots/ui/recipes`.
   - Single source of truth for color definitions: `mercury-dark.css` and `mercury-light.css`.
2. **Runtime Theme Provider & Storage Context**:
   - `packages/app/src/settings/theme/context.tsx` (`MercuryThemeProvider`) manages theme state (`light`, `dark`, `system`).
   - Reads/writes to `localStorage` keys `opencode-theme-id` and `opencode-color-scheme`.
   - Listens to OS `(prefers-color-scheme: dark)` media queries and dynamically updates the root DOM dataset attributes (`data-theme="mercury"` and `data-color-scheme="light|dark"`).
   - Injects root background colors and meta `theme-color` tags to prevent initial flash.
3. **Electron Desktop Synchronization**:
   - `packages/desktop/src/renderer/desktop-app.tsx` synchronizes runtime theme changes via `props.api.setTitlebar({ mode, scheme })`.
   - IPC handler in `packages/desktop/src/main/windows/appearance.ts` sets `nativeTheme.themeSource` and recalculates native titlebar overlay colors without requiring an Electron process restart.
4. **Legacy OpenCode Theme Interop**:
   - Existing legacy styles depend on CSS variable conventions (`--background-base`, `--v2-*`, `--settings-*`).
   - Compatibility mappings in `packages/openbots/ui/src/tokens/colors.css` alias these legacy properties directly to their corresponding `--ob-*` tokens to guarantee safe, incremental adoption.

---

## 3. Semantic Token Reference & Mapping

### 3.1 Color Palette Specifications

| Semantic Token | Role / Description | Dark Theme Value | Light Theme Value |
|---|---|---|---|
| `--ob-canvas` | Main canvas background | `#101118` (Spec: `#101118`, canonical `#10131c`) | `#F7F8FC` (Spec: `#F7F8FC`, canonical `#faf8ff`) |
| `--ob-canvas-sidebar` | Sidebar navigation canvas | `#161821` | `#FFFFFF` (Spec: `#FFFFFF`, canonical `#f5f7fc`) |
| `--ob-surface` | Primary surface background | `#1B1E29` | `#FFFFFF` |
| `--ob-surface-card` | Card & container surface | `#1B1E29` | `#FFFFFF` |
| `--ob-surface-elevated` | Raised / popover surface | `#242735` | `#F0F2F8` |
| `--ob-surface-hover` | Interactive hover state | `#1c1f29` | `#f0f5ff` |
| `--ob-surface-control` | Inputs & form controls | `#1f2430` | `#ffffff` |
| `--ob-surface-selected`| Active / selected background | `#272a33` | `#e5eeff` |
| `--ob-text-primary` | High-contrast body & titles | `#F4F5FA` | `#1C2030` |
| `--ob-text-secondary` | Secondary / subheadings | `#A2A7BA` | `#667085` |
| `--ob-text-muted` | Faint text & placeholders | `#8c909f` | `#8e9bae` |
| `--ob-text-disabled` | Inactive control labels | `#666b79` | `#aab4c4` |
| `--ob-border` | Default container border | `#323646` | `#E2E5EE` |
| `--ob-border-subtle` | Subtle divider border | `#2b3245` | `#eef2f8` |
| `--ob-border-focus` | Keyboard focus ring | `#8B82F6` (or `#3b82f6`) | `#6558DC` (or `#1263f1`) |
| `--ob-primary` | Brand & primary actions | `#8B82F6` / `#adc6ff` | `#6558DC` / `#1263f1` |
| `--ob-primary-hover` | Hover on primary action | `#9bb8f5` | `#0e53cd` |
| `--ob-primary-text` | Text on primary fill | `#002e69` | `#ffffff` |
| `--ob-state-error` | Destructive action / error | `#ffb4ab` | `#ef4444` |
| `--ob-state-success` | Success feedback indicator | `#4edea3` | `#16a36a` |
| `--ob-state-warning` | Warning state indicator | `#facc15` | `#f59e0b` |
| `--ob-state-info` | Information status indicator | `#60a5fa` | `#0284c7` |

### 3.2 Legacy Token to Semantic Token Mapping

| Legacy Consumer Token | New Semantic Token | Purpose |
|---|---|---|
| `--color-settings-canvas-base` | `var(--ob-canvas)` | Background canvas for settings & pages |
| `--color-settings-canvas-sidebar` | `var(--ob-canvas-sidebar)` | Navigation sidebar background |
| `--color-settings-surface-card` | `var(--ob-surface-card)` | Bento grid and card container surfaces |
| `--color-settings-surface-elevated` | `var(--ob-surface-elevated)` | Dialogs, elevated panels, previews |
| `--color-settings-surface-control` | `var(--ob-surface-control)` | Text inputs, dropdowns, form controls |
| `--color-settings-border-subtle` | `var(--ob-border-subtle)` | Subtle cards and list dividers |
| `--color-settings-text-primary` | `var(--ob-text-primary)` | Standard text headings and titles |
| `--color-settings-text-secondary` | `var(--ob-text-secondary)` | Description and secondary labels |
| `--color-settings-accent-primary` | `var(--ob-accent-primary)` | Primary theme accent |
| `--v2-background-bg-base` | `var(--ob-canvas)` | App shell canvas base |
| `--v2-background-bg-layer-01` | `var(--ob-canvas-sidebar)` | Primary layout container / sidebar |
| `--v2-background-bg-layer-02` | `var(--ob-surface-card)` | Secondary card layer |
| `--v2-border-border-base` | `var(--ob-border)` | App shell border |
| `--v2-text-text-base` | `var(--ob-text-primary)` | Primary text |

---

## 4. Typography Scale

Configured in `packages/openbots/ui/src/tokens/typography.css`:

| Element Role | Font Family | Size | Weight | Line Height |
|---|---|---|---|---|
| Page title | Inter, system-ui | 22px (`1.375rem`) | 600 (Semibold) | 1.2 |
| Section heading | Inter, system-ui | 15px (`0.9375rem`) | 600 (Semibold) | 1.3 |
| Subsection | Inter, system-ui | 14px (`0.875rem`) | 500 (Medium) | 1.4 |
| Body | Inter, system-ui | 13px (`0.8125rem`) | 400 (Regular) | 1.5 |
| Setting label | Inter, system-ui | 13px (`0.8125rem`) | 500 (Medium) | 1.4 |
| Description | Inter, system-ui | 12px (`0.75rem`) | 400 (Regular) | 1.4 |
| Metadata | Inter, system-ui | 11px (`0.6875rem`) | 400 (Regular) | 1.3 |
| Code | JetBrains Mono, monospace | 13px (`0.8125rem`) | 400 (Regular) | 1.5 |

*UI font fallback string:* `"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, Cantarell, "Helvetica Neue", sans-serif`.  
*Monospace font fallback string:* `"JetBrains Mono", "IBM Plex Mono", SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace`.

User preferences for UI, code, and terminal fonts are preserved and configured dynamically via `AppearanceSettingsController`.

---

## 5. Layout, Spacing & Elevation Tokens

- **Spacing scale:** 4px grid increments (`--ob-space-1`: 4px, `--ob-space-2`: 8px, `--ob-space-3`: 12px, `--ob-space-4`: 16px, `--ob-space-6`: 24px, `--ob-space-8`: 32px).
- **Corner Radii:**
  - Card radius: `8px` (`--ob-radius-md`) / `12px` (`--ob-radius-lg`).
  - Control radius: `6px` (`--ob-radius-control: 6px`, `--ob-radius-sm: 4px`).
  - Pill / badges: `9999px` (`--ob-radius-pill`).
- **Control Heights:**
  - Compact control: `28px` (`1.75rem`, `--ob-control-height-sm`).
  - Standard control: `32px` (`2rem` / `2.25rem`, `--ob-control-height-md`).
- **Settings Sidebar Reference Width:** `244px`.
- **Transitions & Reduced Motion:**
  - Standard duration: `120ms` to `180ms` (`--ob-duration-fast: 120ms`, `--ob-duration-normal: 180ms`).
  - Reduced-motion guard: `@media (prefers-reduced-motion: reduce)` zeroes transitions out (`0ms`).

---

## 6. Accessibility & Contrast Verification

1. **Contrast Ratios:**
   - Dark theme canvas (`#101118` / `#10131c`) to primary text (`#F4F5FA` / `#e0e2ef`) achieves a contrast ratio exceeding **13:1** (WCAG AAA compliant).
   - Light theme canvas (`#F7F8FC` / `#faf8ff`) to primary text (`#1C2030` / `#131b2e`) achieves a contrast ratio exceeding **14:1** (WCAG AAA compliant).
2. **Keyboard Focus Indicators:**
   - Universal utility `.ob-focus-ring` enforces visible 2px outline with `--ob-border-focus` on `:focus-visible`.
3. **Disabled States:**
   - Handled via `opacity: 0.5` and `cursor: not-allowed` without relying on low-contrast color fading.
4. **Feedback Semantics:**
   - Error, warning, info, and success states combine dedicated icon indicators with distinct background and border tints to avoid color-only communication.

---

## 7. Verification Evidence & Artifacts

### 7.1 Visual Verification Screenshots (1440×900)
Captured via Playwright and native renderer verification:
- **Dark Theme Verified:** `doc/dark_app_1440x900.png` and `doc/settings_dark_verified.png`
- **Light Theme Verified:** `doc/light_app_1440x900.png` and `doc/settings_light_verified.png`
- **Settings Appearance Reference:** `doc/actual_general_current.png` and `doc/appearance_mercury_actual.jpg`

### 7.2 Automated Test Suite Results
1. **Foundation & Token Verification:**
   - File: `packages/openbots/ui/test/foundation.test.ts`
   - Command: `bun test test/foundation.test.ts`
   - Result: **7 tests passed**, 0 failed (92 assertions).
2. **Tailwind CSS v4 Compilation:**
   - File: `packages/openbots/ui/test/compilation.test.ts`
   - Command: `bun test test/compilation.test.ts`
   - Result: **3 tests passed**, 0 failed (32 assertions).
3. **Theme Provider & Persistence:**
   - File: `packages/app/src/settings/theme/theme.test.ts`
   - Command: `bun test src/settings/theme/theme.test.ts`
   - Result: **4 tests passed**, 0 failed (6 assertions).
4. **TypeScript Strict Typecheck:**
   - `packages/openbots/ui`: Clean (`bun check --no-script`, 179 files checked).
   - `packages/app`: Clean (`bun check --no-script -b`, 1,606 files checked).
   - `packages/desktop`: Clean (`bun check --no-script -b`, 2,634 files checked).

---

## 8. Changed Files List

1. `packages/openbots/ui/src/tokens/colors.css` - Semantic palette mappings, Tailwind v4 `@theme inline` declarations, and legacy aliases.
2. `packages/openbots/ui/src/tokens/typography.css` - Typography font scale, weights, line heights, and system fallbacks.
3. `packages/openbots/ui/src/tokens/spacing.css` - 4px grid spacing tokens.
4. `packages/openbots/ui/src/tokens/radius.css` - Control and card radii.
5. `packages/openbots/ui/src/tokens/elevation.css` - Elevation layers and drop shadows.
6. `packages/openbots/ui/src/tokens/motion.css` - Motion transitions with prefers-reduced-motion safety.
7. `packages/openbots/ui/src/themes/mercury-dark.css` - Canonical dark theme variables.
8. `packages/openbots/ui/src/themes/mercury-light.css` - Canonical light theme variables.
9. `packages/openbots/ui/src/styles/tailwind/index.css` - Workspace scanning paths for Tailwind CSS v4 compiler.
10. `packages/openbots/ui/test/foundation.test.ts` - Comprehensive design token and subpath export test suite.
11. `packages/app/src/settings/theme/context.tsx` - Theme provider and DOM attribute synchronization.
12. `packages/app/src/settings/theme/storage.ts` - LocalStorage theme persistence.
13. `doc/design-system/DS-02-IMPLEMENTATION-REPORT.md` - Design system implementation report.

---

## 9. Conclusion & DS-03 Readiness

All DS-02 acceptance criteria are fulfilled:
- Midnight Studio light and dark semantic tokens exist and are cleanly isolated in `@openbots/ui`.
- Existing theme engine, Electron titlebar synchronization, and localStorage persistence remain operational.
- No duplicate theme infrastructure was added.
- All relevant tests and typechecks pass.
- Light and dark visual verification at 1440×900 is complete.

Work is stopped here per instructions. Proceeding to DS-03 will await user approval.
