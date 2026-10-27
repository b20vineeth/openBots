# Stitch Settings Visual Acceptance

This is the acceptance contract for a later implementation. Passing compilation or browser-only inspection is not visual acceptance.

## Finalized visual baseline

- Desktop rail: 256 px.
- Renderer Settings header: 56 px and compatible with native Electron chrome/safe areas.
- Centered page body: 860 px maximum width.
- Navigation content and routing: actual OpenBots implementation.
- Body visuals: Stitch HTML/CSS, normalized only where the shared shell overrides it.
- Light/Dark navigation: structurally identical.
- Unsupported prototype controls: omitted.
- Narrow navigation: existing responsive behavior remains the baseline.
- Header: spans the full renderer width; sidebar begins below it.
- Providers: one page-header Add Custom action, no dark dimming artifact, and a deterministic two-connected-provider comparison fixture.
- Appearance: no Editor/Interface/Extensions/System tabs in either theme.

## Reference policy

1. The corresponding `code.html` plus `screen.png` is the reference for each page body.
2. The finalized 256 px rail, 56 px renderer header, and 860 px content cap override contradictory shell values across page families.
3. `kinetic_engineering_studio/DESIGN.md` supplies semantic token intent only where the page HTML and capture do not define a result.
4. The real Electron renderer is the implementation target. Browser previews may speed iteration but cannot provide final sign-off.
5. Unsupported sample functionality may be omitted or shown only in an explicitly approved disabled state; visual fidelity does not authorize false behavior.

## Capture protocol

- Use a clean development worktree and the app's real Electron renderer. Do not restart an already running app/server process; use the repository's approved development workflow for a separately launched test instance.
- Capture reference HTML and implementation with the same viewport width/height, Windows display scaling, Electron zoom, device pixel ratio, font files, theme, and scroll position.
- Use the native screenshot sizes listed in the audit for first-pass page-body comparisons. Also capture every page at 1440×900 at 100% scale with the finalized 256/56/860 shell, plus the viewports already covered by the current responsive Settings tests.
- Disable caret blinking, hover, transient toast animation, and non-deterministic status pulses for capture through normal reduced-motion/test configuration, not source edits.
- Seed deterministic settings/catalog fixtures that exercise the real production component and keep provider actions local/safe.
- Capture the full visible viewport and targeted crops for sidebar, header, representative card, and every control family.
- Store reference, actual, and diff with descriptive names including page, theme, viewport, and scale.

## Measurement method

Produce both a pixel diff and a geometry/style audit:

- Align canvases without resizing. A size mismatch is an immediate failure.
- Record differing-pixel percentage and a thresholded diff that ignores only anti-aliasing noise (recommended per-channel tolerance 8/255).
- Record bounding boxes for rail, titlebar, content column, first heading, first card, and representative controls. Geometry must be measured in CSS pixels in DevTools and in screenshot pixels.
- Sample canvas, surface, border, primary/secondary text, accent, success/warning/error colors away from anti-aliased edges.
- Compare computed font family, size, weight, line height, and letter spacing.
- Compare scroll height and section start positions so compensating errors do not hide cumulative vertical drift.

Target after deterministic font/icon alignment: no unexplained region over 2×2 CSS px; thresholded differing pixels under 1% for a full viewport and under 0.5% for stable component crops. Anti-aliasing, subpixel font rasterization, and OS-native range/input differences may exceed raw pixel equality; every exception must be named with a crop and measured delta.

## Shared-shell acceptance

- The rail is exactly 256 px and the renderer Settings header exactly 56 px across General, Appearance, Notifications, Providers, and the modal background.
- The header respects platform-native Electron chrome, drag regions, and window-control safe areas; the implementation does not draw a fake native titlebar.
- Every page body is centered and capped at exactly 860 px, excluding its responsive gutters.
- Sidebar begins/ends at exact approved coordinates; content is offset by exactly the rail width with no hidden overlap.
- All navigation groups, labels, disabled states, extension pages, and active marker are present and derived from current app state.
- Search is in the approved location, opens with the existing shortcut, filters the current catalog, and reveals/focuses a chosen result.
- Back/Escape, URL history, root/server/project redirects, mobile menu, and focus restoration still work.
- Light and dark surfaces use approved semantic tokens; custom-theme fallback remains legible.
- No hardcoded “Engineer,” “Sync Active,” build number, or save state appears unless backed by live state.
- At 200% zoom and existing responsive-test widths, navigation remains reachable and content has no horizontal clipping. Current mobile navigation behavior is the acceptance baseline.

## General acceptance

