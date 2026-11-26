export * as ExtensionApprovalQueue from "./approval-queue"

/**
 * The line of confirmations the protected surface will show.
 *
 * A caller that holds the surface token can ask for a dialog, so the surface has to bound how many
 * it will open: a request for the same approval joins the dialog already showing instead of opening
 * a second one, one dialog runs at a time, a short queue absorbs a legitimate burst, and everything
 * beyond that is refused rather than stacking native windows over the person's screen.
 */

export type Policy = {
  /** The window a burst is counted over. */
  readonly windowMs: number
  /** How many fresh confirmations may start in that window. */
  readonly maxPerWindow: number
  /** How many confirmations wait for the one on screen. */
  readonly maxQueued: number
}

export const defaults: Policy = { windowMs: 30_000, maxPerWindow: 6, maxQueued: 4 }

export type Result<A> =
  | { readonly kind: "answered"; readonly value: A }
  | { readonly kind: "limited"; readonly reason: string }

export function create<A>(policy: Policy = defaults) {
  const shared = new Map<string, Promise<Result<A>>>()
  const waiting: (() => void)[] = []
  const recent: number[] = []
  let busy = false

  const acquire = async () => {
    if (!busy) {
      busy = true

      return false
    }

    if (waiting.length >= policy.maxQueued) return true
    await new Promise<void>((resolve) => waiting.push(resolve))

    return false
  }

  const release = () => {
    const next = waiting.shift()

    if (next) next()
    else busy = false
  }

  return {
    /**
     * Runs `task` once for this approval id, then answers every later caller for the same id with
     * that one result: a duplicate request can never open a second confirmation.
     */
    ask(key: string, task: () => Promise<A>): Promise<Result<A>> {
      const running = shared.get(key)

      if (running) return running

      const now = Date.now()

      while (recent.length > 0 && now - recent[0]! >= policy.windowMs) recent.shift()

      if (recent.length >= policy.maxPerWindow)
        return Promise.resolve({ kind: "limited", reason: "Too many approval requests. Wait a moment and try again." })
      recent.push(now)

      const run = (async (): Promise<Result<A>> => {
        if (await acquire())
          return { kind: "limited", reason: "Too many approval requests are waiting. Finish one and try again." }

        try {
          return { kind: "answered", value: await task() }
        } finally {
          release()
        }
      })()

      shared.set(key, run)

      return run.finally(() => {
        shared.delete(key)
      })
    },
  }
}
