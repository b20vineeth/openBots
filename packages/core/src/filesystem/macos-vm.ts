export * as MacosVmDriver from "./macos-vm.js"

import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import { readFile, rm } from "node:fs/promises"
import { basename, dirname, isAbsolute, join, relative } from "node:path"
import { SandboxRequest } from "../process/sandbox-request.js"

/**
 * The macOS confinement driver: a per-session Linux guest under Virtualization.framework whose guest
 * kernel owns the workload's process and memory accounting. Only the project is shared, so paths
 * outside it are absent rather than denied, and a read-only policy mounts the share read-only.
 *
 * The host helper (`native/macos-vm/host`) owns the VM; this module owns policy translation and
 * protocol validation, and refuses everything it cannot verify. Nothing here executes a command
 * itself, and there is no unconfined path: an unverified helper means no execution at all.
 */

const PROTOCOL = 1
const SELF_TEST_TIMEOUT_MS = 180_000
const MAX_STDOUT = 1024 * 1024
const MAX_STDERR = 64 * 1024
const KILL_GRACE_MS = 1500
const identifier = /^[A-Za-z0-9._-]{1,64}$/

/** Where the project is mounted inside the guest. Nothing else from the host is visible. */
const guestProject = "/project"

/** Runtimes the pinned guest image provides, resolvable by bare name. */
const imageRuntimes = new Set(["bun", "node", "npm", "npx", "git", "python3", "zsh", "bash"])

/**
 * macOS-native toolchains cannot run in a Linux guest: Rosetta translates x86_64 *Linux* binaries,
 * so these names are refused by name instead of failing obscurely inside the guest.
 */
const nativeToolchains = new Set([
  "xcodebuild",
  "xcrun",
  "xcode-select",
  "swift",
  "swiftc",
  "clang",
  "clang++",
  "codesign",
])

export interface Capabilities {
  readonly filesystem: true
  readonly memoryLimit: boolean
  readonly activeProcessLimit: boolean
  readonly timeout: boolean
  readonly cancellation: boolean
  readonly treeTermination: boolean
  // The helper runs one request per execution: it hosts neither an interactive terminal nor a
  // long-running stdio server.
  readonly terminal: false
  readonly streaming: false
  // Denial is structural - the guest is created with no network device - and the self-test has to
  // observe it before this is reported.
  readonly networkDeny: boolean
  readonly cpuRate: false
  readonly networkDestination: false
}

export interface Verified {
  readonly enforced: true
  readonly helperPath: string
  readonly sha256: string
  readonly version: string
  readonly protocolVersion: number
  readonly guestImageSha256: string
  readonly verifiedAt: number
  readonly selfTestMs: number
  readonly capabilities: Capabilities
}

export interface Unverified {
  readonly enforced: false
  readonly reason: string
}

export type Verification = Verified | Unverified

interface Manifest {
  readonly version?: string
  readonly protocolVersion?: number
  readonly sha256?: string
  readonly guestImageSha256?: string
}

export interface Execution {
  readonly executionId: string
  readonly projectID: string
  readonly helperPath: string
  readonly root: { readonly path: string; readonly mode: "read-write" | "read-only" }
  /** An absolute path inside the root, or a bare name of a runtime in the guest image. */
  readonly executable: string
  readonly arguments: ReadonlyArray<string>
  readonly workingDirectory: string
  readonly timeoutMs: number
  readonly tempDirectory: string
  readonly cancelFile?: string
  readonly environment?: Readonly<Record<string, string | undefined>>
  readonly maxMemoryBytes?: number
  readonly maxProcesses?: number
}

export interface Prepared {
  readonly ok: true
  readonly helperPath: string
  readonly request: Readonly<Record<string, unknown>>
  readonly outputFile: string
  readonly cancelFile: string
}

export type Failure = { readonly ok: false; readonly reason: string; readonly message: string }

export type Outcome =
  | { readonly status: "exited" | "timeout" | "killed"; readonly exit?: number }
  | { readonly status: "failed"; readonly reason: string }

export interface Run {
  readonly pid: number | undefined
  readonly exited: Promise<Outcome>
  /** Asks the helper to kill the execution's cgroup; the kill below is the backstop. */
  readonly cancel: () => void
  readonly stop: () => Promise<void>
}

let cached: Verified | undefined
let lastReason = "verification has not run"
let cacheKey: string | undefined

