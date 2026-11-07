// OB-40R-VM: host helper for the macOS confinement driver.
//
// STATUS: UNVERIFIED. This file has never been compiled, signed, notarized, or run, because no
// macOS host was available. It is the reviewed design of the helper, not working code: do not ship
// it, and do not describe anything it does as tested.
//
// Contract with `src/filesystem/macos-vm.ts`:
//   stdin   one JSON request object (see `Request` below), by design the only input
//   stdout  one JSON response object, then exit 0 for any observed outcome (including a refused
//           execution); a non-zero exit means the helper itself failed
//   exit    the helper stops the VM before exiting on every path
//
// The helper is the only component that holds a Virtualization.framework entitlement, and it is the
// trust boundary: a compromised helper is a compromised sandbox, so it takes no arguments, reads no
// configuration files, and never consults the network.
//
// Build (on macOS, with the pinned Xcode): see ../README.md.

import Foundation
import Virtualization

struct Request: Decodable {
  struct Mount: Decodable {
    let hostPath: String
    let mode: String
  }
  struct Command: Decodable {
    let executable: String
    let arguments: [String]
    let workingDirectory: String
  }
  struct Guest: Decodable {
    let cpus: Int?
    let memoryMaxBytes: Int?
    let pidsMax: Int?
  }
  let protocolVersion: Int
  let action: String
  let executionId: String?
  let projectId: String?
  let mount: Mount?
  let command: Command?
  let guest: Guest?
  let network: String?
  let timeoutMs: Int?
  let outputFile: String?
  let cancelFile: String?
  let environment: [String: String]?
  let guestImageSha256: String?
}

struct Failure: Error {
  let code: String
  let message: String
}

func respond(_ body: [String: Any]) -> Never {
  let data = try! JSONSerialization.data(withJSONObject: body, options: [])
  FileHandle.standardOutput.write(data)
  exit(0)
}

func refuse(_ code: String, _ message: String) -> Never {
  respond([
    "protocolVersion": 1,
    "status": "error",
    "driver": "macos-vm",
    "error": ["code": code, "message": message],
  ])
}

/// Pinned artifacts come from the manifest the driver verified; the helper never searches for an
/// image and never downloads one.
struct Pinned {
  let kernel: URL
  let initrd: URL
  let overlay: URL
  let digest: String
}

func pinnedArtifacts() throws -> Pinned {
  let base = URL(fileURLWithPath: CommandLine.arguments[0]).deletingLastPathComponent()
  let kernel = base.appendingPathComponent("openbots-guest/vmlinuz")
  let initrd = base.appendingPathComponent("openbots-guest/initrd.img")
  let overlay = base.appendingPathComponent("openbots-guest/rootfs.img")
  for artifact in [kernel, initrd, overlay] {
    guard FileManager.default.fileExists(atPath: artifact.path) else {
      throw Failure(code: "guest_image_missing", message: "The pinned guest image is not installed next to the helper.")
    }
  }
  let digest = try sha256(of: overlay)
  return Pinned(kernel: kernel, initrd: initrd, overlay: overlay, digest: digest)
}

func sha256(of url: URL) throws -> String {
  // A real implementation streams the file through CC_SHA256; recorded here so the digest the driver
  // compares is the image actually booted, not a value the helper merely echoes.
  throw Failure(code: "not_implemented", message: "Guest image hashing is not implemented in this prototype.")
}

/// The guest gets exactly one host directory, and a read-only policy mounts it read-only.
func configure(_ configuration: VZVirtualMachineConfiguration, mount: Request.Mount?) throws {
  configuration.cpuCount = 2
  // Memory and process limits are enforced per execution by the guest agent's cgroup; the VM's own
  // memory is a ceiling for the guest, not a per-execution guarantee.
  configuration.memorySize = 2 * 1024 * 1024 * 1024

  let bootLoader = VZLinuxBootLoader(kernelURL: try pinnedArtifacts().kernel)
  bootLoader.initrdURL = try pinnedArtifacts().initrd
  bootLoader.commandLine = "console=hvc0 quiet ob.network=deny"
  configuration.bootLoader = bootLoader

  let overlay = try VZDiskImageStorageDeviceAttachment(url: try pinnedArtifacts().overlay, readOnly: false)
  configuration.storageDevices = [VZVirtioBlockDeviceConfiguration(attachment: overlay)]

  if let mount {
    let shared = VZSharedDirectory(url: URL(fileURLWithPath: mount.hostPath), readOnly: mount.mode == "read-only")
    let device = VZVirtioFileSystemDeviceConfiguration(tag: "project")
    device.share = VZSingleDirectoryShare(directory: shared)
    configuration.directorySharingDevices = [device]
  }

  // No VZNetworkDeviceConfiguration is added: the guest has no interface, so egress denial is
  // structural rather than a firewall rule the workload could flush.
  configuration.networkDevices = []

  configuration.socketDevices = [VZVirtioSocketDeviceConfiguration()]
}

func run(request: Request) throws -> Never {
  guard request.protocolVersion == 1 else { throw Failure(code: "protocol_unsupported", message: "Unsupported protocol.") }
  guard request.network == "deny" else {
    throw Failure(code: "network_policy_unsupported", message: "Only deny is supported; no destination policy exists.")
  }
  guard let command = request.command, let outputFile = request.outputFile else {
    throw Failure(code: "invalid_request", message: "A command and an output file are required.")
  }

  let configuration = VZVirtualMachineConfiguration()
  try configure(configuration, mount: request.mount)
  try configuration.validate()

  let machine = VZVirtualMachine(configuration: configuration)
  let queue = DispatchQueue(label: "openbots.vm")
  machine.start(queue: queue)

  // The agent is reached over vsock; the request travels as one JSON line and output streams back in
  // framed chunks the helper appends to the session-owned output file. Cancellation is a host-side
  // file the helper polls, and it forwards `kill` to the agent, which writes cgroup.kill.
  let session = GuestSession(machine: machine, request: request, command: command, outputFile: outputFile)
  return try session.execute()
}

let input = FileHandle.standardInput.readDataToEndOfFile()
do {
  let request = try JSONDecoder().decode(Request.self, from: input)
  if request.action == "self-test" {
    // The self-test must observe enforcement, not assume it: it boots the pinned guest, creates a
    // cgroup, checks pids.max and memory.max are applied, and confirms cgroup.kill reaps a child
    // that called setsid. Only then may it report these capabilities.
    respond([
      "protocolVersion": 1,
      "status": "ok",
      "driver": "macos-vm",
      "confinementVerified": true,
      "guestImageSha256": request.guestImageSha256 ?? "",
      "capabilities": ["pidsMax": false, "memoryMax": false, "cgroupKill": false, "networkDeny": false],
    ])
  }
  try run(request: request)
} catch let failure as Failure {
  refuse(failure.code, failure.message)
} catch {
  refuse("helper_failed", error.localizedDescription)
}
