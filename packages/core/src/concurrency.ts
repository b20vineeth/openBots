export * as Concurrency from "./concurrency.js"

import { Clock, Context, Deferred, Effect, Layer, Ref } from "effect"
import os from "node:os"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import type { Project } from "@openbots/schema/project"
import type { Session } from "@openbots/schema/session"

/**
 * Bounds how many agents may run at once.
 *
 * A slot is one running agent execution: one model request stream, plus the tools it runs.
 * Sessions wait in a fair queue instead of starting, so the process never holds more
 * provider streams and context buffers than the machine and the project settings allow.
 *
 * The pool is process-wide and covers subagent child sessions; the session the user is
 * talking to is never queued. Capacity is decided from a resource sample that is reused
 * for a while, so admission never polls the operating system per agent.
 */

const MIB = 1024 ** 2
const GIB = 1024 ** 3

/** Machines at or below this size use the low-memory ceiling. */
export const LOW_MEMORY_TOTAL = 8 * GIB
/** Low-memory mode runs at most two agents, which a 4 GB machine can hold with the editor. */
export const LOW_MEMORY_LIMIT = 2
/** The automatic limit never exceeds this, however large the machine. */
export const AUTO_MAX = 8
/** Used when the machine cannot be sampled at all. */
export const FALLBACK_LIMIT = 2
/**
 * Memory headroom reserved for one running agent. Agents share the process, so this covers
 * their conversation state and request buffers rather than a separate heap; it is measured
 * by `script/benchmark-concurrency.ts` and kept above the observed per-agent growth.
 */
export const PER_AGENT_MEMORY = 512 * MIB
/** Resource samples are reused for this long; admission must stay cheap. */
export const SAMPLE_TTL = 30_000

export interface Resources {
  readonly totalMemory: number
  readonly availableMemory: number
  readonly processMemory: number
  readonly cpus: number
  /** One-minute load average, zero where the platform does not report one. */
  readonly load: number
}

export function sample(): Resources {
  const totalMemory = os.totalmem()
  const cpus = typeof os.availableParallelism === "function" ? os.availableParallelism() : os.cpus().length
  const [load = 0] = os.loadavg()
  return {
    totalMemory,
    // A momentary low free-memory reading must not drive the limit to zero, so the sample
    // keeps a floor. Sustained pressure still shows up through the process and load readings.
    availableMemory: Math.max(os.freemem(), totalMemory * 0.1),
    processMemory: process.memoryUsage().rss,
    cpus,
    load,
  }
}

/**
 * The machine-wide ceiling: memory for the agents, CPUs left after the editor, the user's
 * own shell commands, and the current load. Low-memory machines use the small ceiling.
 */
export function autoLimit(resources: Resources, shells = 0): number {
  if (!Number.isFinite(resources.totalMemory) || resources.totalMemory <= 0 || resources.cpus <= 0)
    return FALLBACK_LIMIT
  const ceiling = resources.totalMemory <= LOW_MEMORY_TOTAL ? LOW_MEMORY_LIMIT : AUTO_MAX
  const memory = Math.floor(resources.availableMemory / PER_AGENT_MEMORY)
  const reserved = Math.min(Math.max(0, shells), Math.max(0, resources.cpus - 1))
  const cpu = resources.cpus - 1 - reserved - Math.floor(resources.load)
  return Math.max(1, Math.min(ceiling, memory, Math.max(1, cpu)))
}

/** The project ceiling: its configured limit, bounded by what the machine can take. */
export function projectLimit(input: {
  readonly configured?: number | "auto"
  readonly lowMemory?: boolean
  readonly machine: number
}): number {
  const ceiling = input.lowMemory ? Math.min(LOW_MEMORY_LIMIT, input.machine) : input.machine
  if (input.configured === undefined || input.configured === "auto") return ceiling
  return Math.max(1, Math.min(input.configured, ceiling))
}

export interface Admission {
  readonly sessionID: Session.ID
  readonly projectID: Project.ID
  readonly providerID?: string
  readonly parentID?: Session.ID
  /** Machine-wide ceiling from the resource sample. */
  readonly machine: number
  /** Project ceiling, already bounded by `machine`. */
  readonly limit: number
  /** Optional ceiling for this session's provider. */
  readonly providerLimit?: number
}

export interface ActiveAgent {
  readonly sessionID: Session.ID
  readonly projectID: Project.ID
  readonly providerID?: string
  readonly startedAt: number
}

export interface QueuedAgent {
  readonly sessionID: Session.ID
  readonly projectID: Project.ID
  readonly providerID?: string
  readonly queuedAt: number
}