/** The packaged helper next to the running executable, then the workspace build. */
export function helperCandidates(): readonly string[] {
  const packaged = join(dirname(process.execPath), "openbots-vm-helper")
  const workspace = join(process.cwd(), "native", "macos-vm", "bin", "openbots-vm-helper")
  return [process.env.OPENBOTS_VM_HELPER, packaged, workspace].filter(
    (path): path is string => typeof path === "string" && path.length > 0,
  )
}

export function current(): Verified | undefined {
  return cached
}

export function reason(): string {
  return lastReason
}

export function reset() {
  cached = undefined
  cacheKey = undefined
  lastReason = "verification was reset"
}

/**
 * Verifies the helper and the guest image it boots: manifest identity, artifact hash, protocol, the
 * pinned image digest, and a guest self-test that must observe cgroup enforcement. A capability the
 * guest did not demonstrate stays unavailable, so the driver can never report a guarantee it has not
 * measured.
 */
export async function verify(options: { readonly helperPath?: string; readonly policyKey?: string } = {}): Promise<Verification> {
  const helperPath = options.helperPath ?? helperCandidates().find((candidate) => existsSync(candidate))
  if (!helperPath) return fail("helper_missing")
  if (!existsSync(helperPath)) return fail("helper_missing")

  const manifestPath = helperPath + ".manifest.json"
  if (!existsSync(manifestPath)) return fail("manifest_missing")
  const manifest = await readManifest(manifestPath)
  if (!manifest) return fail("manifest_invalid")
  if (typeof manifest.sha256 !== "string") return fail("manifest_invalid")
  if (manifest.protocolVersion !== PROTOCOL) return fail("protocol_unsupported")
  // The guest image is a privileged artifact: an unpinned image is an unverified sandbox.
  if (typeof manifest.guestImageSha256 !== "string" || !/^[0-9a-f]{64}$/.test(manifest.guestImageSha256))
    return fail("guest_image_unpinned")

  const sha256 = await hashFile(helperPath)
  if (manifest.sha256.toLowerCase() !== sha256) return fail("hash_mismatch")
  const version = manifest.version ?? "unknown"

  const key = [helperPath, sha256, version, PROTOCOL, manifest.guestImageSha256, options.policyKey ?? "default"].join(":")
  if (cached && cacheKey === key) return cached

  const started = Date.now()
  const selfTest = await runSelfTest(helperPath, manifest.guestImageSha256)
  if (!selfTest.ok) return fail(selfTest.reason)

  const verification: Verified = {
    enforced: true,
    helperPath,
    sha256,
    version,
    protocolVersion: PROTOCOL,
    guestImageSha256: manifest.guestImageSha256,
    verifiedAt: Date.now(),
    selfTestMs: Date.now() - started,
    capabilities: selfTest.capabilities,
  }
  cached = verification
  cacheKey = key
  lastReason = ""
  return verification
}

/**
 * Translates one approved execution into the guest request. The host never passes a path outside the
 * project: an executable is either inside the shared root or a runtime the image provides.
 */
export function prepare(input: Execution): Prepared | Failure {
  if (!identifier.test(input.executionId)) return refuse("invalid_execution", "The execution identifier is not valid.")
  if (!identifier.test(input.projectID)) return refuse("invalid_project", "The project identifier is not valid.")
  const paths = [input.root.path, input.workingDirectory, input.tempDirectory, ...(input.cancelFile ? [input.cancelFile] : [])]
  if (paths.some((value) => !isAbsolute(value))) return refuse("invalid_path", "Every path must be absolute.")
  if (!Number.isFinite(input.timeoutMs) || input.timeoutMs <= 0)
    return refuse("invalid_timeout", "The timeout must be a positive duration.")
  if (!inside(input.workingDirectory, input.root.path))
    return refuse(
      "outside_project",
      "The working directory is outside the project root, and the guest mounts only that root.",
    )
  if (input.maxMemoryBytes !== undefined && !positive(input.maxMemoryBytes))
    return refuse("invalid_budget", "The memory budget must be a positive byte count.")
  if (input.maxProcesses !== undefined && !positive(input.maxProcesses))
    return refuse("invalid_budget", "The process budget must be a positive count.")

  const executable = guestExecutable(input.executable, input.root.path)
  if (!executable.ok) return executable

  const outputFile = join(input.tempDirectory, "stdout.log")
  const cancelFile = input.cancelFile ?? join(input.tempDirectory, "cancel.flag")
  return {
    ok: true,
    helperPath: input.helperPath,
    outputFile,
    cancelFile,
    request: {
      protocolVersion: PROTOCOL,
      action: "run",
      executionId: input.executionId,
      projectId: input.projectID,
      // The share is the only host path in the request, and it is the only thing the guest can see.
      mount: { hostPath: input.root.path, mode: input.root.mode },
      command: {
        executable: executable.path,
        arguments: input.arguments,
        workingDirectory: guestPath(input.workingDirectory, input.root.path),
      },
      guest: {
        cpus: 2,
        ...(input.maxMemoryBytes !== undefined ? { memoryMaxBytes: input.maxMemoryBytes } : {}),
        ...(input.maxProcesses !== undefined ? { pidsMax: input.maxProcesses } : {}),
      },
      network: "deny",
      timeoutMs: input.timeoutMs,
      outputFile,
      cancelFile,
      environment: SandboxRequest.environment(input.environment ?? {}),
    },
  }
}

