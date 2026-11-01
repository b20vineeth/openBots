import { describe, expect, test } from "bun:test"
import { Concurrency } from "@openbots/core/concurrency"
import { Project } from "@openbots/core/project"
import { Session } from "@openbots/core/session"
import { Deferred, Effect, Fiber, Ref } from "effect"
import { testEffect } from "./lib/effect"

const it = testEffect(Concurrency.layer)

const GIB = 1024 ** 3
const MIB = 1024 ** 2

const sid = (value: string) => Session.ID.make(value)

function admission(sessionID: string, overrides: Partial<Concurrency.Admission> = {}): Concurrency.Admission {
  return {
    sessionID: Session.ID.make(sessionID),
    projectID: Project.ID.make("prj_concurrency"),
    machine: 8,
    limit: 8,
    ...overrides,
  }
}

function resources(overrides: Partial<Concurrency.Resources> = {}): Concurrency.Resources {
  return {
    totalMemory: 32 * GIB,
    availableMemory: 24 * GIB,
    processMemory: 400 * MIB,
    cpus: 16,
    load: 0,
    ...overrides,
  }
}

/** Forks admission work and gives its first step a turn, so assertions see it admitted. */
const fork = <E>(effect: Effect.Effect<void, E>) => Effect.forkScoped(effect).pipe(Effect.andThen(Effect.yieldNow))

/** An agent turn that holds its slot until the test ends it, like a real running agent. */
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

describe("Concurrency limits", () => {
  test("a small machine is capped at two agents", () => {
    expect(Concurrency.autoLimit(resources({ totalMemory: 4 * GIB, availableMemory: 2 * GIB, cpus: 4 }), 0)).toBe(2)
    expect(Concurrency.autoLimit(resources({ totalMemory: 8 * GIB, availableMemory: 2 * GIB, cpus: 8 }), 0)).toBe(2)
  })

  test("a large machine is bounded by memory, CPUs, and running shells", () => {
    // 2 GiB free holds four agent headrooms; 16 CPUs leave a wide margin after the primary.
    expect(Concurrency.autoLimit(resources({ availableMemory: 2 * GIB, cpus: 16 }), 0)).toBe(4)
    // Four CPUs leave three after the primary; shells and load take further slots.
    expect(Concurrency.autoLimit(resources({ availableMemory: 24 * GIB, cpus: 4 }), 0)).toBe(3)
    expect(Concurrency.autoLimit(resources({ availableMemory: 24 * GIB, cpus: 4 }), 2)).toBe(1)
    expect(Concurrency.autoLimit(resources({ availableMemory: 64 * GIB, cpus: 64 }), 0)).toBe(Concurrency.AUTO_MAX)
  })

  test("load average and unsampleable machines stay safe", () => {
    expect(Concurrency.autoLimit(resources({ availableMemory: 24 * GIB, cpus: 8, load: 3 }), 0)).toBe(4)
    expect(Concurrency.autoLimit(resources({ totalMemory: 0, cpus: 0 }), 0)).toBe(Concurrency.FALLBACK_LIMIT)
    // One slot always remains, so a busy machine still makes progress instead of deadlocking.
    expect(Concurrency.autoLimit(resources({ availableMemory: 1 * GIB, cpus: 2, load: 12 }), 0)).toBe(1)
  })

  test("project configuration can only lower the machine ceiling", () => {
    expect(Concurrency.projectLimit({ machine: 1 })).toBe(1)
    expect(Concurrency.projectLimit({ machine: 8, configured: "auto" })).toBe(8)
    expect(Concurrency.projectLimit({ machine: 8, configured: 3 })).toBe(3)
    expect(Concurrency.projectLimit({ machine: 8, configured: 20 })).toBe(8)
    expect(Concurrency.projectLimit({ machine: 8, lowMemory: true })).toBe(2)
    expect(Concurrency.projectLimit({ machine: 8, lowMemory: true, configured: 6 })).toBe(2)
    // Low-memory mode never raises a machine that already allows fewer agents.
    expect(Concurrency.projectLimit({ machine: 1, lowMemory: true })).toBe(1)
  })
})

