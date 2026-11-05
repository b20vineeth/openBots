#!/usr/bin/env bun

import { $ } from "bun"
import { cp, rm } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

process.chdir(fileURLToPath(new URL("..", import.meta.url)))

await rm("dist", { recursive: true, force: true })
await $`bun tsc -p tsconfig.build.json`

const root = path.resolve("src")
const files = await Array.fromAsync(new Bun.Glob("**/*.ts").scan({ cwd: root, absolute: true }))
const result = await Bun.build({
  entrypoints: files.filter((file) => !file.endsWith(".d.ts")),
  root,
  outdir: "dist",
  target: "node",
  format: "esm",
  packages: "external",
  external: [
    "#sqlite",
    "#pty",
    "#persistent-pty-binary",
    "#fff",
    "#photon-wasm",
    "#parser-grammar-wasm",
    "#shell-parser-wasm",
    "#v1-migration",
  ],
  splitting: true,
  loader: {
    ".txt": "text",
    ".md": "text",
  },
  naming: {
    entry: "[dir]/[name].[ext]",
    chunk: "chunks/[name]-[hash].[ext]",
    asset: "assets/[name]-[hash].[ext]",
  },
})
if (!result.success) throw new AggregateError(result.logs, "Failed to build Core")
// Grammar assets are data, not bundle input, so they are copied alongside the
// compiled parser modules for Node consumers of the published package.
await cp(path.join("src", "parser", "grammars"), path.join("dist", "parser", "grammars"), { recursive: true })
