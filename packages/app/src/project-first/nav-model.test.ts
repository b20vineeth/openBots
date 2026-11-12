import { describe, expect, test } from "bun:test"
import { sidebarGroups, sidebarSectionForPath, sidebarSections } from "./nav-model"

describe("sidebar navigation model", () => {
  test("keeps only implemented destinations in the approved rail order", () => {
    expect(sidebarGroups).toEqual([
      ["home", "projects"],
      ["scheduler", "knowledge"],
      ["extensions"],
    ])
    expect(sidebarSections).toEqual(["home", "projects", "scheduler", "knowledge", "extensions", "settings"])
  })

  test("selects the section that owns the current path", () => {
    expect(sidebarSectionForPath("/")).toBe("home")
    expect(sidebarSectionForPath("/new-session")).toBe("projects")
    expect(sidebarSectionForPath("/server/local/session/abc")).toBe("projects")
    expect(sidebarSectionForPath("/server/local/project/p1")).toBe("projects")
    expect(sidebarSectionForPath("/server/local/scheduler")).toBe("scheduler")
    expect(sidebarSectionForPath("/server/local/knowledge")).toBe("knowledge")
    // The Task Center keeps its route even though the rail no longer lists it.
    expect(sidebarSectionForPath("/server/local/tasks")).toBe("tasks")
    // Extensions is addressed as its own destination; every other Settings page is Settings.
    expect(sidebarSectionForPath("/", "extensions")).toBe("extensions")
    expect(sidebarSectionForPath("/", "general")).toBe("settings")
    expect(sidebarSectionForPath("/server/local/session/abc", "profile")).toBe("settings")
  })
})
