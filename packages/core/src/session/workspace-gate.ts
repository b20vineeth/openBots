export * as WorkspaceGate from "./workspace-gate.js"

import type { Session } from "@openbots/schema/session"
import { Clock, Context, Deferred, Effect, Layer, Ref } from "effect"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { FSUtil } from "@openbots/util/fs-util"

/**
 * Keeps mutating work in one workspace from running beside other mutating work.
 *
 * A task that only reads may hold the workspace beside anything: it cannot be overwritten and
 * it cannot corrupt the tree. A task that writes, runs commands, or touches Git holds the
 * workspace alone, first come first served, so a second writer starts from what the first one
 * actually left behind instead of from a stale copy it read earlier.
 *
 * The gate is process-global and keyed by the resolved directory, so two plans in the same
 * folder coordinate too. It does not coordinate with editors, other processes, or a user's own
 * shell.
 */

export interface Holder {
  readonly owner: string
  readonly since: number
}

export interface Snapshot {
  readonly workspace: string
  /** The writer holding the workspace, if one does. */
  readonly exclusive?: Holder
  readonly readers: readonly Holder[]
  /** Writers waiting for the workspace, oldest first. */
  readonly queued: readonly { readonly owner: string; readonly queuedAt: number }[]
}

export interface Interface {
  /**
   * Holds the workspace until `release`. A read-only holder returns immediately; a writer
   * waits in arrival order for the current writer to release. Interrupting a waiter removes
   * it from the queue, so cancelled work never takes the workspace.
   */
  readonly acquire: (input: {
    readonly workspace: string
    readonly owner: string
    readonly exclusive?: boolean
  }) => Effect.Effect<void>
  /** Frees an owner's hold, whether reader or writer. Idempotent; reports whether it changed. */
  readonly release: (input: { readonly workspace: string; readonly owner: string }) => Effect.Effect<boolean>
  readonly status: (workspace: string) => Effect.Effect<Snapshot>
  /**
   * Records that a child session runs inside a hold its owner already has. A scheduler takes the
   * workspace once for a task, then every tool that task's child session runs is already covered;
   * without this, a tool-level acquire would wait for the scheduler's own hold forever.
   */
  readonly attach: (input: {
    readonly workspace: string
    readonly owner: string
    readonly sessionID: Session.ID
  }) => Effect.Effect<void>
  /** Whether this session is already running inside a hold for this workspace. */
  readonly covered: (input: { readonly workspace: string; readonly sessionID: Session.ID }) => Effect.Effect<boolean>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/WorkspaceGate") {}

type Waiter = {
  readonly owner: string
  readonly queuedAt: number
  readonly waiting: Deferred.Deferred<"granted" | "abandoned">
}

type State = {
  readonly exclusive?: Holder
  readonly readers: Map<string, Holder>
  readonly queue: Waiter[]
  /** Sessions running under a holder, keyed by session, valued by the holder's owner. */
  readonly covers: Map<Session.ID, string>
}

const fresh = (): State => ({ readers: new Map(), queue: [], covers: new Map() })

/**
 * One directory must not key twice because a caller spelled it differently. macOS and Windows
 * compare paths case-insensitively, so the key follows them there.
 */
export function key(workspace: string): string {
  const resolved = FSUtil.resolve(workspace)
  return process.platform === "win32" || process.platform === "darwin" ? resolved.toLowerCase() : resolved
}

export const make = Effect.gen(function* () {
  const state = yield* Ref.make(new Map<string, State>())

  /** Hands the workspace to the oldest waiting writer once nobody holds it. */
  const drain = (workspace: string) =>
    Effect.gen(function* () {
      const granted = yield* Ref.modify(state, (current) => {
        const entry = current.get(workspace)
        // A writer starts only once the readers that were already inside have finished, so the
        // tree it sees is the one they left. Readers arriving later are not held back.
        if (entry === undefined || entry.exclusive !== undefined || entry.readers.size > 0) return [undefined, current]
        const [next] = entry.queue.splice(0, 1)
        if (next === undefined) return [undefined, current]
        current.set(workspace, { ...entry, exclusive: { owner: next.owner, since: next.queuedAt } })
        return [next, current]
      })
      // Signalled uninterruptibly: a granted writer is already recorded as the holder, so a
      // cancel that lands mid-grant must not leave a hold nobody was told about.
      if (granted !== undefined) yield* Effect.uninterruptible(Deferred.succeed(granted.waiting, "granted" as const))
    })

  /**
   * Removes everything one owner has in a workspace, whether a hold or a place in the queue.
   * Release and interruption share it, so no path can strand a hold.
   */
  const drop = (workspace: string, owner: string) =>
    Effect.gen(function* () {
      const outcome: { readonly removed: readonly Waiter[]; readonly changed: boolean } = yield* Ref.modify(
        state,
        (current) => {
          const entry = current.get(workspace)
          const none = { removed: [] as readonly Waiter[], changed: false }
          if (entry === undefined) return [none, current] as const
          const held = entry.exclusive?.owner === owner
          const removed = entry.queue.filter((waiter) => waiter.owner === owner)
          const reading = entry.readers.delete(owner)
          if (!held && removed.length === 0 && !reading) return [none, current] as const
          const exclusive = held ? undefined : entry.exclusive
          for (const [sessionID, holder] of entry.covers) if (holder === owner) entry.covers.delete(sessionID)
          current.set(workspace, {
            ...(exclusive === undefined ? {} : { exclusive }),
            readers: entry.readers,
            queue: entry.queue.filter((waiter) => waiter.owner !== owner),
            covers: entry.covers,
          })
          return [{ removed, changed: true }, current] as const
        },
      )
      // A writer still waiting for a hold that was just taken away is woken as abandoned, so
      // its acquire stops instead of running work that no longer has the workspace.
      yield* Effect.uninterruptible(
        Effect.forEach(outcome.removed, (waiter) => Deferred.succeed(waiter.waiting, "abandoned" as const), {
          discard: true,
        }),
      )
      yield* drain(workspace)
      return outcome.changed
    })

  const acquire: Interface["acquire"] = (input) =>
    Effect.gen(function* () {
      const workspace = key(input.workspace)
      const now = yield* Clock.currentTimeMillis
      if (!input.exclusive) {
        yield* Ref.update(state, (current) => {
          const entry = current.get(workspace) ?? fresh()
          entry.readers.set(input.owner, { owner: input.owner, since: now })
          current.set(workspace, entry)
          return current
        })
        return
      }
      const waiting = yield* Ref.modify(state, (current) => {
        const entry = current.get(workspace) ?? fresh()
        const existing = entry.queue.find((waiter) => waiter.owner === input.owner)
        if (existing !== undefined) return [existing.waiting, current]
        // The owner already holds the workspace: a second wait would wait on itself.
        if (entry.exclusive?.owner === input.owner) return [undefined, current]
        const next: Waiter = {
          owner: input.owner,
          queuedAt: now,
          waiting: Deferred.makeUnsafe<"granted" | "abandoned">(),
        }
        entry.queue.push(next)
        current.set(workspace, entry)
        return [next.waiting, current]
      })
      if (waiting === undefined) return
      yield* drain(workspace)
      // Interrupted while queued, or between the grant and this fiber resuming: drop clears
      // both, so cancelled work never keeps the workspace.
      const granted = yield* Deferred.await(waiting).pipe(Effect.onInterrupt(() => drop(workspace, input.owner)))
      // The hold was taken away while this acquire waited: stop rather than run without it.
      if (granted === "abandoned") yield* Effect.interrupt
    })

  const release: Interface["release"] = (input) => drop(key(input.workspace), input.owner)

  const status: Interface["status"] = (workspace) =>
    Ref.get(state).pipe(
      Effect.map((current) => {
        const entry = current.get(key(workspace)) ?? fresh()
        return {
          workspace: key(workspace),
          ...(entry.exclusive === undefined ? {} : { exclusive: entry.exclusive }),
          readers: [...entry.readers.values()],
          queued: entry.queue.map((waiter) => ({ owner: waiter.owner, queuedAt: waiter.queuedAt })),
        }
      }),
    )

  const attach: Interface["attach"] = (input) =>
    Ref.update(state, (current) => {
      const workspace = key(input.workspace)
      const entry = current.get(workspace)
      if (entry === undefined) return current
      // Only a holder for this owner covers a session; a stale token from a finished plan must
      // not make a later tool call look protected.
      const holds = entry.exclusive?.owner === input.owner || entry.readers.has(input.owner)
      if (!holds) return current
      entry.covers.set(input.sessionID, input.owner)
      return current
    })

  const covered: Interface["covered"] = (input) =>
    Ref.get(state).pipe(
      Effect.map((current) => current.get(key(input.workspace))?.covers.has(input.sessionID) === true),
    )

  return Service.of({ acquire, release, status, attach, covered })
})

export const layer = Layer.effect(Service, make)

export const node = makeGlobalNode({ service: Service, layer, deps: [] })
