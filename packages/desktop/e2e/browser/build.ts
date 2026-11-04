import { $ } from "bun"
import { rename } from "node:fs/promises"
import path from "node:path"

const root = path.join(import.meta.dirname, "..", "..")

await $`bun node_modules/vite/bin/vite.js build --config e2e/browser/vite.config.ts`.cwd(root).quiet()

// The main process is ESM because the package is; a sandboxed preload must be CommonJS.
for (const { entry, format, file } of [
  { entry: "e2e/browser/src/main.ts", format: "esm", file: "main/index.mjs" },
  { entry: "e2e/browser/src/preload.ts", format: "cjs", file: "preload/index.cjs" },
] as const) {
  const build = await Bun.build({
    entrypoints: [path.join(root, entry)],
    outdir: path.join(import.meta.dirname, "out", path.dirname(file)),
    target: "node",
    format,
    external: ["electron"],
    naming: "[name].[ext]",
  })

  if (!build.success) throw new Error(build.logs.join("\n"))

  const produced = path.join(import.meta.dirname, "out", path.dirname(file), path.basename(entry, ".ts") + ".js")
  await rename(produced, path.join(import.meta.dirname, "out", file))
}

console.log("harness built")
