import { describe, expect, test } from "bun:test"
import { Sandbox } from "@openbots/schema/sandbox"
import type { FilesystemIsolation } from "../src/filesystem/isolation.js"
import { SandboxGateway } from "../src/sandbox/gateway.js"

/**
 * The gateway is the single admission point for agent-controlled execution. These cases pin what it
 * admits today: a project that owns shell execution is confined, an unverified driver refuses
 * instead of spawning, an agent terminal is refused because no driver hosts a PTY, and a
 * long-running external surface (MCP stdio, plugin, job) is refused because no driver hosts one.
 *
 * They do NOT prove default-on confinement; that is not enabled (docs/security/ob40t/README.md).
 */

const capabilities: FilesystemIsolation.Capabilities = {
  filesystem: true,
  memoryLimit: true,
  activeProcessLimit: true,
  timeout: true,
  cancellation: true,
  treeTermination: true,
  terminal: false,
  streaming: false,
  networkDeny: true,
  cpuRate: false,
  networkDestination: false,
}

const verified: FilesystemIsolation.Status = {
  platform: "win32",
  driver: "windows-appcontainer",
  enforced: true,
  verifiedAt: 0,
  launcherPath: "C:\\openbots-sandbox.exe",
  launcherVersion: "0.7.0",
  protocolVersion: 2,
  capabilities,
  unsupported: ["cpuRate", "networkDestination", "terminal", "streaming"],
}

const unverified: FilesystemIsolation.Status = {
  platform: "win32",
  driver: "none",
  enforced: false,
  reason: "the AppContainer launcher is not verified",
}

const project = "C:\\work\\project"

function confined(): Sandbox.Policy {
  return { ...Sandbox.PolicyDefault, capabilities: { "shell.execute": "allow" }, revision: 2 }
}

describe("sandbox gateway shell admission", () => {
  test("confines a project that owns shell execution", () => {
    const admission = SandboxGateway.shell({
      policy: confined(),
      granted: [],
      status: verified,
      projectDirectory: project,
      workingDirectory: project,
    })
    expect(admission.effect).toBe("sandbox")
    if (admission.effect !== "sandbox") return
    expect(admission.roots).toEqual([{ path: project, mode: "read-write" }])
  })

  test("keeps a project without a sandbox policy on the ordinary path", () => {
    const admission = SandboxGateway.shell({
      policy: { ...Sandbox.PolicyDefault, revision: Sandbox.PolicyDefaultRevision },
      granted: [],
      status: verified,
      projectDirectory: project,
      workingDirectory: project,
    })
    expect(admission.effect).toBe("ordinary")
  })

  test("refuses rather than spawns when no driver is verified", () => {
    const admission = SandboxGateway.shell({
      policy: confined(),
      granted: [],
      status: unverified,
      projectDirectory: project,
      workingDirectory: project,
    })
    expect(admission.effect).toBe("deny")
    if (admission.effect !== "deny") return
    expect(admission.reason).toBe("isolation_unsupported")
  })

  test("names the missing launcher and how to provision it", () => {
    const admission = SandboxGateway.shell({
      policy: confined(),
      granted: [],
      status: { platform: "win32", driver: "none", enforced: false, reason: "launcher_missing" },
      projectDirectory: project,
      workingDirectory: project,
      agentControlled: true,
    })
    expect(admission.effect).toBe("deny")
    if (admission.effect !== "deny") return
    expect(admission.message).toContain("build:sandbox-launcher")
    expect(admission.message).toContain("launcher_missing")
  })

  test("names a blocked launcher instead of claiming the project policy owns shell", () => {
    const admission = SandboxGateway.shell({
      policy: { ...Sandbox.PolicyDefault, revision: Sandbox.PolicyDefaultRevision },
      granted: [],
      status: { platform: "win32", driver: "none", enforced: false, reason: "launcher_blocked" },
      projectDirectory: project,
      workingDirectory: project,
      agentControlled: true,
    })
    expect(admission.effect).toBe("deny")
    if (admission.effect !== "deny") return
    // An unexplained refusal is reported as one: the gate must not claim an application-control policy it
    // cannot evidence, and it must still offer the durable fix.
    expect(admission.message).toContain("before concluding")
    expect(admission.message).toContain("CodeIntegrity/Operational")
    expect(admission.message).toContain("signed release build")
    expect(admission.message).not.toContain("policy owns shell execution")
  })

  test("separates a permission refusal from an unexplained one", () => {
    const admission = SandboxGateway.shell({
      policy: { ...Sandbox.PolicyDefault, revision: Sandbox.PolicyDefaultRevision },
      granted: [],
      status: { platform: "win32", driver: "none", enforced: false, reason: "launcher_blocked:EACCES" },
      projectDirectory: project,
      workingDirectory: project,
      agentControlled: true,
    })
    expect(admission.effect).toBe("deny")
    if (admission.effect !== "deny") return
    expect(admission.message).toContain("may not execute")
    expect(admission.message).not.toContain("CodeIntegrity")
  })

  test("keeps a read-only project read-only", () => {
    const admission = SandboxGateway.shell({
      policy: { ...confined(), mode: "read-only" },
      granted: [],
      status: verified,
      projectDirectory: project,
      workingDirectory: project,
    })
    expect(admission.effect).toBe("sandbox")
    if (admission.effect !== "sandbox") return
    expect(admission.roots).toEqual([{ path: project, mode: "read-only" }])
  })

  test("refuses a working directory outside the project", () => {
    const admission = SandboxGateway.shell({
      policy: confined(),
      granted: [],
      status: verified,
      projectDirectory: project,
      workingDirectory: "C:\\elsewhere",
    })
    expect(admission.effect).toBe("deny")
    if (admission.effect !== "deny") return
    expect(admission.reason).toBe("outside_project")
  })
})