export interface Snapshot {
  readonly machineLimit: number
  readonly lowMemory: boolean
  readonly resources: Resources
  readonly active: readonly ActiveAgent[]
  readonly queued: readonly QueuedAgent[]
}

export interface Interface {
  /** A cached machine sample; safe to read on every admission. */
  readonly resources: Effect.Effect<Resources>
  readonly status: Effect.Effect<Snapshot>
  /**
   * Waits for a slot in fair order, then runs `start` and keeps the slot until `release`.
   * Interrupting the caller while it waits removes it from the queue, so cancelled work
   * never occupies capacity.
   */
  readonly schedule: <E>(admission: Admission, start: Effect.Effect<void, E>) => Effect.Effect<void, E>
  /**
   * Registers work without waiting: `start` runs when a slot frees. Used for advisory
   * wakeups, whose owner does not wait for the execution anyway.
   */
  readonly enqueue: (admission: Admission, start: Effect.Effect<void>) => Effect.Effect<void>
  /** Frees the session's slot and admits the next eligible waiter. */
  readonly release: (sessionID: Session.ID) => Effect.Effect<void>
  /** Removes queued but not started work. Returns whether anything was removed. */
  readonly abandon: (sessionID: Session.ID) => Effect.Effect<boolean>
  readonly isActive: (sessionID: Session.ID) => Effect.Effect<boolean>
  /** Resolves once the session has no queued or running admission. */
  readonly awaitIdle: (sessionID: Session.ID) => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Concurrency") {}

type Slot = {
  readonly projectID: Project.ID
  readonly providerID?: string
  readonly startedAt: number
  /** The sessions running in this slot; nested agents share their parent's slot. */
  readonly members: Set<Session.ID>
}

type Waiter = {
  readonly admission: Admission
  readonly queuedAt: number
  /** Advisory wakeup to run when the slot is granted. */
  wake?: Effect.Effect<void>
  readonly waiting: Deferred.Deferred<"granted" | "abandoned">[]
}

type State = {
  readonly slots: Slot[]
  readonly members: Map<Session.ID, Slot>
  readonly queue: Waiter[]
  readonly idle: Map<Session.ID, Deferred.Deferred<void>>
  /**
   * Projects already served in the current rotation. A project that has had a turn yields to
   * every project that has not, so a large backlog cannot keep taking freed slots while a
   * smaller project waits. When every queued project has had a turn the cycle restarts.
   */
  readonly cycle: Set<Project.ID>
  /** The parent served last, so one parent's queued tasks yield to another parent's. */
  lastParent?: Session.ID
}

const fits = (state: State, admission: Admission) => {
  if (state.slots.length >= admission.machine) return false
  if (state.slots.filter((slot) => slot.projectID === admission.projectID).length >= admission.limit) return false
  if (admission.providerLimit === undefined || admission.providerID === undefined) return true
  return state.slots.filter((slot) => slot.providerID === admission.providerID).length < admission.providerLimit
}

/**
 * Round-robin admission between projects, then between parent sessions, with FIFO inside the
 * chosen group. Least-recently-served first: a project that just received a slot yields to any
 * other project that can run, and a parent with queued work yields to another parent. The scan
 * stays linear in the queue and only considers waiters whose limits already fit.
 */
const nextIndex = (state: State) => {
  const fitting = state.queue.flatMap((waiter, index) =>
    fits(state, waiter.admission) ? [{ waiter, index }] : [],
  )
  if (fitting.length === 0) return -1
  const projects = new Set(fitting.map(({ waiter }) => waiter.admission.projectID))
  // Everyone waiting has had a turn: start a new rotation instead of preferring nobody.
  if ([...projects].every((projectID) => state.cycle.has(projectID))) state.cycle.clear()
  const fresh = fitting.filter(({ waiter }) => !state.cycle.has(waiter.admission.projectID))
  const eligible = fresh.length > 0 ? fresh : fitting
  const projectID = oldest(eligible).waiter.admission.projectID
  const inProject = eligible.filter(({ waiter }) => waiter.admission.projectID === projectID)
  const otherParent = inProject.filter(({ waiter }) => waiter.admission.parentID !== state.lastParent)
  return oldest(otherParent.length > 0 ? otherParent : inProject).index
}

function oldest(candidates: readonly { waiter: Waiter; index: number }[]) {
  return candidates.reduce((best, candidate) =>
    candidate.waiter.queuedAt < best.waiter.queuedAt ||
    (candidate.waiter.queuedAt === best.waiter.queuedAt && candidate.index < best.index)
      ? candidate
      : best,
  )
}

const open = (state: State, admission: Admission, now: number) => {
  const slot: Slot = {
    projectID: admission.projectID,
    providerID: admission.providerID,
    startedAt: now,
    members: new Set([admission.sessionID]),
  }
  state.slots.push(slot)
  state.members.set(admission.sessionID, slot)
}

const queued = (state: State, sessionID: Session.ID) =>
  state.queue.find((waiter) => waiter.admission.sessionID === sessionID)

/**
 * The one decision admission makes. A nested agent shares the slot its parent already
 * holds, so a parent blocked on its child can never deadlock the pool; anything else
 * joins the queue, where `drain` grants slots in arrival order.
 */
const admit = (
  state: State,
  admission: Admission,
  now: number,
  wake?: Effect.Effect<void>,
  waiting?: Deferred.Deferred<"granted" | "abandoned">,
): "run" | "wait" => {
  const existing = queued(state, admission.sessionID)
  if (existing !== undefined) {
    if (existing.wake === undefined && wake !== undefined) existing.wake = wake
    if (waiting !== undefined) existing.waiting.push(waiting)
    return "wait"
  }
  if (state.members.has(admission.sessionID)) return "run"
  const parent = admission.parentID === undefined ? undefined : state.members.get(admission.parentID)
  if (parent !== undefined) {
    parent.members.add(admission.sessionID)
    state.members.set(admission.sessionID, parent)
    return "run"
  }
  state.queue.push({
    admission,
    queuedAt: now,
    ...(wake === undefined ? {} : { wake }),
    waiting: waiting === undefined ? [] : [waiting],
  })
  return "wait"
}

const settle = (state: State, sessionID: Session.ID) => {
  if (state.members.has(sessionID) || queued(state, sessionID) !== undefined) return
  const idle = state.idle.get(sessionID)
  if (idle === undefined) return
  state.idle.delete(sessionID)
  Deferred.doneUnsafe(idle, Effect.void)
}

export interface Options {
  /** Replaces the operating-system sample; tests pin a machine instead of measuring one. */
  readonly sample?: () => Resources
}

export const make = (options?: Options) =>
  Effect.gen(function* () {
    const cache = yield* Ref.make<{ at: number; resources: Resources } | undefined>(undefined)
    const state = yield* Ref.make<State>({
      slots: [],
      members: new Map(),
      queue: [],
      idle: new Map(),
      cycle: new Set(),
    })

    const resources: Interface["resources"] = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      const cached = yield* Ref.get(cache)
      if (cached !== undefined && now - cached.at < SAMPLE_TTL) return cached.resources
      const sampled = (options?.sample ?? sample)()
      yield* Ref.set(cache, { at: now, resources: sampled })
      return sampled
    })

