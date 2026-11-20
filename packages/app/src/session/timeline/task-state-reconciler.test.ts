import { expect, test } from "bun:test"
import { createTaskStateReconciler, currentSnapshot } from "./task-state-reconciler"

const deferred = <T>() => {
  const value: { resolve: (result: T) => void; reject: (error: unknown) => void; promise: Promise<T> } = {
    promise: Promise.resolve() as unknown as Promise<T>,
    resolve: () => {},
    reject: () => {},
  }
  value.promise = new Promise<T>((resolve, reject) => {
    value.resolve = resolve
    value.reject = reject
  })
  return value
}

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))

test("a stored snapshot is read only by the conversation it belongs to", () => {
  const snapshot = { sessionID: "session-a", value: ["plan-a"] }

  expect(currentSnapshot(snapshot, "session-a")).toEqual(["plan-a"])
  // A new chat, or a chat switch, starts empty instead of inheriting the previous checklist.
  expect(currentSnapshot(snapshot, "session-b")).toBeUndefined()
  expect(currentSnapshot(snapshot, undefined)).toBeUndefined()
  expect(currentSnapshot(undefined, "session-a")).toBeUndefined()
})

test("a burst of triggers loads once", async () => {
  const loads: string[] = []
  const applied: string[] = []
  const reconciler = createTaskStateReconciler<string>({
    load: async (sessionID) => {
      loads.push(sessionID)
      return sessionID
    },
    apply: (snapshot) => applied.push(snapshot.value),
    coalesceMs: 5,
  })

  reconciler.request("session-a")
  reconciler.request("session-a")
  reconciler.request("session-a")
  await tick(30)

  expect(loads).toEqual(["session-a"])
  expect(applied).toEqual(["session-a"])
  reconciler.dispose()
})

test("a response superseded by a newer request is discarded", async () => {
  const first = deferred<string>()
  const second = deferred<string>()
  const applied: string[] = []
  let calls = 0
  const reconciler = createTaskStateReconciler<string>({
    load: () => {
      calls++
      return calls === 1 ? first.promise : second.promise
    },
    apply: (snapshot) => applied.push(snapshot.value),
  })

  reconciler.request("session-a")
  await tick()
  reconciler.request("session-a")
  await tick()
  second.resolve("newer")
  await tick()
  first.resolve("older")
  await tick()

  expect(applied).toEqual(["newer"])
  reconciler.dispose()
})

test("a response for a conversation the panel already left is discarded", async () => {
  const slow = deferred<string>()
  const applied: string[] = []
  const reconciler = createTaskStateReconciler<string>({
    load: (sessionID) => (sessionID === "session-a" ? slow.promise : Promise.resolve("b-state")),
    apply: (snapshot) => applied.push(`${snapshot.sessionID}:${snapshot.value}`),
  })

  reconciler.request("session-a")
  await tick()
  reconciler.request("session-b")
  await tick()
  slow.resolve("a-state")
  await tick(20)

  expect(applied).toEqual(["session-b:b-state"])
  reconciler.dispose()
})

test("a disposed panel ignores a response that arrives later", async () => {
  const pending = deferred<string>()
  const applied: string[] = []
  const reconciler = createTaskStateReconciler<string>({
    load: () => pending.promise,
    apply: (snapshot) => applied.push(snapshot.value),
  })

  reconciler.request("session-a")
  await tick()
  reconciler.dispose()
  pending.resolve("late")
  await tick()

  expect(applied).toEqual([])
})

test("a settled panel loads once and never polls", async () => {
  let loads = 0
  const reconciler = createTaskStateReconciler<number>({
    load: async () => ++loads,
    apply: () => {},
    coalesceMs: 2,
  })

  reconciler.request("session-a")
  await tick(20)
  expect(loads).toBe(1)

  await tick(80)
  expect(loads).toBe(1)
  reconciler.dispose()
})

test("lifecycle catch-up skips a fresh panel and refreshes a stale one", async () => {
  let loads = 0
  const reconciler = createTaskStateReconciler<number>({
    load: async () => ++loads,
    apply: () => {},
  })

  reconciler.request("session-a")
  await tick()

  reconciler.refreshIfStale("session-a", 10_000)
  await tick()
  expect(loads).toBe(1)

  reconciler.refreshIfStale("session-a", 0)
  await tick()
  expect(loads).toBe(2)
  reconciler.dispose()
})
