# Stitch Settings Template Audit

Status: Phase A audit and shared-specification decisions finalized for review. The files in `stitch_openbots_editor_general_settings` are the visual source material; no production UI was changed by this audit.

## Executive conclusion

The package is usable as a direct implementation reference for the individual page bodies and controls. The source templates are not internally consistent as one Settings system, so the finalized shared specification below normalizes their shell while preserving the page-body designs. A small set of contradictions remains explicitly open at the end of this document.

`kinetic_engineering_studio/DESIGN.md` is relevant as the token rationale behind most dark templates and parts of the light templates. It is not a renderable page and must not outrank the page HTML/screenshots where values differ.

## Finalized shared specification

These decisions override contradictory shell values in individual templates:

1. The Settings sidebar is exactly **256 px** wide at desktop widths.
2. The Settings application header is exactly **56 px** high. It sits inside the renderer content area and must respect native Electron window chrome, drag regions, traffic-light/window-control insets, and platform-specific safe areas rather than recreating native chrome.
3. The main page-content column has a maximum width of **860 px**. It remains centered in the available content area; page gutters follow the relevant Stitch body and may contract through the existing responsive layout.
4. Navigation labels, groups, availability, disabled state, ordering, and destinations come from the actual OpenBots Settings routes. Template-only destinations are not added, and current OpenBots routes are not removed to imitate a screenshot.
5. Within the normalized shell, each page's Stitch HTML/CSS is the visual authority for DOM hierarchy, typography, spacing, surfaces, controls, and page-specific behavior. The screenshot is the rendered comparison reference. The Kinetic note is fallback rationale only.
6. Light and Dark use the same navigation structure and geometry. Theme changes may affect semantic color, border, shadow, and icon treatment, not information architecture.
7. Prototype controls without a real current controller/backend contract are omitted. They must not be rendered as inert, simulated, or falsely successful controls.
8. Existing responsive navigation and narrow-screen behavior remain the product contract until a replacement narrow design is approved. Desktop Stitch fixed-rail rules do not override it.

The historical dimensions below remain part of the source audit, but they are not implementation choices.

## Complete inventory

The directory contains 21 files: ten standalone HTML templates, ten PNG reference captures, and one design-system note. There are no local CSS, JavaScript, font, icon, or image assets. Every page keeps CSS and JavaScript inline, loads Tailwind from the CDN, loads Inter/JetBrains Mono and Material Symbols from Google Fonts, and draws the remaining brand/provider marks with inline SVG or text glyphs.

| Actual folder | Files | Capture | Intended screen | Notes |
| --- | --- | ---: | --- | --- |
| `general_light` | `code.html`, `screen.png` | 1434×1600 | General, light | 320 px sidebar; 40 px titlebar |
| `general_dark` | `code.html`, `screen.png` | 1434×1600 | General, dark | Closest structural pair to light |
| `apperance_light` | `code.html`, `screen.png` | 1280×1752 | Appearance, light | Folder misspells “appearance” |
| `apperance_dark` | `code.html`, `screen.png` | 1284×1600 | Appearance, dark | Different capture size and top navigation from light |
| `notifications_settings_light` | `code.html`, `screen.png` | 1308×1600 | Notifications, light | 256 px sidebar; 48 px titlebar |
| `notifications_settings_dark` | `code.html`, `screen.png` | 1323×1600 | Notifications, dark | Different capture width from light |
| `ai_providers_settings_light` | `code.html`, `screen.png` | 1600×1551 | AI Providers, light | 256 px sidebar; 56 px global header |
| `ai_providers_settings_dark` | `code.html`, `screen.png` | 1600×1385 | AI Providers, dark | Dark capture is visibly dimmed although no modal is visible |
| `openbots_editor_add_custom_provider_modal_dialog_light_theme` | `code.html`, `screen.png` | 1600×1410 | Custom provider modal, light | 240 px sidebar; 56 px header |
| `openbots_editor_add_custom_provider_modal_dialog` | `code.html`, `screen.png` | 1600×1484 | Custom provider modal, dark | Dark counterpart; folder name does not say dark |
| `kinetic_engineering_studio` | `DESIGN.md` | n/a | Token/design note | Supporting specification only |

The screenshots are intrinsic reference canvases, not evidence of responsive breakpoints. Their differing aspect ratios require native-canvas source comparisons plus a normalized Electron comparison using the finalized 256/56/860 shell.

## Shared visual language

Despite shell differences, the pages clearly share these elements:

