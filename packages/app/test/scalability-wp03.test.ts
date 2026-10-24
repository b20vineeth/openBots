import { describe, expect, it } from "bun:test"
import type { SessionInfo, SessionsResponse } from "@opencode/client/promise"
import {
  BoundedSessionIndexCache,
  loadHomeSessionIndex,
  HOME_SESSION_INDEX_LIMIT,
  ACTIVE_PROJECT_SESSION_LIMIT,
  RECENT_PROJECT_SESSION_LIMIT,
  MAX_CACHED_PROJECT_DIRECTORIES,
} from "@/home/sessions/index"

function makeSyntheticSession(id: string, directory: string, offsetMs = 0): SessionInfo {
  return {
    id,
    title: `Session ${id}`,
    slug: `session-${id}`,
    version: 1,
    location: { directory },
    time: {
      created: Date.now() - offsetMs,
      updated: Date.now() - offsetMs,
    },
  } as unknown as SessionInfo
}

describe("WP-PROJ-03: Demand-Driven Lazy Session Index and Bounded Cache", () => {
  it("loadHomeSessionIndex targets specific directory and returns bounded page", async () => {
    let requestedDirectory: string | undefined
    let requestedLimit: number | undefined

    const mockList = async (input: {
      limit: number
      order: "desc"
      parentID: null
      directory?: string
      cursor?: string
    }): Promise<SessionsResponse> => {
      requestedDirectory = input.directory
      requestedLimit = input.limit
      return {
        data: [
          makeSyntheticSession("s1", "D:/projects/app1"),
          makeSyntheticSession("s2", "D:/projects/app1"),
        ],
        cursor: {},
      } as unknown as SessionsResponse
    }

    const sessions = await loadHomeSessionIndex(mockList, undefined, "D:/projects/app1")
    expect(requestedDirectory).toBe("D:/projects/app1")
    expect(requestedLimit).toBe(HOME_SESSION_INDEX_LIMIT)
    expect(sessions.length).toBe(2)
    expect(sessions[0].location.directory).toBe("D:/projects/app1")
  })

  it("BoundedSessionIndexCache prioritizes active project and bounds size", () => {
    const cache = new BoundedSessionIndexCache(3, 4, 2)

    // Populate active project
    const activeSessions = [
      makeSyntheticSession("a1", "D:/projects/p1"),
      makeSyntheticSession("a2", "D:/projects/p1"),
      makeSyntheticSession("a3", "D:/projects/p1"),
      makeSyntheticSession("a4", "D:/projects/p1"),
      makeSyntheticSession("a5", "D:/projects/p1"),
    ]
    cache.set("D:/projects/p1", activeSessions, true)
    // Active limit = 4
    expect(cache.get("D:/projects/p1")?.length).toBe(4)

    // Populate inactive project
    const p2Sessions = [
      makeSyntheticSession("b1", "D:/projects/p2"),
      makeSyntheticSession("b2", "D:/projects/p2"),
      makeSyntheticSession("b3", "D:/projects/p2"),
    ]
    cache.set("D:/projects/p2", p2Sessions, false)
    // Inactive limit = 2
    expect(cache.get("D:/projects/p2")?.length).toBe(2)
  })

  it("BoundedSessionIndexCache performs LRU eviction when exceeding max directories", () => {
    // maxDirectories = 2
    const cache = new BoundedSessionIndexCache(2, 10, 10)

    cache.set("D:/projects/p1", [makeSyntheticSession("s1", "D:/projects/p1")], true)
    cache.set("D:/projects/p2", [makeSyntheticSession("s2", "D:/projects/p2")], false)
    expect(cache.size()).toBe(2)

    // Access p1 so p2 becomes oldest
    cache.get("D:/projects/p1")

    // Insert p3
    cache.set("D:/projects/p3", [makeSyntheticSession("s3", "D:/projects/p3")], false)
    expect(cache.size()).toBe(2)
    expect(cache.has("D:/projects/p1")).toBe(true)
    expect(cache.has("D:/projects/p3")).toBe(true)
    expect(cache.has("D:/projects/p2")).toBe(false) // p2 was evicted
  })

  it("BoundedSessionIndexCache deduplicates concurrent in-flight requests", async () => {
    const cache = new BoundedSessionIndexCache()
    let networkCalls = 0

    const fetcher = async () => {
      networkCalls++
      await new Promise((resolve) => setTimeout(resolve, 20))
      return [makeSyntheticSession("s1", "D:/projects/p1")]
    }

    // Fire 3 concurrent requests for the same directory
    const [r1, r2, r3] = await Promise.all([
      cache.getOrFetch("D:/projects/p1", fetcher, true),
      cache.getOrFetch("D:/projects/p1", fetcher, true),
      cache.getOrFetch("D:/projects/p1", fetcher, true),
    ])

    expect(networkCalls).toBe(1)
    expect(r1.length).toBe(1)
    expect(r2.length).toBe(1)
    expect(r3.length).toBe(1)
  })

  it("rapid project switching with AbortSignal ignores/aborts stale responses", async () => {
    let aborted = false
    const controller = new AbortController()

    const mockStaleList = async (
      _input: unknown,
      options: { signal?: AbortSignal },
    ): Promise<SessionsResponse> => {
      return new Promise((resolve, reject) => {
        options.signal?.addEventListener("abort", () => {
          aborted = true
          reject(new Error("Aborted"))
        })
      })
    }

    // Switch rapidly: trigger load then abort
    const promise = loadHomeSessionIndex(mockStaleList, controller.signal, "D:/projects/p1")
    controller.abort()

    await expect(promise).rejects.toThrow("Aborted")
    expect(aborted).toBe(true)
  })
})
