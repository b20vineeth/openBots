#!/usr/bin/env bun
import { spawn } from "node:child_process"
import { existsSync, readdirSync, statSync } from "node:fs"
import path from "node:path"

const dir = path.resolve(import.meta.dirname, "..")

/**
 * Whether the renderer in `out` predates the sources it was built from.
 *
 * `electron-vite preview` runs whatever is in `out`, so a build left over from an earlier commit starts
 * the previous interface — the window then shows behaviour that no longer exists in the checkout.
 */
export function staleness(input: { built: number | undefined; source: number }): "missing" | "stale" | undefined {
  if (input.built === undefined) return "missing"
  if (input.built < input.source) return "stale"

  return undefined
}

/** The newest modification time under a directory, or 0 when it does not exist. */
export function newest(directory: string): number {
  if (!existsSync(directory)) return 0

  return readdirSync(directory, { recursive: true, withFileTypes: true }).reduce((time, entry) => {
    if (!entry.isFile()) return time
    const modified = statSync(path.join(entry.parentPath, entry.name)).mtimeMs

    return modified > time ? modified : time
  }, 0)
}

export function check(root: string) {
  const renderer = path.join(root, "out", "renderer", "index.html")

  return staleness({
    built: existsSync(renderer) ? statSync(renderer).mtimeMs : undefined,
    source: newest(path.join(root, "src")),
  })
}

async function main() {
  const state = check(dir)

  if (state) {
    console.error(
      state === "missing"
        ? "No renderer build in packages/desktop/out. Run `bun run build` before `bun run preview`."
        : "The renderer in packages/desktop/out is older than the sources it would serve, so previewing it would run a previous interface. Run `bun run build` first.",
    )
    process.exitCode = 1

    return
  }

  process.exitCode = await new Promise<number>((resolve) => {
    const child = spawn(
      "node",
      [path.join(dir, "node_modules", "electron-vite", "bin", "electron-vite.js"), "preview"],
      { cwd: dir, stdio: "inherit" },
    )

    child.on("exit", (code) => resolve(code ?? 1))
  })
}

if (import.meta.main) await main()
