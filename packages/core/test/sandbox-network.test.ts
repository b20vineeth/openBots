import { describe, expect, test } from "bun:test"
import { Network } from "@openbots/schema/network"
import type { FilesystemIsolation } from "../src/filesystem/isolation.js"
import { SandboxNetwork } from "../src/sandbox/network.js"

/**
 * Network admission must never soften a policy to keep a workload running. These cases cover the
 * decision only; the OS-level denial evidence is produced by
 * `script/windows-network-probe.ts` against the real AppContainer launcher.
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
  unsupported: ["cpuRate", "networkDestination"],
}

const unverified: FilesystemIsolation.Status = {
  platform: "darwin",
  driver: "none",
  enforced: false,
  reason: "no macOS driver is verified in this build",
}

const destination: Network.Destination = { host: "registry.npmjs.org", port: 443, protocol: "tcp" }

describe("network admission", () => {
  test("defaults to deny-all and is admitted by the verified driver", () => {
    expect(SandboxNetwork.admit({ policy: Network.PolicyDefault, status: verified })).toEqual({ effect: "deny-all" })
  })

  test("refuses when the driver cannot deny network access", () => {
    const admission = SandboxNetwork.admit({ policy: Network.PolicyDefault, status: unverified })
    expect(admission.effect).toBe("deny")
    if (admission.effect !== "deny") return
    expect(admission.reason).toBe("network_deny_unsupported")
  })

  test("refuses an approved destination because no driver enforces destinations", () => {
    const admission = SandboxNetwork.admit({
      policy: { mode: "allow-approved", destinations: [destination] },
      status: verified,
    })
    expect(admission.effect).toBe("deny")
    if (admission.effect !== "deny") return
    expect(admission.reason).toBe("network_destination_unsupported")
  })

  test("refuses an approved-destination policy that names nothing", () => {
    const admission = SandboxNetwork.admit({ policy: { mode: "allow-approved", destinations: [] }, status: verified })
    expect(admission.effect).toBe("deny")
    if (admission.effect !== "deny") return
    expect(admission.reason).toBe("network_destination_unsupported")
  })

  test("refuses an unavailable policy rather than reading it as deny-all", () => {
    const admission = SandboxNetwork.admit({ policy: { mode: "unavailable", destinations: [] }, status: verified })
    expect(admission.effect).toBe("deny")
    if (admission.effect !== "deny") return
    expect(admission.reason).toBe("network_unavailable")
  })

  test("admits an approved destination only for a driver that reports destination support", () => {
    const admission = SandboxNetwork.admit({
      policy: { mode: "allow-approved", destinations: [destination] },
      status: { ...verified, capabilities: { ...capabilities, networkDestination: true } },
    })
    expect(admission.effect).toBe("allow-approved")
    if (admission.effect !== "allow-approved") return
    expect(admission.destinations).toEqual([destination])
  })
})
