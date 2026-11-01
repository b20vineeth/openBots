import { describe, expect } from "bun:test"
import { Deferred, Effect, Fiber } from "effect"
import { WorkspaceGate } from "@openbots/core/session/workspace-gate"
import { testEffect } from "./lib/effect"

const it = testEffect(WorkspaceGate.layer)

const workspace = "/work/gate"

/** Yields until an invariant holds, failing the test instead of hanging on a bug. */
const waitUntil = (check: Effect.Effect<boolean>) =>
  Effect.gen(function* () {
    for (let attempt = 0; attempt < 1_000; attempt++) {
      if (yield* check) return
      yield* Effect.yieldNow
    }
    return yield* Effect.die(new Error("gate did not reach the expected state"))
  })

const queued = (gate: WorkspaceGate.Interface, owner: string) =>
  gate.status(workspace).pipe(Effect.map((status) => status.queued.some((waiter) => waiter.owner === owner)))

describe("WorkspaceGate", () => {
  it.effect("holds one workspace for several readers at once", () =>
    Effect.gen(function* () {
      const gate = yield* WorkspaceGate.Service
      yield* gate.acquire({ workspace, owner: "read-a" })
      yield* gate.acquire({ workspace, owner: "read-b" })

      const status = yield* gate.status(workspace)
      expect(status.readers.map((holder) => holder.owner).sort()).toEqual(["read-a", "read-b"])
      expect(status.exclusive).toBeUndefined()
    }),
  )

  it.effect("keeps a writer waiting until every reader has released", () =>
    Effect.gen(function* () {
      const gate = yield* WorkspaceGate.Service
      yield* gate.acquire({ workspace, owner: "read-a" })
      yield* gate.acquire({ workspace, owner: "read-b" })

      const granted = yield* Deferred.make<void>()
      const writer = yield* gate
        .acquire({ workspace, owner: "write", exclusive: true })
        .pipe(Effect.andThen(Deferred.succeed(granted, undefined)), Effect.forkScoped)

      yield* waitUntil(queued(gate, "write"))
      expect((yield* gate.status(workspace)).exclusive).toBeUndefined()

      yield* gate.release({ workspace, owner: "read-a" })
      yield* Effect.yieldNow
      expect((yield* gate.status(workspace)).exclusive).toBeUndefined()

      yield* gate.release({ workspace, owner: "read-b" })
      yield* Deferred.await(granted)
      expect((yield* gate.status(workspace)).exclusive?.owner).toBe("write")
      yield* Fiber.interrupt(writer)
    }),
  )

  it.effect("admits writers one at a time in arrival order", () =>
    Effect.gen(function* () {
      const gate = yield* WorkspaceGate.Service
      yield* gate.acquire({ workspace, owner: "first", exclusive: true })

      const order: string[] = []
      const hold = (owner: string) =>
        gate.acquire({ workspace, owner, exclusive: true }).pipe(Effect.andThen(Effect.sync(() => order.push(owner))))
      const second = yield* Effect.forkScoped(hold("second"))
      yield* waitUntil(queued(gate, "second"))
      const third = yield* Effect.forkScoped(hold("third"))
      yield* waitUntil(queued(gate, "third"))

      expect((yield* gate.status(workspace)).queued.map((waiter) => waiter.owner)).toEqual(["second", "third"])

      yield* gate.release({ workspace, owner: "first" })
      yield* waitUntil(Effect.sync(() => order.length === 1))
      expect(order).toEqual(["second"])
      expect((yield* gate.status(workspace)).exclusive?.owner).toBe("second")

      yield* gate.release({ workspace, owner: "second" })
      yield* waitUntil(Effect.sync(() => order.length === 2))
      expect(order).toEqual(["second", "third"])

      yield* gate.release({ workspace, owner: "third" })
      yield* Fiber.interrupt(second)
      yield* Fiber.interrupt(third)
    }),
  )

  it.effect("drops a waiting writer when its wait is interrupted", () =>
    Effect.gen(function* () {
      const gate = yield* WorkspaceGate.Service
      yield* gate.acquire({ workspace, owner: "first", exclusive: true })

      const waiter = yield* Effect.forkScoped(gate.acquire({ workspace, owner: "cancelled", exclusive: true }))
      yield* waitUntil(queued(gate, "cancelled"))
      yield* Fiber.interrupt(waiter)

      const status = yield* gate.status(workspace)
      expect(status.queued).toEqual([])
      // The workspace stays with its holder: a cancelled waiter never takes it.
      expect(status.exclusive?.owner).toBe("first")

      yield* gate.release({ workspace, owner: "first" })
      expect((yield* gate.status(workspace)).exclusive).toBeUndefined()
    }),
  )

  it.effect("releasing an owner that holds nothing reports no change", () =>
    Effect.gen(function* () {
      const gate = yield* WorkspaceGate.Service
      yield* gate.acquire({ workspace, owner: "write", exclusive: true })
      expect(yield* gate.release({ workspace, owner: "write" })).toBe(true)
      // Releasing twice is safe, so a cancel path can call it without checking first.
      expect(yield* gate.release({ workspace, owner: "write" })).toBe(false)
      expect(yield* gate.release({ workspace, owner: "never-held" })).toBe(false)
    }),
  )

  it.effect("coordinates two plans in the same workspace but not across workspaces", () =>
    Effect.gen(function* () {
      const gate = yield* WorkspaceGate.Service
      yield* gate.acquire({ workspace, owner: "plan-a", exclusive: true })

      const other = yield* Effect.forkScoped(
        gate.acquire({ workspace: "/work/other", owner: "plan-b", exclusive: true }),
      )
      yield* waitUntil(gate.status("/work/other").pipe(Effect.map((status) => status.exclusive?.owner === "plan-b")))
      expect((yield* gate.status(workspace)).exclusive?.owner).toBe("plan-a")
      yield* Fiber.interrupt(other)
    }),
  )
})

describe("WorkspaceGate key", () => {
  it.effect("keys one directory once however the caller spelled it", () =>
    Effect.gen(function* () {
      expect(WorkspaceGate.key("/work/app/")).toBe(WorkspaceGate.key("/work/app"))
      expect(WorkspaceGate.key("/work/app/./")).toBe(WorkspaceGate.key("/work/app"))
      expect(WorkspaceGate.key("/work/app/../app")).toBe(WorkspaceGate.key("/work/app"))
      // macOS and Windows compare paths case-insensitively, so the key follows them there.
      const caseSensitive = process.platform !== "win32" && process.platform !== "darwin"
      expect(WorkspaceGate.key("/work/App") === WorkspaceGate.key("/work/app")).toBe(!caseSensitive)
    }),
  )
})
