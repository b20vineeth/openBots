# OpenBots Branding Migration and Startup Screen Correction

**Repository:** `D:\app\proj\opencode-dev`
**Scope:** Desktop editor startup, loading, connection, recovery and error surfaces, plus the shared brand assets they render.
**Status:** Implemented and verified in development and in an unpacked packaged Windows build. No commit or push was made.

Related earlier analysis lives in [doc/rebranding](../rebranding).

---

## 1. Root cause

Three independent defects produced the legacy branding and the confusing startup failure.

**1.1 Startup surfaces rendered legacy OpenCode SVG art.** The desktop loading overlay, first-launch reveal, error state and the app-level error/connect screens all resolved their logo from `@openbots/ui/logo` and `@openbots/ui/wordmark`, which export the legacy OpenCode artwork (`Splash` draws the `0 0 80 100` mark, `Wordmark` the `0 0 720 129` wordmark, `Logo`/`Mark` the OpenCode block glyph). The first-launch screen additionally ran an SVG outline *self-drawing* animation over the legacy wordmark (`first-launch-wordmark-draw`), which is the "legacy OpenCode wordmark" in the report.

**1.2 Legacy brand references survived outside the components.** `packages/desktop/src/renderer/index.html` linked `./favicon-v3.svg` (the legacy glyph) and `./social-share.png`; `packages/app/index.html` and `packages/app/manifest.json` were titled `OpenCode`; both notification platforms hardcoded `https://opencode.ai/favicon-96x96-v3.png`; the shared `Favicon` component set `apple-mobile-web-app-title` to `OpenCode`; the Linux metainfo generator emitted `OpenCode` as the product name; and 63 locale bundles still contained `OpenCode` in the desktop menu, recovery dialog, connect-screen and settings strings whose English source (`desktop-native.ts`, `en.ts`) had already moved to `OpenBots`.

**1.3 `ENOENT: Could not change directory to .../packages/no-such-cli` (separate from branding).** In an unpackaged run the sidecar is launched from the CLI package named by `OPENCODE_DESKTOP_CLI_DEV`. That override was used unvalidated: `bun run --cwd <path>` was spawned with a path that does not exist, so the child died with a bare "could not change directory" message. The failure crossed IPC as an encoded Effect cause, and the renderer flattened it to a wrapper, so the recovery screen showed no actionable text. Fixed by validating the override in the main process before spawning (see §5).

**1.4 Interrupted-turn regression, repaired.** `DesktopApp`'s `servers` memo evaluated `initializationData(sidecar)` eagerly and threw while the failure state was active, which replaced the branded recovery screen with the generic error page. The memo is now guarded by `if (failure()) return []`.

---

## 2. Changed files

Shared brand (new surface):

| File | Change |
|---|---|
| [brand.tsx](../../packages/openbots/ui/src/components/brand.tsx) | **New** `BrandLockup` with `icon`, `lockup`, `compact`, `splash` and `error` variants, accessible labelling and caller sizing |
| [assets/brand/openbots-icon.png](../../packages/openbots/ui/src/assets/brand/openbots-icon.png) | **New** bundled 1024×1024 OpenBots icon (resample of the tracked master, no invented art) |
| [packages/openbots/ui/package.json](../../packages/openbots/ui/package.json) | Publishes `src/assets/brand/*` |
| [favicon.tsx](../../packages/openbots/ui/src/components/favicon.tsx) | `apple-mobile-web-app-title` → `OpenBots Editor` |

Desktop startup and diagnostics:

| File | Change |
|---|---|
| [splash.tsx](../../packages/desktop/src/renderer/startup/splash.tsx) | Loading, first-launch and failure states render `BrandLockup`; first-launch fade-in replaces the outline draw; failure screen gains a summary, a details disclosure and keeps Retry / Export logs |
| [splash.css](../../packages/desktop/src/renderer/startup/splash.css) | `startup-brand-fade-in` (transform + opacity only, no layout shift) with a reduced-motion fallback |
| [desktop-app.tsx](../../packages/desktop/src/renderer/desktop-app.tsx) | `describeStartupFailure` walks and renders the cause chain, redacts credentials, and the `servers` memo no longer throws under the failure state |
| [index.html](../../packages/desktop/src/renderer/index.html) | Removed the legacy SVG favicon and social-share links |
| [notifications.ts](../../packages/desktop/src/renderer/platform/notifications.ts) | Notification icon resolves to the bundled favicon instead of a remote OpenCode URL |
| [desktop-cli.ts](../../packages/desktop/src/main/service/desktop-cli.ts) | Validates `OPENCODE_DESKTOP_CLI_DEV` and fails with an actionable message |
| [copy-metainfo.ts](../../packages/desktop/scripts/copy-metainfo.ts) | Linux metainfo product name and description → OpenBots Editor |

