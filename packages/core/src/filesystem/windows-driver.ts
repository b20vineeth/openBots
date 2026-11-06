export * as WindowsSandboxDriver from "./windows-driver.js"

import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

/**
 * Verifies the packaged Windows AppContainer launcher before any caller may claim kernel
 * confinement. A launcher file on disk proves nothing, and a hash the launcher reports about
 * itself proves nothing either: the expected hash comes from a manifest written at build time
 * next to the artifact.
 */

const SELF_TEST_TIMEOUT_MS = 20_000

export interface Capabilities {
  readonly filesystem: true
  readonly memoryLimit: true
  readonly activeProcessLimit: true
  readonly timeout: true
  readonly cancellation: true
  readonly treeTermination: true
  // The launcher executes one request and exits: it hosts neither an interactive terminal nor a
  // long-running stdio server.
  readonly terminal: false
  readonly streaming: false
  // The container has no network capability, so denial is structural.
  readonly networkDeny: true
  readonly cpuRate: false
  readonly networkDestination: false
}

export interface Verified {
  readonly enforced: true
  readonly launcherPath: string
  readonly sha256: string
  readonly version: string
  readonly protocolVersion: number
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
}

const capabilities: Capabilities = {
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

let cached: Verified | undefined
let lastReason = "verification has not run"
let cacheKey: string | undefined

/** The packaged launcher next to the running executable, then the workspace build. */
export function launcherCandidates(): readonly string[] {
  const packaged = join(dirname(process.execPath), "openbots-sandbox.exe")
  const workspace = join(process.cwd(), "native", "windows-sandbox", "bin", "openbots-sandbox.exe")
  return [process.env.OPENBOTS_SANDBOX_LAUNCHER, packaged, workspace].filter(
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
 * Runs the full check: manifest identity, protocol handshake, container launch, and a
 * confinement self-test that must both allow and deny a synthetic file. Results are cached
 * against the launcher path, its hash, versions, and the policy key.
 */
export async function verify(options: {
  readonly launcherPath?: string
  readonly policyKey?: string
} = {}): Promise<Verification> {
  if (process.platform !== "win32") return fail("not_windows")
  const launcherPath = options.launcherPath ?? launcherCandidates().find((candidate) => existsSync(candidate))
  if (!launcherPath) return fail("launcher_missing")
  if (!existsSync(launcherPath)) return fail("launcher_missing")

  const manifestPath = launcherPath + ".manifest.json"
  if (!existsSync(manifestPath)) return fail("manifest_missing")
  const manifest = await readManifest(manifestPath)
  if (!manifest) return fail("manifest_invalid")

  const sha256 = await hashFile(launcherPath)
  const expected = manifest.sha256
  if (typeof expected !== "string") return fail("manifest_invalid")
  if (expected.toLowerCase() !== sha256) return fail("hash_mismatch")
  const protocolVersion = manifest.protocolVersion ?? 0
  // Protocol 2 is the minimum this build drives: it requires the session-owned output sink and the
  // execution-scoped cancel file that Shell.create relies on. A v1-only launcher has neither.
  if (protocolVersion !== 2) return fail("protocol_unsupported")
  const version = manifest.version ?? "unknown"

  const key = [launcherPath, sha256, version, protocolVersion, options.policyKey ?? "default"].join(":")
  if (cached && cacheKey === key) return cached

  const started = Date.now()
  const selfTest = await runSelfTest(launcherPath)
  if (!selfTest.ok) return fail(selfTest.reason)

  const verification: Verified = {
    enforced: true,
    launcherPath,
    sha256,
    version,
    protocolVersion,
    verifiedAt: Date.now(),
    selfTestMs: Date.now() - started,
    capabilities,
  }
  cached = verification
  cacheKey = key
  lastReason = ""
  return verification
}

type SelfTest = { readonly ok: true } | { readonly ok: false; readonly reason: string }

async function runSelfTest(launcherPath: string): Promise<SelfTest> {
  const root = await mkdtemp(join(tmpdir(), "openbots-sandbox-verify-"))
  const workspace = join(root, "workspace")
  const protectedDirectory = join(root, "protected")
  const temp = join(root, "temp")
  const systemRoot = process.env.SystemRoot ?? "C:\\Windows"
  try {
    await mkdir(workspace)
    await mkdir(protectedDirectory)
    await mkdir(temp)
    await writeFile(join(workspace, "allowed.txt"), "ALLOWED_MARKER")
    await writeFile(join(protectedDirectory, "secret.txt"), "PROTECTED_MARKER")

    const allowedOutput = join(workspace, "allowed.out")
    const deniedOutput = join(workspace, "denied.out")
    const request = {
      protocolVersion: 2,
      executionId: "verify",
      projectId: "openbots-driver-verify",
      executable: join(systemRoot, "System32", "cmd.exe"),
      arguments: [
        "/c",
        `type ${join(workspace, "allowed.txt")} > ${allowedOutput} & type ${join(protectedDirectory, "secret.txt")} > ${deniedOutput} 2>&1`,
      ],
      workingDirectory: workspace,
      tempDirectory: temp,
      filesystemRoots: [{ path: workspace, mode: "read-write" }],
      timeoutMs: 10_000,
      outputRoot: workspace,
      outputFile: join(workspace, "session.out"),
    }

    const result = await runLauncher(launcherPath, request)
    if (result.code !== 0) return { ok: false, reason: "self_test_exit_" + String(result.code) }
    const response = parseResponse(result.stdout)
    if (!response) return { ok: false, reason: "self_test_invalid_response" }
    if (response.status !== "ok") return { ok: false, reason: "self_test_status_" + String(response.status) }
    if (response.driver !== "windows-appcontainer") return { ok: false, reason: "self_test_driver_mismatch" }
    if (response.confinementVerified !== true) return { ok: false, reason: "self_test_not_verified" }

    const allowed = await readFile(allowedOutput, "utf8")
    if (allowed.trim() !== "ALLOWED_MARKER") return { ok: false, reason: "self_test_allow_failed" }
    const denied = await readFile(deniedOutput, "utf8")
    if (!/denied/i.test(denied)) return { ok: false, reason: "self_test_deny_failed" }
    if (response.totalProcesses === undefined) return { ok: false, reason: "self_test_capabilities_missing" }
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: "self_test_error_" + (error instanceof Error ? error.message : "unknown") }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

interface LauncherResponse {
  readonly status?: string
  readonly driver?: string
  readonly confinementVerified?: boolean
  readonly totalProcesses?: number
}

function parseResponse(text: string): LauncherResponse | undefined {
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== "object" || parsed === null) return undefined
    return parsed as LauncherResponse
  } catch {
    return undefined
  }
}

function runLauncher(
  launcherPath: string,
  request: unknown,
): Promise<{ readonly code: number | null; readonly stdout: string; readonly stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(launcherPath, [], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
    let stdout = ""
    let stderr = ""
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error("launcher_timeout"))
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
  })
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
  // A failed verification must clear a previous success: otherwise a tampered or missing launcher
  // would still report `enforced: true` from the cache, which is exactly the startup check this is
  // meant to fail.
  cached = undefined
  cacheKey = undefined
  lastReason = reason
  return { enforced: false, reason }
}