/** Starts one prepared execution. Nothing here can fall back to a host process. */
export function start(prepared: Prepared): Run {
  let settle: (outcome: Outcome) => void = () => {}
  let finished = false
  const exited = new Promise<Outcome>((resolve) => {
    settle = (outcome) => {
      if (finished) return
      finished = true
      resolve(outcome)
    }
  })

  const child = spawn(prepared.helperPath, [], { stdio: ["pipe", "pipe", "pipe"] })
  let stdout = ""
  let stderr = ""
  child.stdout.on("data", (chunk: Buffer) => {
    if (stdout.length < MAX_STDOUT) stdout += chunk.toString()
  })
  child.stderr.on("data", (chunk: Buffer) => {
    if (stderr.length < MAX_STDERR) stderr += chunk.toString()
  })
  child.on("error", (error) => settle({ status: "failed", reason: `helper_error: ${error.message}` }))
  child.on("close", (code) => {
    const response = parse(stdout)
    if (!response) return settle({ status: "failed", reason: `helper_invalid_response: exit ${String(code)} ${stderr}`.trim() })
    const outcome = interpret(response, prepared.request["executionId"])
    if (!outcome.ok) return settle({ status: "failed", reason: outcome.reason })
    settle(outcome.outcome)
  })
  child.stdin.end(JSON.stringify(prepared.request))

  // The cancel file is the normal path; killing the helper is the backstop, and the helper stops the
  // VM on exit, so neither path leaves a workload the driver can no longer reach.
  const cancel = () => {
    if (finished) return
    try {
      Bun.write(prepared.cancelFile, "cancel").catch(() => {})
    } catch {
      // Fall through to the kill backstop below.
    }
    const timer = setTimeout(() => child.kill(), KILL_GRACE_MS)
    exited.then(() => clearTimeout(timer), () => clearTimeout(timer))
  }

  const stop = async () => {
    cancel()
    await exited
  }

  return { pid: child.pid, exited, cancel, stop }
}

/** Removes this execution's capture and cancel files. Safe to call more than once. */
export async function cleanup(prepared: Prepared) {
  await rm(prepared.outputFile, { force: true })
  await rm(prepared.cancelFile, { force: true })
}

type SelfTest =
  | { readonly ok: true; readonly capabilities: Capabilities }
  | { readonly ok: false; readonly reason: string }

async function runSelfTest(helperPath: string, guestImageSha256: string): Promise<SelfTest> {
  const result = await runHelper(helperPath, {
    protocolVersion: PROTOCOL,
    action: "self-test",
    guestImageSha256,
    timeoutMs: SELF_TEST_TIMEOUT_MS,
  })
  if (result.code !== 0) return { ok: false, reason: "self_test_exit_" + String(result.code) }
  const response = parse(result.stdout)
  if (!response) return { ok: false, reason: "self_test_invalid_response" }
  const outcome = interpret(response, undefined)
  if (!outcome.ok) return { ok: false, reason: outcome.reason }
  if (response.guestImageSha256 !== guestImageSha256) return { ok: false, reason: "guest_image_mismatch" }
  const observed = response.capabilities
  if (typeof observed !== "object" || observed === null) return { ok: false, reason: "self_test_capabilities_missing" }
  const probe = observed as Record<string, unknown>
  // Only an observed capability becomes a reported one; absence is unavailability, never a default.
  return {
    ok: true,
    capabilities: {
      filesystem: true,
      memoryLimit: probe["memoryMax"] === true,
      activeProcessLimit: probe["pidsMax"] === true,
      timeout: probe["cgroupKill"] === true,
      cancellation: probe["cgroupKill"] === true,
      treeTermination: probe["cgroupKill"] === true,
      terminal: false,
      streaming: false,
      networkDeny: probe["networkDeny"] === true,
      cpuRate: false,
      networkDestination: false,
    },
  }
}

