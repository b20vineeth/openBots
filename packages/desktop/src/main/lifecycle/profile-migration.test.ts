import { describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { migrate } from "./profile-migration"

const DEV = "ai.openbot.desktop.dev"
const LEGACY = "ai.openbots.desktop.dev"

const profile = () => mkdtempSync(path.join(tmpdir(), "openbots-profile-"))

/** A profile as an installed build leaves it behind: settings, drafts, window state and a legacy store. */
function legacyProfile(appData: string) {
  const legacy = path.join(appData, LEGACY)

  mkdirSync(path.join(legacy, "openbots"), { recursive: true })
  writeFileSync(path.join(legacy, "openbots.settings"), JSON.stringify({ firstLaunchOnboardingComplete: true }))
  writeFileSync(path.join(legacy, "drafts.sqlite"), "drafts")
  writeFileSync(path.join(legacy, "window-state-main.json"), "{}")
  writeFileSync(path.join(legacy, "old-store.dat"), "legacy")
  // Neither is application state, so neither is carried.
  writeFileSync(path.join(legacy, "logs.txt"), "log")
  mkdirSync(path.join(legacy, "compile-cache"), { recursive: true })

  return legacy
}

describe("legacy profile migration", () => {
  test("carries the profile to the new identity and leaves the legacy one untouched", () => {
    const appData = profile()
    const legacy = legacyProfile(appData)
    const destination = path.join(appData, DEV)

    const result = migrate(appData, DEV)

    expect(result.status).toBe("migrated")
    // The order of readdir is the file system's, so membership is what matters.
    expect(result.status === "migrated" ? [...result.entries].sort() : []).toEqual([
      "drafts.sqlite",
      "old-store.dat",
      "openbots",
      "openbots.settings",
      "window-state-main.json",
    ])
    // Projects, chats and settings are the main-process store, and they arrived intact.
    expect(readFileSync(path.join(destination, "openbots.settings"), "utf8")).toContain("firstLaunchOnboardingComplete")
    expect(readFileSync(path.join(destination, "drafts.sqlite"), "utf8")).toBe("drafts")
    // Disposable directories stay behind, and the rollback path still works.
    expect(readdirSync(destination).sort()).toEqual([
      "drafts.sqlite",
      "old-store.dat",
      "openbots",
      "openbots.settings",
      "profile-migration.json",
      "window-state-main.json",
    ])
    expect(readFileSync(path.join(legacy, "openbots.settings"), "utf8")).toContain("firstLaunchOnboardingComplete")
  })

  test("is idempotent and never overwrites what the new identity wrote", () => {
    const appData = profile()
    const destination = path.join(appData, DEV)
    legacyProfile(appData)

    expect(migrate(appData, DEV).status).toBe("migrated")
    // The user then uses the new build, which changes its own settings.
    writeFileSync(path.join(destination, "openbots.settings"), JSON.stringify({ theme: "dark" }))

    expect(migrate(appData, DEV).status).toBe("already-migrated")
    expect(readFileSync(path.join(destination, "openbots.settings"), "utf8")).toBe(JSON.stringify({ theme: "dark" }))
  })

  test("leaves a destination the new identity already used alone", () => {
    const appData = profile()
    legacyProfile(appData)
    const destination = path.join(appData, DEV)

    mkdirSync(destination, { recursive: true })
    writeFileSync(path.join(destination, "openbots.settings"), JSON.stringify({ theme: "light" }))

    expect(migrate(appData, DEV).status).toBe("destination-in-use")
    expect(readFileSync(path.join(destination, "openbots.settings"), "utf8")).toBe(JSON.stringify({ theme: "light" }))
    expect(existsSync(path.join(destination, "drafts.sqlite"))).toBe(false)
  })

  test("resumes an interrupted migration instead of treating it as a used destination", () => {
    const appData = profile()
    legacyProfile(appData)
    const destination = path.join(appData, DEV)

    // An interrupted run copied one entry, then the process died before finishing.
    mkdirSync(destination, { recursive: true })
    writeFileSync(path.join(destination, "openbots.settings"), JSON.stringify({ theme: "dark" }))
    writeFileSync(path.join(destination, "profile-migration.json"), JSON.stringify({ from: LEGACY, complete: false }))

    const result = migrate(appData, DEV)

    expect(result.status).toBe("migrated")
    // The entry that already existed was not overwritten, and everything else was completed.
    expect(readFileSync(path.join(destination, "openbots.settings"), "utf8")).toBe(JSON.stringify({ theme: "dark" }))
    expect(readFileSync(path.join(destination, "drafts.sqlite"), "utf8")).toBe("drafts")
    expect(JSON.parse(readFileSync(path.join(destination, "profile-migration.json"), "utf8"))).toMatchObject({
      from: LEGACY,
      complete: true,
    })
  })

  test("does nothing without a predecessor identity or without a legacy profile", () => {
    const appData = profile()

    // Production keeps its own identity, so it has nothing to carry across.
    expect(migrate(appData, "com.openbots.editor").status).toBe("no-predecessor")
    expect(migrate(appData, DEV).status).toBe("no-legacy-profile")
    expect(existsSync(path.join(appData, DEV))).toBe(false)
  })
})
