import type { SessionInfo, SessionsResponse } from "@opencode/client/promise"
import { pathKey } from "@/workspaces/path-key"
import { SESSION_RECENT_LIMIT, SESSION_RECENT_WINDOW } from "@/runtime/server/global-sync/types"

export const HOME_V2_SESSION_PAGE_LIMIT = 5_000

export const HOME_SESSION_LIMIT = 64

// Rows kept per directory from the fetched index: the visible limit plus the
// recent-window search bucket.
export const HOME_SESSION_INDEX_LIMIT = HOME_SESSION_LIMIT + SESSION_RECENT_LIMIT

// Cache policy limits
export const ACTIVE_PROJECT_SESSION_LIMIT = 64
export const RECENT_PROJECT_SESSION_LIMIT = 16
export const MAX_CACHED_PROJECT_DIRECTORIES = 6

export interface SessionListFilterOptions {
  directory?: string
  limit?: number
  order?: "asc" | "desc"
  parentID?: null | string
  cursor?: string
}

export async function loadHomeSessionIndex(
  list: (
    input: {
      limit: number
      order: "desc"
      parentID: null
      directory?: string
      cursor?: string
    },
    options: { signal?: AbortSignal },
  ) => Promise<SessionsResponse>,
  signal?: AbortSignal,
  directory?: string,
) {
  const now = Date.now()
  let retained: SessionInfo[] = []
  let cursor: string | undefined

  for (;;) {
    const response = await list(
      {
        limit: directory ? HOME_SESSION_INDEX_LIMIT : HOME_V2_SESSION_PAGE_LIMIT,
        order: "desc",
        parentID: null,
        ...(directory ? { directory } : {}),
        ...(cursor ? { cursor } : {}),
      },
      { signal },
    )

    // Fold each page in as it arrives
    retained = retainHomeSessions(
      [...retained, ...parseHomeSessionIndex(response.data)],
      HOME_SESSION_INDEX_LIMIT,
      now,
    )

    // If a specific directory was requested, one page with HOME_SESSION_INDEX_LIMIT suffices
    if (directory) return retained

    if (response.data.length < HOME_V2_SESSION_PAGE_LIMIT || !response.cursor.next) return retained
    cursor = response.cursor.next
  }
}

// Keep this filter for locally known sessions merged into the fetched index.
export function parseHomeSessionIndex(sessions: SessionInfo[]) {
  return sessions.filter((session) => !session.parentID && typeof session.time.archived !== "number")
}

export function mergeHomeSessionIndex(fetched: SessionInfo[], known: SessionInfo[]) {
  return parseHomeSessionIndex([
    ...new Map([...fetched, ...known].map((session) => [session.id, session] as const)).values(),
  ])
}

export function retainHomeSessions(sessions: SessionInfo[], limit: number, now: number) {
  return [...Map.groupBy(sessions, (session) => pathKey(session.location.directory)).values()].flatMap((items) => {
    const sorted = items.toSorted((a, b) => {
      const updated = (b.time.updated ?? b.time.created) - (a.time.updated ?? a.time.created)

      return updated || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    })

    const recent = sorted
      .slice(limit)
      .filter((session) => (session.time.updated ?? session.time.created) > now - SESSION_RECENT_WINDOW)
      .slice(0, SESSION_RECENT_LIMIT)

    return [...sorted.slice(0, limit), ...recent]
  })
}

/**
 * Bounded demand-driven session cache manager that stores session summaries per project directory.
 * Evicts oldest unselected directories when exceeding MAX_CACHED_PROJECT_DIRECTORIES.
 */
export class BoundedSessionIndexCache {
  private cache = new Map<string, { sessions: SessionInfo[]; lastAccessed: number; accessCount: number }>()
  private tick = 0
  private inFlight = new Map<string, Promise<SessionInfo[]>>()

  constructor(
    private maxDirectories = MAX_CACHED_PROJECT_DIRECTORIES,
    private activeLimit = ACTIVE_PROJECT_SESSION_LIMIT,
    private recentLimit = RECENT_PROJECT_SESSION_LIMIT,
  ) {}

  get(directory: string): SessionInfo[] | undefined {
    const key = pathKey(directory)
    const entry = this.cache.get(key)
    if (!entry) return undefined
    entry.lastAccessed = ++this.tick
    return entry.sessions
  }

  set(directory: string, sessions: SessionInfo[], isActive: boolean) {
    const key = pathKey(directory)
    const limit = isActive ? this.activeLimit : this.recentLimit
    const bounded = sessions.slice(0, limit)
    this.cache.set(key, { sessions: bounded, lastAccessed: ++this.tick, accessCount: 1 })
    this.evict(key)
  }

  has(directory: string): boolean {
    return this.cache.has(pathKey(directory))
  }

  size(): number {
    return this.cache.size
  }

  totalSessionCount(): number {
    let count = 0
    for (const entry of this.cache.values()) {
      count += entry.sessions.length
    }
    return count
  }

  clear() {
    this.cache.clear()
    this.inFlight.clear()
  }

  delete(directory: string): boolean {
    const key = pathKey(directory)
    this.inFlight.delete(key)
    return this.cache.delete(key)
  }

  async getOrFetch(
    directory: string,
    fetcher: (signal?: AbortSignal) => Promise<SessionInfo[]>,
    isActive: boolean,
    signal?: AbortSignal,
  ): Promise<SessionInfo[]> {
    const key = pathKey(directory)
    const existing = this.get(key)
    if (existing) return existing

    const pending = this.inFlight.get(key)
    if (pending) return pending

    const promise = fetcher(signal)
      .then((res) => {
        this.set(key, res, isActive)
        return res
      })
      .finally(() => {
        this.inFlight.delete(key)
      })

    this.inFlight.set(key, promise)
    return promise
  }

  private evict(protectedKey: string) {
    if (this.cache.size <= this.maxDirectories) return
    const entries = [...this.cache.entries()]
      .filter(([k]) => k !== protectedKey)
      .sort((a, b) => a[1].lastAccessed - b[1].lastAccessed)

    while (this.cache.size > this.maxDirectories && entries.length > 0) {
      const oldest = entries.shift()
      if (oldest) {
        this.cache.delete(oldest[0])
      }
    }
  }
}
