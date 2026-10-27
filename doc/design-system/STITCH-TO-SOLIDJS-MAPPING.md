# Stitch-to-SolidJS Mapping

This document maps the audited HTML prototypes onto the current SolidJS Settings implementation. It is a plan, not authorization to modify production UI.

## Binding visual decisions

- Desktop sidebar: 256 px.
- Renderer Settings header: 56 px, positioned within and respecting native Electron window chrome/safe areas.
- Centered page content: 860 px maximum width.
- Navigation: actual OpenBots groups/routes/dynamic availability; no template-only routes.
- Page bodies: corresponding Stitch HTML/CSS is authoritative after shell normalization.
- Light/Dark: identical navigation structure and geometry.
- Unsupported prototype controls: omit rather than simulate.
- Narrow screens: preserve the existing responsive navigation and behavior.
- Header geometry: the 56 px renderer header spans both columns; the 256 px sidebar starts below it.
- Providers: one Add Custom Provider action in the page header; two-provider visual fixture; live production data.
- Dark Providers: no unexplained dimming overlay.
- Appearance: no Editor/Interface/Extensions/System tabs in either theme.

## Route and ownership map

| Stitch screen | Active route/view | Current owner | State/controller to preserve |
| --- | --- | --- | --- |
| General | `/settings`, root tab `general` | `packages/app/src/settings/general/general.tsx` | `useSettings()` general actions; shell controller; timeline detail; language; extension-contributed settings |
| Appearance | `/settings?tab=appearance` | `packages/app/src/settings/appearance/appearance.tsx` | `createAppearanceSettingsController()`, theme context/storage, UI/code/terminal font persistence |
| Notifications | `/settings?tab=notifications` | `packages/app/src/settings/notifications/notifications.tsx` | notification booleans; `createSoundSettingsController()`; real sound preview and persisted sound IDs |
| AI Providers | `/settings?tab=providers` when a single server is available; server-scoped equivalents also exist | `packages/app/src/settings/providers/providers.tsx` | provider/integration catalogs, accounts, disconnect/activate/remove operations, server/location scope |
| Provider connection | Dialog launched by Providers Connect/Add | `packages/app/src/providers/connect/dialog.tsx` and `controller.ts` | key/OAuth/external methods, polling/cancel/retry, remote-server notice, account support, model selection |
| Custom provider | Custom branch of provider dialog | `packages/app/src/providers/credentials/dialog.tsx` and `form.ts` | provider ID/name/base URL/API key/models/headers validation; currently blocked from saving because V2 lacks arbitrary config/credential APIs |
| Shared shell/search | All Settings views | `packages/app/src/settings/shell.tsx`, `navigation.tsx`, `surface.tsx`, `search*.tsx`, `settings.css` | URL parsing, back/close, search reveal, keyboard focus/Escape, server/project redirects, extension pages, mobile navigation |

`packages/app/src/settings/route.ts` is the route contract. Template labels must not be used to rename route values. The app supports root, server, project, and extension settings views; the Stitch HTML models only one root-level static page.

## Shared implementation architecture

Preserve the template DOM in a Settings-specific visual layer, but bind its controls to current state. A practical structure is:

1. `SettingsScreen` retains routing, redirect, focus, Escape, error-boundary, server/location, extension, and search ownership.
2. `SettingsNavigation` is restyled/restructured to a 256 px desktop rail and 56 px renderer header while keeping the same Tabs behavior, disabled states, prefetch, mobile navigation, dynamic groups, and Electron safe-area ownership.
3. A Settings-only primitive layer implements the approved HTML silhouettes: page header, section heading, divided group, row, switch, select, segmented control, button, input, badge, and dialog. Accessible behavior may remain Kobalte-backed, but default library markup/style must not leak visually.
4. Each page ports the matching Stitch hierarchy and class semantics, then binds current values/actions. Unsupported sample controls are omitted or explicitly disabled only after approval.
5. Keep all visible strings behind existing/new English i18n keys. Do not paste prototype English directly into production JSX.

The existing Settings-specific controls in `packages/app/src/settings/components` are closer to the intended visual isolation than raw `@openbots/ui` controls, but they still require audit against the approved HTML. Existing components can be reused only when their rendered DOM and appearance match; component reuse is not a higher priority than fidelity.

## Shared shell mapping

