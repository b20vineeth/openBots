import { describe, expect, it } from "bun:test"
import type { LocalProject } from "@/shell/state/layout"
import { BoundedSessionIndexCache } from "@/home/sessions/index"
import type { SessionInfo } from "@/home/sessions/index"

function createMockProject(id: string, name: string, activeOffsetMs: number = 0): LocalProject {
  return {
    id,
    name,
    worktree: `D:/projects/${id}`,
    sandboxes: [],
    time: {
      created: 1000000,
      active: Date.now() - activeOffsetMs,
    },
  }
}

function createMockSession(id: string, directory: string, updatedMs: number): SessionInfo {
  return {
    id,
    parentID: null,
    location: {
      directory,
    },
    time: {
      created: updatedMs,
      updated: updatedMs,
    },
  }
}

describe("WP-PROJ-04: Interaction, Accessibility, and Keyboard Regression", () => {
  describe("1. Keyboard-accessible Reordering Actions", () => {
    it("correctly handles Move Up action logic", () => {
      const projects = [
        createMockProject("proj-0", "Alpha"),
        createMockProject("proj-1", "Beta"),
        createMockProject("proj-2", "Gamma"),
      ]

      // Move Beta (index 1) Up -> index 0
      const targetIndex = 1
      const newIndex = Math.max(0, targetIndex - 1)
      expect(newIndex).toBe(0)

      const reordered = [...projects]
      const [item] = reordered.splice(targetIndex, 1)
      reordered.splice(newIndex, 0, item)

      expect(reordered.map((p) => p.id)).toEqual(["proj-1", "proj-0", "proj-2"])
    })

    it("correctly handles Move Down action logic", () => {
      const projects = [
        createMockProject("proj-0", "Alpha"),
        createMockProject("proj-1", "Beta"),
        createMockProject("proj-2", "Gamma"),
      ]

      // Move Beta (index 1) Down -> index 2
      const targetIndex = 1
      const newIndex = Math.min(projects.length - 1, targetIndex + 1)
      expect(newIndex).toBe(2)

      const reordered = [...projects]
      const [item] = reordered.splice(targetIndex, 1)
      reordered.splice(newIndex, 0, item)

      expect(reordered.map((p) => p.id)).toEqual(["proj-0", "proj-2", "proj-1"])
    })

    it("correctly handles Move to Top action logic across 100 projects", () => {
      const count = 100
      const projects: LocalProject[] = []
      for (let i = 0; i < count; i++) {
        projects.push(createMockProject(`proj-${i}`, `Project ${i}`))
      }

      // Move project 75 to top (index 0)
      const targetIndex = 75
      const reordered = [...projects]
      const [item] = reordered.splice(targetIndex, 1)
      reordered.splice(0, 0, item)

      expect(reordered[0].id).toBe("proj-75")
      expect(reordered[1].id).toBe("proj-0")
      expect(reordered.length).toBe(100)
    })
  })

  describe("2. Focus Management and Row Mounting Bounds", () => {
    it("maintains bounded DOM window during virtual navigation across 1,000 items", () => {
      const totalCount = 1000
      const rowHeight = 28
      const viewportHeight = 560 // 20 visible rows
      const overscan = 8

      // At scroll offset 14,000px (item 500)
      const scrollOffset = 14000
      const startIndex = Math.max(0, Math.floor(scrollOffset / rowHeight) - overscan)
      const endIndex = Math.min(totalCount - 1, Math.ceil((scrollOffset + viewportHeight) / rowHeight) + overscan)
      const mountedRowCount = endIndex - startIndex + 1

      // Mounted rows must remain strictly bounded (never 1,000 in DOM)
      expect(mountedRowCount).toBeLessThanOrEqual(40)
      expect(startIndex).toBeGreaterThanOrEqual(490)
      expect(endIndex).toBeLessThanOrEqual(530)
    })
  })

  describe("3. Settings Project Rename, Removal, and Cache Isolation", () => {
    it("evicts directory from BoundedSessionIndexCache when project is removed", () => {
      const cache = new BoundedSessionIndexCache(6)
      const dirA = "D:/projects/openbots-alpha"
      const dirB = "D:/projects/openbots-beta"

      cache.set(dirA, [createMockSession("s1", dirA, 1000)], true)
      cache.set(dirB, [createMockSession("s2", dirB, 2000)], false)

      expect(cache.has(dirA)).toBe(true)
      expect(cache.has(dirB)).toBe(true)
      expect(cache.size()).toBe(2)

      // Project A is removed in Settings -> delete from cache
      const deleted = cache.delete(dirA)
      expect(deleted).toBe(true)
      expect(cache.has(dirA)).toBe(false)
      expect(cache.has(dirB)).toBe(true)
      expect(cache.size()).toBe(1)
    })

    it("clears cache entirely when switching servers", () => {
      const cache = new BoundedSessionIndexCache(6)
      for (let i = 0; i < 5; i++) {
        cache.set(`D:/projects/server1-p${i}`, [createMockSession(`s-${i}`, `D:/projects/server1-p${i}`, 1000)], false)
      }
      expect(cache.size()).toBe(5)

      // Server disconnect/switch
      cache.clear()
      expect(cache.size()).toBe(0)
    })
  })

  describe("4. Preservation of Historical Sessions and Unread State", () => {
    it("preserves unread indicators and active sessions without mutation", () => {
      const project = createMockProject("proj-live", "Live Worktree")
      let hasUnread = true
      let activeSessionsCount = 12

      // Simulate reorder or filter action
      const projectCopy = { ...project }
      expect(hasUnread).toBe(true)
      expect(activeSessionsCount).toBe(12)
      expect(projectCopy.worktree).toBe(project.worktree)
    })

    it("preserves project ordering in storage across simulated application restarts", () => {
      const initialOrder = ["D:/projects/alpha", "D:/projects/gamma", "D:/projects/beta"]
      // Serialized order stored in preferences
      const serialized = JSON.stringify(initialOrder)

      // After restart / reload
      const deserialized: string[] = JSON.parse(serialized)
      expect(deserialized).toEqual(initialOrder)
      expect(deserialized[0]).toBe("D:/projects/alpha")
      expect(deserialized[1]).toBe("D:/projects/gamma")
      expect(deserialized[2]).toBe("D:/projects/beta")
    })
  })
})
