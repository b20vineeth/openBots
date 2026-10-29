export * as TaskProjection from "./task.js"

import { Clock, Context, Effect, Fiber, Layer, Ref, Semaphore, Stream } from "effect"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { Pty } from "@openbots/schema/pty"
import { Shell } from "@openbots/schema/shell"
import { Task } from "@openbots/schema/task"
import { Bus } from "./bus.js"
import { AbsolutePath } from "./schema.js"
import { SessionEvent } from "./session/event.js"
import { SessionSchema } from "./session/schema.js"
import { SessionStore } from "./session/store.js"

/**
 * Live integration for the Task Center contract (WP-09.03).
 *
 * This is a projection, not an executor: it reads the existing orchestration and never starts,
 * retries or stops anything. Events are mapped onto `Task.Change` and merged by the contract's
 * rules, so duplicates collapse and an older observation cannot move a task backwards.
 *
 * The bus is only consumed while at least one consumer is subscribed. A consumer that reconnects
 * reads `snapshot` (rebuilt from the durable sources through the same projection) and `seed`s it
 * before subscribing, so a missed event costs one snapshot, not a replay log.
 */

export type Listener = (snapshot: Task.Snapshot) => Effect.Effect<void>

export interface Interface {
  /**
   * Merges rows observed elsewhere into the projection. Used after a reconnect to reconcile with
   * a snapshot; duplicate and older rows are ignored by the contract's merge rules.
   */
  readonly seed: (rows: ReadonlyArray<Task.Row>) => Effect.Effect<void>
  /** Current bounded, ordered rows. */
  readonly snapshot: Effect.Effect<Task.Snapshot>
  /**
   * Registers a listener that receives the bounded snapshot after every change. The returned
   * effect unsubscribes; the last unsubscribe stops the bus subscription.
   */
  readonly subscribe: (listener: Listener) => Effect.Effect<Effect.Effect<void>>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/TaskProjection") {}

/** The existing lifecycle sources this projection observes. Nothing else is subscribed to. */
const SUBSCRIBED = [
  SessionEvent.Execution.Started,
  SessionEvent.Execution.Succeeded,
  SessionEvent.Execution.Failed,
  SessionEvent.Execution.Interrupted,
  SessionEvent.InboxEnqueued,
  SessionEvent.Deleted,
  Shell.Event.Created,
  Shell.Event.Exited,
  Shell.Event.Deleted,
  Pty.Event.Created,
  Pty.Event.Updated,
  Pty.Event.Exited,
  Pty.Event.Deleted,
] as const

type Observed = Bus.SubscribePayload<typeof SUBSCRIBED>

type Patch = {
  readonly changes: ReadonlyArray<Task.Change>
  /** A source disappeared: the row is dropped rather than reported as unknown. */
  readonly removed?: Task.ID
}

const EMPTY: Patch = { changes: [] }

const EMPTY_LISTENERS: ReadonlyArray<Listener> = []

type State = {
  readonly rows: ReadonlyArray<Task.Row>
  readonly truncated: boolean
  readonly listeners: ReadonlyMap<number, Listener>
  readonly next: number
  readonly fiber: Fiber.Fiber<void> | undefined
}

const initial = (rows: ReadonlyArray<Task.Row>): State => ({
  rows,
  truncated: false,
  listeners: new Map(),
  next: 0,
  fiber: undefined,
})

const sameRows = (left: ReadonlyArray<Task.Row>, right: ReadonlyArray<Task.Row>) =>
  left.length === right.length && left.every((row, index) => row === right[index])

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const bus = yield* Bus.Service
    const store = yield* SessionStore.Service
    const ref = yield* Ref.make(initial([]))
    // Serializes starting and stopping the bus subscription; event application never takes it.
    const gate = yield* Semaphore.make(1)

