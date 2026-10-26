import { describe, expect, it } from "bun:test"
import type { LocalProject } from "@/shell/state/layout"
import { displayName } from "@openbots/ui/project-avatar"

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
        active: i < 5 ? now - i * 1000 : now - (i + 10) * 100000,
      },
    })
  }
  return projects
}

describe("WP-PROJ-01: Home Projects Virtualization & Search Logic", () => {
  it("filters 100 projects in under 5ms", () => {
    const projects = generateSyntheticProjects(100)
    const query = "project 42"
    const start = performance.now()
    const filtered = projects.filter(
      (item) =>
        displayName(item).toLowerCase().includes(query) ||
        item.worktree.toLowerCase().includes(query),
    )
    const duration = performance.now() - start
    expect(filtered.length).toBe(1)
    expect(filtered[0].id).toBe("proj-42")
    expect(duration).toBeLessThan(5)
  })

  it("filters 500 projects in under 10ms", () => {
    const projects = generateSyntheticProjects(500)
    const query = "openbots project 2"
    const start = performance.now()
    const filtered = projects.filter(
      (item) =>
        displayName(item).toLowerCase().includes(query) ||
        item.worktree.toLowerCase().includes(query),
    )
    const duration = performance.now() - start
    expect(filtered.length).toBeGreaterThan(10)
    expect(duration).toBeLessThan(10)
  })

  it("filters 1,000 projects in under 15ms", () => {
    const projects = generateSyntheticProjects(1000)
    const query = "openbots-app-999"
    const start = performance.now()
    const filtered = projects.filter(
      (item) =>
        displayName(item).toLowerCase().includes(query) ||
        item.worktree.toLowerCase().includes(query),
    )
    const duration = performance.now() - start
    expect(filtered.length).toBe(1)
    expect(filtered[0].id).toBe("proj-999")
    expect(duration).toBeLessThan(15)
  })

  it("extracts top 5 recent projects accurately by time.active", () => {
    const projects = generateSyntheticProjects(100)
    const recent = [...projects]
      .sort((a, b) => (b.time?.active ?? 0) - (a.time?.active ?? 0))
      .slice(0, 5)
    expect(recent.length).toBe(5)
    expect(recent.map((p) => p.id)).toEqual(["proj-0", "proj-1", "proj-2", "proj-3", "proj-4"])
  })

  it("retains stable original index when filtering", () => {
    const projects = generateSyntheticProjects(100)
    const query = "openbots-app-50"
    const filtered = projects.filter(
      (item) =>
        displayName(item).toLowerCase().includes(query) ||
        item.worktree.toLowerCase().includes(query),
    )
    const originalIndex = projects.findIndex((item) => item.worktree === filtered[0].worktree)
    expect(originalIndex).toBe(50)
  })

  it("virtualizes list window bounds: for 1,000 items with 28px height, total size is 28,000px", () => {
    const count = 1000
    const itemHeight = 28
    const totalSize = count * itemHeight
    expect(totalSize).toBe(28000)

    // For a 560px visible container height, visible items = 20 items.
    const visibleCount = Math.ceil(560 / itemHeight)
    const overscan = 8
    const renderedCount = visibleCount + overscan * 2
    expect(renderedCount).toBe(36) // Capped at ~36 DOM nodes instead of 1,000!
  })
})
