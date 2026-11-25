import { describe, expect, test } from "bun:test"
import path from "node:path"

const root = path.resolve(import.meta.dir, "../../..")
const entry = path.join(import.meta.dir, "../src/index.ts")

// D-R11-16: Bun transpiles JSX with the tsconfig of the directory it is invoked in, not the
// tsconfig beside the entry file. `bun packages/cli/src/index.ts` from the repository root
// therefore used the root tsconfig, which named no JSX runtime, and the CLI died before running
// any command with "Cannot find module 'react/jsx-runtime'". The root tsconfig now names the
// repository's runtime, so both invocations have to keep starting.
describe("CLI startup", () => {
  test("starts when Bun is invoked from the repository root", async () => {
    const result = await cli(["--version"], root)
    expect(result.stderr).not.toContain("jsx-runtime")
    expect(result.stderr).not.toContain("Cannot find module")
    expect(result.exitCode).toBe(0)
    expect(result.stdout.trim().startsWith("openbots v")).toBe(true)
  })

  test("starts when Bun is invoked from the package directory", async () => {
    const result = await cli(["--version"], path.join(import.meta.dir, ".."))
    expect(result.exitCode).toBe(0)
    expect(result.stdout.trim().startsWith("openbots v")).toBe(true)
  })
})

async function cli(args: string[], cwd: string) {
  const child = Bun.spawn([process.execPath, "run", entry, ...args], {
    cwd,
    env: { ...process.env },
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { stdout, stderr, exitCode }
}
