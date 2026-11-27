#!/usr/bin/env bun
// The authoritative launcher preparation step for every gate.
//
//   bun run --cwd packages/core script/prepare-sandbox-launcher.ts
//
// Exits 0 when the driver verifies the launcher (reusing it or rebuilding it once), 2 when it cannot.
// Verification is the readiness contract: identity, manifest, source digest, protocol version and the
// allow/deny self-tests, so a process that merely started is never reported as usable.
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { WindowsSandboxDriver } from "../src/filesystem/windows-driver.js"
import { acquire, refresh, release } from "../src/sandbox/launcher-lock.js"
import { prepareLauncher } from "../src/sandbox/launcher-prepare.js"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
// The lock sits beside the artifact so two checkouts never share one and a stale lock is obvious.
const lockPath = join(root, "native", "windows-sandbox", "bin", ".build.lock")

const preparation = await prepareLauncher({
  platform: process.platform,
  verify: () => WindowsSandboxDriver.verify(),
  build: async () => {
    // Spawn rather than block: a build that owns the lock must keep proving it is alive while it runs.
    const built = Bun.spawn([process.execPath, "run", join(root, "script", "build-windows-sandbox.ts")], {
      cwd: root,
      stdout: "pipe",
      stderr: "pipe",
    })
    const [out, err, code] = await Promise.all([
      new Response(built.stdout).text(),
      new Response(built.stderr).text(),
      built.exited,
    ])
    return { ok: code === 0, output: `${out}${err}` }
  },
  lock: { acquire: () => acquire(lockPath), release: () => release(lockPath), refresh: () => refresh(lockPath) },
})

if (preparation.status === "verified") {
  console.log(`launcher: verified${preparation.rebuilt ? " (rebuilt)" : " (reused)"}`)
  process.exit(0)
}
if (preparation.status === "unsupported") {
  console.log(`launcher: not applicable — ${preparation.detail}`)
  process.exit(0)
}
console.error(`launcher: blocked — ${preparation.failure.category} (${preparation.failure.reason}): ${preparation.failure.message}`)
process.exit(2)