    /**
     * Maps one event onto the projection. Session events read the session because only the stored
     * row knows its project, title and parent; a shell or terminal is placed through the session
     * that owns it, and an unplaceable source produces no row at all.
     */
    const patch = (event: Observed): Effect.Effect<Patch> =>
      Effect.gen(function* () {
        switch (event.type) {
          case "session.execution.started":
          case "session.execution.succeeded":
          case "session.execution.failed":
          case "session.execution.interrupted": {
            const info = yield* store.get(event.data.sessionID)
            if (!info) return EMPTY
            const state: Task.State =
              event.type === "session.execution.started"
                ? "running"
                : event.type === "session.execution.succeeded"
                  ? "completed"
                  : event.type === "session.execution.failed"
                    ? "failed"
                    : "cancelled"
            return {
              changes: [
                Task.fromSession(info, {
                  at: event.created,
                  state,
                  owned: event.type === "session.execution.started",
                  startedAt: event.type === "session.execution.started" ? event.created : undefined,
                  error: event.type === "session.execution.failed" ? event.data.error : undefined,
                }),
              ],
            }
          }
          case "session.inbox.enqueued": {
            const info = yield* store.get(event.data.sessionID)
            if (!info) return EMPTY
            return { changes: [Task.fromSession(info, { at: event.created, queued: true })] }
          }
          case "session.deleted":
            return { changes: [], removed: Task.id(event.data.sessionID) }
          case "shell.created": {
            const info = event.data.info
            const sessionID = typeof info.metadata.sessionID === "string" ? info.metadata.sessionID : undefined
            if (sessionID === undefined) return EMPTY
            const session = yield* store.get(SessionSchema.ID.make(sessionID))
            if (!session) return EMPTY
            return {
              changes: [
                Task.fromShell(info, {
                  at: event.created,
                  projectID: session.projectID,
                  projectV2ID: session.projectV2ID,
                }),
              ],
            }
          }
          case "shell.exited": {
            const change = Task.fromEvent(event)
            return change === undefined ? EMPTY : { changes: [change] }
          }
          case "shell.deleted":
            return { changes: [], removed: Task.id(event.data.id) }
          case "pty.created":
          case "pty.updated": {
            const info = event.data.info
            // A terminal carries no project and no session. Its working directory is the only
            // placement the source offers, so it is placed through the newest session there.
            const [session] = yield* store.list({ directory: AbsolutePath.make(info.cwd), limit: 1 })
            if (!session) return EMPTY
            return {
              changes: [
                Task.fromPty(info, {
                  at: event.created,
                  projectID: session.projectID,
                  projectV2ID: session.projectV2ID,
                }),
              ],
            }
          }
          case "pty.exited": {
            const change = Task.fromEvent(event)
            return change === undefined ? EMPTY : { changes: [change] }
          }
          case "pty.deleted":
            return { changes: [], removed: Task.id(event.data.id) }
          default:
            return EMPTY
        }
      })

    const current = Effect.gen(function* () {
      const at = yield* Clock.currentTimeMillis
      const value = yield* Ref.get(ref)
      const retained = Task.retain(value.rows)
      return {
        at,
        rows: [...Task.order(retained.rows)],
        truncated: value.truncated || retained.truncated,
      }
    })

    /**
     * Applies one observation and notifies consumers only when a row actually changed. Retention
     * runs on every write, so the retained set is bounded between snapshots too.
     */
    const commit = (patch: Patch) =>
      Effect.gen(function* () {
        const listeners = yield* Ref.modify(ref, (value) => {
          const applied = patch.changes.reduce((rows, change) => Task.apply(rows, change), value.rows)
          const removed = patch.removed === undefined ? applied : Task.retire(applied, patch.removed)
          if (sameRows(removed, value.rows)) return [EMPTY_LISTENERS, value]
          const retained = Task.retain(removed)
          return [
            [...value.listeners.values()],
            { ...value, rows: retained.rows, truncated: value.truncated || retained.truncated },
          ] as const
        })
        if (listeners.length === 0) return
        const snapshot = yield* current
        yield* Effect.forEach(
          listeners,
          (listener) =>
            listener(snapshot).pipe(
              Effect.catchCause((cause) => Effect.logWarning("Task projection listener failed", cause)),
            ),
          { discard: true },
        )
      })

    const stream = bus.subscribe(SUBSCRIBED).pipe(
      Stream.mapEffect((event) =>
        patch(event).pipe(
          Effect.catchCause((cause) =>
            Effect.logError("Task projection ignored an event", cause).pipe(Effect.as(EMPTY)),
          ),
        ),
      ),
      Stream.runForEach(commit),
    )

    const start = gate.withPermits(1)(
      Effect.gen(function* () {
        const value = yield* Ref.get(ref)
        if (value.fiber !== undefined) return
        // Detached on purpose: the projection outlives the layer-construction fiber and is
        // stopped by the last unsubscribe, so an idle server holds no subscription at all.
        const fiber = yield* stream.pipe(Effect.forkDetach({ startImmediately: true }))
        yield* Ref.update(ref, (current) => ({ ...current, fiber }))
      }),
    )

    return Service.of({
      seed: (rows) => commit({ changes: rows.map(Task.fromRow) }),
      snapshot: current,
      subscribe: (listener) =>
        Effect.gen(function* () {
          const id = yield* Ref.modify(ref, (value) => {
            const listeners = new Map(value.listeners)
            listeners.set(value.next, listener)
            return [value.next, { ...value, listeners, next: value.next + 1 }] as const
          })
          yield* start
          return gate.withPermits(1)(
            Ref.modify(ref, (value) => {
              const listeners = new Map(value.listeners)
              listeners.delete(id)
              if (listeners.size > 0) return [undefined, { ...value, listeners }] as const
              return [value.fiber, { ...value, listeners, fiber: undefined }] as const
            }).pipe(Effect.flatMap((fiber) => (fiber === undefined ? Effect.void : Fiber.interrupt(fiber)))),
          )
        }),
    })
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [Bus.node, SessionStore.node] })
