import { describe, expect } from "bun:test"
import { Concurrency } from "@openbots/core/concurrency"
import { Project } from "@openbots/core/project"
import { Session } from "@openbots/core/session"
import { Deferred, Effect, Fiber } from "effect"
import { testEffect } from "./lib/effect"

/**
 * Deterministic fair-admission tests. Each agent is a real admission against the real governor;
 * its turn is held open by a Deferred instead of a model stream, so a freed slot's next owner is
 * predictable. Interrupting a turn is how a real cancelled or completed execution gives it back.
 */

const it = testEffect(Concurrency.layer)

const project = (value: string) => Project.ID.make(value)
const sid = (value: string) => Session.ID.make(value)

const admission = (sessionID: string, overrides: Partial<Concurrency.Admission> = {}): Concurrency.Admission => ({
  sessionID: sid(sessionID),
  projectID: project("prj_a"),
  machine: 1,
  limit: 1,
  ...overrides,
})

const fork = <E>(effect: Effect.Effect<void, E>) =>
  Effect.forkScoped(effect).pipe(Effect.flatMap((fiber) => Effect.as(Effect.yieldNow, fiber)))

const hold = (sessionID: string, overrides: Partial<Concurrency.Admission> = {}) =>
  Effect.gen(function* () {
    const started = yield* Deferred.make<void>()
    const until = yield* Deferred.make<void>()
    return {
      admission: admission(sessionID, overrides),
      started,
      until,
      effect: Deferred.succeed(started, undefined).pipe(Effect.andThen(Deferred.await(until))),
    }
  })

const queued = (snapshot: Concurrency.Snapshot) => snapshot.queued.map((agent) => agent.sessionID)

