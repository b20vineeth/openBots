import { describe, expect, test } from "bun:test"
import { sidebarSectionForPath, sidebarSections, unavailableSections } from "./nav-model"

describe("sidebar navigation model", () => {
  test("keeps the approved rail order", () => {
    expect(sidebarSections).toEqual([
      "home",
      "projects",
      "history",
      "agents",
      "skills",
      "scheduler",
      "plugins",
      "environments",
      "settings",
    ])
  })

  test("marks only screens this build lacks as unavailable", () => {
    expect([...unavailableSections].sort()).toEqual(["agents", "environments", "scheduler"])
  })

  test("selects the section that owns the current path", () => {
    expect(sidebarSectionForPath("/", false)).toBe("home")
    expect(sidebarSectionForPath("/new-session", false)).toBe("projects")
    expect(sidebarSectionForPath("/server/local/session/abc", false)).toBe("projects")
    expect(sidebarSectionForPath("/server/local/project/p1", false)).toBe("projects")
    expect(sidebarSectionForPath("/server/local/tasks", false)).toBe("home")
    // Settings is a surface over whatever screen opened it, so it always wins.
    expect(sidebarSectionForPath("/server/local/session/abc", true)).toBe("settings")
    expect(sidebarSectionForPath("/", true)).toBe("settings")
  })
})
