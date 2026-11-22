import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ProcessLifecycle } from "../src/process/lifecycle.js"

/**
 * The sweep that stops services whose launching instance is gone.
 *
 * Every case runs against a real registry file and a scripted operating system, because the decision
 * that matters is which recorded processes are signalled. A sweep that cannot tell a reused pid or a
 * foreign image from its own service is the defect these cases exist to prevent.
 */

const recorded = {
  serviceID: "openbots-serve@local",
  root: "C:\\Temp\\openbots-settings-1",
  pid: 4242,
  startedAt: "2026-11-20T11:53:07.000Z",
  parentPid: 900,
  parentStartedAt: "2026-11-20T11:52:00.000Z",
  recordedAt: 1,
} satisfies ProcessLifecycle.Owned

const process = (input: {
  readonly alive?: (pid: number) => boolean
  readonly startOf?: (pid: number) => string | undefined
  readonly imageOf?: (pid: number) => string | undefined
  readonly terminate?: (pid: number) => void
}): ProcessLifecycle.Os => ({
  alive: input.alive ?? (() => true),
  startOf: input.startOf ?? (() => recorded.startedAt),
  imageOf:
    input.imageOf ??
    ((pid) => (pid === recorded.pid ? join(recorded.root, "desktop", "cli", "openbots-cli.exe") : undefined)),
  terminate: input.terminate ?? (() => {}),
})

const withRegistry = async <A>(body: (file: string) => Promise<A>) => {
  const root = await mkdtemp(join(tmpdir(), "openbots-lifecycle-test-"))
  try {
    return await body(join(root, "processes.json"))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

describe("OpenBots process ownership", () => {
  test("reclaims a service whose launching instance is gone", () =>
    withRegistry(async (file) => {
      ProcessLifecycle.record(file, recorded)
      const terminated: number[] = []
      const swept = ProcessLifecycle.sweep({
        file,
        os: process({
          alive: (pid) => pid === recorded.pid,
          terminate: (pid) => terminated.push(pid),
        }),
      })

      expect(terminated).toEqual([recorded.pid])
      expect(swept.reclaimed).toEqual([{ serviceID: recorded.serviceID, pid: recorded.pid, reason: "parent_gone" }])
      // The record described a process this sweep ended, so it must not be offered again.
      expect(ProcessLifecycle.load(file)).toEqual([])
    }))

  test("preserves the service of an instance that is still running", () =>
    withRegistry(async (file) => {
      ProcessLifecycle.record(file, recorded)
      const terminated: number[] = []
      const swept = ProcessLifecycle.sweep({
        file,
        os: process({
          alive: () => true,
          startOf: (pid) => (pid === recorded.parentPid ? recorded.parentStartedAt : recorded.startedAt),
          terminate: (pid) => terminated.push(pid),
        }),
      })

      // Two applications run side by side, so each one's own service must survive the sweep.
      expect(terminated).toEqual([])
      expect(swept.retained).toEqual([recorded.serviceID])
      expect(ProcessLifecycle.load(file)).toEqual([recorded])
    }))

  test("never signals a process that reused the recorded pid", () =>
    withRegistry(async (file) => {
      ProcessLifecycle.record(file, recorded)
      const terminated: number[] = []
      const swept = ProcessLifecycle.sweep({
        file,
        os: process({
          startOf: () => "2026-11-21T00:00:00.000Z",
          terminate: (pid) => terminated.push(pid),
        }),
      })

      expect(terminated).toEqual([])
      expect(swept.skipped).toEqual([{ serviceID: recorded.serviceID, pid: recorded.pid, reason: "pid_reused" }])
    }))

  test("never signals a process whose image is not inside the recorded directory", () =>
    withRegistry(async (file) => {
      ProcessLifecycle.record(file, recorded)
      const terminated: number[] = []
      const swept = ProcessLifecycle.sweep({
        file,
        os: process({
          // A sibling directory that shares the recorded prefix is not this instance.
          imageOf: () => join(recorded.root + "-other", "openbots-cli.exe"),
          terminate: (pid) => terminated.push(pid),
        }),
      })

      expect(terminated).toEqual([])
      expect(swept.skipped).toEqual([
        { serviceID: recorded.serviceID, pid: recorded.pid, reason: "ownership_unverified" },
      ])
    }))

  test("drops a record of a service that already ended without signalling anything", () =>
    withRegistry(async (file) => {
      ProcessLifecycle.record(file, recorded)
      const terminated: number[] = []
      const swept = ProcessLifecycle.sweep({
        file,
        os: process({
          alive: () => false,
          terminate: (pid) => terminated.push(pid),
        }),
      })

      expect(terminated).toEqual([])
      expect(swept.skipped).toEqual([{ serviceID: recorded.serviceID, pid: recorded.pid, reason: "invalid_record" }])
      expect(ProcessLifecycle.load(file)).toEqual([])
    }))

  test("bounds how many records one sweep examines", () =>
    withRegistry(async (file) => {
      await mkdir(join(file, ".."), { recursive: true })
      await writeFile(
        file,
        JSON.stringify([
          recorded,
          { ...recorded, pid: 4343, serviceID: "openbots-serve@second" },
          { ...recorded, pid: 4444, serviceID: "openbots-serve@third" },
        ]),
      )
      const terminated: number[] = []
      const swept = ProcessLifecycle.sweep({
        file,
        limit: 1,
        os: process({
          alive: () => true,
          terminate: (pid) => terminated.push(pid),
        }),
      })

      expect(terminated).toEqual([recorded.pid])
      // The unexamined records survive, so a later sweep can still act on them.
      expect(ProcessLifecycle.load(file).map((entry) => entry.pid)).toEqual([4343, 4444])
      expect(swept.retained).toEqual([])
    }))

  test("starts from empty when the registry cannot be read", () =>
    withRegistry(async (file) => {
      await mkdir(join(file, ".."), { recursive: true })
      await writeFile(file, "{ not json")
      expect(ProcessLifecycle.load(file)).toEqual([])
      expect(() => ProcessLifecycle.sweep({ file, os: process({}) })).not.toThrow()
    }))

  test("replaces the record of the same process instead of duplicating it", () =>
    withRegistry(async (file) => {
      ProcessLifecycle.record(file, recorded)
      ProcessLifecycle.record(file, { ...recorded, recordedAt: 2 })
      expect(ProcessLifecycle.load(file)).toEqual([{ ...recorded, recordedAt: 2 }])
      expect(existsSync(file + ".tmp")).toBe(false)
      expect(JSON.parse(await readFile(file, "utf8"))).toHaveLength(1)
    }))
})