App surfaces:

| File | Change |
|---|---|
| [index.html](../../packages/app/index.html), [manifest.json](../../packages/app/manifest.json) | Document title, PWA `name` / `short_name` |
| `packages/app/public/{apple-touch-icon-v3,apple-touch-icon,web-app-manifest-192x192,web-app-manifest-512x512}.png` | Real OpenBots robot rasters (were 48–56 byte placeholders) |
| [new-session/wordmark.tsx](../../packages/app/src/new-session/wordmark.tsx) | New-session watermark uses `BrandLockup` |
| [runtime/extension/side-region.tsx](../../packages/app/src/runtime/extension/side-region.tsx) | Empty-state mark uses `BrandLockup` |
| [servers/connect/screen.tsx](../../packages/app/src/servers/connect/screen.tsx), [screen.css](../../packages/app/src/servers/connect/screen.css) | Connect screen uses the `lockup` variant and the `role="img"`/`aria-label="OpenCode"` wrapper is gone |
| [shell/errors/error.tsx](../../packages/app/src/shell/errors/error.tsx) | Fatal error page uses the `error` variant |
| [runtime/platform/web.ts](../../packages/app/src/runtime/platform/web.ts) | Web notification icon resolves locally |
| `packages/app/src/runtime/i18n/*.ts` (63 bundles) | Brand tokens corrected for desktop menu, recovery, connect-screen, settings and error-report strings; `startup.error.showDetails` / `.hideDetails` added to `en.ts` |

---

## 3. Branding asset inventory

| Asset | Path | Role |
|---|---|---|
| Master robot icon (1024²) | [packages/desktop/icons/openbots-icon-master.png](../../packages/desktop/icons/openbots-icon-master.png) | Tracked source of truth for every raster resample |
| Bundled renderer icon | [packages/openbots/ui/src/assets/brand/openbots-icon.png](../../packages/openbots/ui/src/assets/brand/openbots-icon.png) | Rendered by `BrandLockup` (hashes to `openbots-icon-DuMk1HlI.png` in the build) |
| Packaged app icons | `packages/desktop/icons/{dev,beta,prod}`, `resources/icons/*` | Window, taskbar and Installer artwork |
| Native splash | `packages/desktop/src/main/windows/splash.ts` + `logo-asset.ts` | Already robot-based; unchanged |
| Renderer favicons | `packages/app/public/favicon-96x96-v3.png`, `favicon-v3.ico`, `apple-touch-icon-v3.png`, `web-app-manifest-*.png` | Served by the desktop renderer and the web app |

`BrandLockup` variants: `icon` (32px), `lockup` (icon + "OpenBots"), `compact` (16px inline), `splash` (64px, centered column, used by loading and first launch), `error` (64px, used by the failure and fatal error screens). The icon carries the accessible name when no text is rendered and becomes decorative when the lockup renders text, so screen readers announce the product name once.

---

## 4. Replaced legacy assets

- Legacy OpenCode wordmark and splash SVGs (viewBoxes `0 0 720 129`, `0 0 234 42`, `0 0 80 100`) are no longer rendered on any startup surface: every captured state reports `legacySvgCount: 0`.
- The first-launch outline-drawing animation (`first-launch-wordmark-draw`) is replaced by a 420 ms brand fade-in that only animates opacity and transform, with `prefers-reduced-motion` support.
- `./favicon-v3.svg` and `social-share.png` links were removed from the desktop renderer HTML, so the packaged renderer no longer references the legacy glyph.
- Remote `https://opencode.ai/...` notification icons were replaced by the bundled favicon on both desktop and web.
- `OpenCode` titles/labels were replaced in the app and desktop HTML titles, the PWA manifest, the shared favicon meta, and the Linux metainfo generator.
- Brand tokens were corrected in 63 locale bundles (desktop menu, recovery dialogs, connect-screen invalid-input hints, settings copy, error-report prompt). Manufacturer names, provider names and CLI literals were deliberately left alone (see §9).

---

## 5. Startup diagnostic improvements

