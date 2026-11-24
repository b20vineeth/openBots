import { describe, expect, test } from "bun:test"
import { Capabilities } from "./capabilities"
import { ExecutionContext } from "./execution-context"

const context = (input: Partial<Parameters<typeof ExecutionContext.create>[0]> = {}) =>
  ExecutionContext.create({
    extension: { id: "acme", version: "1.0.0", installation: "1.0.0" },
    invocationID: "run-1",
    declared: ["filesystem.read", "storage.extension"],
    granted: ["filesystem.read"],
    signal: new AbortController().signal,
    verify: (permission) => permission === "filesystem.read",
    ...input,
  })

describe("extension execution context", () => {
  test("an approved project capability is admitted and an undeclared one is refused", () => {
    const value = context({ project: { id: "project-a", root: "/work/a" } })

    expect(() => ExecutionContext.requireCapability(value, "filesystem.read", "project")).not.toThrow()
    expect(() => ExecutionContext.requireCapability(value, "shell.execute", "project")).toThrow(Capabilities.Denied)
  })

  test("a project capability needs a project-authorized context", () => {
    const value = context()

    expect(value.origin).toBe("application")
    expect(() => ExecutionContext.requireCapability(value, "filesystem.read", "project")).toThrow(Capabilities.Denied)
  })

  test("an application capability may be used from a project-authorized context", () => {
    const value = context({
      project: { id: "project-a", root: "/work/a" },
      verify: (permission) => permission === "storage.extension",
    })

    expect(() => ExecutionContext.requireCapability(value, "storage.extension", "application")).not.toThrow()
  })

  test("a revoked capability is refused by a live context", () => {
    let held = true
    const value = context({ verify: () => held })

    expect(() => ExecutionContext.requireCapability(value, "filesystem.read", "application")).not.toThrow()
    held = false
    expect(() => ExecutionContext.requireCapability(value, "filesystem.read", "application")).toThrow(Capabilities.Denied)
  })

  test("an expired invocation is refused", () => {
    const at = Date.now()
    const value = context({ at, lifetimeMs: 10 })

    expect(() => ExecutionContext.validate(value, at + 11)).toThrow(ExecutionContext.Stale)
  })

  test("a cancelled invocation is refused", () => {
    const controller = new AbortController()
    const value = context({ signal: controller.signal })

    controller.abort()
    expect(() => ExecutionContext.validate(value)).toThrow(ExecutionContext.Stale)
  })

  test("concurrent invocations never share an authorization", async () => {
    const a = context({
      invocationID: "run-a",
      project: { id: "project-a", root: "/work/a" },
      verify: (permission) => permission.startsWith("filesystem"),
    })
    const b = context({
      invocationID: "run-b",
      project: { id: "project-b", root: "/work/b" },
      declared: ["filesystem.read"],
      verify: () => false,
    })

    const read = (value: ExecutionContext.Context) =>
      ExecutionContext.run(value, async () => {
        await Promise.resolve()
        return {
          invocation: ExecutionContext.current()?.invocationID,
          project: ExecutionContext.current()?.project?.id,
        }
      })

    const [first, second] = await Promise.all([read(a), read(b)])

    expect(first).toEqual({ invocation: "run-a", project: "project-a" })
    expect(second).toEqual({ invocation: "run-b", project: "project-b" })
    expect(ExecutionContext.current()).toBeUndefined()
  })

  test("a permitted access renews a live invocation", () => {
    const at = Date.now()
    const value = context({ at, lifetimeMs: 10 })
    const renewed = ExecutionContext.run(value, () => {
      ExecutionContext.renew(at + 5)
      return ExecutionContext.current()!
    })

    expect(renewed.expiresAt).toBe(at + 5 + ExecutionContext.lifetime)
    expect(() => ExecutionContext.validate(renewed, at + 15)).not.toThrow()
  })

  test("renewal cannot revive an expired or cancelled invocation", () => {
    const at = Date.now()
    const expired = context({ at, lifetimeMs: 10 })
    const controller = new AbortController()
    const cancelled = context({ signal: controller.signal })

    controller.abort()

    expect(
      ExecutionContext.run(expired, () => {
        ExecutionContext.renew(at + 11)
        return ExecutionContext.current()!.expiresAt
      }),
    ).toBe(expired.expiresAt)
    expect(
      ExecutionContext.run(cancelled, () => {
        ExecutionContext.renew(at)
        return ExecutionContext.current()!.expiresAt
      }),
    ).toBe(cancelled.expiresAt)
    expect(() => ExecutionContext.renew()).not.toThrow()
  })

  test("a context built from trusted inputs is immutable", () => {
    const value = context({ project: { id: "project-a", root: "/work/a" } })

    expect(Object.isFrozen(value)).toBe(true)
    expect(Object.isFrozen(value.project)).toBe(true)
    expect(Object.isFrozen(value.granted)).toBe(true)
  })
})
