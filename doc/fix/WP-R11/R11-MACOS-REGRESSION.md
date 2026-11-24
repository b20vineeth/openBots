# WP-R11 — macOS regression

## Status: BLOCKED

No macOS host is available to this workspace. macOS verification was not executed; Windows results are not
substituted for it, and no cross-platform readiness is claimed.

## Required host

- macOS 14 or later, Apple silicon or Intel.
- Xcode command-line tools and a matching Node.js/Bun pair.
- Electron 44.9.1 dependencies installed with the project lockfile.
- A loopback-only test profile and controlled temporary projects.

## Required commands

Run from the package directories on the macOS host:

```bash
# repository
bun install --frozen-lockfile
bun run check

# focused runtime
cd packages/app && bun test --conditions=solid --isolate src/composer src/session/timeline
cd ../core && bun test test/location-layer.test.ts src/scheduler/model.test.ts
cd ../protocol && bun test
cd ../plugin-browser && bun test

# production renderer + Electron
cd ../desktop
node node_modules/electron-vite/bin/electron-vite.js build
bunx playwright test --config e2e/lifecycle/playwright.config.ts
bunx playwright test --config e2e/settings/playwright.config.ts
bunx playwright test --config e2e/plan/playwright.config.ts
bunx playwright test --config e2e/file-activity/playwright.config.ts
bunx playwright test --config e2e/browser-app/playwright.config.ts
bunx playwright test --config e2e/quote/playwright.config.ts
```

## Checklist

- [ ] Application launches, splash and OpenBots branding appear.
- [ ] Node/Bun/Electron native module loading succeeds.
- [ ] Provider and model discovery works; connected providers appear.
- [ ] External CLI provider discovery does not advertise unsupported models.
- [ ] Window controls and title bar behave natively.
- [ ] Font sizes in the composer, sidebar and model selector remain compact.
- [ ] Filesystem paths, symlinks and case-insensitive comparisons are enforced.
- [ ] Project-folder requirement and project-scoped authorization hold.
- [ ] Extension permission grants/revocations are enforced.
- [ ] macOS sandbox isolation is enforced; if unavailable, fail-closed behaviour is observed and recorded.
- [ ] Browser automation, popups, tabs and both screenshot kinds work.
- [ ] Background scheduler and desktop notifications work.
- [ ] Language-server lifecycle (JDT LS) completes.
- [ ] DOCX/XLSX/PDF/PPTX generation and reopening work.
- [ ] Application shutdown releases the backend and port.

## Known cross-platform risks to check

- Node ESM and Rolldown/runtime differences reported in earlier work.
- External CLI provider model identifiers and capability detection.
- macOS sandbox mechanism availability and fail-closed behaviour.
- Notification permission and window-focus behaviour.

## Decision impact

Until this checklist is executed on macOS, WP-R11 remains **NOT READY** and the macOS row in the feature matrix
remains **BLOCKED**.
