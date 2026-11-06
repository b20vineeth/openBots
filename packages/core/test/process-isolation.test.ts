import { describe, expect, test } from "bun:test"
import { ProcessEnvironment } from "@openbots/core/process/environment"
import { ProcessBudget } from "@openbots/core/process/budget"
import { FilesystemIsolation } from "@openbots/core/filesystem/isolation"

const host: NodeJS.ProcessEnv = {
  PATH: "/usr/bin",
  HOME: "/home/dev",
  SystemRoot: "C:\\Windows",
  LANG: "en_US.UTF-8",
  OPENAI_API_KEY: "sk-live-123",
  AWS_SECRET_ACCESS_KEY: "abc123",
  GITHUB_TOKEN: "ghp_abcdefghijklmnop",
  DATABASE_PASSWORD: "hunter2",
  SOME_ODD_NAME: "eyJhbGciOiJIUzI1NiJ9.payload.signature",
  PROJECT_NAME: "openbots",
}

describe("child process environment", () => {
  test("carries the runtime variables a process needs and nothing else", () => {
    const env = ProcessEnvironment.forChild(undefined, { host })
    expect(env).toMatchObject({ PATH: "/usr/bin", HOME: "/home/dev", SystemRoot: "C:\\Windows", LANG: "en_US.UTF-8" })
  })

  test("withholds credentials by name and by value shape", () => {
    const env = ProcessEnvironment.forChild(undefined, { host })
    expect(env).not.toHaveProperty("OPENAI_API_KEY")
    expect(env).not.toHaveProperty("AWS_SECRET_ACCESS_KEY")
    expect(env).not.toHaveProperty("GITHUB_TOKEN")
    expect(env).not.toHaveProperty("DATABASE_PASSWORD")
    expect(env).not.toHaveProperty("SOME_ODD_NAME")
  })

  test("does not inherit unrelated host configuration", () => {
    expect(ProcessEnvironment.forChild(undefined, { host })).not.toHaveProperty("PROJECT_NAME")
  })

  test("includes values the caller passes explicitly, even when the name looks sensitive", () => {
    const env = ProcessEnvironment.forChild({ MY_API_KEY: "project-configured" }, { host })
    expect(env.MY_API_KEY).toBe("project-configured")
  })

  test("never copies a credential-shaped host value through an approved name", () => {
    const env = ProcessEnvironment.forChild(undefined, { host, approved: ["GITHUB_TOKEN", "SOME_ODD_NAME"] })
    expect(env).not.toHaveProperty("GITHUB_TOKEN")
    expect(env).not.toHaveProperty("SOME_ODD_NAME")
  })

  test("reports which host names the boundary withheld without exposing values", () => {
    const names = ProcessEnvironment.withheld(host)
    expect(names).toContain("OPENAI_API_KEY")
    expect(names).toContain("GITHUB_TOKEN")
    expect(names).not.toContain("PATH")
  })

  test("keeps undefined explicit values out of the child environment", () => {
    expect(ProcessEnvironment.forChild({ DROP_ME: undefined }, { host })).not.toHaveProperty("DROP_ME")
  })
})

describe("process budgets", () => {
  const status = FilesystemIsolation.probe()

  test("gives each process class a budget that fits a 4 GB machine", () => {
    for (const budget of Object.values(ProcessBudget.defaults)) {
      expect(budget.maxRuntimeMs).toBeGreaterThan(0)
      expect(budget.maxOutputBytes).toBeGreaterThan(0)
      expect(budget.maxOutputBytes).toBeLessThanOrEqual(64 * 1024 * 1024)
    }
    expect(ProcessBudget.defaults.mcp.maxMemoryBytes).toBeLessThanOrEqual(1024 * 1024 * 1024)
  })

  test("allows a preferred-isolation execution and reports the mechanism honestly", () => {
    const decision = ProcessBudget.validate({ category: "shell", status })
    expect(decision.effect).toBe("allow")
    if (decision.effect === "allow") {
      expect(decision.isolation).toEqual(status)
      expect(decision.budget.maxRuntimeMs).toBe(ProcessBudget.defaults.shell.maxRuntimeMs)
    }
  })

  test("fails closed when an execution requires confinement this platform cannot provide", () => {
    const decision = ProcessBudget.validate({ category: "shell", isolation: "required", status })
    if (status.enforced) return expect(decision.effect).toBe("allow")
    expect(decision).toMatchObject({ effect: "deny", reason: "isolation_unsupported" })
  })

  test("applies a caller's narrower budget over the class default", () => {
    const decision = ProcessBudget.validate({ category: "tool", budget: { maxRuntimeMs: 1_000, maxOutputBytes: 1024 }, status })
    expect(decision).toMatchObject({ effect: "allow", budget: { maxRuntimeMs: 1_000, maxOutputBytes: 1024 } })
  })

  test.each([
    [{ maxRuntimeMs: 0 }, "invalid_budget"],
    [{ maxRuntimeMs: Number.NaN }, "invalid_budget"],
    [{ maxOutputBytes: 0 }, "output_limit"],
    [{ maxMemoryBytes: -1 }, "memory_limit"],
    [{ maxProcesses: 0 }, "process_limit"],
    [{ maxProcesses: 1.5 }, "process_limit"],
  ])("rejects an invalid budget %j", (budget, reason) => {
    expect(ProcessBudget.validate({ category: "shell", budget, status })).toMatchObject({ effect: "deny", reason })
  })

  test("audits the decision without claiming enforced isolation", () => {
    const decision = ProcessBudget.validate({ category: "mcp", status })
    const record = ProcessBudget.record({ decision, category: "mcp" })
    expect(record).toMatchObject({ category: "mcp", decision: "allow", isolationEnforced: status.enforced })
    expect(JSON.stringify(record)).not.toContain("sk-live")
  })
})
