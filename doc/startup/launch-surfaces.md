# Launch surfaces

The repository contains two frontends. They are separate applications with separate backends, so a
launch that reaches the wrong one looks like a different product rather than a different window.

| Surface | Command | Port | Entry | Backend |
| --- | --- | --- | --- | --- |
| **Desktop app** (canonical) | `bun run start` (also `bun run dev:desktop`, `start.cmd`) | 5173 (renderer, `strictPort`) | `packages/desktop/src/renderer/index.tsx` → `DesktopApp` | bundled CLI sidecar, isolated profile |
| Browser app (web development only) | `bun run dev:web` | 3000 (`strictPort`) | `packages/app/src/entry.tsx` → `AppInterface` | none; the shell stays unconnected until a server is chosen |
| Terminal UI | `bun run dev`, `bun run dev:live` | — | `packages/cli` | background service |

## Editors and agents

An editor or agent that runs `bun run dev` from inside `packages/app` starts the **browser** surface
and shows the unconnected shell. Repository configuration cannot change what an external launcher
runs, so configure the launch explicitly:

- Command: `bun run start`
- Working directory: the repository root

`start.cmd` runs the same command from its own checkout, so both paths open the Electron app.

## Telling the surfaces apart

Both servers refuse a taken port instead of moving, so a stale server can never be reached by a
previously opened tab: the launch fails with `Port <n> is already in use` instead.

A development launch logs its identity:

- Desktop: `startup identity { surface: 'desktop', renderer, backend, version, commit, … }` in the
  main-process log. Packaged builds log it only with `openbots_DESKTOP_DIAGNOSTIC=1`.
- Browser: `[openbots-startup] { surface: 'web', version, renderer, server }` in the browser console,
  plus a `Browser surface only (no local backend)` line from the dev server.

Both lines come from `packages/desktop/src/main/diagnostic.ts` and `packages/app/src/entry.tsx`.