| Stitch element | SolidJS integration |
| --- | --- |
| Fixed sidebar and grouped links | Render `SettingsNavGroup[]` from `RootSettings` in the 256 px desktop rail; keep disabled and prefetch callbacks. Do not hardcode template-only destinations. |
| Renderer header | Span the full renderer width at 56 px without recreating native Electron window chrome. Preserve platform drag/window-control safe areas; the sidebar starts below it. |
| Back to Chat | Existing `surface.close()`/`surface.back()` behavior in `SettingsNavigation`. |
| Settings search | Existing `SettingsSearch`, search index/catalog, keyboard activation, reveal target, and query clearing. Visual position follows approved shell. |
| Active item | Existing vertical Tabs selection and URL state; reproduce selected fill, icon/text colors, and marker from HTML. |
| Breadcrumb/titlebar | Derive from current view/server/project, not sample “Preferences” text alone. Keep desktop window chrome owned by Electron. |
| Saved locally/sync/build badges | Render only when backed by real state. Static sample status must not imply persistence or sync that does not exist. |
| User/engine footer | Bind to available workspace/server identity or omit; never hardcode Engineer/Sync Active. |
| Content column | Center each page body at `max-width: 860px` within the available content area. |
| Mobile behavior | Preserve the current mobile menu and breakpoints until an approved Stitch narrow layout exists. |

## General mapping

The current General screen contains Language, workspace destination, tab layout, terminal placement, auto-approve permissions, custom agents, turn diffs, follow-up behavior, timeline detail, mobile titlebar position, and extension sections. The Stitch screen instead depicts restore sessions, workspace directory, telemetry, checkpoint/diff engine internals, concurrency, global shortcut, cache storage, and reset.

Implementation rules:

- Preserve every currently supported General setting and extension section even where no Stitch row exists.
- Use the Stitch row/group/card geometry to present the real set of controls; do not invent persistence for sample-only controls.
- Map the existing timeline detail control to the closest “Timeline & Checkpoints” visual group without claiming unsupported checkpoint storage or branch modes.
- Retain the mobile-only titlebar setting and responsive media condition.
- Preserve settings search targets and `data-action` hooks used by existing tests/automation.
- Do not implement Reset Environment Cache, workspace browsing, concurrency, or auto-restore until a current controller/backend owner is identified.

## Appearance mapping

Current functionality supports color scheme (system/light/dark), OpenBots theme selection, and UI/code/terminal font families. The Stitch page depicts additional accent, vibrancy, font size, ligatures, line height, syntax theme, density, sidebar mode, breadcrumbs, code preview, sync-with-system, and reset behaviors.

Implementation rules:

- Bind the three real scheme options and real theme selection through `createAppearanceSettingsController()` and theme storage.
- Preserve `onMount(() => theme.setTheme("openbots"))` behavior unless separately approved; audit it because opening Appearance currently mutates theme family.
- Preserve UI, code, and terminal font input values and CSS previews.
- Theme preview cards may represent System, OpenBots Light, and OpenBots Dark. OLED Contrast is unsupported and must not become a fake option.
- Accent, vibrancy, font-size, ligature, line-height, density, sidebar-mode, breadcrumb, and reset controls need product/controller decisions before implementation.
- The code preview can be a non-interactive visual specimen, but it must use current theme/font values and be excluded from the accessibility tab order.

## Notifications mapping

The first six template controls map cleanly:

| Template control | Current behavior |
| --- | --- |
| Agent desktop notification | `settings.notifications.agent()` / `setAgent()` |
| Permission desktop notification | `settings.notifications.permissions()` / `setPermissions()` |
| Error desktop notification | `settings.notifications.errors()` / `setErrors()` |
| Agent sound | `sounds.agent` |
| Permission sound | `sounds.permissions` |
| Error sound | `sounds.errors` |

The existing sound controller already handles None, enable/disable, preview-on-highlight, selection, and preview cancellation; preserve it. The template's audio output device, volume, DND, signal-processing telemetry, reset, and test notification do not have owners in this page and must not be simulated as functional. Desktop notification delivery remains owned by `packages/desktop/src/renderer/platform/notifications.ts` and shell notification coordination; visual work must not bypass permission/platform behavior.

## Provider mapping

The Providers page must remain catalog-driven. Never hardcode OpenAI, Anthropic, counts, latency, quota, models, status, encryption, or catalog membership from Stitch.

