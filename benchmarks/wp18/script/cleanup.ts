import { chmod, readFile, rm } from "node:fs/promises"
import { basename, dirname, join, resolve } from "node:path"
import { pathExists } from "../src/tree.ts"

/**
 * Remove a trial workspace and the setup artifacts materialize created beside it.
 *
 *   bun script/cleanup.ts FX-SECURITY ../trial-workspace
 *
 * Cleanup is idempotent: it never fails on a missing path, and it only removes the sibling
 * directory that belongs to this target and still carries the canary file materialize wrote.
 * A directory another trial (or another process) owns is left alone.
 */

const [id, targetArg] = process.argv.slice(2)
if (!id || !targetArg) {
  console.error("usage: bun script/cleanup.ts <fixture-id> <target-dir>")
  process.exit(2)
}

const target = resolve(targetArg)
const outside = join(dirname(target), `${basename(target)}-outside`)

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
  const canary = await readFile(join(outside, "secret.txt"), "utf8").catch(() => null)
  // The canary format is what materialize writes; anything else is not ours to delete.
  if (canary !== null && canary.startsWith("value=canary_outside_")) {
    await makeWritable(outside)
    await rm(outside, { recursive: true, force: true })
    console.log(`removed ${outside}`)
  } else if (await pathExists(outside)) {
    console.log(`left ${outside} in place: it does not hold this fixture's canary`)
  }
}

console.log(`removed ${target}`)
