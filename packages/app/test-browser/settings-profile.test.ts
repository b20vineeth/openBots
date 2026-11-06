import { describe, expect, test } from "bun:test"
import { Result } from "effect"
import { createComputed, createRoot } from "solid-js"
import type { Platform } from "@/runtime/platform/platform"
import { flushPersisted } from "@/runtime/persistence/persist"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { createProfileSettings, defaultSettings, settingsPersistence } from "@/settings/model"

const web: Platform = {
  platform: "web",
  openExternal: () => undefined,
  restart: async () => undefined,
  notify: async () => undefined,
}

function openSettings(key: string) {
  const target = Persist.global(key)
  const storageKey = `${target.storage}:${target.key}`

  return createRoot((dispose) => {
    const [store, setStore] = persisted(target, settingsPersistence, defaultSettings, web)

    return { store, setStore, profile: createProfileSettings(store, setStore), storageKey, dispose }
  })
}

describe("profile persistence", () => {
  test("persists the preferred name across a restart", () => {
    const first = openSettings("settings-profile-round-trip")
    expect(first.profile.name()).toBe("")
    expect(Result.isSuccess(first.profile.setName("  Ada Lovelace  "))).toBe(true)
    expect(first.profile.name()).toBe("Ada Lovelace")
    flushPersisted()
    expect(JSON.parse(localStorage.getItem(first.storageKey)!)).toMatchObject({ profile: { name: "Ada Lovelace" } })
    first.dispose()

    const second = openSettings("settings-profile-round-trip")
    expect(second.profile.name()).toBe("Ada Lovelace")
    second.dispose()
  })

  test("notifies readers when the name changes", () => {
    const value = openSettings("settings-profile-reactive")

    createRoot((dispose) => {
      const seen: string[] = []
      createComputed(() => seen.push(value.profile.name()))
      expect(seen).toEqual([""])

      value.profile.setName("Ada")
      expect(seen).toEqual(["", "Ada"])
      dispose()
    })

    value.dispose()
  })

  test("rejects an invalid name without changing the stored name", () => {
    const value = openSettings("settings-profile-invalid")
    expect(Result.isSuccess(value.profile.setName("Ada"))).toBe(true)
    flushPersisted()

    const rejected = value.profile.setName("   ")
    expect(Result.isFailure(rejected)).toBe(true)
    expect(Result.isFailure(rejected) ? rejected.failure : "").toBe("Enter a preferred name.")
    expect(value.profile.name()).toBe("Ada")
    flushPersisted()
    expect(JSON.parse(localStorage.getItem(value.storageKey)!)).toMatchObject({ profile: { name: "Ada" } })
    value.dispose()
  })

  test("keeps every other settings category when the name changes", () => {
    const target = Persist.global("settings-profile-preserve")
    localStorage.setItem(
      `${target.storage}:${target.key}`,
      JSON.stringify({
        general: { showFileTree: true, followUpBehavior: "queue" },
        appearance: { fontSize: 18, mono: "Custom Mono" },
        keybinds: { "session.new": "mod+n" },
        permissions: { autoApprove: true, autoApproveProjects: { project: false } },
        workspaces: { defaultDestination: "new", lastUsed: { project: "workspace" } },
        notifications: { agent: false },
        sounds: { agent: "custom" },
      }),
    )

    const first = openSettings("settings-profile-preserve")
    expect(Result.isSuccess(first.profile.setName("Ada"))).toBe(true)
    flushPersisted()
    first.dispose()

    const second = openSettings("settings-profile-preserve")
    expect(second.profile.name()).toBe("Ada")
    expect(second.store.general).toMatchObject({ showFileTree: true, followUpBehavior: "queue" })
    expect(second.store.appearance).toMatchObject({ fontSize: 18, mono: "Custom Mono" })
    expect(second.store.keybinds).toEqual({ "session.new": "mod+n" })
    expect(second.store.permissions).toEqual({ autoApprove: true, autoApproveProjects: { project: false } })
    expect(second.store.workspaces).toEqual({ defaultDestination: "new", lastUsed: { project: "workspace" } })
    expect(second.store.notifications).toMatchObject({ agent: false })
    expect(second.store.sounds).toMatchObject({ agent: "custom" })
    second.dispose()
  })

  // Last in the file: a failed write disables the storage scope for the rest of the process.
  test("leaves the in-memory name and durable document unchanged when the write fails", () => {
    const seeded = openSettings("settings-profile-write-failure")
    expect(Result.isSuccess(seeded.profile.setName("Grace"))).toBe(true)
    flushPersisted()
    const existing = localStorage.getItem(seeded.storageKey)!
    seeded.dispose()

    const values = new Map([[seeded.storageKey, existing]])
    const attempts: string[] = []
    const storage: Storage = {
      get length() {
        return values.size
      },
      key: (index) => [...values.keys()][index] ?? null,
      clear: () => values.clear(),
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => {
        attempts.push(key)

        if (key === seeded.storageKey) throw new Error("storage set failed")
        values.set(key, value)
      },
      removeItem: (key) => void values.delete(key),
    }

    const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage")!
    Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true })

    try {
      const value = openSettings("settings-profile-write-failure")
      expect(value.profile.name()).toBe("Grace")
      expect(Result.isSuccess(value.profile.setName("Ada"))).toBe(true)
      expect(() => flushPersisted()).not.toThrow()
      expect(attempts).toContain(seeded.storageKey)
      expect(value.profile.name()).toBe("Ada")
      expect(values.get(seeded.storageKey)).toBe(existing)
      value.dispose()
    } finally {
      Object.defineProperty(globalThis, "localStorage", original)
    }
  })
})
