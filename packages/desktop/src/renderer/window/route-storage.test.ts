import { describe, expect, test } from "bun:test"
import { acceptedLastActiveUrl } from "./route-storage"

describe("desktop last active route", () => {
  test("restores current desktop routes and falls back for invalid saved routes", () => {
    expect(acceptedLastActiveUrl("/")).toBe("/")
    expect(acceptedLastActiveUrl("/settings?server=local&tab=models")).toBe("/settings?server=local&tab=models")
    expect(acceptedLastActiveUrl("/new-session?directory=C%3A%5Cwork#draft")).toBe(
      "/new-session?directory=C%3A%5Cwork#draft",
    )
    expect(acceptedLastActiveUrl("/server/wsl%3ADebian/session/abc?view=review#file")).toBe(
      "/server/wsl%3ADebian/session/abc?view=review#file",
    )
    expect(acceptedLastActiveUrl(undefined)).toBe("/")
    expect(acceptedLastActiveUrl("/settings/extra")).toBe("/")
    expect(acceptedLastActiveUrl("/new-session/extra")).toBe("/")
    expect(acceptedLastActiveUrl("/server/sidecar/session/abc/extra")).toBe("/")
  })

  test("restores the Task Center route and still refuses lookalikes", () => {
    expect(acceptedLastActiveUrl("/server/c2lkZWNhcg/tasks")).toBe("/server/c2lkZWNhcg/tasks")
    expect(acceptedLastActiveUrl("/server/c2lkZWNhcg/tasks?section=active#top")).toBe(
      "/server/c2lkZWNhcg/tasks?section=active#top",
    )
    // Same rule as every other restore case: the stored value must be one of the accepted shapes.
    expect(acceptedLastActiveUrl("/tasks")).toBe("/")
    expect(acceptedLastActiveUrl("/server//tasks")).toBe("/")
    expect(acceptedLastActiveUrl("/server/c2lkZWNhcg/tasks/extra")).toBe("/")
    expect(acceptedLastActiveUrl("/server/c2lkZWNhcg/task")).toBe("/")
    expect(acceptedLastActiveUrl("/server/c2lkZWNhcg/tasks/../settings")).toBe("/")
  })

  test("keeps every previously accepted route working", () => {
    for (const value of [
      "/",
      "/settings?server=local&tab=models",
      "/new-session?directory=C%3A%5Cwork#draft",
      "/server/wsl%3ADebian/session/abc?view=review#file",
      "/server/local/tasks",
    ]) {
      expect(acceptedLastActiveUrl(value)).toBe(value)
    }
  })
})
