/**
 * Loads one conversation's persisted plan state.
 *
 * Every trigger — a plan event, a conversation change, a reconnection, the window returning to the
 * foreground — asks for a refresh. Requests coalesce into one in-flight load with at most one
 * trailing load, and a response is applied only while it still belongs to the newest request, so
 * an older snapshot can never overwrite newer authoritative state.
 */
export type Snapshot<T> = {
  readonly sessionID: string
  readonly value: T
}

/**
 * The value of a snapshot, but only while it still belongs to the conversation on screen.
 *
 * State is stored with the Session that produced it, so a conversation switch can never render the
 * previous conversation's plans, not even for the moment before the new snapshot arrives.
 */
export function currentSnapshot<T>(snapshot: Snapshot<T> | undefined, sessionID: string | undefined) {
  if (snapshot === undefined || sessionID === undefined || snapshot.sessionID !== sessionID) return undefined

  return snapshot.value
}

export type TaskStateReconciler<T> = {
  /** Ask for a conversation's newest state. Repeated calls in one burst share a single load. */
  request(sessionID: string | undefined): void
  /** Lifecycle catch-up: refresh only when the last successful load is older than `minAgeMs`. */
  refreshIfStale(sessionID: string | undefined, minAgeMs: number): void
  dispose(): void
}

export function createTaskStateReconciler<T>(input: {
  load: (sessionID: string) => Promise<T>
  apply: (snapshot: Snapshot<T>) => void
  onError?: (error: unknown) => void
  /** How long to wait for more triggers before loading, so a burst produces one request. */
  coalesceMs?: number
}): TaskStateReconciler<T> {
  // Bumped by every request, not only by every load: a response that a newer trigger superseded
  // is discarded even when its own load is still the one in flight.
  let generation = 0
  let queued: string | undefined
  let running = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let settledAt = 0
  let disposed = false

  const schedule = () => {
    if (disposed || running || timer !== undefined || queued === undefined) return
    timer = setTimeout(() => {
      timer = undefined
      void flush()
    }, input.coalesceMs ?? 0)
  }

  const flush = async () => {
    const sessionID = queued
    queued = undefined
    if (sessionID === undefined || disposed) return
    const ticket = ++generation
    running = true
    try {
      const value = await input.load(sessionID)
      settledAt = Date.now()
      if (disposed || ticket !== generation) return
      input.apply({ sessionID, value })
    } catch (error) {
      if (!disposed && ticket === generation) input.onError?.(error)
    } finally {
      running = false
      // A trigger that arrived while this load was in flight gets exactly one trailing load.
      schedule()
    }
  }

  const request = (sessionID: string | undefined) => {
    if (disposed) return
    generation++
    queued = sessionID
    if (sessionID === undefined) return
    schedule()
  }

  return {
    request,
    refreshIfStale(sessionID, minAgeMs) {
      if (disposed || sessionID === undefined) return
      if (Date.now() - settledAt < minAgeMs) return
      request(sessionID)
    },
    dispose() {
      disposed = true
      generation++
      queued = undefined
      if (timer === undefined) return
      clearTimeout(timer)
      timer = undefined
    },
  }
}