    // One pass over the queue in arrival order: the oldest waiter that fits takes a free
    // slot, so one provider's limit skips only its own waiters and never blocks another.
    // Grants are uninterruptible: a slot is already open when its starter is notified, so a
    // cancel that lands mid-drain must not strand the capacity it just handed out.
    const drain = Effect.fnUntraced(function* () {
      const now = yield* Clock.currentTimeMillis
      const grants = yield* Ref.modify(state, (current) => {
        const grants: Waiter[] = []
        for (;;) {
          const index = nextIndex(current)
          if (index < 0) break
          const [waiter] = current.queue.splice(index, 1)
          if (waiter === undefined) break
          open(current, waiter.admission, now)
          current.cycle.add(waiter.admission.projectID)
          current.lastParent = waiter.admission.parentID
          grants.push(waiter)
        }
        return [grants, current]
      })
      yield* Effect.uninterruptible(
        Effect.forEach(
          grants,
          (waiter) =>
            Effect.gen(function* () {
              yield* Effect.forEach(waiter.waiting, (waiting) => Deferred.succeed(waiting, "granted"), {
                discard: true,
              })
              if (waiter.wake !== undefined) yield* waiter.wake
            }),
          { discard: true, concurrency: 1 },
        ),
      )
    })

    const drop = (sessionID: Session.ID, waiting: Deferred.Deferred<"granted" | "abandoned">) =>
      Ref.modify(state, (current) => {
        const index = current.queue.findIndex((waiter) => waiter.admission.sessionID === sessionID)
        const waiter = index < 0 ? undefined : current.queue[index]
        if (index < 0 || waiter === undefined) return [false, current]
        // Another caller of the same Session may be waiting on the same entry; only the last
        // one out removes it, so a cancelled sibling cannot free the survivor's place.
        const others = waiter.waiting.filter((candidate) => candidate !== waiting)
        if (others.length > 0) {
          current.queue[index] = { ...waiter, waiting: others }
          return [false, current]
        }
        current.queue.splice(index, 1)
        settle(current, sessionID)
        return [true, current]
      })