- Inter for UI text and JetBrains Mono for versions, shortcuts, endpoints, code, measurements, and identifiers.
- A cool off-white light canvas (`#F7F8FC`) with white raised surfaces and `#E2E5EE` hairlines.
- A deep navy dark canvas around `#10131E`, with lifted surfaces around `#181B26`/`#1C1F2A` and outlines around `#313440`/`#474553`.
- Violet/periwinkle as the primary selection and focus color: approximately `#6558DC` in light mode and `#8B82F6`/`#C5C0FF` in dark mode.
- A fixed left navigation, fixed or visually fixed top chrome, a centered reading column, compact 32 px controls, and horizontal setting rows with copy left/control right.
- 4 px spacing rhythm with common steps of 4, 8, 12, 16, 20, 24, and 32 px.
- One-pixel borders and restrained shadows. Most cards are 6–8 px radius; pills and toggles are fully rounded.
- Settings titles at 24 px/32 px, section titles around 17 px/24 px, row titles around 14 px/20 px, body copy around 13–14 px/20–22 px, and labels around 11–12 px/14–16 px.
- Material Symbols for navigation and controls. Provider templates additionally use simple inline SVG marks. No raster assets are embedded in the HTML.
- Selected navigation uses a violet-tinted background; hover uses the next raised surface; focus uses a violet border/ring. Toggle tracks are about 34×18 or 36×20 px with a white thumb.

### Kinetic note versus generated HTML

The Kinetic note specifies a 240 px rail (expandable to 280 px), 860 px content, 6 px controls, 8 px cards, a 34×18 px switch, and the full dark semantic palette. The generated pages only partially follow it: Appearance and modal content use 860 px, Providers uses 880 px, Notifications uses 820 px, General uses 720 px, and General's rail is 320 px. Treat Kinetic as a useful naming/token source, not a mandate to override screenshots.

## Page audits

### General

- Shell: 40 px full-width titlebar; fixed 320 px sidebar starting below it; content offset by 320 px. Main content is centered at 720 px and padded 32 px horizontally/24 px vertically.
- Header: macOS lights and OpenBots wordmark at left; theme action and avatar at right. Sidebar contains “Settings,” a Back to Chat button, then an ungrouped navigation list.
- Content: Preferences / General Environment breadcrumb, 24 px “General Settings,” build badge, then Workspace & Startup, Timeline & Checkpoints, Execution & Concurrency, and a destructive reset row.
- Controls: switches, directory field plus Browse, three-way segmented control, select, numeric suffix field, storage meter, range input, keycaps, expansion control, and destructive outlined action.
- Cards: white/`#171B27`-like surfaces, 1 px borders, 12 px radius in the screenshot, divided rows. The timeline card is a denser nested panel.
- Light/dark: layouts match closely; colors and destructive treatment change. The dark version uses violet selection and deeper navy controls. Text, values, and control state remain aligned.
- Responsive evidence: the HTML contains percentage caps for row copy (55–70%) but no complete mobile shell. The fixed 320 px rail and fixed content offset would overflow a narrow Electron window.

### Appearance (`apperance_*`)

- Shell: 256 px sidebar and 56 px top bar/content offset; centered 860 px content; 32 px page gutters.
- Light header shows application identity in the rail and window lights/title in the top bar. Dark header instead shows Editor/Interface/Extensions/System tabs. This is a substantive light/dark mismatch.
- Content: breadcrumb and title, active-theme status and Sync with System action, four theme preview cards, accent swatches, vibrancy toggle, editor typography rows, syntax theme and code preview, density/layout rows, explanatory footer, reset action.
- Controls: theme tiles, color swatches, switch, selects, slider with stepper, ligature switch, segmented controls, and a static code editor preview.
- Typography/code: Inter UI plus JetBrains Mono; code sample uses syntax-colored spans. Section metadata such as `workbench.colorTheme` is monospace and right-aligned.
- Responsive evidence: four-column theme grid and two-column code controls are fixed in HTML; no narrow reflow is defined. The only breakpoint-like behavior is ordinary Tailwind utility use, not a complete responsive design.
- Interactive inline script changes the selected theme/accent, font size, switches, and segmented selections. It is a prototype only; persistence and real OS behavior are absent.

### Notifications

- Shell: 256 px sidebar and 48 px content header; centered 820 px column. The left rail is grouped into Configuration, Intelligence & Execution, and System & Workspace.
- Content: breadcrumb/title and local-save/test actions; Desktop Notifications; Sound Effects; Audio Output & DND; signal-processing status strip; reset and test footer.
- Controls: three notification switches, three sound selects with preview buttons, output-device select, volume slider, DND switch, Test Notification, Reset, and Send Test Notification.
- Layout: group headings sit outside cards; cards contain divided 92–110 px rows with copy capped around 50–70% and right-aligned controls.
- Light/dark: structures and values match. Dark inputs use raised charcoal fills and nearly borderless controls; light inputs use white surfaces and steel borders. Diagnostic/prompt/focus code chips use semantic yellow/red/violet accents.
- Inline script simulates preview, reset, test toast, and switch state. It has no real OS notification permission, routing, or audio-device integration.
- Responsive evidence: fixed rail and max-width row-copy constraints; no complete mobile shell or stacking rules.

