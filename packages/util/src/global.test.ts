import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

// The state directory is resolved once, when the module loads, so the only way to prove that a
// legacy directory created beforehand is ignored is to load it in a process that starts afterwards.
test("a pre-existing legacy opencode state directory does not move the CLI state directory", () => {
  const root = mkdtempSync(join(tmpdir(), "openbots-global-state-"))
  try {
    mkdirSync(join(root, "opencode"))
    const module = new URL("./global.ts", import.meta.url).href
    const child = Bun.spawnSync({
      cmd: [
        process.execPath,
        "-e",
        `const { Path } = await import(${JSON.stringify(module)}); console.log(Path.state)`,
      ],
      env: { ...process.env, XDG_STATE_HOME: root },
      stdout: "pipe",
      stderr: "pipe",
    })

    expect(child.stderr.toString()).toBe("")
    expect(child.stdout.toString().trim()).toBe(join(root, "openbots"))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
