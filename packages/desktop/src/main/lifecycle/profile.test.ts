import { describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describeConflict, readInstance, resolveProfile, writeInstance } from "./profile"

const appData = () => mkdtempSync(path.join(tmpdir(), "openbots-profile-"))

const appId = "ai.openbot.desktop.dev"

const profile = (input: { appData: string; appPath: string; packaged?: boolean; shared?: boolean }) =>
  resolveProfile({ appData: input.appData, appId, appPath: input.appPath, packaged: !!input.packaged, shared: !!input.shared })

describe("resolveProfile", () => {
  test("the first checkout claims the shared profile so existing development data stays in place", () => {
    const data = appData()

    expect(profile({ appData: data, appPath: "/work/openbots" })).toEqual({
      userData: path.join(data, appId),
      isolated: false,
    })
    expect(JSON.parse(readFileSync(path.join(data, appId, "checkout.json"), "utf8"))).toEqual({ path: "/work/openbots" })
  })

  test("the checkout that claimed it keeps using it", () => {
    const data = appData()
    profile({ appData: data, appPath: "/work/openbots" })

    expect(profile({ appData: data, appPath: "/work/openbots" })).toEqual({
      userData: path.join(data, appId),
      isolated: false,
    })
  })

  test("another checkout works beside it instead of contending for the lock", () => {
    const data = appData()
    profile({ appData: data, appPath: "/work/openbots" })

    const other = profile({ appData: data, appPath: "/work/opencode-dev" })

    expect(other.isolated).toBe(true)
    expect(other.userData).not.toBe(path.join(data, appId))
    expect(other.userData.startsWith(path.join(data, appId) + "-")).toBe(true)
  })

  test("a checkout's isolated profile is stable across launches", () => {
    const data = appData()
    profile({ appData: data, appPath: "/work/openbots" })

    expect(profile({ appData: data, appPath: "/work/opencode-dev" }).userData).toBe(
      profile({ appData: data, appPath: "/work/opencode-dev" }).userData,
    )
  })

  test("the shared profile can be forced when a checkout needs the same sessions", () => {
    const data = appData()
    profile({ appData: data, appPath: "/work/openbots" })

    expect(profile({ appData: data, appPath: "/work/opencode-dev", shared: true })).toEqual({
      userData: path.join(data, appId),
      isolated: false,
    })
  })

  test("a packaged build always uses its channel profile", () => {
    const data = appData()
    profile({ appData: data, appPath: "/work/openbots" })

    expect(profile({ appData: data, appPath: "/Applications/OpenBots.app", packaged: true })).toEqual({
      userData: path.join(data, appId),
      isolated: false,
    })
  })
})

describe("instance records", () => {
  const record = (userData: string) => ({
    pid: 4321,
    appPath: "/work/opencode-dev",
    commit: "1a2b3c4d",
    version: "0.5.2",
    channel: "dev",
    userData,
    startedAt: "2026-11-04T09:00:00.000Z",
  })

  test("a held lock can name the running instance", () => {
    const data = appData()
    const userData = path.join(data, appId)
    writeInstance(userData, record(userData))

    expect(readInstance(userData)).toEqual(record(userData))

    const message = describeConflict(readInstance(userData), userData)

    expect(message).toContain("/work/opencode-dev")
    expect(message).toContain("1a2b3c4d")
    expect(message).toContain("4321")
  })

  test("a launch that never recorded itself still explains the conflict", () => {
    const userData = path.join(appData(), appId)

    expect(readInstance(userData)).toBeUndefined()
    expect(describeConflict(undefined, userData)).toContain(userData)
  })

  test("a corrupt record is ignored instead of blocking startup", () => {
    const userData = path.join(appData(), appId)
    writeInstance(userData, record(userData))
    writeFileSync(path.join(userData, "instance.json"), "{")

    expect(readInstance(userData)).toBeUndefined()
  })
})