describe("Concurrency governor", () => {
  it.effect("one-agent mode starts one execution and queues the rest", () =>
    Effect.gen(function* () {
      const concurrency = yield* Concurrency.Service
      const first = yield* hold("ses_one", { machine: 1, limit: 1 })
      yield* fork(concurrency.schedule(first.admission, first.effect))
      yield* Deferred.await(first.started)

      const second = yield* Deferred.make<void>()
      const third = yield* Deferred.make<void>()
      yield* fork(
        concurrency.schedule(admission("ses_two", { machine: 1, limit: 1 }), Deferred.succeed(second, undefined)),
      )
      yield* fork(
        concurrency.schedule(admission("ses_three", { machine: 1, limit: 1 }), Deferred.succeed(third, undefined)),
      )

      const status = yield* concurrency.status
      expect(status.active.map((agent) => agent.sessionID)).toEqual([sid("ses_one")])
      expect(status.queued.map((agent) => agent.sessionID)).toEqual([sid("ses_two"), sid("ses_three")])
      expect(yield* concurrency.isActive(Session.ID.make("ses_two"))).toBe(true)
      expect(yield* Deferred.isDone(second)).toBe(false)

      yield* Deferred.succeed(first.until, undefined)
      yield* concurrency.release(first.admission.sessionID)
      // The queued task starts as soon as the slot frees, and only then does the last one follow.
      yield* Deferred.await(second)
      expect((yield* concurrency.status).queued.map((agent) => agent.sessionID)).toEqual([sid("ses_three")])
      yield* concurrency.release(sid("ses_two"))
      yield* Deferred.await(third)
      expect((yield* concurrency.status).queued).toEqual([])
      yield* concurrency.release(sid("ses_three"))
      expect((yield* concurrency.status).active).toEqual([])
    }),
  )

  it.effect("two agents run at once while a configured maximum keeps the third waiting", () =>
    Effect.gen(function* () {
      const concurrency = yield* Concurrency.Service
      const first = yield* hold("ses_a", { machine: 4, limit: 2 })
      const second = yield* hold("ses_b", { machine: 4, limit: 2 })
      yield* fork(concurrency.schedule(first.admission, first.effect))
      yield* fork(concurrency.schedule(second.admission, second.effect))
      yield* Deferred.await(first.started)
      yield* Deferred.await(second.started)
      expect((yield* concurrency.status).active).toHaveLength(2)

      const queued = yield* Deferred.make<void>()
      yield* fork(
        concurrency.schedule(admission("ses_c", { machine: 4, limit: 2 }), Deferred.succeed(queued, undefined)),
      )
      expect((yield* concurrency.status).queued.map((agent) => agent.sessionID)).toEqual([sid("ses_c")])
      expect(yield* Deferred.isDone(queued)).toBe(false)

      yield* Deferred.succeed(first.until, undefined)
      yield* concurrency.release(sid("ses_a"))
      yield* concurrency.release(sid("ses_c"))
      yield* Deferred.await(queued)
      expect((yield* concurrency.status).active.map((agent) => agent.sessionID)).toEqual([sid("ses_b")])
    }),
  )

  it.effect("waits in arrival order so no queued agent starves", () =>
    Effect.gen(function* () {
      const concurrency = yield* Concurrency.Service
      const order = yield* Ref.make<Session.ID[]>([])
      const blocker = yield* hold("ses_first", { limit: 1 })
      yield* fork(concurrency.schedule(blocker.admission, blocker.effect))
      yield* Deferred.await(blocker.started)

      // Each task frees its own slot when it runs, so the queue drains itself.
      const record = (sessionID: Session.ID) =>
        Ref.update(order, (ids) => [...ids, sessionID]).pipe(
          Effect.andThen(Effect.yieldNow),
          Effect.andThen(concurrency.release(sessionID)),
        )
      yield* Effect.forEach(["ses_two", "ses_three", "ses_four"], (sessionID) =>
        fork(concurrency.schedule(admission(sessionID, { limit: 1 }), record(sid(sessionID)))),
      )
      yield* Deferred.succeed(blocker.until, undefined)
      yield* concurrency.release(sid("ses_first"))
      yield* concurrency.awaitIdle(sid("ses_four"))
      expect(yield* Ref.get(order)).toEqual([sid("ses_two"), sid("ses_three"), sid("ses_four")])
      expect((yield* concurrency.status).active).toEqual([])
    }),
  )

  it.effect("frees capacity when the waiting caller is cancelled", () =>
    Effect.gen(function* () {
      const concurrency = yield* Concurrency.Service
      const blocker = yield* hold("ses_running", { machine: 1, limit: 1 })
      yield* fork(concurrency.schedule(blocker.admission, blocker.effect))
      yield* Deferred.await(blocker.started)

      const cancelled = yield* Deferred.make<void>()
      const waiting = yield* concurrency
        .schedule(admission("ses_cancelled", { machine: 1, limit: 1 }), Deferred.succeed(cancelled, undefined))
        .pipe(Effect.forkScoped)
      yield* Effect.yieldNow
      expect((yield* concurrency.status).queued).toHaveLength(1)

      yield* Fiber.interrupt(waiting)
      expect((yield* concurrency.status).queued).toEqual([])
      expect(yield* concurrency.isActive(Session.ID.make("ses_cancelled"))).toBe(false)

      // The running agent is untouched, and the cancelled task never starts when capacity frees.
      expect((yield* concurrency.status).active.map((agent) => agent.sessionID)).toEqual([sid("ses_running")])
      yield* Deferred.succeed(blocker.until, undefined)
      yield* concurrency.release(sid("ses_running"))
      expect(yield* Deferred.isDone(cancelled)).toBe(false)
      expect(yield* concurrency.awaitIdle(Session.ID.make("ses_cancelled"))).toBeUndefined()
    }),
  )

  it.effect("abandons queued work for an interrupted agent and keeps unrelated agents", () =>
    Effect.gen(function* () {
      const concurrency = yield* Concurrency.Service
      const blocker = yield* hold("ses_busy", { machine: 1, limit: 1 })
      yield* fork(concurrency.schedule(blocker.admission, blocker.effect))
      yield* Deferred.await(blocker.started)

      const started = yield* Deferred.make<void>()
      yield* fork(
        concurrency.enqueue(admission("ses_queued", { machine: 1, limit: 1 }), Deferred.succeed(started, undefined)),
      )
      expect((yield* concurrency.status).queued).toHaveLength(1)

      expect(yield* concurrency.abandon(Session.ID.make("ses_queued"))).toBe(true)
      expect((yield* concurrency.status).queued).toEqual([])
      // A running agent owns no queue entry, so abandoning it is a no-op.
      expect(yield* concurrency.abandon(Session.ID.make("ses_busy"))).toBe(false)

      yield* Deferred.succeed(blocker.until, undefined)
      yield* concurrency.release(sid("ses_busy"))
      expect(yield* Deferred.isDone(started)).toBe(false)
    }),
  )

  it.effect("caps each provider without throttling another one", () =>
    Effect.gen(function* () {
      const concurrency = yield* Concurrency.Service
      const openai = yield* hold("ses_openai", { providerID: "openai", providerLimit: 1 })
      yield* fork(concurrency.schedule(openai.admission, openai.effect))
      yield* Deferred.await(openai.started)

      const anthropic = yield* Deferred.make<void>()
      const secondOpenAI = yield* Deferred.make<void>()
      yield* fork(
        concurrency.schedule(
          admission("ses_anthropic", { providerID: "anthropic", providerLimit: 1 }),
          Deferred.succeed(anthropic, undefined),
        ),
      )
      yield* fork(
        concurrency.schedule(
          admission("ses_openai_two", { providerID: "openai", providerLimit: 1 }),
          Deferred.succeed(secondOpenAI, undefined),
        ),
      )

      // The other provider is not blocked by the saturated one, even though it arrived later.
      yield* Deferred.await(anthropic)
      expect(yield* Deferred.isDone(secondOpenAI)).toBe(false)
      expect((yield* concurrency.status).queued.map((agent) => agent.sessionID)).toEqual([sid("ses_openai_two")])

      yield* Deferred.succeed(openai.until, undefined)
      yield* concurrency.release(sid("ses_openai"))
      yield* Deferred.await(secondOpenAI)
      yield* concurrency.release(sid("ses_openai_two"))
    }),
  )

  it.effect("admits unrelated work while another provider's waiter cannot fit", () =>
    Effect.gen(function* () {
      const concurrency = yield* Concurrency.Service
      const openai = yield* hold("ses_stuck", { machine: 2, providerID: "openai", providerLimit: 1 })
      yield* fork(concurrency.schedule(openai.admission, openai.effect))
      yield* Deferred.await(openai.started)

      const secondOpenAI = yield* Deferred.make<void>()
      yield* fork(
        concurrency.schedule(
          admission("ses_stuck_two", { machine: 2, providerID: "openai", providerLimit: 1 }),
          Deferred.succeed(secondOpenAI, undefined),
        ),
      )
      expect((yield* concurrency.status).queued.map((agent) => agent.sessionID)).toEqual([sid("ses_stuck_two")])

      // The waiting provider must not stall a different provider that has capacity today.
      const anthropic = yield* Deferred.make<void>()
      yield* fork(
        concurrency.schedule(
          admission("ses_free", { machine: 2, providerID: "anthropic", providerLimit: 1 }),
          Deferred.succeed(anthropic, undefined),
        ),
      )
      yield* Deferred.await(anthropic)
      expect(yield* Deferred.isDone(secondOpenAI)).toBe(false)
      expect((yield* concurrency.status).active.map((agent) => agent.sessionID).toSorted()).toEqual([
        sid("ses_free"),
        sid("ses_stuck"),
      ])

      yield* Deferred.succeed(openai.until, undefined)
      yield* concurrency.release(sid("ses_stuck"))
      yield* concurrency.release(sid("ses_free"))
      yield* Deferred.await(secondOpenAI)
      yield* concurrency.release(sid("ses_stuck_two"))
    }),
  )

  it.effect("lets a nested agent share the slot its parent already holds", () =>
    Effect.gen(function* () {
      const concurrency = yield* Concurrency.Service
      const parent = yield* hold("ses_parent", { machine: 1, limit: 1 })
      yield* fork(concurrency.schedule(parent.admission, parent.effect))
      yield* Deferred.await(parent.started)

      const child = yield* Deferred.make<void>()
      yield* fork(
        concurrency.schedule(
          admission("ses_child", { machine: 1, limit: 1, parentID: Session.ID.make("ses_parent") }),
          Deferred.succeed(child, undefined),
        ),
      )
      // A parent waiting on its own child can never deadlock the pool.
      yield* Deferred.await(child)
      expect((yield* concurrency.status).queued).toEqual([])
      expect((yield* concurrency.status).active.map((agent) => agent.sessionID).toSorted()).toEqual([
        sid("ses_child"),
        sid("ses_parent"),
      ])

      // The parent's slot survives the child finishing and frees only when the parent does.
      yield* concurrency.release(sid("ses_child"))
      expect((yield* concurrency.status).active.map((agent) => agent.sessionID)).toEqual([sid("ses_parent")])
      yield* Deferred.succeed(parent.until, undefined)
      yield* concurrency.release(sid("ses_parent"))
      expect((yield* concurrency.status).active).toEqual([])
    }),
  )

  it.effect("reuses one resource sample across admissions", () =>
    Effect.gen(function* () {
      const concurrency = yield* Concurrency.Service
      const first = yield* concurrency.resources
      const second = yield* concurrency.resources
      expect(second).toBe(first)
      expect(first.totalMemory).toBeGreaterThan(0)
      expect((yield* concurrency.status).machineLimit).toBeGreaterThanOrEqual(1)
    }),
  )
})
