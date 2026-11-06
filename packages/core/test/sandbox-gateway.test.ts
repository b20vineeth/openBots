import { describe, expect, test } from "bun:test"
import { Sandbox } from "@openbots/schema/sandbox"
import type { FilesystemIsolation } from "../src/filesystem/isolation.js"
import { SandboxGateway } from "../src/sandbox/gateway.js"

/**
 * The gateway is the single admission point for agent-controlled execution. These cases pin what it
 * admits today: a project that owns shell execution is confined, an unverified driver refuses
 * instead of spawning, and an agent terminal is refused because no driver hosts a PTY.
 *
 * They do NOT prove default-on confinement. Enabling that changed the captured output of confined
 * commands and hung two shell integration cases, so it is not enabled; see
 * docs/security/ob40t/README.md for the evidence and the remaining work.
 */

const capabilities: FilesystemIsolation.Capabilities = {
  filesystem: true,
  memoryLimit: true,
  activeProcessLimit: true,
  timeout: true,
  cancellation: true,
  treeTermination: true,
  terminal: false,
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
  unsupported: ["cpuRate", "networkDestination"],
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

describe("sandbox gateway", () => {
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
    expect(admission.capabilities).toContain("shell.execute")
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

  test("honours an explicit denial", () => {
    const admission = SandboxGateway.shell({
      policy: { ...Sandbox.PolicyDefault, capabilities: { "shell.execute": "deny" }, revision: 2 },
      granted: [],
      status: verified,
      projectDirectory: project,
      workingDirectory: project,
    })
    expect(admission.effect).toBe("deny")
    if (admission.effect !== "deny") return
    expect(admission.reason).toBe("capability_denied")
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

  test("refuses an agent terminal while no driver hosts a PTY", () => {
    const admission = SandboxGateway.terminal({ status: verified, agentControlled: true })
    expect(admission.effect).toBe("deny")
    if (admission.effect !== "deny") return
    expect(admission.reason).toBe("isolation_unsupported")
  })

  test("keeps a human-facing terminal on its existing path", () => {
    expect(SandboxGateway.terminal({ status: verified, agentControlled: false })).toEqual({ effect: "ordinary" })
  })

  test("admits an agent terminal once a driver reports it can confine one", () => {
    const admission = SandboxGateway.terminal({
      status: { ...verified, capabilities: { ...capabilities, terminal: true } },
      agentControlled: true,
    })
    expect(admission.effect).toBe("ordinary")
  })

  test("refuses an agent terminal when the driver is not verified", () => {
    const admission = SandboxGateway.terminal({ status: unverified, agentControlled: true })
    expect(admission.effect).toBe("deny")
  })
})