describe("sandbox gateway terminal admission", () => {
  test("refuses an agent terminal while no driver hosts a PTY", () => {
    const admission = SandboxGateway.terminal({ status: verified, agentControlled: true })
    expect(admission.effect).toBe("deny")
    if (admission.effect !== "deny") return
    expect(admission.reason).toBe("isolation_unsupported")
  })

  test("keeps a human-facing terminal on its existing path", () => {
    expect(SandboxGateway.terminal({ status: verified, agentControlled: false })).toEqual({ effect: "ordinary" })
  })
})

describe("sandbox gateway external admission", () => {
  test("routes a one-shot external surface to the confined launcher", () => {
    expect(SandboxGateway.external({ surface: "custom-cli", lifetime: "one-shot", status: verified })).toEqual({
      effect: "command",
    })
  })

  test("refuses a long-running surface no driver can host", () => {
    for (const surface of ["mcp-stdio", "plugin", "utcp", "background-job"] as const) {
      const admission = SandboxGateway.external({ surface, lifetime: "long-running", status: verified })
      expect(admission.effect).toBe("deny")
      if (admission.effect !== "deny") continue
      expect(admission.reason).toBe("isolation_unsupported")
      expect(admission.message).toContain(surface)
    }
  })

  test("admits a long-running surface once a driver reports streaming", () => {
    const admission = SandboxGateway.external({
      surface: "mcp-stdio",
      lifetime: "long-running",
      status: { ...verified, capabilities: { ...capabilities, streaming: true } },
    })
    expect(admission.effect).toBe("session")
  })

  test("refuses a long-running surface when the driver is not verified", () => {
    const admission = SandboxGateway.external({ surface: "mcp-stdio", lifetime: "long-running", status: unverified })
    expect(admission.effect).toBe("deny")
  })
})

describe("sandbox gateway plugin runtime admission", () => {
  const probe = (overrides: { filesystem?: "supported" | "unavailable"; streaming?: "supported" | "unavailable" }) => ({
    platform: "win32",
    filesystem: overrides.filesystem ?? "supported",
    process: "supported" as const,
    network: "unavailable" as const,
    streaming: overrides.streaming ?? "supported",
  })

  test("admits a plugin only on a driver that hosts it inside its confinement", () => {
    expect(SandboxGateway.plugin(probe({}))).toEqual({ effect: "session" })
  })

  test("refuses a plugin on this build's drivers, which host one command and not a process", () => {
    for (const unavailable of [probe({ streaming: "unavailable" }), probe({ filesystem: "unavailable" })]) {
      const admission = SandboxGateway.plugin(unavailable)
      expect(admission.effect).toBe("deny")
      if (admission.effect !== "deny") continue
      expect(admission.reason).toBe("isolation_unsupported")
      expect(admission.message).toContain("plugin")
      expect(admission.message).toContain("confinement")
    }
  })
})