function interpret(
  response: Response,
  executionId: unknown,
): { readonly ok: true; readonly outcome: Outcome } | { readonly ok: false; readonly reason: string } {
  if (response.protocolVersion !== PROTOCOL) return { ok: false, reason: "helper_protocol_mismatch" }
  if (executionId !== undefined && response.executionId !== executionId)
    return { ok: false, reason: "helper_execution_mismatch" }
  if (response.status === "error")
    return {
      ok: false,
      reason: `helper_refused: ${response.error?.code ?? "unknown"}${response.error?.message ? `: ${response.error.message}` : ""}`,
    }
  if (response.driver !== "macos-vm" || response.confinementVerified !== true)
    return { ok: false, reason: "helper_confinement_unverified" }
  if (response.status === "timeout") return { ok: true, outcome: { status: "timeout", exit: response.exitCode } }
  if (response.status === "cancelled") return { ok: true, outcome: { status: "killed", exit: response.exitCode } }
  if (typeof response.exitCode !== "number") return { ok: false, reason: "helper_missing_exit_code" }
  return { ok: true, outcome: { status: "exited", exit: response.exitCode } }
}

interface Response {
  readonly protocolVersion?: number
  readonly status?: string
  readonly driver?: string
  readonly confinementVerified?: boolean
  readonly executionId?: string
  readonly exitCode?: number
  readonly guestImageSha256?: string
  readonly capabilities?: unknown
  readonly error?: { readonly code?: string; readonly message?: string }
}

function guestExecutable(
  executable: string,
  root: string,
): { readonly ok: true; readonly path: string } | Failure {
  const name = basename(executable)
  if (nativeToolchains.has(name))
    return refuse(
      "native_toolchain_denied",
      `${name} is a macOS-native toolchain, and a Linux guest cannot execute macOS binaries. This workflow has no verified confinement and is refused rather than run unconfined.`,
    )
  if (!/[\\/]/.test(executable)) {
    if (imageRuntimes.has(name)) return { ok: true, path: `/usr/local/bin/${name}` }
    return refuse("runtime_not_allowed", `${name} is not a runtime the pinned guest image provides.`)
  }
  if (!isAbsolute(executable)) return refuse("invalid_path", "An executable path must be absolute.")
  if (!inside(executable, root))
    return refuse("runtime_not_allowed", `${executable} is outside the project root and is not an approved guest runtime.`)
  return { ok: true, path: guestPath(executable, root) }
}

function guestPath(target: string, root: string) {
  const value = relative(root, target).split(/[\\/]/).join("/")
  return value.length === 0 ? guestProject : `${guestProject}/${value}`
}

function inside(target: string, root: string) {
  const value = relative(root, target)
  return value === "" || (!value.startsWith("..") && !isAbsolute(value))
}

function positive(value: number) {
  return Number.isInteger(value) && value > 0
}

function refuse(reason: string, message: string): Failure {
  return { ok: false, reason, message }
}

function parse(text: string): Response | undefined {
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== "object" || parsed === null) return undefined
    return parsed as Response
  } catch {
    return undefined
  }
}

function runHelper(
  helperPath: string,
  request: unknown,
): Promise<{ readonly code: number | null; readonly stdout: string; readonly stderr: string }> {
  return new Promise<{ readonly code: number | null; readonly stdout: string; readonly stderr: string }>((resolve, reject) => {
    const child = spawn(helperPath, [], { stdio: ["pipe", "pipe", "pipe"] })
    let stdout = ""
    let stderr = ""
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error("helper_timeout"))
    }, SELF_TEST_TIMEOUT_MS)
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString()
    })
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString()
    })
    child.on("error", (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      resolve({ code, stdout, stderr })
    })
    child.stdin.end(JSON.stringify(request))
  }).catch(() => ({ code: null, stdout: "", stderr: "" }))
}

async function readManifest(path: string): Promise<Manifest | undefined> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, "utf8"))
    if (typeof parsed !== "object" || parsed === null) return undefined
    return parsed as Manifest
  } catch {
    return undefined
  }
}

async function hashFile(path: string): Promise<string> {
  return createHash("sha256").update(await readFile(path)).digest("hex")
}

function fail(reason: string): Unverified {
  lastReason = reason
  return { enforced: false, reason }
}
