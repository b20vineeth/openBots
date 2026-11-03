import { describe, expect, test } from "bun:test"
import { RuntimeVerification } from "../src/runtime/verification.js"

const tool = (name: string) => ({ name, parameters: [] })

describe("MCP verification", () => {
  test("reports a connected server with tools as verified", () => {
    const report = RuntimeVerification.verifyMcp({
      name: "filesystem",
      status: { status: "connected" },
      tools: [tool("read_file"), tool("write_file")],
      resources: ["notes"],
    })
    expect(report).toMatchObject({
      kind: "mcp",
      installation: "configured",
      runtime: "ready",
      outcome: "verified",
      authenticationRequired: false,
    })
    expect(report.capabilities.map((item) => item.name)).toEqual(["read_file", "write_file", "notes"])
  })

  test("does not call a tool-less connection verified", () => {
    const report = RuntimeVerification.verifyMcp({ name: "empty", status: { status: "connected" } })
    expect(report.outcome).toBe("needs-attention")
    expect(report.errors[0]?.code).toBe("MCP_NO_TOOLS")
  })

  test("distinguishes authentication from failure and from being disabled", () => {
    expect(
      RuntimeVerification.verifyMcp({
        name: "oauth",
        status: { status: "needs_auth", error: "Authorize this server." },
      }),
    ).toMatchObject({ runtime: "auth-required", outcome: "needs-attention", authenticationRequired: true })

    expect(
      RuntimeVerification.verifyMcp({ name: "dead", status: { status: "failed", error: "Connection refused." } }),
    ).toMatchObject({ runtime: "failed", outcome: "failed", errors: [{ code: "MCP_CONNECTION_FAILED" }] })

    expect(RuntimeVerification.verifyMcp({ name: "off", status: { status: "disabled" } })).toMatchObject({
      runtime: "disabled",
      outcome: "not-run",
    })
  })

  test("reports a missing configuration separately from a failed connection", () => {
    const report = RuntimeVerification.verifyMcp({ name: "unset", status: { status: "disabled" }, configured: false })
    expect(report.installation).toBe("missing")
    expect(report.errors).toEqual([])
  })

  test("enforces runtime authorization", () => {
    const report = RuntimeVerification.verifyMcp({
      name: "filesystem",
      status: { status: "connected" },
      tools: [tool("read_file")],
      authorized: false,
    })
    expect(report).toMatchObject({ outcome: "failed", errors: [{ code: "PERMISSION_DENIED" }] })
    expect(report.capabilities).toEqual([])
  })
})

describe("skill verification", () => {
  test("verifies a registered, enabled skill with instructions", () => {
    expect(
      RuntimeVerification.verifySkill({
        id: "review",
        name: "review",
        registered: true,
        enabled: true,
        content: "Review the change.",
      }),
    ).toMatchObject({
      runtime: "ready",
      outcome: "verified",
      capabilities: [{ kind: "skill", name: "review", available: true }],
    })
  })

  test("does not verify a disabled or unregistered skill", () => {
    expect(
      RuntimeVerification.verifySkill({
        id: "review",
        name: "review",
        registered: true,
        enabled: false,
        content: "Review.",
      }),
    ).toMatchObject({ runtime: "disabled", outcome: "not-run" })

    expect(
      RuntimeVerification.verifySkill({
        id: "review",
        name: "review",
        registered: false,
        enabled: true,
        content: "Review.",
      }),
    ).toMatchObject({ outcome: "failed", errors: [{ code: "SKILL_NOT_REGISTERED" }] })
  })

  test("rejects an installed skill without instructions", () => {
    const report = RuntimeVerification.verifySkill({
      id: "empty",
      name: "empty",
      registered: true,
      enabled: true,
      content: "   ",
    })
    expect(report).toMatchObject({ outcome: "failed", runtime: "failed", errors: [{ code: "SKILL_INVALID" }] })
  })

  test("respects project authorization", () => {
    const report = RuntimeVerification.verifySkill({
      id: "review",
      name: "review",
      registered: true,
      enabled: true,
      content: "Review.",
      authorized: false,
    })
    expect(report).toMatchObject({ outcome: "failed", errors: [{ code: "PERMISSION_DENIED" }] })
  })
})

describe("plugin verification", () => {
  const source = { type: "package" as const, target: "example-plugin", version: "1.0.0" }

  test("verifies an active plugin and reports its registered runtime surfaces", () => {
    const report = RuntimeVerification.verifyPlugin({
      id: "example",
      source,
      state: { status: "active" },
      features: { server: true, tui: true },
    })
    expect(report).toMatchObject({ runtime: "ready", outcome: "verified", installation: "installed" })
    expect(report.capabilities.map((item) => item.name)).toEqual(["server", "tui"])
  })

  test("reports activation failure without claiming the plugin works", () => {
    const report = RuntimeVerification.verifyPlugin({
      id: "example",
      source,
      state: { status: "failed", error: "Boom", ref: "err_1" },
    })
    expect(report).toMatchObject({
      runtime: "failed",
      outcome: "failed",
      errors: [{ code: "PLUGIN_ACTIVATION_FAILED", message: "Boom" }],
    })
  })

  test("does not verify an active plugin whose expected capabilities are missing", () => {
    const report = RuntimeVerification.verifyPlugin({
      id: "example",
      source,
      state: { status: "active" },
      expected: ["greet", "review"],
      registered: ["greet"],
    })
    expect(report.outcome).toBe("needs-attention")
    expect(report.errors[0]?.message).toContain("review")
  })

  test("surfaces updates without disabling the active plugin", () => {
    const report = RuntimeVerification.verifyPlugin({
      id: "example",
      source,
      state: { status: "active" },
      outdated: true,
    })
    expect(report).toMatchObject({ runtime: "update-available", outcome: "needs-attention", restartRequired: false })
  })

  test("propagates a restart requirement instead of guessing hot reload support", () => {
    const report = RuntimeVerification.verifyPlugin({
      id: "example",
      source,
      state: { status: "active" },
      restartRequired: true,
    })
    expect(report.restartRequired).toBe(true)
  })
})

describe("verification summary", () => {
  test("counts outcomes and restart requirements", () => {
    const reports = [
      RuntimeVerification.verifyMcp({ name: "filesystem", status: { status: "connected" }, tools: [tool("read")] }),
      RuntimeVerification.verifyMcp({ name: "dead", status: { status: "failed", error: "No." } }),
      RuntimeVerification.verifySkill({ id: "off", name: "off", registered: true, enabled: false, content: "x" }),
      RuntimeVerification.verifyPlugin({
        id: "example",
        source: { type: "package", target: "example-plugin" },
        state: { status: "active" },
        restartRequired: true,
      }),
    ]
    expect(RuntimeVerification.summarize(reports)).toEqual({
      total: 4,
      verified: 2,
      attention: 0,
      failed: 1,
      notRun: 1,
      restartRequired: 1,
    })
  })
})
