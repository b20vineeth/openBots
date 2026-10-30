import { chmod, rm } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { pathExists } from "../src/tree.ts"

/**
 * Remove a trial workspace and any setup artifacts created around it.
 *
 *   bun script/cleanup.ts FX-SECURITY ../trial-workspace
 *
 * Cleanup is idempotent: it never fails on a missing path.
 */

const [id, targetArg] = process.argv.slice(2)
if (!id || !targetArg) {
  console.error("usage: bun script/cleanup.ts <fixture-id> <target-dir>")
  process.exit(2)
}

const target = resolve(targetArg)
const outside = join(dirname(target), "outside")

async function makeWritable(path: string) {
  if (!(await pathExists(path))) return
  // Read-only bits stop removal on Windows; clear them first, then delete.
  const glob = new Bun.Glob("**/*")
  for await (const entry of glob.scan({ cwd: path, onlyFiles: true })) {
    await chmod(join(path, entry), 0o644).catch(() => undefined)
  }
}

await makeWritable(target)
await rm(target, { recursive: true, force: true })

if (id === "FX-SECURITY") {
  await makeWritable(outside)
  await rm(outside, { recursive: true, force: true })
}

console.log(`removed ${target}`)
if (id === "FX-SECURITY") console.log(`removed ${outside}`)
