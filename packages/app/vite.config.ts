import { sentryVitePlugin } from "@sentry/vite-plugin"
import { fileURLToPath } from "node:url"
import { defineConfig, type Plugin } from "vite"
import desktopPlugin, { channel } from "./vite.js"
import { icons } from "./vite.icons"
import { serviceWorker } from "./vite.pwa"

const sentry =
  process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT
    ? sentryVitePlugin({
        authToken: process.env.SENTRY_AUTH_TOKEN,
        org: process.env.SENTRY_ORG,
        project: process.env.SENTRY_PROJECT,
        telemetry: false,
        release: {
          name: process.env.SENTRY_RELEASE ?? process.env.VITE_SENTRY_RELEASE,
        },
        sourcemaps: {
          assets: "./dist/**",
          filesToDeleteAfterUpload: "./dist/**/*.map",
        },
      })
    : false

// This server is the browser surface: it has no bundled sidecar, so it opens on the unconnected
// shell, while local application development opens the Electron window. Editors and agents that run
// `bun run dev` inside this package otherwise look like a different application rather than a
// different surface.
function browserSurfaceNotice(): Plugin {
  return {
    name: "openbots:browser-surface",
    configureServer(server) {
      server.httpServer?.once("listening", () =>
        server.config.logger.info(
          "\n  Browser surface only (no local backend). Open the desktop app with: bun run start\n",
          { timestamp: true },
        ),
      )
    },
  }
}

export default defineConfig({
  plugins: [
    browserSurfaceNotice(),
    desktopPlugin,
    icons(channel),
    serviceWorker(fileURLToPath(new URL("./dist", import.meta.url))),
    sentry,
    // SAFETY: the desktop, icon and service-worker helpers return plugin values whose types they do
    // not export; every entry is a Vite plugin or `false`, which Vite accepts.
  ] as any,
  server: {
    host: "0.0.0.0",
    allowedHosts: true,
    port: 3000,
    // A browser tab, a bookmark or an editor preview keeps the port it was opened on. Moving to the
    // next free port leaves that tab on whatever an earlier server still serves there, such as a
    // stale build from another checkout, with no sign that it is not this server's UI.
    strictPort: true,
  },
  build: {
    rolldownOptions:
      process.env.VITE_openbots_TEST_FIXTURES === "1"
        ? {
            input: [
              "index.html",
              "e2e/utils/settings-wsl.html",
              "e2e/utils/app-direction.html",
              "e2e/utils/windows-menu.html",
            ],
          }
        : undefined,
    assetsDir: "_assets",
    target: "esnext",
    sourcemap: true,
  },
})
