import type { OpenCodeEvent } from "@openbots/client/promise"

/**
 * The lifecycle event types the projection reacts to. The screen does not map these events itself;
 * it asks the server's projection for a fresh bounded snapshot, so the rules stay in one place.
 */
export const TASK_EVENTS = [
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.inbox.enqueued",
  "session.deleted",
  "shell.created",
  "shell.exited",
  "pty.created",
  "pty.exited",
] as const satisfies ReadonlyArray<OpenCodeEvent["type"]>

export type Subscribe = (type: OpenCodeEvent["type"], handler: () => void) => () => void

/**
 * Registers one listener per lifecycle event and returns the cleanup. Callers own the cleanup and
 * must run it on disposal, so navigating away leaves no listener behind.
 */
export function subscribeTasks(subscribe: Subscribe, refresh: () => void) {
  const offs = TASK_EVENTS.map((type) => subscribe(type, refresh))
  return () => {
    for (const off of offs) off()
  }
}

/**
 * Coalesces a burst of events into one refresh, and one more for anything that arrived while a
 * request was in flight. No timer runs while the screen is idle.
 */
export function createRefreshQueue(refresh: () => Promise<void>) {
  let running = false
  let queued = false
  let disposed = false
  return {
    request() {
      if (disposed) return
      if (running) {
        queued = true
        return
      }
      running = true
      void refresh().finally(() => {
        running = false
        if (disposed) return
        if (queued) {
          queued = false
          this.request()
        }
      })
    },
    dispose() {
      disposed = true
    },
  }
}