### AI Providers

- Shell: 56 px header and 256 px sidebar; content max width 880 px. On light, the global header spans the window. The dark HTML is tokenized differently and its screenshot appears under an unexplained dark veil.
- Header/content: breadcrumb, save state, global Add Custom Provider, page title plus Production badge, provider filter, a second Add Custom action, three telemetry cards, connected provider list, catalog list, show-more action, keychain notice, and reset action.
- Cards/rows: 40 px icon wells; connected rows expose Test, Manage, and Disconnect; catalog rows expose Connect; badges describe connection/default/telemetry state.
- Light/dark inconsistencies: the standalone pages say “2 Active” and show two connected providers, while the modal background HTML/capture includes a third internal vLLM provider and says “3 Active.” Dark and light use different token mappings and icon treatments.
- Responsive evidence: telemetry changes from one to three columns at `sm`; page heading changes to a row at `md`; filter widths change at `sm`. The template's fixed sidebar is not used at narrow widths; the existing OpenBots responsive navigation remains authoritative there.
- The prototype depicts metrics, failover, hardware-bound encryption, connection tests, and provider statuses. These are sample data, not proof of current backend support.

### Add Custom AI Provider modal

- Shell behind modal: 240 px sidebar, 56 px header, 860 px page content. Backdrop dims and blurs the Providers page.
- Dialog: centered, max width 620 px, max height 92 vh, 8 px radius, dense vertical form, 32 px controls, divided header/footer, and dark composite elevation.
- Fields: provider name; protocol segmented control (OpenAI Compatible, Anthropic Format, Ollama/Native, Custom REST); base URL and Ping; secret with visibility; model identifiers and tags; expandable advanced section; context limit; JSON headers; verified state; Retest; Cancel; Save & Connect.
- Light/dark structure is close, but intrinsic screenshot heights differ by 74 px. The light background and dark background represent slightly different provider-list content.
- Inline script filters providers, handles keyboard shortcuts, simulates tests/connects, opens/closes the modal, and changes presentation state. It does not implement authentication or persistence.

## Exact theme baseline

Use semantic roles, with page HTML winning when a page hardcodes a value:

| Role | Light baseline | Dark baseline |
| --- | --- | --- |
| Canvas | `#F7F8FC` | `#10131E` (General uses approximately `#0E111A`) |
| Rail/surface 1 | `#FFFFFF` | `#181B26` / `#131722` |
| Card/surface 2 | `#FFFFFF` | `#1C1F2A` / `#171B27` |
| Hover/control | `#F1F3F9` | `#272A35` |
| Primary text | `#1C2030` | `#E0E1F1` |
| Secondary text | cool slate | `#C8C4D5` or reduced-alpha primary |
| Border | `#E2E5EE` | `#313440` / `#474553` |
| Accent | `#6558DC` | `#8B82F6` or `#C5C0FF` |
| Success | `#10B981` | `#34D399` |
| Warning | `#F59E0B` | `#FBBF24` |
| Error | `#EF4444` | `#F87171` / token `#FFB4AB` |

## Assets and external-dependency risk

- The broken-looking OpenBots logo placeholder in General's screenshot is a source defect, not an app asset to reproduce.
- Google Fonts and Material Symbols are network dependencies in the HTML. Electron implementation must use bundled fonts/icons or verified app assets; it must not depend on CDN availability.
- Inline SVG provider marks are illustrative. The app already owns provider icons and should preserve their identity while matching the template's 40 px wells.
- Material Symbols and the app icon set do not have identical stroke, fill, or metrics. Every substituted icon needs screenshot review.
- No template supplies focus-visible, validation-error, loading, empty, permission-denied, long translated string, or reduced-motion screenshots.

## Final resolution of source contradictions

All previously identified contradictions are resolved for implementation:

1. The 56 px renderer header spans the full renderer width; the 256 px sidebar begins below it. Native Electron chrome remains outside and authoritative over platform window controls and safe areas.
2. Providers keeps exactly one Add Custom Provider action, located in the Providers page header.
3. The unexplained dimming in the standalone dark Providers screenshot is a capture artifact and must not be reproduced.
4. Visual comparisons use a deterministic two-connected-provider fixture. Production remains driven by live provider data.
5. Appearance omits Editor/Interface/Extensions/System tabs in both themes.

No unresolved visual contradiction blocks the shared shell or General implementation. Page bodies remain isolated behind the shared shell boundary so later page work cannot introduce page-specific shell forks.
