# BRAND-01: Import Dependency Map & Safe Migration Order

**Repository:** `D:\app\proj\openbots-dev`  
**Date:** 2026-10-26  

---

## 1. Architectural Runtime Dependency Direction

Per repository governance (`AGENTS.md`):
> Keep runtime dependencies directed from Schema to Core and Protocol, then from Core and Protocol to Server. Client runtime code may depend on Schema and Protocol but never Core or Server; `sdk` composes Client, Core, and Server.

```mermaid
graph TD
  Schema["@openbots/schema"]
  Util["@openbots/util (Already Migrated)"]
  UI["@openbots/ui (Already Migrated)"]
  AI["@openbots/ai"]
  Protocol["@openbots/protocol"]
  Client["@openbots/client (Already Migrated)"]
  Core["@openbots/core"]
  Server["@openbots/server"]
  SessionUI["@openbots/session-ui"]
  App["@openbots/app"]
  Desktop["@openbots/desktop"]
  CLI["@openbots/cli"]
  TUI["@openbots/tui"]
  SDK["@openbots/sdk"]

  Schema --> Protocol
  Schema --> AI
  AI --> Core
  Schema --> Core
  Util --> Core
  Core --> Protocol
  Core --> Server
  Protocol --> Server
  Protocol --> Client
  Schema --> Client
  Client --> SDK
  Core --> SDK
  Server --> SDK
  Core --> CLI
  Server --> CLI
  Core --> TUI
  Client --> TUI
  UI --> SessionUI
  Client --> SessionUI
  UI --> App
  SessionUI --> App
  App --> Desktop
  UI --> Desktop
```

---

## 2. Recommended Migration Waves

To avoid workspace circular resolution errors and broken incremental builds, migration must strictly execute in topological order across 6 distinct phases:

### Phase 1: Foundational Leaf Packages (Zero internal monorepo dependencies)
*Target:* Leaf modules that depend only on npm packages.
- `@openbots/schema` -> `@openbots/schema`
- `@openbots/theme` -> `@openbots/theme`
- `@openbots/latex` -> `@openbots/latex`
- `@openbots/merman` -> `@openbots/merman`
- `@openbots/function` -> `@openbots/function`
- `@openbots/http-recorder` -> `@openbots/http-recorder`
- `@openbots/httpapi-codegen` -> `@openbots/httpapi-codegen`

### Phase 2: Schema Consumers & Protocols
*Target:* Packages depending on Schema and Util.
- `@openbots/protocol` -> `@openbots/protocol`
- `@openbots/ai` -> `@openbots/ai`
- Re-generate client bindings: `bun run generate` in `packages/client` to sync protocol changes.

### Phase 3: Core Domain & Foundation Engine
*Target:* The central domain runtime.
- `@openbots/core` -> `@openbots/core`
- `@openbots/plugin` -> `@openbots/plugin`
- `@openbots/plugin-browser` -> `@openbots/plugin-browser`
- `@openbots/plugins/figma` -> `@openbots/plugin-figma`
- `@openbots/codemode` -> `@openbots/codemode`

### Phase 4: Server, SDK & Client Services
*Target:* Services exposing HTTP/RPC APIs and consumption SDKs.
- `@openbots/server` -> `@openbots/server`
- `@openbots/sdk` -> `@openbots/sdk`
- `@openbots/session-ui` -> `@openbots/session-ui`
- `@openbots/gui-extensions` -> `@openbots/gui-extensions`

### Phase 5: Frontends & Runtimes
*Target:* User-facing consumer applications.
- `@openbots/tui` -> `@openbots/tui`
- `@openbots/cli` -> `@openbots/cli`
- `@openbots/app` -> `@openbots/app`
- `@openbots/desktop` -> `@openbots/desktop`
- `@openbots/storybook` -> `@openbots/storybook`
- `@openbots/console-app` -> `@openbots/console-app`
- `@openbots/console-resource` -> `@openbots/console-resource`
- `@openbots/stats-*` -> `@openbots/stats-*`

### Phase 6: Web, Docs, VSCode & Services
*Target:* Outer peripheral apps and standalone services.
- `@openbots/web` -> `@openbots/web`
- `@openbots/changelog` -> `@openbots/changelog`
- `@openbots/files` -> `@openbots/files`
- `@openbots/update` -> `@openbots/update`
- `@openbots/www` -> `@openbots/www`
- `sdks/vscode` -> `openbots-vscode`
- Root package `openbots` -> `openbots`
