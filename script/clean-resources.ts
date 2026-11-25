#!/usr/bin/env bun
// Removes OpenBots temporary directories that no run can still own, and reports the storage recovered.
//
//   bun run clean:resources                     report what would be removed
//   bun run clean:resources --apply             remove the reported directories
//   bun run clean:resources --age-hours=48      raise the ownership age floor
//   bun run clean:resources --json=.audit/cleanup.json
//
// It never touches a source tree, project directory, database, credential, worktree or audit artifact: the
// temporary root is the OS temp directory, and only entries inside it are eligible. It never terminates a
// process; a directory a live process names stays in place and is reported as active.
import { tmpdir } from "node:os"
import { listProcesses, listTemporaryEntries, openBotsProcesses } from "@openbots/script/environment-doctor"
import {
  directoryBytes,
  planTemporaryCleanup,
  removeTemporaryDirectories,
} from "@openbots/script/resource-cleanup"

const args = process.argv.slice(2)
const apply = args.includes("--apply")
const ageHours = Number(args.find((arg) => arg.startsWith("--age-hours="))?.slice("--age-hours=".length) ?? "24")
const jsonPath = args.find((arg) => arg.startsWith("--json="))?.slice("--json=".length)
if (!Number.isFinite(ageHours) || ageHours <= 0) {
  console.error("clean-resources: --age-hours must be a positive number")
  process.exit(3)
}

const root = tmpdir()
const entries = listTemporaryEntries()
const processes = listProcesses(process.cwd())
const plan = planTemporaryCleanup({ root, entries, processes, minAgeHours: ageHours })
const owned = openBotsProcesses(processes, [process.pid, process.ppid])

console.log(`clean-resources: temporary root ${root}`)
console.log(`  scanned      ${entries.length} OpenBots temporary director${entries.length === 1 ? "y" : "ies"}`)
console.log(`  removable    ${plan.removable.length} (older than ${ageHours}h, unreferenced)`)
console.log(`  active       ${plan.active.length} (named by a running process; left alone)`)
console.log(`  recent       ${plan.recent.length} (younger than ${ageHours}h; left alone)`)
console.log(`  foreign      ${plan.foreign.length} (outside the temporary root; never touched)`)
console.log(`  processes    ${owned.length} OpenBots-owned (reported only; this command never stops a process)`)
for (const entry of owned) console.log(`    pid ${entry.pid} ${entry.name} ${entry.command}`)

const reclaimable = plan.removable.reduce((total, entry) => total + directoryBytes(entry.path), 0)
const result = apply ? removeTemporaryDirectories(plan) : undefined
const bytes = result?.bytes ?? reclaimable
console.log(`  ${apply ? "recovered" : "reclaimable"}  ${(bytes / 1024 / 1024).toFixed(1)} MiB`)
if (result) console.log(`  removed      ${result.removed.length}; failed ${result.failed.length}`)
for (const failure of result?.failed ?? []) console.log(`    failed ${failure.path}: ${failure.reason}`)

if (jsonPath !== undefined) {
  await Bun.write(
    jsonPath,
    `${JSON.stringify(
      {
        root,
        ageHours,
        applied: apply,
        scanned: entries.length,
        removable: plan.removable.map((entry) => entry.path),
        active: plan.active.map((entry) => entry.path),
        recent: plan.recent.map((entry) => entry.path),
        ownedProcesses: owned.map((entry) => ({ pid: entry.pid, name: entry.name })),
        bytes: result?.bytes ?? reclaimable,
        removed: result?.removed.length ?? 0,
        failed: result?.failed ?? [],
      },
      null,
      2,
    )}\n`,
  )
  console.log(`  report       ${jsonPath}`)
}

process.exit(result !== undefined && result.failed.length > 0 ? 1 : 0)
