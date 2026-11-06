import { describe, expect, test } from "bun:test"
import { SandboxRequest } from "../src/process/sandbox-request.js"

const allow = { effect: "allow", capability: "shell.execute", enforcement: "policy", revision: 1 } as const
const fullPolicy = ["shell.execute", "filesystem.read", "filesystem.write", "filesystem.delete"] as const

function input(overrides: Record<string, unknown> = {}) {
  return {
    decision: allow,
    capabilities: [...fullPolicy],
    projectID: "project-a",
    executionId: "exec-1",
    execution: "shell.execute",
    executable: "C:\\Windows\\System32\\cmd.exe",
    arguments: ["/c", "dir"],
    workingDirectory: "C:\\work",
    tempDirectory: "C:\\work\\temp",
    roots: [{ path: "C:\\work", mode: "read-write" as const }],
    timeoutMs: 10_000,
    outputRoot: "C:\\output",
    outputFile: "C:\\output\\exec-1.out",
    ...overrides,
  } as unknown as Parameters<typeof SandboxRequest.build>[0]
}

describe("sandbox request bridge", () => {
  test("builds a protocol v2 request with a session-owned output sink", () => {
    const result = SandboxRequest.build(input())
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.request.protocolVersion).toBe(2)
    expect(result.request.executionId).toBe("exec-1")
    expect(result.request.projectId).toBe("project-a")
    expect(result.request.outputRoot).toBe("C:\\output")
    expect(result.request.outputFile).toBe("C:\\output\\exec-1.out")
  })

  test("refuses an output sink outside its output root", () => {
    const result = SandboxRequest.build(input({ outputFile: "C:\\work\\escape.out" }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe("invalid_output")
  })

  test("refuses a read-write root when the policy approved only read capabilities", () => {
    const result = SandboxRequest.build(input({ capabilities: ["shell.execute", "filesystem.read"] }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe("capability_not_authorized")
  })

  test("allows a read-only root without filesystem.write", () => {
    const result = SandboxRequest.build(
      input({
        capabilities: ["shell.execute", "filesystem.read"],
        roots: [{ path: "C:\\work", mode: "read-only" }],
      }),
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const roots = result.request.filesystemRoots as ReadonlyArray<{ mode: string }>
    expect(roots[0]?.mode).toBe("read-only")
  })

  test("refuses when the execution capability was not authorized", () => {
    const result = SandboxRequest.build(input({ execution: "external-cli.execute" }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe("capability_not_authorized")
  })

  test("refuses relative paths and empty roots", () => {
    expect(SandboxRequest.build(input({ workingDirectory: "work" })).ok).toBe(false)
    expect(SandboxRequest.build(input({ roots: [] })).ok).toBe(false)
    expect(SandboxRequest.build(input({ outputRoot: "output" })).ok).toBe(false)
  })

  test("refuses reserved, secret-shaped, and malformed environment entries", () => {
    const reserved = SandboxRequest.build(input({ environment: { PATH: "C:\\evil" } }))
    expect(reserved.ok).toBe(false)
    if (!reserved.ok) expect(reserved.reason).toBe("reserved_environment")

    const secret = SandboxRequest.build(input({ environment: { GITHUB_TOKEN: "x" } }))
    expect(secret.ok).toBe(false)
    if (!secret.ok) expect(secret.reason).toBe("secret_environment")

    const malformed = SandboxRequest.build(input({ environment: { "BAD-NAME": "x" } }))
    expect(malformed.ok).toBe(false)
  })

  test("drops reserved and secret-shaped names instead of aborting a shell environment", () => {
    const filtered = SandboxRequest.environment({
      AGENT: "1",
      PATH: "C:\\evil",
      GITHUB_TOKEN: "x",
      "BAD-NAME": "x",
      openbots_SESSION_ID: "ses_1",
    })
    expect(filtered).toEqual({ AGENT: "1", openbots_SESSION_ID: "ses_1" })
  })

  test("accepts quoted arguments and refuses invalid identifiers", () => {
    // Shell commands routinely contain quotes; the launcher escapes them rather than refusing them.
    expect(SandboxRequest.build(input({ arguments: ["/c", 'echo "x"'] })).ok).toBe(true)
    expect(SandboxRequest.build(input({ executionId: "bad id" })).ok).toBe(false)
    expect(SandboxRequest.build(input({ correlationId: "bad id" })).ok).toBe(false)
  })
})
