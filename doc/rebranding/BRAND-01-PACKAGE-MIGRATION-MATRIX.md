# BRAND-01: Workspace Package Migration Matrix

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-26  
**Total Workspace Packages:** 42  
**Already Migrated to `@openbots/*`:** 3  
**Remaining `@opencode/*` Packages:** 39  

---

## 1. Migration Matrix Table

| Relative Path | Existing Package Name | Target Package Name | Current Status | Internal Dependencies | Build / Typecheck Script | Migration Risk |
|---|---|---|---|---|---|---|
| `packages/client` | `@openbots/client` | `@openbots/client` | **MIGRATED** | `@openbots/util`, `@opencode/protocol` | `bun check --no-script` | None |
| `packages/openbots/ui` | `@openbots/ui` | `@openbots/ui` | **MIGRATED** | None | `bun check --no-script` | None |
| `packages/util` | `@openbots/util` | `@openbots/util` | **MIGRATED** | None | `bun check --no-script` | None |
| `packages/schema` | `@opencode/schema` | `@openbots/schema` | Pending | None | `bun check --no-script` | **High** (1105 imports) |
| `packages/protocol` | `@opencode/protocol` | `@openbots/protocol` | Pending | `@openbots/schema` | `bun check --no-script` | **High** (91 imports) |
| `packages/ai` | `@opencode/ai` | `@openbots/ai` | Pending | `@openbots/schema` | `bun check --no-script` | **High** (972 imports) |
| `packages/core` | `@opencode/core` | `@openbots/core` | Pending | `@openbots/schema`, `@openbots/ai`, `@openbots/util` | `bun check --no-script` | **Critical** (2250 imports) |
| `packages/plugin` | `@opencode/plugin` | `@openbots/plugin` | Pending | `@openbots/core`, `@openbots/schema` | `bun check --no-script` | **High** (362 imports) |
| `packages/sdk` | `@opencode/sdk` | `@openbots/sdk` | Pending | `@openbots/client`, `@openbots/core`, `@openbots/server` | `bun check --no-script` | **High** |
| `packages/server` | `@opencode/server` | `@openbots/server` | Pending | `@openbots/core`, `@openbots/protocol` | `bun check --no-script` | **High** |
| `packages/session-ui` | `@opencode/session-ui` | `@openbots/session-ui` | Pending | `@openbots/ui`, `@openbots/client` | `bun check --no-script` | **High** |
| `packages/app` | `@opencode/app` | `@openbots/app` | Pending | `@openbots/ui`, `@openbots/client`, `@openbots/session-ui` | `bun check --no-script -b` | **High** |
| `packages/desktop` | `@opencode/desktop` | `@openbots/desktop` | Pending | `@openbots/app`, `@openbots/ui`, `@openbots/client` | `electron-vite build` | **Critical** |
| `packages/tui` | `@opencode/tui` | `@openbots/tui` | Pending | `@openbots/core`, `@openbots/client` | `bun check --no-script` | **High** |
| `packages/cli` | `@opencode/cli` | `@openbots/cli` | Pending | `@openbots/core`, `@openbots/server` | `bun check --no-script` | **High** |
| `packages/theme` | `@opencode/theme` | `@openbots/theme` | Pending | `@openbots/schema` | `bun check --no-script` | **Medium** |
| `packages/gui-extensions`| `@opencode/gui-extensions`| `@openbots/gui-extensions`| Pending | `@openbots/schema`, `@openbots/ui` | `bun check --no-script` | **Medium** |
| `packages/codemode` | `@opencode/codemode` | `@openbots/codemode` | Pending | `@openbots/core` | `bun check --no-script` | **Medium** |
| `packages/http-recorder`| `@opencode/http-recorder`| `@openbots/http-recorder`| Pending | None | `bun check --no-script` | **Low** |
| `packages/httpapi-codegen`| `@opencode/httpapi-codegen`| `@openbots/httpapi-codegen`| Pending | None | `bun check --no-script` | **Low** |
| `packages/latex` | `@opencode/latex` | `@openbots/latex` | Pending | None | `bun check --no-script` | **Low** |
| `packages/merman` | `@opencode/merman` | `@openbots/merman` | Pending | None | `bun check --no-script` | **Low** |
| `packages/function` | `@opencode/function` | `@openbots/function` | Pending | None | `bun check --no-script` | **Low** |
| `packages/plugin-browser`| `@opencode/plugin-browser`| `@openbots/plugin-browser`| Pending | `@openbots/plugin` | `bun check --no-script` | **Medium** |
| `packages/plugins/figma`| `@opencode/plugin-figma`| `@openbots/plugin-figma`| Pending | `@openbots/plugin` | `bun check --no-script` | **Medium** |
| `packages/posts` | `@opencode/posts` | `@openbots/posts` | Pending | None | `astro check` | **Low** |
| `packages/script` | `@opencode/script` | `@openbots/script` | Pending | `@openbots/core` | `bun check --no-script` | **Medium** |
| `packages/simulation` | `@opencode/simulation` | `@openbots/simulation` | Pending | `@openbots/core` | `bun check --no-script` | **Medium** |
| `packages/console/app` | `@opencode/console-app` | `@openbots/console-app` | Pending | `@openbots/ui` | `bun check --no-script` | **Medium** |
| `packages/console/resource`| `@opencode/console-resource`| `@openbots/console-resource`| Pending | None | `bun check --no-script` | **Low** |
| `packages/stats/core` | `@opencode/stats-core` | `@openbots/stats-core` | Pending | None | `bun check --no-script` | **Low** |
| `packages/stats/server` | `@opencode/stats-server` | `@openbots/stats-server` | Pending | `@openbots/stats-core` | `bun check --no-script` | **Low** |
| `packages/stats/app` | `@opencode/stats-app` | `@openbots/stats-app` | Pending | `@openbots/stats-core`, `@openbots/ui`| `bun check --no-script` | **Low** |
| `packages/storybook` | `@opencode/storybook` | `@openbots/storybook` | Pending | `@openbots/app`, `@openbots/ui` | `bun check --no-script` | **Medium** |
| `packages/web` | `@opencode/web` | `@openbots/web` | Pending | None | `astro check` | **Medium** |
| `services/changelog` | `@opencode/changelog` | `@openbots/changelog` | Pending | None | `bun check --no-script` | **Low** |
| `services/files` | `@opencode/files` | `@openbots/files` | Pending | None | `bun check --no-script` | **Low** |
| `services/update` | `@opencode/update` | `@openbots/update` | Pending | None | `bun check --no-script` | **High** |
| `services/www` | `@opencode/www` | `@openbots/www` | Pending | None | `astro check` | **Medium** |
| `sdks/vscode` | `opencode` | `openbots-vscode` | Pending | External VSCode Extension | `npm run compile` | **Medium** |
| `package.json` (root)| `opencode` | `openbots` | Pending | Monorepo root | `turbo build` | **Medium** |
