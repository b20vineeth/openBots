import { describe, expect, test } from "bun:test"
import { acceptedWorkspaceUrl, getLastActiveWorkspaceUrl, setLastActiveWorkspaceUrl } from "./route-storage"

// Stands in for the renderer's localStorage. The key names are the compatibility surface with
// installs written by earlier versions, so the legacy key stays spelled out here.
function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))

  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  }
}

const legacyKey = (windowID: string) => `openbots.desktop.window.${windowID}.last-active-url`

describe("desktop startup route", () => {
  test("persists a session destination with its query and fragment", () => {
    const storage = memoryStorage()
    const url = "/server/wsl%3ADebian/session/abc?view=review#file"

    setLastActiveWorkspaceUrl("w1", url, storage)

    expect(getLastActiveWorkspaceUrl("w1", storage)).toBe(url)
  })

  test("keeps the saved session when the user opens Settings", () => {
    const storage = memoryStorage()
    const session = "/server/local/session/abc?view=review#file"

    setLastActiveWorkspaceUrl("w1", session, storage)
    setLastActiveWorkspaceUrl("w1", "/settings?server=local&tab=models", storage)

    expect(getLastActiveWorkspaceUrl("w1", storage)).toBe(session)
  })

  test("repeated navigation between Settings and the workspace keeps the latest destination", () => {
    const storage = memoryStorage()

    setLastActiveWorkspaceUrl("w1", "/server/local/session/first", storage)
    setLastActiveWorkspaceUrl("w1", "/settings", storage)
    setLastActiveWorkspaceUrl("w1", "/server/local/session/second?tab=chat#tail", storage)
    setLastActiveWorkspaceUrl("w1", "/settings?server=local", storage)
    setLastActiveWorkspaceUrl("w1", "/settings", storage)

    expect(getLastActiveWorkspaceUrl("w1", storage)).toBe("/server/local/session/second?tab=chat#tail")
  })

  test("never restores Settings at startup", () => {
    expect(acceptedWorkspaceUrl("/settings?server=local&tab=models")).toBeUndefined()
    expect(getLastActiveWorkspaceUrl("w1", memoryStorage({ [legacyKey("w1")]: "/settings?tab=models" }))).toBe("/")

    const storage = memoryStorage()
    setLastActiveWorkspaceUrl("w1", "/settings", storage)

    expect(getLastActiveWorkspaceUrl("w1", storage)).toBe("/")
  })

  test("an install whose only saved route is Settings falls back to the workspace", () => {
    expect(getLastActiveWorkspaceUrl("w1", memoryStorage({ [legacyKey("w1")]: "/settings" }))).toBe("/")
  })

  test("reads the destination an earlier version stored", () => {
    const session = "/server/local/session/abc?view=review#file"

    expect(getLastActiveWorkspaceUrl("w1", memoryStorage({ [legacyKey("w1")]: session }))).toBe(session)
  })

  test("a newer saved destination wins over the legacy value", () => {
    const storage = memoryStorage({ [legacyKey("w1")]: "/server/local/session/old" })

    setLastActiveWorkspaceUrl("w1", "/server/local/session/new", storage)

    expect(getLastActiveWorkspaceUrl("w1", storage)).toBe("/server/local/session/new")
  })

  test("no stored destination falls back to the workspace", () => {
    expect(getLastActiveWorkspaceUrl("w1", memoryStorage())).toBe("/")
    expect(getLastActiveWorkspaceUrl("w1", undefined)).toBe("/")
  })

  test("keeps windows independent", () => {
    const storage = memoryStorage()

    setLastActiveWorkspaceUrl("w1", "/server/local/session/first", storage)
    setLastActiveWorkspaceUrl("w2", "/server/local/session/second", storage)
    setLastActiveWorkspaceUrl("w2", "/settings", storage)

    expect(getLastActiveWorkspaceUrl("w1", storage)).toBe("/server/local/session/first")
    expect(getLastActiveWorkspaceUrl("w2", storage)).toBe("/server/local/session/second")
  })

  test("accepts the workspace routes a launch may restore", () => {
    for (const value of [
      "/",
      "/new-session?directory=C%3A%5Cwork#draft",
      "/new-session",
      "/server/wsl%3ADebian/session/abc?view=review#file",
      "/server/c2lkZWNhcg/tasks?section=active#top",
    ]) {
      expect(acceptedWorkspaceUrl(value)).toBe(value)
    }
  })

  test("rejects routes and lookalikes a launch must not restore", () => {
    for (const value of [
      undefined,
      null,
      "",
      "/settings",
      "/settings?server=local&tab=models",
      "/settings/extra",
      "/new-session/extra",
      "/server/sidecar/session/abc/extra",
      "/tasks",
      "/server//tasks",
      "/server/c2lkZWNhcg/tasks/extra",
      "/server/c2lkZWNhcg/task",
      "/server/c2lkZWNhcg/tasks/../settings",
    ]) {
      expect(acceptedWorkspaceUrl(value)).toBeUndefined()
    }
  })
})
