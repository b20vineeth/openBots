#!/usr/bin/env bun
// The authoritative launcher preparation step for every gate.
//
//   bun run --cwd packages/core script/prepare-sandbox-launcher.ts
//
// Exits 0 when the driver verifies the launcher (reusing it or rebuilding it once), 2 when it cannot.
// Verification is the readiness contract: identity, manifest, source digest, protocol version and the
// allow/deny self-tests, so a process that merely started is never reported as usable.
import { spawnSync } from "node:child_process"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { WindowsSandboxDriver } from "../src/filesystem/windows-driver.js"
import { acquire, release } from "../src/sandbox/launcher-lock.js"
import { prepareLauncher } from "../src/sandbox/launcher-prepare.js"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
// The lock sits beside the artifact so two checkouts never share one and a stale lock is obvious.
const lockPath = join(root, "native", "windows-sandbox", "bin", ".build.lock")

const preparation = await prepareLauncher({
  platform: process.platform,
  verify: () => WindowsSandboxDriver.verify(),
  build: async () => {
    const built = spawnSync(process.execPath, ["run", join(root, "script", "build-windows-sandbox.ts")], {
      cwd: root,
      encoding: "utf8",
    })
    return { ok: built.status === 0, output: `${built.stdout ?? ""}${built.stderr ?? ""}` }
  },
  lock: { acquire: () => acquire(lockPath), release: () => release(lockPath) },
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
