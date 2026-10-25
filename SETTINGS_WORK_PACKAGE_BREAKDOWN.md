# OpenBots Editor Settings: Revised Work Package Breakdown

This document provides the revised, field-level work package breakdown to achieve exact `code.html` visual and structural fidelity while preserving OpenBots functionality.

---

## Work Package Matrix

```
WP-SET-01 (Scoped Theme & Token Foundation)
     │
     ▼
WP-SET-02 (Application Shell, 250px Sidebar & Bento Grid Layout)
     │
     ▼
WP-SET-03 (Preferences Field-Level Fidelity & Timeline 5-to-3 Adaptation)
     │
     ▼
WP-SET-04 (Propagate Shared Visual System to 11 Remaining Screens)
     │
     ▼
WP-SET-05 (6-Viewport Matrix & Responsive Container Queries)
     │
     ▼
WP-SET-06 (Electron Visual Regression & Side-by-Side Verification Gate)
```

---

## Detailed Work Package Specifications

### WP-SET-01: Scoped Theme & Token Foundation
- **Objective**: Establish the Precision Engineering tokens (`#10131c`, `#181b24`, `#272a33`, `#adc6ff` in dark; `#faf8ff`, `#ffffff`, `#f2f3ff`, `#004ac6` in light) and typography scales strictly scoped to `.settings`.
- **Scope**:
  - Add scoped variables to `.settings` and `.settings-panel` in `settings.css`.
  - Wire dark/light resolution via `:root[data-color-scheme="dark"]` and `:root[data-color-scheme="light"]`.
  - Expose monospace typography variable `--font-mono: 'JetBrains Mono', monospace` for metadata badges, telemetry counts, and shortcut pills.
  - Define elevation shadows and dual-glow ambient gradient rules.
- **Files Expected to Change**:
  - `packages/app/src/settings/settings.css`
- **Dependencies**: None.
- **Risks**: Specificity overrides or bleeding outside settings.
  - *Mitigation*: Strictly namespace all CSS rules under `.settings`.
- **Acceptance Criteria**:
  - Computed background on `.settings` is exactly `#10131c` in dark mode and `#faf8ff` in light mode.
  - Zero global application tokens modified.
- **Test Requirements**: Automated computed-style checks in Playwright.

---

### WP-SET-02: Application Shell, 250px Sidebar & Bento Grid Layout
- **Objective**: Implement the exact layout structure defined in `code.html`: fixed 250px sidebar with uppercase category headers, bottom local engine status card, top breadcrumb line, and responsive 2-column Bento Grid.
- **Scope**:
  - Update `SettingsNavigation` (`navigation.tsx`):
    - Set sidebar width to `250px` with hairline border `#2b3245` (dark) / `#cbd5e1` (light).
    - Format category headers (`ENGINE`, `WORKSPACE`, `AI`, `EXTENSIONS`) in 10px uppercase tracking (`font-category-header`).
    - Add `SettingsSidebarEngineFooter`: display real engine status (`Local Engine v${version}-desktop`), pulsing green telemetry dot, and checkmark icon.
  - Update `SettingsList` (`list.tsx`) and `SettingsRow` (`row.tsx`):
    - Replace flex-wrap with true CSS Grid (`grid-template-columns: repeat(2, minmax(0, 1fr))`, gap 12px).
    - Add `data-span="full"` (`.settings-card--full`) attribute to support 2-column spanning cards.
  - Update `SettingsPageHeader`:
    - Add breadcrumb navigation path (`/ Settings / Preferences`).
    - Add "Reset to Defaults" button with rotate-hover icon and wire it to confirmation modal dialog.
- **Files Expected to Change**:
  - `packages/app/src/settings/navigation.tsx`
  - `packages/app/src/settings/settings.css`
  - `packages/app/src/settings/shell.tsx`
  - `packages/app/src/settings/list.tsx`
  - `packages/app/src/settings/row.tsx`