    const schedule: Interface["schedule"] = (admission, start) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const waiting = Deferred.makeUnsafe<"granted" | "abandoned">()
        const decision = yield* Ref.modify(state, (current) => [
          admit(current, admission, now, undefined, waiting),
          current,
        ])
        if (decision === "run") return yield* start
        // A free slot may be waiting for this admission, and a granted slot notifies us.
        yield* drain()
        // Cancelled while queued: leave the queue instead of occupying a slot nobody runs.
        const granted = yield* Deferred.await(waiting).pipe(
          Effect.onInterrupt(() => drop(admission.sessionID, waiting).pipe(Effect.asVoid)),
        )
        if (granted === "abandoned") return
        // The slot is ours from here; if the run is cancelled before it settles, free it.
        return yield* start.pipe(Effect.onInterrupt(() => release(admission.sessionID)))
      })

    const enqueue: Interface["enqueue"] = (admission, start) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const decision = yield* Ref.modify(state, (current) => [
          admit(current, admission, now, start, undefined),
          current,
        ])
        if (decision === "run") yield* start
        // Grants the wake immediately when this admission fits; otherwise a later release does.
        else yield* drain()
      })

    const release: Interface["release"] = (sessionID) =>
      Effect.gen(function* () {
        const released = yield* Ref.modify(state, (current) => {
          const slot = current.members.get(sessionID)
          if (slot === undefined) return [false, current]
          current.members.delete(sessionID)
          slot.members.delete(sessionID)
          if (slot.members.size === 0) {
            const index = current.slots.indexOf(slot)
            if (index >= 0) current.slots.splice(index, 1)
          }
          settle(current, sessionID)
          return [true, current]
        })
        if (released) yield* drain()
      })

    const abandon: Interface["abandon"] = (sessionID) =>
      Ref.modify(state, (current) => {
        const index = current.queue.findIndex((waiter) => waiter.admission.sessionID === sessionID)
        if (index < 0) return [false, current]
        const [waiter] = current.queue.splice(index, 1)
        for (const waiting of waiter?.waiting ?? []) Deferred.doneUnsafe(waiting, Effect.succeed("abandoned"))
        settle(current, sessionID)
        return [true, current]
      })

    const isActive: Interface["isActive"] = (sessionID) =>
      Ref.get(state).pipe(
        Effect.map((current) => current.members.has(sessionID) || queued(current, sessionID) !== undefined),
      )

    const awaitIdle: Interface["awaitIdle"] = (sessionID) =>
      Effect.suspend(() =>
        Effect.gen(function* () {
          const idle = yield* Ref.modify(state, (current) => {
            if (!current.members.has(sessionID) && queued(current, sessionID) === undefined) return [undefined, current]
            const existing = current.idle.get(sessionID) ?? Deferred.makeUnsafe<void>()
            current.idle.set(sessionID, existing)
            return [existing, current]
          })
          if (idle === undefined) return yield* Effect.void
          yield* Deferred.await(idle)
          return yield* awaitIdle(sessionID)
        }),
      )

    const status: Interface["status"] = Effect.gen(function* () {
      const sampled = yield* resources
      const current = yield* Ref.get(state)
      return {
        machineLimit: autoLimit(sampled),
        lowMemory: sampled.totalMemory <= LOW_MEMORY_TOTAL,
        resources: sampled,
        active: current.slots.flatMap((slot) =>
          [...slot.members].map((sessionID) => ({
            sessionID,
            projectID: slot.projectID,
            ...(slot.providerID === undefined ? {} : { providerID: slot.providerID }),
            startedAt: slot.startedAt,
          })),
        ),
        queued: current.queue.map((waiter) => ({
          sessionID: waiter.admission.sessionID,
          projectID: waiter.admission.projectID,
          ...(waiter.admission.providerID === undefined ? {} : { providerID: waiter.admission.providerID }),
          queuedAt: waiter.queuedAt,
        })),
      }
    })

    return Service.of({ resources, status, schedule, enqueue, release, abandon, isActive, awaitIdle })
  })

export const layer = Layer.effect(Service, make())

export const node = makeGlobalNode({ service: Service, layer, deps: [] })
