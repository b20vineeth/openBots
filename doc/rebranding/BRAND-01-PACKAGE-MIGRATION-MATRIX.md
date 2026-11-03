# BRAND-01: Workspace Package Migration Matrix

**Repository:** `D:\app\proj\openbots-dev`  
**Date:** 2026-10-26  
**Total Workspace Packages:** 42  
**Already Migrated to `@openbots/*`:** 3  
**Remaining `@openbots/*` Packages:** 39  

---

## 1. Migration Matrix Table

| Relative Path | Existing Package Name | Target Package Name | Current Status | Internal Dependencies | Build / Typecheck Script | Migration Risk |
|---|---|---|---|---|---|---|
| `packages/client` | `@openbots/client` | `@openbots/client` | **MIGRATED** | `@openbots/util`, `@openbots/protocol` | `bun check --no-script` | None |
| `packages/openbots/ui` | `@openbots/ui` | `@openbots/ui` | **MIGRATED** | None | `bun check --no-script` | None |
| `packages/util` | `@openbots/util` | `@openbots/util` | **MIGRATED** | None | `bun check --no-script` | None |
| `packages/schema` | `@openbots/schema` | `@openbots/schema` | Pending | None | `bun check --no-script` | **High** (1105 imports) |
| `packages/protocol` | `@openbots/protocol` | `@openbots/protocol` | Pending | `@openbots/schema` | `bun check --no-script` | **High** (91 imports) |
| `packages/ai` | `@openbots/ai` | `@openbots/ai` | Pending | `@openbots/schema` | `bun check --no-script` | **High** (972 imports) |
| `packages/core` | `@openbots/core` | `@openbots/core` | Pending | `@openbots/schema`, `@openbots/ai`, `@openbots/util` | `bun check --no-script` | **Critical** (2250 imports) |
| `packages/plugin` | `@openbots/plugin` | `@openbots/plugin` | Pending | `@openbots/core`, `@openbots/schema` | `bun check --no-script` | **High** (362 imports) |
| `packages/sdk` | `@openbots/sdk` | `@openbots/sdk` | Pending | `@openbots/client`, `@openbots/core`, `@openbots/server` | `bun check --no-script` | **High** |
| `packages/server` | `@openbots/server` | `@openbots/server` | Pending | `@openbots/core`, `@openbots/protocol` | `bun check --no-script` | **High** |
| `packages/session-ui` | `@openbots/session-ui` | `@openbots/session-ui` | Pending | `@openbots/ui`, `@openbots/client` | `bun check --no-script` | **High** |
| `packages/app` | `@openbots/app` | `@openbots/app` | Pending | `@openbots/ui`, `@openbots/client`, `@openbots/session-ui` | `bun check --no-script -b` | **High** |
| `packages/desktop` | `@openbots/desktop` | `@openbots/desktop` | Pending | `@openbots/app`, `@openbots/ui`, `@openbots/client` | `electron-vite build` | **Critical** |
| `packages/tui` | `@openbots/tui` | `@openbots/tui` | Pending | `@openbots/core`, `@openbots/client` | `bun check --no-script` | **High** |
| `packages/cli` | `@openbots/cli` | `@openbots/cli` | Pending | `@openbots/core`, `@openbots/server` | `bun check --no-script` | **High** |
| `packages/theme` | `@openbots/theme` | `@openbots/theme` | Pending | `@openbots/schema` | `bun check --no-script` | **Medium** |
| `packages/gui-extensions`| `@openbots/gui-extensions`| `@openbots/gui-extensions`| Pending | `@openbots/schema`, `@openbots/ui` | `bun check --no-script` | **Medium** |
| `packages/codemode` | `@openbots/codemode` | `@openbots/codemode` | Pending | `@openbots/core` | `bun check --no-script` | **Medium** |
| `packages/http-recorder`| `@openbots/http-recorder`| `@openbots/http-recorder`| Pending | None | `bun check --no-script` | **Low** |
| `packages/httpapi-codegen`| `@openbots/httpapi-codegen`| `@openbots/httpapi-codegen`| Pending | None | `bun check --no-script` | **Low** |
| `packages/latex` | `@openbots/latex` | `@openbots/latex` | Pending | None | `bun check --no-script` | **Low** |
| `packages/merman` | `@openbots/merman` | `@openbots/merman` | Pending | None | `bun check --no-script` | **Low** |
| `packages/function` | `@openbots/function` | `@openbots/function` | Pending | None | `bun check --no-script` | **Low** |
| `packages/plugin-browser`| `@openbots/plugin-browser`| `@openbots/plugin-browser`| Pending | `@openbots/plugin` | `bun check --no-script` | **Medium** |
| `packages/plugins/figma`| `@openbots/plugin-figma`| `@openbots/plugin-figma`| Pending | `@openbots/plugin` | `bun check --no-script` | **Medium** |
| `packages/posts` | `@openbots/posts` | `@openbots/posts` | Pending | None | `astro check` | **Low** |
| `packages/script` | `@openbots/script` | `@openbots/script` | Pending | `@openbots/core` | `bun check --no-script` | **Medium** |
| `packages/simulation` | `@openbots/simulation` | `@openbots/simulation` | Pending | `@openbots/core` | `bun check --no-script` | **Medium** |
| `packages/console/app` | `@openbots/console-app` | `@openbots/console-app` | Pending | `@openbots/ui` | `bun check --no-script` | **Medium** |
| `packages/console/resource`| `@openbots/console-resource`| `@openbots/console-resource`| Pending | None | `bun check --no-script` | **Low** |
| `packages/stats/core` | `@openbots/stats-core` | `@openbots/stats-core` | Pending | None | `bun check --no-script` | **Low** |
| `packages/stats/server` | `@openbots/stats-server` | `@openbots/stats-server` | Pending | `@openbots/stats-core` | `bun check --no-script` | **Low** |
| `packages/stats/app` | `@openbots/stats-app` | `@openbots/stats-app` | Pending | `@openbots/stats-core`, `@openbots/ui`| `bun check --no-script` | **Low** |
| `packages/storybook` | `@openbots/storybook` | `@openbots/storybook` | Pending | `@openbots/app`, `@openbots/ui` | `bun check --no-script` | **Medium** |
| `packages/web` | `@openbots/web` | `@openbots/web` | Pending | None | `astro check` | **Medium** |
| `services/changelog` | `@openbots/changelog` | `@openbots/changelog` | Pending | None | `bun check --no-script` | **Low** |
| `services/files` | `@openbots/files` | `@openbots/files` | Pending | None | `bun check --no-script` | **Low** |
| `services/update` | `@openbots/update` | `@openbots/update` | Pending | None | `bun check --no-script` | **High** |
| `services/www` | `@openbots/www` | `@openbots/www` | Pending | None | `astro check` | **Medium** |
| `sdks/vscode` | `openbots` | `openbots-vscode` | Pending | External VSCode Extension | `npm run compile` | **Medium** |
| `package.json` (root)| `openbots` | `openbots` | Pending | Monorepo root | `turbo build` | **Medium** |
