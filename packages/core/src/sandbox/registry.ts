export * as SandboxRegistry from "./registry.js"

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"

/**
 * The durable record of sandboxed workloads, used to reconcile after a crash. It stores only what is
 * needed to find and stop a workload: identity, project, driver, OS-backed process identity, state
 * and reason. It never stores a command line, environment, credentials, or output.
 */

export type State = "preparing" | "running" | "cancelling" | "terminated" | "failed" | "cleanup-pending"

export interface Workload {
  readonly executionId: string
  readonly projectID: string
  readonly sessionID?: string
  readonly agentID?: string
  readonly tool?: string
  readonly sandboxID: string
  readonly driver: string
  readonly pid?: number
  /** OS-reported start time, the part that makes `pid` an identity rather than a number. */
  readonly processStartedAt?: string
  readonly startedAt: number
  readonly policyRevision?: number
  readonly budget?: { readonly maxMemoryBytes?: number; readonly maxProcesses?: number }
  readonly state: State
  readonly terminationReason?: string
  readonly updatedAt: number
}

export interface Recovery {
  readonly loaded: number
  readonly terminated: ReadonlyArray<string>
  readonly orphans: ReadonlyArray<string>
  readonly reused: ReadonlyArray<string>
  readonly abandoned: ReadonlyArray<string>
}

export function load(file: string): Workload[] {
  if (!existsSync(file)) return []
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"))
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isWorkload)
  } catch {
    // A corrupt registry must not authorize or terminate anything; recovery starts from empty and
    // the caller reports it rather than guessing.
    return []
  }
}

export function save(file: string, workloads: ReadonlyArray<Workload>) {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = file + ".tmp"
  writeFileSync(temporary, JSON.stringify(workloads, null, 2))
  renameSync(temporary, file)
}

export function record(file: string, workload: Workload) {
  const workloads = load(file).filter((entry) => entry.executionId !== workload.executionId)
  save(file, [...workloads, workload])
  return workload
}

export function transition(file: string, executionId: string, state: State, reason?: string) {
  const workloads = load(file)
  const found = workloads.find((entry) => entry.executionId === executionId)
  if (!found) return undefined
  const updated: Workload = {
    ...found,
    state,
    updatedAt: Date.now(),
    ...(reason === undefined ? {} : { terminationReason: reason }),
  }
  save(
    file,
    workloads.map((entry) => (entry.executionId === executionId ? updated : entry)),
  )
  return updated
}

/** Removes finished entries, so the registry does not grow without bound. */
export function prune(file: string) {
  const workloads = load(file)
  const keep = workloads.filter((entry) => entry.state !== "terminated" && entry.state !== "failed")
  if (keep.length !== workloads.length) save(file, keep)
  return workloads.length - keep.length
}

/**
 * Reconciles the registry with the operating system after a restart.
 *
 * A live process is terminated only when its OS start time matches the recorded one; a mismatch is a
 * reused PID and is reported, never killed. A workload whose process is gone is marked failed rather
 * than deleted, so the recovery result can be reported.
 */
export function reconcile(input: {
  readonly file: string
  readonly alive: (pid: number) => boolean
  readonly matches: (pid: number, startedAt: string | undefined) => boolean
  readonly terminate: (pid: number) => void
}): Recovery {
  const workloads = load(input.file)
  const terminated: string[] = []
  const orphans: string[] = []
  const reused: string[] = []
  const abandoned: string[] = []
  const next = workloads.map((entry) => {
    if (entry.state === "terminated" || entry.state === "failed" || entry.state === "cleanup-pending") return entry
    if (entry.pid === undefined) {
      abandoned.push(entry.executionId)
      return { ...entry, state: "failed" as const, terminationReason: "no_process_identity", updatedAt: Date.now() }
    }
    if (!input.alive(entry.pid)) {
      abandoned.push(entry.executionId)
      return { ...entry, state: "failed" as const, terminationReason: "process_gone", updatedAt: Date.now() }
    }
    if (!input.matches(entry.pid, entry.processStartedAt)) {
      // Something else now owns this PID. Killing it would terminate an unrelated process.
      reused.push(entry.executionId)
      return { ...entry, state: "failed" as const, terminationReason: "pid_reused", updatedAt: Date.now() }
    }
    orphans.push(entry.executionId)
    input.terminate(entry.pid)
    terminated.push(entry.executionId)
    return { ...entry, state: "terminated" as const, terminationReason: "recovered_after_restart", updatedAt: Date.now() }
  })
  save(input.file, next)
  return { loaded: workloads.length, terminated, orphans, reused, abandoned }
}

function isWorkload(value: unknown): value is Workload {
  if (typeof value !== "object" || value === null) return false
  const entry = value as Record<string, unknown>
  return (
    typeof entry["executionId"] === "string" &&
    typeof entry["projectID"] === "string" &&
    typeof entry["sandboxID"] === "string" &&
    typeof entry["driver"] === "string" &&
    typeof entry["startedAt"] === "number" &&
    typeof entry["updatedAt"] === "number" &&
    typeof entry["state"] === "string"
  )
}