- **Dependencies**: WP-SET-01.
- **Risks**: Long category names or localized labels causing layout shift.
  - *Mitigation*: Apply `min-width: 0` and ellipsis truncation.
- **Acceptance Criteria**:
  - Sidebar width measures exactly 250px.
  - Bento cards align into 2 distinct columns at 1440px with 12px gap.
  - Real engine version and status pulse rendered at bottom of sidebar.
- **Test Requirements**: Playwright layout geometry assertion.

---

### WP-SET-03: Preferences Field-Level Fidelity & Timeline 5-to-3 Adaptation
- **Objective**: Achieve exact field-level visual fidelity for every card in `general.tsx` and implement the 3-mode timeline visualizer while safely preserving all 5 engine presets.
- **Scope**:
  - **Cards Implementation**:
    - **Language**: Full-width `<Select>` trigger matching card surface.
    - **Tabs**: 3-button segmented pill control (`Horizontal`, `Vertical`, `Auto`).
    - **Default Environment**: Top-right `Auto-detected` green telemetry badge, full-width runtime select.
    - **Terminal Placement**: Full-width select (`Bottom Docked`, `Right Split`, `Floating`).
    - **Auto-accept Permissions**: Full-width 2-column card, warning icon in red container, red `Caution` badge, right-aligned toggle.
    - **Show Floating Agent**: Purple `smart_toy` icon, right-aligned toggle switch.
    - **Soft Line Wrapping**: Outline `wrap_text` icon, right-aligned toggle switch.
    - **Follow-up Proactivity**: Full-width 2-column card, electric blue `neurology` icon, right-aligned dropdown.
  - **Timeline Control (`timeline-detail.tsx`)**:
    - Implement 3-mode segmented buttons (**Minimal**, **Balanced**, **Detailed**) with continuous animated gradient track and node dots.
    - Map modes cleanly: Minimal -> `quiet`, Balanced -> `compact`, Detailed -> `detailed`/`everything`.
    - Mount the 5 granular category placements and custom options inside the collapsible `"Advanced Checkpoint & Diff Engine Parameters"` accordion.
    - Add `Workspace File Highlighting` switch panel inside the hero card.
  - **Telemetry Strip & Sticky Footer**:
    - Add 3-card telemetry summary strip reading real worktrees and security policy.
    - Add sticky bottom action bar displaying real OS config file path (`~/.openbots/config.json`) and "Save Changes" visual feedback.
- **Files Expected to Change**:
  - `packages/app/src/settings/general/general.tsx`
  - `packages/app/src/settings/timeline-detail.tsx`
  - `packages/app/src/settings/timeline-detail.css`
  - `packages/app/src/settings/settings.css`
- **Dependencies**: WP-SET-01, WP-SET-02.
- **Risks**: Desynchronization between visual 3-mode selection and engine timeline configuration.
  - *Mitigation*: Bidirectional reactive adapter: visual clicks map to existing engine preset strings; custom configurations open the advanced accordion and display a `Custom` state without data loss.
- **Acceptance Criteria**:
  - Preferences screen matches `doc/dark/screen.png` and `doc/light/screen.png` field-for-field.
  - Timeline mode switches update engine state correctly and persist to disk.
  - Auto-accept warning card spans full 2 columns.
- **Test Requirements**: Interactive Playwright spec verifying every field interaction, toggle, and dropdown.

---

### WP-SET-04: Propagate Shared Visual System to 11 Remaining Screens
- **Objective**: Apply the established Bento Grid, card surfaces, typography, and icon treatment across all remaining settings screens while preserving specialized domain layouts.
- **Scope**:
  - **Appearance**: Apply Bento cards to theme selection with live color swatches and font scaling.
  - **Notifications**: Organize sound, banner, and desktop notification toggles into 2-column cards.
  - **Shortcuts**: Keybinding table styled with JetBrains Mono 10px `kbd` pills and precision borders.
  - **Pairing**: Wrap device verification in technical terminal card frame with telemetry status.
  - **Projects & Worktrees**: Apply hairline structural borders (`#2b3245`) and active repository tags.
  - **Providers & Models**: Align provider cards with official SVG logos and model search omnibox.
  - **MCP Servers, Plugins, Skills**: Unify subtabs and catalog cards with precision telemetry pills.
