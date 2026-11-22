import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

import { PREFIX, sweepProfiles, type Os } from "./profiles"

/**
 * Reclaiming abandoned Electron test profiles.
 *
 * The sweep must remove what this fixture left behind and nothing else: a person's directory, a
 * profile whose application is still running, and a profile that is simply recent all have to survive.
 */

const old = new Date(Date.now() - 48 * 60 * 60 * 1000)

const profile = async (
  root: string,
  name: string,
  options: { markers?: boolean; pid?: number; age?: Date; stagedCli?: boolean } = {},
) => {
  const directory = path.join(root, name)

  await mkdir(path.join(directory, "desktop", "openbots"), { recursive: true })
  await mkdir(path.join(directory, "config", "openbots"), { recursive: true })
  await mkdir(path.join(directory, "home"), { recursive: true })
  await writeFile(path.join(directory, "home", "chat-history.json"), "[]")

  if (options.stagedCli === true) {
    const cli = path.join(directory, "desktop", "cli", "0.0.0-local-x64")

    await mkdir(cli, { recursive: true })
    await writeFile(path.join(cli, process.platform === "win32" ? "openbots-cli.exe" : "openbots-cli"), "")
  }

  if (options.markers !== false) {
    await writeFile(path.join(directory, "config", "openbots", "service.json"), JSON.stringify({ port: 4000 }))
    await writeFile(
      path.join(directory, "desktop", "openbots", "service-local.json"),
      JSON.stringify({ pid: options.pid ?? 1000, url: "http://127.0.0.1:4000" }),
    )
  }

  const age = options.age ?? old

  await utimes(directory, age, age)

  return directory
}

const os = (
  input: {
    alive?: (pid: number) => boolean
    imageOf?: (pid: number) => string | undefined
    parentOf?: (pid: number) => number | undefined
    terminate?: (pid: number) => void
  } = {},
): Os => {
  const platform: Os = {
    alive: input.alive ?? (() => false),
    imageOf: input.imageOf ?? (() => undefined),
    terminate: input.terminate ?? (() => {}),
  }

  if (input.parentOf === undefined) return platform

  return { ...platform, parentOf: input.parentOf }
}

const withRoot = async <A>(body: (root: string) => Promise<A>) => {
  const root = await mkdtemp(path.join(tmpdir(), "openbots-profile-sweep-test-"))

  try {
    return await body(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

describe("Electron test profile sweep", () => {
  test("removes an aged profile this fixture created", () =>
    withRoot(async (root) => {
      const directory = await profile(root, PREFIX + "aaaaaa")
      const swept = sweepProfiles({ root, os: os() })

      expect(existsSync(directory)).toBe(false)
      expect(swept.removed).toEqual([{ profile: directory }])
    }))

  test("keeps a profile an application is still driving", () =>
    withRoot(async (root) => {
      const directory = await profile(root, PREFIX + "bbbbbb", { pid: 5150 })

      const swept = sweepProfiles({
        root,
        os: os({
          alive: (pid) => pid === 5150 || pid === 7000,
          imageOf: () => path.join(directory, "desktop", "cli", "openbots-cli.exe"),
          parentOf: () => 7000,
        }),
      })

      expect(existsSync(directory)).toBe(true)
      expect(swept.active).toEqual([directory])
      expect(swept.removed).toEqual([])
    }))

  test("stops an orphaned service before removing its profile", () =>
    withRoot(async (root) => {
      const directory = await profile(root, PREFIX + "ababab", { pid: 5152 })
      const terminated: number[] = []
      // The application that launched this service is gone, which is the abandoned backend an
      // interrupted run leaves behind.

      const swept = sweepProfiles({
        root,
        os: os({
          alive: (pid) => pid === 5152,
          imageOf: () => path.join(directory, "desktop", "cli", "openbots-cli.exe"),
          parentOf: () => 8000,
          terminate: (pid) => terminated.push(pid),
        }),
      })

      expect(terminated).toEqual([5152])
      expect(swept.removed).toEqual([{ profile: directory, stopped: 5152 }])
      expect(existsSync(directory)).toBe(false)
    }))

  test("never signals a registered pid whose image is outside the profile", () =>
    withRoot(async (root) => {
      const directory = await profile(root, PREFIX + "cccccc", { pid: 5151 })
      const terminated: number[] = []
      // A stale registration can name a pid that now belongs to an unrelated program. The profile is
      // still reclaimable, but that process is never signalled.

      const swept = sweepProfiles({
        root,
        os: os({
          alive: (pid) => pid === 5151,
          imageOf: () => path.join(root, "unrelated", "openbots-cli.exe"),
          terminate: (pid) => terminated.push(pid),
        }),
      })

      expect(terminated).toEqual([])
      expect(existsSync(directory)).toBe(false)
      expect(swept.removed).toEqual([{ profile: directory }])
    }))

  test("recognises a profile by the CLI copy it stages when its registration is gone", () =>
    withRoot(async (root) => {
      // A registration can be removed by the service itself, but the staged CLI image stays and is
      // the same image a running service executes from.
      const directory = await profile(root, PREFIX + "acacac", { markers: false, stagedCli: true })
      const swept = sweepProfiles({ root, os: os() })

      expect(swept.unverified).toEqual([])
      expect(existsSync(directory)).toBe(false)
      expect(swept.removed).toEqual([{ profile: directory }])
    }))

  test("stops a service found from the process inventory when the registration is gone", () =>
    withRoot(async (root) => {
      const directory = await profile(root, PREFIX + "adadad", { markers: false, stagedCli: true })
      const terminated: number[] = []

      const swept = sweepProfiles({
        root,
        os: {
          alive: (pid) => pid === 6161,
          imageOf: () => undefined,
          terminate: (pid) => terminated.push(pid),
          // The adapter reports the processes whose image lives in this profile, from one snapshot.
          find: (candidate) => (candidate === directory ? [6161] : []),
        },
      })

      expect(terminated).toEqual([6161])
      expect(swept.removed).toEqual([{ profile: directory, stopped: 6161 }])
    }))

  test("never removes a directory that merely looks like a profile", () =>
    withRoot(async (root) => {
      const directory = await profile(root, PREFIX + "dddddd", { markers: false })
      const swept = sweepProfiles({ root, os: os() })

      // The name alone is not ownership, so a person's directory with this name survives.
      expect(existsSync(path.join(directory, "home", "chat-history.json"))).toBe(true)
      expect(swept.unverified).toEqual([directory])
      expect(swept.removed).toEqual([])
    }))

  test("keeps a recent profile even when no process holds it", () =>
    withRoot(async (root) => {
      // Freshly written by a run that has just ended, and not old enough to be abandoned.
      const directory = await profile(root, PREFIX + "eeeeee", { age: new Date() })
      const swept = sweepProfiles({ root, os: os() })

      expect(existsSync(directory)).toBe(true)
      expect(swept.retained).toEqual([directory])
    }))

  test("keeps a profile the caller is still using", () =>
    withRoot(async (root) => {
      const directory = await profile(root, PREFIX + "ffffff")
      const swept = sweepProfiles({ root, os: os(), keep: [directory] })

      expect(existsSync(directory)).toBe(true)
      expect(swept.removed).toEqual([])
    }))

  test("leaves directories that are not profiles alone", () =>
    withRoot(async (root) => {
      const other = path.join(root, "openbots-core-test-aaaaaa")

      await mkdir(other)
      await utimes(other, old, old)

      const swept = sweepProfiles({ root, os: os() })

      expect(existsSync(other)).toBe(true)
      expect(swept.removed).toEqual([])
      expect(swept.unverified).toEqual([])
    }))
})
