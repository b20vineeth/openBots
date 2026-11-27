import { mkdir, rm, stat } from "node:fs/promises"

/**
 * How long a build may hold the lock before it is treated as abandoned. The compile takes seconds; a
 * lock this old belongs to a process that died and would otherwise wedge the gate forever.
 */
const STALE_MS = 5 * 60_000

/**
 * Serialises launcher builds. The lock is a directory because creating one is atomic everywhere and a
 * second creator gets EEXIST, which is the whole protocol. A lock left behind by a killed process is
 * stolen once it is older than the compile budget.
 */
export async function acquire(lockPath: string): Promise<"acquired" | "busy"> {
  const created = await mkdir(lockPath).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error
      return false
    },
  )
  if (created) return "acquired"

  const age = await stat(lockPath).then(
    (value) => Date.now() - value.mtimeMs,
    () => 0,
  )
  if (age < STALE_MS) return "busy"

  return rm(lockPath, { recursive: true, force: true }).then(
    () => mkdir(lockPath).then(() => "acquired" as const, () => "busy" as const),
    () => "busy" as const,
  )
}

export async function release(lockPath: string) {
  await rm(lockPath, { recursive: true, force: true })
}