- Breadcrumb, title, supporting copy, section labels, card borders, divided rows, and right-aligned controls match the approved General geometry.
- Every current General setting remains present, searchable, keyboard reachable, and persistent.
- Extension-contributed General sections still render.
- Timeline detail behavior and mobile-only titlebar behavior remain functional.
- No template-only workspace, telemetry, checkpoint, concurrency, cache, or reset behavior is presented as functional without a controller/backend owner.
- Light/dark captures use identical geometry; only approved theme tokens differ.

## Appearance acceptance

- Theme tiles/previews, accent treatment, typography groups, and content rhythm match the approved Appearance reference.
- System, Light, and Dark selection updates the real theme and persists through the existing theme context/storage.
- UI, code, and terminal font fields preserve values and update their previews.
- Unsupported OLED, vibrancy, accent, font-size, ligature, line-height, syntax-theme, density, sidebar, breadcrumb, and reset controls are absent or explicitly approved and implemented.
- Code preview uses the selected code font/theme, is non-interactive, and does not add keyboard stops.
- The dark-only top navigation seen in the source is either present in both themes by approval or absent in both; it may not vary accidentally.

## Notifications acceptance

- Agent, Permissions, and Errors notification switches read/write current persisted values.
- The three sound selectors retain None behavior, enable/disable coupling, preview-on-highlight, selection preview, and cleanup.
- Desktop delivery and permission handling continue through the existing platform/notification coordinator.
- Test buttons, if approved, produce a real safe test notification/sound; otherwise they are omitted, not simulated.
- Unsupported output device, volume, DND, signal-processing, and reset controls are absent unless implemented end-to-end.
- Each row's copy/control alignment matches the template and stacks cleanly at the existing OpenBots responsive breakpoints.

## Providers acceptance

- Connected and available lists come from live catalogs; names, accounts, badges, counts, and actions are not hardcoded.
- Connect launches the existing authentication flow for key, OAuth, external, remote, and console cases.
- Disconnect, account activation/removal, console grouping, and first-connection model selection still work.
- Provider filtering, if added, is case-insensitive, keyboard accessible, and announces empty results.
- Provider icons preserve brand identity while matching approved well size/alignment.
- Sample telemetry, failover, encryption guarantees, latency/quota, generic Test/Manage, and reset actions do not appear without real sources/contracts.
- The dark capture must not retain the unexplained global dimming found in the supplied standalone dark screenshot unless explicitly approved.

## Custom-provider modal acceptance

- Dialog width is 620 px max, fits within 92 vh, scrolls internally, traps focus, closes with Escape/close/Cancel, and restores focus to its opener.
- Provider ID, name, base URL, API key/env reference, repeatable model rows, and repeatable header rows remain supported and validated.
- Duplicate model/header, required-field, existing-provider, provider-ID-format, and URL errors remain visible and screen-reader associated.
- Secrets are not exposed in screenshots/logs and visibility behavior, if shown, is intentional.
- Only OpenAI-compatible custom providers are offered until other protocols are supported.
- Ping, auto-fetch, context limit, connection verification, and Retest are absent until real implementations exist.
- Because V2 custom saving currently reports unavailable, the dialog must communicate that honestly; it must never display a false Connected success.
- Backdrop blur/dim, dialog border/shadow, field heights, tags/rows, and footer alignment match the approved light/dark captures.

## Functional regression checklist

- Settings routes parse and serialize correctly for root, server, and project views.
- Multiple-server gating and unavailable-server redirects remain correct.
- Settings search, shortcut activation, result reveal, and query clearing work.
- Escape closes/backs out in the same priority order and does not escape an active dialog incorrectly.
- Extension settings pages and General sections remain reachable.
- All visible copy is i18n-backed and long-string layout is reviewed.
- Loading, empty, disabled, error, validation, and pending states have visual coverage.
- Focus rings, tab order, screen-reader names, contrast, reduced motion, and 200% zoom pass.

## Verification commands for the later implementation

- Focused iteration: run `bun typecheck` from `packages/app`.
- Canonical repository verification: run `bun run check` from the repository root.
- Before adding/changing tests, read the matching `.openbots/skills` test skill. Electron visual work will likely involve the existing app E2E/settings screenshot coverage and must follow its instructions.
- If public Protocol or Server `HttpApi` changes, run `bun run generate` from `packages/client`.

## Approval status

All design-decision gates are resolved:

- full-width 56 px renderer header with the 256 px sidebar below;
- one Add Custom Provider action in the Providers page header;
- dark Providers dimming treated as a capture artifact;
- deterministic two-connected-provider visual fixture with live production data;
- Appearance top tabs omitted in both themes.

No unresolved design contradiction blocks General implementation. Any exception found during native Electron comparison must be measured and reported rather than silently normalized.

After implementation, sign-off requires paired Electron screenshots and a written exception list with measured deltas. “Build passes” or “looks close” is not acceptance.