- **Files Expected to Change**:
  - `packages/app/src/settings/appearance/appearance.tsx`
  - `packages/app/src/settings/notifications/notifications.tsx`
  - `packages/app/src/settings/keybinds/keybinds.tsx`
  - `packages/app/src/settings/workspaces/projects.tsx`
  - `packages/app/src/settings/workspaces/workspaces.tsx`
  - `packages/app/src/settings/providers/providers.tsx`
  - `packages/app/src/settings/models/models.tsx`
  - `packages/app/src/settings/providers/extensions.tsx`
- **Dependencies**: WP-SET-01, WP-SET-02, WP-SET-03.
- **Risks**: Over-homogenizing specialized tables or drawer layouts.
  - *Mitigation*: Respect existing domain component structures; apply shared tokens, borders, and header conventions without forcing tables into cards.
- **Acceptance Criteria**:
  - Visual consistency across all 12 screens: identical card borders, radius, typography, and hover elevations.
- **Test Requirements**: Regression pass running all existing unit and settings tests.

---

### WP-SET-05: 6-Viewport Matrix & Responsive Container Queries
- **Objective**: Validate responsive behavior and container queries across all standard viewports.
- **Scope**:
  - Verify layout reflow at:
    - **640 × 800**: Sidebar hidden into mobile drawer, single column cards, stacked selects.
    - **768 × 900**: Single column cards, compact header, responsive timeline track.
    - **1024 × 768**: 2-column Bento Grid, 250px sidebar, full header actions.
    - **1280 × 800**: Centered 1024px content max-width.
    - **1440 × 900**: Benchmark design match.
    - **1920 × 1080**: Ultra-wide desktop, balanced ambient glow, no stretched cards.
  - Validate WCAG AA contrast on all text and badge tokens.
  - Verify full keyboard navigation (`Tab`, `Shift+Tab`, `Space`, `Enter`).
- **Files Expected to Change**:
  - CSS polish in `packages/app/src/settings/settings.css`
- **Dependencies**: WP-SET-01 through WP-SET-04.
- **Risks**: Viewport reflow clipping controls or introducing horizontal scrollbars.
  - *Mitigation*: Use container queries with flex/grid wrapping; enforce `min-width: 0` on all text containers.
- **Acceptance Criteria**:
  - Zero horizontal overflow at any viewport.
  - Full keyboard focus visibility verified.
- **Test Requirements**: Automated multi-viewport Playwright matrix test.

---

### WP-SET-06: Electron Visual Regression & Side-by-Side Verification Gate
- **Objective**: Perform side-by-side screenshot comparisons between the running Electron application and `code.html` at identical viewports, and obtain user sign-off.
- **Scope**:
  - Capture 1440×900 screenshots of the live Electron application in both Dark and Light themes.
  - Perform pixel-diff and computed-style verification against `doc/dark/screen.png` and `doc/light/screen.png`.
  - Validate performance metrics: <80ms first paint, <50ms tab transition, <5MB memory footprint.
- **Files Expected to Change**: None (verification gate).
- **Dependencies**: WP-SET-01 through WP-SET-05.
- **Risks**: Minor rendering antialiasing differences between Chrome and Electron.
  - *Mitigation*: Focus on DOM bounding-box alignment and computed CSS properties rather than subpixel font antialiasing.
- **Acceptance Criteria**:
  - Field-by-field visual parity with `code.html`.
  - Full test suite passing (`bun test`, `bun run check`).
- **Test Requirements**: Final visual acceptance sign-off.
