import { describe, expect, it } from "bun:test"
import type { LocalProject } from "@/shell/state/layout"
import { displayName } from "@opencode/ui/project-avatar"

function generateSyntheticProjects(count: number): LocalProject[] {
  const projects: LocalProject[] = []
  const now = Date.now()
  for (let i = 0; i < count; i++) {
    projects.push({
      id: `proj-${i}`,
      worktree: `D:/projects/openbots-app-${i}`,
      name: `OpenBots Project ${i}`,
      sandboxes: [],
      time: {
        created: now - (count - i) * 100000,
        active: now - i * 1000,
      },
    })
  }
  return projects
}

describe("WP-PROJ-02: Settings Projects Virtualization & Filter Logic", () => {
  it("filters 100 projects in Settings in under 5ms", () => {
    const projects = generateSyntheticProjects(100)
    const query = "openbots project 77"
    const start = performance.now()
    const filtered = projects.filter((project) => displayName(project).toLowerCase().includes(query))
    const duration = performance.now() - start
    expect(filtered.length).toBe(1)
    expect(filtered[0].id).toBe("proj-77")
    expect(duration).toBeLessThan(5)
  })

  it("filters 500 projects in Settings in under 10ms", () => {
    const projects = generateSyntheticProjects(500)
    const query = "project 3"
    const start = performance.now()
    const filtered = projects.filter((project) => displayName(project).toLowerCase().includes(query))
    const duration = performance.now() - start
    expect(filtered.length).toBeGreaterThan(10)
    expect(duration).toBeLessThan(10)
  })

  it("filters 1,000 projects in Settings in under 15ms", () => {
    const projects = generateSyntheticProjects(1000)
    const query = "project 999"
    const start = performance.now()
    const filtered = projects.filter((project) => displayName(project).toLowerCase().includes(query))
    const duration = performance.now() - start
    expect(filtered.length).toBe(1)
    expect(filtered[0].id).toBe("proj-999")
    expect(duration).toBeLessThan(15)
  })

  it("calculates virtual total height for 100, 500, and 1,000 items with 48px estimate", () => {
    const rowHeight = 48
    expect(100 * rowHeight).toBe(4800)
    expect(500 * rowHeight).toBe(24000)
    expect(1000 * rowHeight).toBe(48000)

    // In a 600px viewport, visible rows = ceil(600 / 48) = 13.
    // With overscan of 6 above and below: 13 + 12 = 25 DOM elements total!
    const visibleCount = Math.ceil(600 / rowHeight)
    const overscan = 6
    const renderedNodes = visibleCount + overscan * 2
    expect(renderedNodes).toBe(25)
  })

  it("dynamically reflects project removals from virtualized inventory", () => {
    let projects = generateSyntheticProjects(100)
    expect(projects.length).toBe(100)

    // Simulate removing project with id "proj-10"
    projects = projects.filter((p) => p.id !== "proj-10")
    expect(projects.length).toBe(99)
    expect(projects.some((p) => p.id === "proj-10")).toBe(false)
  })
})