- **Validated CLI override.** `DesktopCli.resolve` now stats `OPENCODE_DESKTOP_CLI_DEV` before spawning and fails with `OPENCODE_DESKTOP_CLI_DEV is not a directory: <path>. Point it at the CLI package (for example <repo>/packages/cli) or unset it to launch the bundled CLI.` instead of a child-process ENOENT.
- **Cause chain preserved.** `describeStartupFailure` walks up to six cause links across `Error` instances and the encoded plain objects that cross IPC (`{_tag, message, defect|cause}`), so the real cause is not swallowed by the wrapper.
- **Readable summary plus details.** The screen shows a short summary (the first segment that is not a layer-only wrapper, falling back to the innermost segment) with the full chain behind a `Show details` / `Hide details` disclosure.
- **Secret redaction.** `password|token|secret|api_key|authorization` values and `user:pass@` URL credentials are redacted before the text is displayed, copied or logged.
- **Recovery actions preserved.** Retry and Export logs are unchanged, and the renderer still records a fatal-error diagnostic with platform metadata.

---

## 6. Test results

Type checks (`bun check`, i.e. the package's local check):

| Package | Result |
|---|---|
| `packages/openbots/ui` | clean |
| `packages/app` | clean — "No type errors in 1,611 files" |
| `packages/desktop` | clean |

Focused tests:

| Command | Result |
|---|---|
| `packages/desktop` `bun test` (startup splash, initialization, html) | pass |
| `packages/app` `bun test src/runtime/i18n src/new-session` | 18 pass, 3 pre-existing failures in files this change does not touch: `language.test.ts` imports a `localizedListParts` export that does not exist, and two `.tsx` test files fail to load with `SyntaxError: Export named 'jsxDEV' not found in ... solid-js` |

Builds:

| Command | Result |
|---|---|
| `bunx electron-vite build` (desktop) | pass |
| `electron-builder --win --dir` | pass, exit 0 → `packages/desktop/dist/win-unpacked/OpenBots Editor Dev.exe` |
| `bun run build` / `bun run prebuild` | **cannot run in this environment** — the npm `prebuild` hook downloads the CLI and requires `OPENCODE_CLI_DIST`; the build was produced with `electron-vite build` and `electron-builder` directly |

Packaged-artifact inspection (unpacked dev build):

- Executable is `OpenBots Editor Dev.exe`; window title reports `OpenBots Editor`.
- `resources/app.asar` contains `<title>OpenBots Editor</title>`, the `openbots-icon-*.png` renderer asset and the `favicon-96x96-v3` / `apple-touch-icon-v3` references.
- The legacy wordmark viewBox and the legacy glyph path data (`M320 224V352H192V224H320Z`) are absent from the asar.

---

## 7. Screenshot verification (real Electron)

Captured from the desktop renderer through the debugger in a real Electron run ([doc/startup](.)):

| State | File |
|---|---|
| Native splash | [branding-00-native-splash.png](branding-00-native-splash.png) |
| Loading, light | [branding-01-loading-light.png](branding-01-loading-light.png) |
| Loading, dark | [branding-02-loading-dark.png](branding-02-loading-dark.png) |
| First launch reveal | [branding-03-first-launch.png](branding-03-first-launch.png) |
| Startup failure | [branding-05-startup-failure.png](branding-05-startup-failure.png) |
| Startup failure, details expanded | [branding-06-startup-failure-details.png](branding-06-startup-failure-details.png) |
| Reduced motion | [branding-07-loading-reduced-motion.png](branding-07-loading-reduced-motion.png) |
| 100% / 125% / 150% scaling | [branding-08](branding-08-loading-scale-100.png), [branding-09](branding-09-loading-scale-125.png), [branding-10](branding-10-loading-scale-150.png) |
| Packaged first launch (unpacked build) | [branding-11-packaged-first-launch.png](branding-11-packaged-first-launch.png) |
| Packaged startup failure (unpacked build) | [branding-12-packaged-failure.png](branding-12-packaged-failure.png) |

Every captured state reports `title: "OpenBots Editor"`, `legacySvgCount: 0`, a loaded robot asset (`oc://renderer/assets/openbots-icon-*.png`) and 200 responses for all three favicon links. The failure capture shows the robot, `Couldn't start OpenBots Editor`, the actionable `OPENCODE_DESKTOP_CLI_DEV is not a directory: …` summary, the disclosure and both recovery actions.

The packaged captures are OS-level window screenshots of the unpacked build (the first-launch reveal and the branded failure screen). Reduced motion, display scaling and connection states were captured in the development renderer, which is the same code the packaged renderer runs.

Packaged renderer state, read over CDP from a live `dist/win-unpacked` run (`--remote-debugging-port`, isolated test root):

```json
{
  "title": "OpenBots Editor",
  "bodyText": "OpenBots Editor",
  "components": ["startup-overlay", "first-launch-splash", "brand-lockup", "dialog-stack"],
  "legacySvgCount": 0,
  "lockups": [
    {
      "variant": "splash",
      "text": "OpenBots Editor",
      "loaded": true,
      "src": "oc://renderer/assets/openbots-icon-DuMk1HlI.png"
    }
  ],
  "favicons": ["./favicon-96x96-v3.png", "./favicon-v3.ico", "./apple-touch-icon-v3.png"]
}
```

That run also confirms the packaged renderer serves the bundled robot asset over `oc://` and carries no legacy brand SVG.

---

## 8. Remaining legacy references

Compatibility identifiers kept on purpose: `OPENCODE_*` environment variables, the `oc://` renderer protocol, `ai.opencode.desktop.*` app IDs, the bundled `resources/opencode-cli.exe` binary name, `opencode` command literals in connect-screen hints, and the `opencode` RPM package name.

Deliberately unchanged, with reasons:

| Reference | Reason |
|---|---|
| `settings.about.trademark` — "OpenCode is a registered trademark of Anomaly Innovations, Inc." | Legal attribution; must not be rewritten |
| Provider and catalog names (`OpenCode Console`, `OpenCode Go`, `opencode-logo.tsx`, `dialog.model.unpaid.freeModels.title`, `command.provider.connect.description`) | These name a real, external service rather than this application's branding |
| `server.row.incompatible` / `server.status.incompatible` — "This server is running OpenCode {{version}} … upgrade to OpenCode V2" | Server software/version compatibility wording; renaming would invent a version label, so it needs a product decision |
| `packages/openbots/ui/src/assets/favicon/*` (SVG, PNG and ICO glyph set) | Still the legacy OpenCode glyph. It is referenced by the console web app (`@openbots/ui/favicon`) and the docs sites (`packages/web/astro.config.mjs`, `services/www` DocsLayout) through their `public/` links. Replacing it properly needs an approved *vector* robot asset — regenerating the SVGs by tracing would invent artwork, which the brief forbids |
| `packages/app/public/favicon-v3.svg`, `social-share.png`, `social-share-zen.png` | Unreferenced by the editor now; left in place because the same paths are shared with other surfaces |

---

## 9. Known limitations

1. **Packaged startup did not reach the workspace in this environment.** The unpacked dev build starts the bundled `opencode-cli.exe` (`serve --service`) repeatedly and the sidecar never becomes ready, so the app stalls on the branded first-launch/loading screens and, in an earlier instance, settled on the branded failure screen with `An error occurred in Effect.tryPromise` as the summary. That capture predates the summary rule change in §5 (which now skips layer-only wrapper segments); the packaged failure screen was not re-observed after the change because the packaged app exits on its own once startup fails, and the rule change itself is verified in the development renderer on the actionable `OPENCODE_DESKTOP_CLI_DEV` chain. This is a packaged-runtime/CLI staging issue in this worktree, not a branding regression; the packaged workspace screen remains unverified.
2. **No installer or production package was built.** Only `electron-builder --win --dir` was run, and `bun run prebuild` (which downloads or copies the production CLI) is blocked here, so this does not verify a signed NSIS installer or production channel artwork.
3. **Packaged captures are OS window screenshots,** not CDP-driven renderer captures.
4. **Reduced-motion, scaling and connect-screen captures come from the development renderer,** not from the packaged build.
5. **Reduced-motion capture artifact:** the first reduced-motion capture showed a blank icon because the frame was grabbed before the decoded raster was painted. Computed styles under emulated reduced motion confirm `opacity: 1` and a 64×64 layout box, and the recapture with a settle delay shows the icon; no product defect.
6. **Locale copy is a token-level correction.** Non-English strings keep their existing translations with the brand token swapped; they were not re-translated.

---

## 10. Rollback instructions

All changes are uncommitted, so rollback is local and reversible:

```bash
# Inspect what this change touches
git status --porcelain
git diff --stat

# Revert tracked files (includes the 63 locale bundles and the app/desktop sources)
git restore packages/app packages/desktop packages/openbots/ui

# Remove the two new additions
rm packages/openbots/ui/src/components/brand.tsx
rm -rf packages/openbots/ui/src/assets/brand
```

Notes:

- `packages/app/public/*.png` and `packages/openbots/ui/package.json` revert with the same `git restore`.
- No database schema, persistence layer, provider, MCP or session behaviour was touched, so no data migration is involved.
- `packages/desktop/dist/win-unpacked` and `packages/desktop/out` are build outputs; deleting them is safe.
- Verification artifacts under `doc/startup/` and scripts under `.tmp/` are untracked and can be deleted freely.
