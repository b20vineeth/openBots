import { describe, expect, test } from "bun:test"
import { sidebarGroups, sidebarSectionForPath, sidebarSections } from "./nav-model"

describe("sidebar navigation model", () => {
  test("lists the approved destinations in order", () => {
    expect(sidebarGroups).toEqual([
      ["home"],
      ["scheduler", "knowledge"],
      ["skills", "plugins", "environment"],
      ["settings"],
    ])
    expect(sidebarSections).toEqual([
      "home",
      "scheduler",
      "knowledge",
      "skills",
      "plugins",
      "environment",
      "settings",
    ])
  })

  test("selects the section that owns the current path", () => {
    expect(sidebarSectionForPath("/")).toBe("home")
    // Projects, conversations, and the Task Center are reachable from Home.
    expect(sidebarSectionForPath("/new-session")).toBe("home")
    expect(sidebarSectionForPath("/server/local/session/abc")).toBe("home")
    expect(sidebarSectionForPath("/server/local/project/p1")).toBe("home")
    expect(sidebarSectionForPath("/server/local/tasks")).toBe("home")
    expect(sidebarSectionForPath("/server/local/scheduler")).toBe("scheduler")
    expect(sidebarSectionForPath("/server/local/knowledge")).toBe("knowledge")
  })

  test("maps Settings entries onto their rail destinations", () => {
    expect(sidebarSectionForPath("/", { tab: "extensions", subtab: "skills" })).toBe("skills")
    expect(sidebarSectionForPath("/", { tab: "extensions", subtab: "plugins" })).toBe("plugins")
    // MCP servers stay inside Plugins.
    expect(sidebarSectionForPath("/", { tab: "extensions", subtab: "mcps" })).toBe("plugins")
    expect(sidebarSectionForPath("/", { tab: "environments" })).toBe("environment")
    expect(sidebarSectionForPath("/", { tab: "general" })).toBe("settings")
    expect(sidebarSectionForPath("/", { tab: "profile" })).toBe("settings")
  })
})