- Connected list: bind `displayed()`/available provider data, provider accounts, console grouping, connection type, disconnect, activate, and remove actions.
- Available list: keep `popular()` ordering/notes and launch `DialogConnectProvider` through `connect(providerID)`.
- Search/filter: may be added visually, but must filter the live catalog and remain keyboard accessible.
- Test and Manage buttons exist in the prototype but have no generic current provider contract. Do not add them as inert or misleading actions.
- Telemetry cards (latency/quota/key vault), failover state, “Hardware Bound,” and reset defaults are not supported page data. Omit pending product approval or connect to a real source in a separate scoped change.
- Provider identity uses the app's provider icon catalog inside the Stitch icon-well dimensions.
- Preserve single-server gating and server/location scoping from `SettingsScreen`; the template's flat global page cannot replace it.

## Custom-provider dialog mapping

Current supported form data is narrower than Stitch:

| Stitch field/action | Current support | Plan |
| --- | --- | --- |
| Provider Name | Yes | Map to `name`; keep separate required provider ID even though template omits it |
| Provider ID | Yes, required | Add in the Stitch form geometry; do not derive silently from name |
| Base URL | Yes, HTTP(S) validation | Direct mapping |
| API key or `{env:NAME}` | Yes | Direct mapping; preserve env parsing and secret handling |
| Models | Yes, ID and display name rows | Preserve repeatable rows and validation; tags are presentation only |
| Custom headers | Yes, repeatable key/value rows | Preserve duplicates/required validation; do not reduce to unchecked JSON text |
| Protocol tabs | No; current custom provider is OpenAI-compatible | Show only OpenAI-compatible or label it as fixed; never add unsupported Anthropic/Ollama/Custom REST behavior |
| Ping/Retest/verified latency | No generic API | Omit until implemented end-to-end |
| Auto-fetch models | No | Omit |
| Context window limit | Not in form | Omit unless schema/controller work is separately approved |
| Save & Connect | Save currently deliberately throws “unavailable” under V2 | Keep honest disabled/error state; do not imply success |

Existing provider authentication is broader than this custom form: key, OAuth, external methods, browser launch/fallback, polling, cancellation, code completion, remote auth notices, account management, and first-connection model selection. The Stitch modal must not replace `DialogConnectProvider` wholesale; it should style only the custom-provider branch unless a later design covers every authentication state.

## Interaction and accessibility requirements

- Preserve current keyboard navigation, focus return, Escape handling, modal focus trap, and URL/history behavior.
- Use semantic `button`, `input`, `select`/listbox, switch, dialog, heading, and navigation roles. Prototype `<a href="#">` links are not production navigation.
- Preserve disabled, pending, error, empty, loading, and validation states even though Stitch omits most of them.
- Do not introduce Suspense flashes. Follow the package rule to guard async reads and keep cached data visible.
- Support reduced motion and high zoom. Decorative status pulses must stop under `prefers-reduced-motion`.
- Maintain localization: source strings use i18n keys; layouts must tolerate longer labels.
- Preserve existing Settings search indexing and reveal targets after DOM changes.

## Implementation order and dependencies

1. Add/adjust semantic Settings tokens for both built-in themes and custom-theme fallback.
2. Implement the finalized 256/56/860 shared shell without changing page behavior; verify all root/server/project/extension routes and native Electron safe areas.
3. Use the approved page-specific resolutions: one Providers header action, two-provider comparison fixture, no dark overlay, and no Appearance top tabs.
4. Port General's approved geometry around current controls.
5. Port Appearance and its previews around current theme/font state.
6. Port Notifications around current notification/sound controllers.
7. Port Providers around live catalogs and existing connection dialogs.
8. Style the custom-provider branch, retaining current validation and explicit unavailability.
9. Run functional and Electron visual regression. Remove legacy visual code only after every consumer is accounted for.

No public Protocol or Server `HttpApi` change is planned. If later implementation adds one, run `bun run generate` from `packages/client` and never edit generated clients directly.

## Risk register

- **High:** treating prototype data/status as live provider state.
- **High:** flattening server/project/location scoping into a static root page.
- **High:** losing OAuth/key/external authentication states by replacing the provider dialog wholesale.
- **High:** deleting legacy UI before nested Settings and extension consumers migrate.
- **Medium:** CDN font/icon metrics differ from bundled Electron rendering.
- **Medium:** current dirty worktree already contains Settings/theme changes; future implementation must reconcile rather than overwrite them.
- **Medium:** inconsistent source shells encourage page-specific CSS forks; the binding 256/56/860 shell must remain the only shell implementation.
- **Medium:** no Stitch narrow-window design exists; retaining the current responsive navigation avoids regression, but page-body localization overflow still needs verification.
- **Low:** folder misspelling causes tooling/glob omissions if code expects `appearance_*`.