describe("fair concurrency admission", () => {
  it.effect("rotates projects instead of serving one project's backlog first", () =>
    Effect.gen(function* () {
      const concurrency = yield* Concurrency.Service
      const a = yield* hold("ses_a1", { projectID: project("prj_a") })
      const b = yield* hold("ses_b1", { projectID: project("prj_b") })
      const c = yield* hold("ses_c1", { projectID: project("prj_c") })
      const running = yield* fork(concurrency.schedule(a.admission, a.effect))
      yield* Deferred.await(a.started)
      yield* fork(concurrency.schedule(b.admission, b.effect))
      yield* fork(concurrency.schedule(c.admission, c.effect))
      expect(queued(yield* concurrency.status)).toEqual([sid("ses_b1"), sid("ses_c1")])

      yield* Fiber.interrupt(running)
      yield* Deferred.await(b.started)
      expect((yield* concurrency.status).active.map((agent) => agent.projectID)).toEqual([project("prj_b")])
      expect(queued(yield* concurrency.status)).toEqual([sid("ses_c1")])
    }),
  )

  it.effect("admits a waiting project before a busy project's next task", () =>
    Effect.gen(function* () {
      const concurrency = yield* Concurrency.Service
      const a1 = yield* hold("ses_a1", { projectID: project("prj_a") })
      const a2 = yield* hold("ses_a2", { projectID: project("prj_a") })
      const a3 = yield* hold("ses_a3", { projectID: project("prj_a") })
      const b1 = yield* hold("ses_b1", { projectID: project("prj_b") })
      const running = yield* fork(concurrency.schedule(a1.admission, a1.effect))
      yield* Deferred.await(a1.started)
      const waiters = new Map<string, Fiber.Fiber<void, never>>()
      for (const task of [a2, a3, b1])
        waiters.set(
          String(task.admission.sessionID),
          yield* fork(concurrency.schedule(task.admission, task.effect)),
        )

      yield* Fiber.interrupt(running)
      yield* Deferred.await(b1.started)
      expect(queued(yield* concurrency.status)).toEqual([sid("ses_a2"), sid("ses_a3")])

      yield* Fiber.interrupt(waiters.get("ses_b1")!)
      yield* Deferred.await(a2.started)
      expect(queued(yield* concurrency.status)).toEqual([sid("ses_a3")])
    }),
  )

  it.effect("serves three projects with unequal queues without starvation", () =>
    Effect.gen(function* () {
      const concurrency = yield* Concurrency.Service
      const a1 = yield* hold("ses_a1", { projectID: project("prj_a") })
      const running = yield* fork(concurrency.schedule(a1.admission, a1.effect))
      yield* Deferred.await(a1.started)
      const waiters = [
        yield* hold("ses_a2", { projectID: project("prj_a") }),
        yield* hold("ses_a3", { projectID: project("prj_a") }),
        yield* hold("ses_a4", { projectID: project("prj_a") }),
        yield* hold("ses_b1", { projectID: project("prj_b") }),
        yield* hold("ses_c1", { projectID: project("prj_c") }),
      ]
      const fibers = new Map<string, Fiber.Fiber<void, never>>()
      for (const waiter of waiters)
        fibers.set(
          String(waiter.admission.sessionID),
          yield* fork(concurrency.schedule(waiter.admission, waiter.effect)),
        )

      yield* Fiber.interrupt(running)
      // B and C were queued in the same tick, so either may be the oldest among the
      // non-A projects. Both must be served before A's backlog continues.
      const first = yield* Effect.race(
        Deferred.await(waiters[3]!.started).pipe(Effect.as("b")),
        Deferred.await(waiters[4]!.started).pipe(Effect.as("c")),
      )
      expect((yield* concurrency.status).active.map((agent) => agent.projectID)).toEqual([
        first === "b" ? project("prj_b") : project("prj_c"),
      ])
      yield* Fiber.interrupt(fibers.get(first === "b" ? "ses_b1" : "ses_c1")!)

      const other = first === "b" ? waiters[4]! : waiters[3]!
      yield* Deferred.await(other.started)
      expect((yield* concurrency.status).active.map((agent) => agent.projectID)).toEqual([
        first === "b" ? project("prj_c") : project("prj_b"),
      ])
      yield* Fiber.interrupt(fibers.get(first === "b" ? "ses_c1" : "ses_b1")!)
    }),
  )

  it.effect("keeps a two-slot pool fair between projects", () =>
    Effect.gen(function* () {
      const concurrency = yield* Concurrency.Service
      const a1 = yield* hold("ses_a1", { projectID: project("prj_a"), machine: 2, limit: 2 })
      const a2 = yield* hold("ses_a2", { projectID: project("prj_a"), machine: 2, limit: 2 })
      const b1 = yield* hold("ses_b1", { projectID: project("prj_b"), machine: 2, limit: 2 })
      const first = yield* fork(concurrency.schedule(a1.admission, a1.effect))
      yield* fork(concurrency.schedule(a2.admission, a2.effect))
      yield* fork(concurrency.schedule(b1.admission, b1.effect))
      yield* Deferred.await(a1.started)
      yield* Deferred.await(a2.started)
      expect((yield* concurrency.status).active).toHaveLength(2)

      yield* Fiber.interrupt(first)
      yield* Deferred.await(b1.started)
      expect((yield* concurrency.status).active.map((agent) => agent.projectID).toSorted()).toEqual([
        project("prj_a"),
        project("prj_b"),
      ])
    }),
  )

  it.effect("removes a cancelled waiter without admitting it", () =>
    Effect.gen(function* () {
      const concurrency = yield* Concurrency.Service
      const a = yield* hold("ses_a", { projectID: project("prj_a") })
      const b = yield* hold("ses_b", { projectID: project("prj_b") })
      const running = yield* fork(concurrency.schedule(a.admission, a.effect))
      yield* Deferred.await(a.started)
      const waiting = yield* fork(concurrency.schedule(b.admission, b.effect))
      expect(yield* concurrency.abandon(sid("ses_b"))).toBe(true)
      yield* Fiber.interrupt(waiting)
      expect(queued(yield* concurrency.status)).toEqual([])
      yield* Fiber.interrupt(running)
      expect(yield* Deferred.isDone(b.started)).toBe(false)
    }),
  )

  it.effect("still enforces provider limits while rotating projects", () =>
    Effect.gen(function* () {
      const concurrency = yield* Concurrency.Service
      const a = yield* hold("ses_a", {
        projectID: project("prj_a"),
        machine: 2,
        limit: 2,
        providerID: "openai",
        providerLimit: 1,
      })
      const b = yield* hold("ses_b", {
        projectID: project("prj_b"),
        machine: 2,
        limit: 2,
        providerID: "openai",
        providerLimit: 1,
      })
      yield* fork(concurrency.schedule(a.admission, a.effect))
      yield* Deferred.await(a.started)
      yield* fork(concurrency.schedule(b.admission, b.effect))
      expect(queued(yield* concurrency.status)).toEqual([sid("ses_b")])
    }),
  )

  it.effect("keeps nested agents inside their parent's slot", () =>
    Effect.gen(function* () {
      const concurrency = yield* Concurrency.Service
      const parent = yield* hold("ses_parent", { projectID: project("prj_a") })
      const child = yield* hold("ses_child", { projectID: project("prj_a"), parentID: sid("ses_parent") })
      yield* fork(concurrency.schedule(parent.admission, parent.effect))
      yield* Deferred.await(parent.started)
      yield* fork(concurrency.schedule(child.admission, child.effect))
      expect(yield* Deferred.isDone(child.started)).toBe(true)
      expect(queued(yield* concurrency.status)).toEqual([])
      expect((yield* concurrency.status).active).toHaveLength(2)
    }),
  )
})
