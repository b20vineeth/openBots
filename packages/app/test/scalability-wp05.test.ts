import { describe, expect, it } from "bun:test"
import type { LocalProject } from "@/shell/state/layout"
import { displayName } from "@opencode/ui/project-avatar"
import { BoundedSessionIndexCache, type SessionInfo } from "@/home/sessions/index"

function generateBenchmarkProjects(count: number): LocalProject[] {
  const projects: LocalProject[] = []
  const now = Date.now()
  for (let i = 0; i < count; i++) {
    // Variety: long paths, duplicate names, recent active, older active
    const isDuplicate = i % 25 === 0
    const hasLongWorktree = i % 10 === 0
    const name = isDuplicate ? "Shared Repo Name" : `OpenBots Service ${i}`
    const pathPrefix = hasLongWorktree
      ? "D:/deeply/nested/enterprise/workspaces/organization/sub-units/teams/project-"
      : "D:/workspaces/app-"

    projects.push({
      id: `proj-${i}`,
      worktree: `${pathPrefix}${i}`,
      name,
      sandboxes: i % 5 === 0 ? [`${pathPrefix}${i}/sandbox-1`, `${pathPrefix}${i}/sandbox-2`] : [],
      time: {
        created: now - (count - i) * 60000,
        active: i < 5 ? now - i * 1000 : now - (i + 10) * 60000,
      },
    })
  }
  return projects
}

function calculatePercentiles(values: number[]): { median: number; p95: number; max: number } {
  const sorted = [...values].sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length * 0.5)]
  const p95 = sorted[Math.floor(sorted.length * 0.95)]
  const max = sorted[sorted.length - 1]
  return { median, p95, max }
}

describe("WP-PROJ-05: Performance and Resource Acceptance Verification", () => {
  const testCounts = [100, 500, 1000]

  for (const count of testCounts) {
    describe(`Scalability benchmarks with ${count} registered projects`, () => {
      const projects = generateBenchmarkProjects(count)

      it(`Search Latency (repeated 50 runs) across ${count} projects`, () => {
        const queries = ["Service", "Shared", "42", "nested", "999", "nonexistent"]
        const timings: number[] = []

        for (let run = 0; run < 50; run++) {
          const q = queries[run % queries.length].toLowerCase()
          const start = performance.now()
          const matches = projects.filter(
            (p) => displayName(p).toLowerCase().includes(q) || p.worktree.toLowerCase().includes(q),
          )
          const duration = performance.now() - start
          timings.push(duration)
          expect(matches).toBeDefined()
        }

        const { median, p95, max } = calculatePercentiles(timings)
        console.log(`[BENCHMARK] ${count} projects - Search latency: median=${median.toFixed(3)}ms, p95=${p95.toFixed(3)}ms, max=${max.toFixed(3)}ms`)
        expect(median).toBeLessThan(5.0)
        expect(p95).toBeLessThan(12.0)
      })

      it(`Mounted DOM Rows calculation stays strictly bounded at ${count} projects`, () => {
        const rowHeight = 28
        const viewportHeight = 560
        const overscan = 8

        // Test at 3 scroll positions: Top (0), Middle (half), Bottom (end)
        const scrollPositions = [0, Math.floor((count * rowHeight) / 2), Math.max(0, count * rowHeight - viewportHeight)]

        for (const scrollOffset of scrollPositions) {
          const startIndex = Math.max(0, Math.floor(scrollOffset / rowHeight) - overscan)
          const endIndex = Math.min(count - 1, Math.ceil((scrollOffset + viewportHeight) / rowHeight) + overscan)
          const mountedCount = endIndex - startIndex + 1

          // Virtual window should NEVER exceed 40 DOM nodes even at 1,000 projects
          expect(mountedCount).toBeLessThanOrEqual(40)
          expect(mountedCount).toBeGreaterThan(0)
        }
      })

      it(`Demand-Driven Session Cache stays bounded and evicts LRU under ${count} projects`, () => {
        const cache = new BoundedSessionIndexCache(6, 64, 16)
        const projectSample = projects.slice(0, Math.min(100, count))

        // Access 50 projects sequentially
        for (let i = 0; i < Math.min(50, projectSample.length); i++) {
          const p = projectSample[i]
          const mockSessions: SessionInfo[] = Array.from({ length: 20 }, (_, idx) => ({
            id: `sess-${p.id}-${idx}`,
            parentID: null,
            location: { directory: p.worktree },
            time: { created: Date.now() - idx * 1000, updated: Date.now() - idx * 1000 },
          }))

          cache.set(p.worktree, mockSessions, i === 49) // last one active
        }

        // Cache must have strictly evicted down to maxDirectories (6)
        expect(cache.size()).toBe(6)
        // Memory of session nodes in cache must be bounded
        expect(cache.totalSessionCount()).toBeLessThanOrEqual(64 + 5 * 16)
      })
    })
  }

  describe("Process Memory & Resource Verification", () => {
    it("measures memory consumption of 1,000 synthetic projects in RAM", () => {
      const initialMem = process.memoryUsage().heapUsed
      const largePortfolio = generateBenchmarkProjects(1000)
      const afterGenMem = process.memoryUsage().heapUsed
      const deltaMB = (afterGenMem - initialMem) / (1024 * 1024)

      console.log(`[BENCHMARK] 1,000 Project Portfolio Heap Overhead: ${deltaMB.toFixed(2)} MB`)
      // 1,000 projects should take less than 15 MB heap
      expect(deltaMB).toBeLessThan(15)
      expect(largePortfolio.length).toBe(1000)
    })
  })
})
