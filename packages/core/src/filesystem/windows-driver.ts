export * as WindowsSandboxDriver from "./windows-driver.js"

import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { fileURLToPath } from "node:url"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, open, readFile, readdir, rename, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { SandboxManifest } from "./sandbox-manifest.js"
import { SandboxStream } from "../process/sandbox-stream.js"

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
  // The launcher executes one request and exits, so it hosts no interactive terminal. `streaming`
  // is decided by verification: it is true only after the launcher has hosted a real confined
  // worker over the relay, and false whenever that self-test did not pass.
  readonly terminal: false
  readonly streaming: boolean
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
  readonly streaming: StreamingTest
}

/** Whether the launcher hosted a live confined worker over the relay during verification. */
export type StreamingTest = { readonly ok: true } | { readonly ok: false; readonly reason: string }

export interface Unverified {
  readonly enforced: false
  readonly reason: string
}

export type Verification = Verified | Unverified

interface Manifest {
  readonly version?: string
  readonly protocolVersion?: number
  readonly sha256?: string
  readonly sourceDigest?: string
}

// What the one-shot confinement guarantees. The streaming answer is not a constant: it is proved per
// artifact by `runStreamingSelfTest`, so a build that lost its relay cannot keep claiming it.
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
let swept = false

/**
 * The AppContainer profile name the launcher derives for one execution. Recovery needs the same
 * derivation, because a launcher that was killed never reported the profile it created.
 */
export function profileName(projectID: string, executionID: string): string {
  return (
    "OpenBots.Job." +
    createHash("sha256").update(`${projectID}:${executionID}`).digest("hex").slice(0, 20).toUpperCase()
  )
}

/**
 * Removes what an interrupted launch may have left behind. The launcher cleans up after itself on
 * every exit it controls - a refusal, a launch failure, a timeout, a cancellation and a normal
 * completion - so this runs only when the launcher process itself died. Its ACEs would otherwise
 * name a SID whose profile outlives the execution, and a retry of the same execution would inherit
 * them. It touches exactly the paths the request authorized and that execution's own profile.
 */
export async function reconcile(input: {
  readonly launcherPath: string
  readonly request: Readonly<Record<string, unknown>>
}): Promise<boolean> {
  const projectID = input.request.projectId
  const executionID = input.request.executionId
  if (typeof projectID !== "string" || typeof executionID !== "string") return false
  const roots = Array.isArray(input.request.filesystemRoots) ? input.request.filesystemRoots : []
  const paths = [
    ...roots.flatMap((entry): string[] => {
      if (typeof entry !== "object" || entry === null) return []
      const value = (entry as { path?: unknown }).path
      return typeof value === "string" ? [value] : []
    }),
    ...(typeof input.request.tempDirectory === "string" ? [input.request.tempDirectory] : []),
    ...(typeof input.request.executable === "string" ? [dirname(input.request.executable)] : []),
    ...(Array.isArray(input.request.pathDirectories)
      ? input.request.pathDirectories.filter((entry): entry is string => typeof entry === "string")
      : []),
  ]
  const result = await runLauncher(
    input.launcherPath,
    { protocolVersion: 2, projectId: projectID, executionId: executionID, paths },
    ["--cleanup"],
  )
  return parseResponse(result.stdout)?.status === "ok"
}

/**
 * Where a launch records itself while it runs.
 *
 * A profile outlives the launcher when the host process itself dies, and the launcher's own recovery
 * only reaches the execution it is asked about. The record is the ownership evidence a sweep needs:
 * it is written by this driver for one execution, and it carries the request whose paths and profile
 * that execution may have left behind. A profile name alone is not evidence, so a sweep never
 * enumerates profiles and never deletes by name.
 */
const RECORD_DIRECTORY = "openbots-sandbox-executions"

/** Longer than the longest execution the launcher accepts, so a live execution is never "old". */
export const STALE_RECORD_MS = 24 * 60 * 60 * 1000

interface ExecutionRecord {
  readonly projectId: string
  readonly executionId: string
  /** The launcher process running this execution. */
  readonly pid?: number
  /** The process that wrote the record: while it lives, it is still responsible for recovery. */
  readonly hostPid?: number
  readonly startedAt: number
  readonly request: Readonly<Record<string, unknown>>
}

function recordDirectory() {
  return join(tmpdir(), RECORD_DIRECTORY)
}

/** An execution identifier is a file name, so it may not describe a path. */
const RECORD_ID = /^[A-Za-z0-9._-]{1,64}$/

/**
 * Where one execution records itself. Exported so a leftover can be inspected, not guessed at, and
 * `undefined` for an identifier that could not be a record name: a request cannot redirect the
 * registry outside its own directory.
 */
export function recordPath(executionID: string): string | undefined {
  if (!RECORD_ID.test(executionID)) return undefined
  return join(recordDirectory(), `${executionID}.json`)
}

/** Records one launch so a host crash can be recovered by a later sweep. */
export async function remember(input: {
  readonly request: Readonly<Record<string, unknown>>
  readonly pid?: number
}): Promise<boolean> {
  const projectID = input.request.projectId
  const executionID = input.request.executionId
  if (process.platform !== "win32") return false
  if (typeof projectID !== "string" || typeof executionID !== "string") return false
  const record: ExecutionRecord = {
    projectId: projectID,
    executionId: executionID,
    ...(input.pid !== undefined ? { pid: input.pid } : {}),
    hostPid: process.pid,
    startedAt: Date.now(),
    request: input.request,
  }
  const target = recordPath(executionID)
  if (target === undefined) return false
  try {
    await mkdir(recordDirectory(), { recursive: true })
    // Write-then-rename, so a sweep never reads a half-written record.
    await writeFile(target + ".tmp", JSON.stringify(record))
    await rename(target + ".tmp", target)
    return true
  } catch {
    return false
  }
}

/** Drops the record of an execution that settled and cleaned up after itself. */
export async function forget(executionID: string): Promise<boolean> {
  const target = recordPath(executionID)
  if (target === undefined) return false
  return rm(target, { force: true }).then(
    () => true,
    () => false,
  )
}

/**
 * Recovers profiles of executions that never finished.
 *
 * A record is recoverable when both the launcher that owned it and the process that wrote it are
 * gone, or when it is older than any possible execution. A live launcher is kept, however old:
 * deleting a running execution's profile would revoke the SID it executes under. A live writer is
 * kept too, because it is still the one responsible for undoing its own interrupted launch. Recovery
 * reuses `reconcile`, so the same code that undoes an interrupted launch undoes an abandoned one,
 * and a record is only removed after recovery reported success.
 */
export async function sweepStaleProfiles(input: {
  readonly launcherPath: string
  readonly staleAfterMs?: number
  readonly now?: number
  readonly alive?: (pid: number) => boolean
}): Promise<{ readonly removed: readonly string[]; readonly kept: readonly string[] }> {
  if (process.platform !== "win32") return { removed: [], kept: [] }
  const now = input.now ?? Date.now()
  const staleAfterMs = input.staleAfterMs ?? STALE_RECORD_MS
  const alive = input.alive ?? isAlive
  const records = await readRecords().catch(() => [])
  const removed: string[] = []
  const kept: string[] = []
  for (const record of records) {
    const launcherGone = record.pid === undefined || !alive(record.pid)
    const hostGone = record.hostPid === undefined || !alive(record.hostPid)
    const abandoned = launcherGone && (hostGone || now - record.startedAt >= staleAfterMs)
    if (!abandoned) {
      kept.push(record.executionId)
      continue
    }
    // One sweeper owns a record at a time. The claim is an exclusive create, not a rename: on Windows
    // a rename replaces an existing destination, so two sweepers racing a rename would both believe
    // they owned the recovery and would both report it.
    const record_ = recordPath(record.executionId)
    if (record_ === undefined) continue
    const claim = record_ + ".claim"
    const claimed = await open(claim, "wx").then(
      (handle) => handle.close().then(() => true),
      () => false,
    )
    if (!claimed) {
      kept.push(record.executionId)
      continue
    }
    const recovered = await reconcile({ launcherPath: input.launcherPath, request: record.request }).catch(
      () => false,
    )
    await rm(claim, { force: true }).catch(() => undefined)
    if (!recovered) {
      // The record stays, so a later sweep can retry it: a failed recovery is not evidence to drop.
      kept.push(record.executionId)
      continue
    }
    await rm(record_, { force: true }).catch(() => undefined)
    removed.push(record.executionId)
  }
  return { removed, kept }
}

async function readRecords(): Promise<ExecutionRecord[]> {
  const directory = recordDirectory()
  const names = await readdir(directory).catch(() => [])
  const records = await Promise.all(
    names
      .filter((name) => name.endsWith(".json"))
      // A claimed record belongs to the sweeper that claimed it, so it is not read again here.
      .filter((name) => !existsSync(join(directory, name + ".claim")))
      .map(async (name) => {
        // One unreadable record must not hide the others: a corrupt file is skipped, not fatal.
        const parsed: unknown = await readFile(join(directory, name), "utf8")
          .then((text) => JSON.parse(text) as unknown)
          .catch(() => undefined)
        if (typeof parsed !== "object" || parsed === null) return undefined
        const record = parsed as Partial<ExecutionRecord>
        if (typeof record.projectId !== "string" || typeof record.executionId !== "string") return undefined
        if (typeof record.startedAt !== "number" || typeof record.request !== "object" || record.request === null)
          return undefined
        return record as ExecutionRecord
      })
  )
  return records.filter((record): record is ExecutionRecord => record !== undefined)
}

function isAlive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM means the process exists but belongs to another user, which is still alive.
    return (error as NodeJS.ErrnoException).code === "EPERM"
  }
}

/** The packaged launcher next to the running executable, then the workspace build. */
export function launcherCandidates(): readonly string[] {
  const packaged = join(dirname(process.execPath), "openbots-sandbox.exe")
  const workspace = join(process.cwd(), "native", "windows-sandbox", "bin", "openbots-sandbox.exe")
  // A provisioning step next to this package survives a runtime started from any working
  // directory: the server, the desktop main process and a CLI all resolve the same artifact.
  const beside = fileURLToPath(new URL("../../native/windows-sandbox/bin/openbots-sandbox.exe", import.meta.url))
  return [process.env.OPENBOTS_SANDBOX_LAUNCHER, packaged, workspace, beside].filter(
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
/** The launcher source beside this package, when this build has it (development and CI). */
function launcherSource() {
  const candidate = join(import.meta.dir, "..", "..", "native", "windows-sandbox", "launcher.cs")
  return existsSync(candidate) ? candidate : undefined
}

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

  const sha256 = SandboxManifest.sha256(await readFile(launcherPath))
  const expected = manifest.sha256
  if (typeof expected !== "string") return fail("manifest_invalid")
  if (expected.toLowerCase() !== sha256) return fail("hash_mismatch")
  // The hash proves the artifact is intact, not that it was built from the source next to it. A
  // development or CI checkout checks the recorded source digest too, so an artifact left over from
  // another worktree is refused instead of quietly producing a verification result for code it does
  // not contain. A packaged app ships no source, so there is nothing to compare and nothing to claim.
  const source = launcherSource()
  if (source !== undefined) {
    if (manifest.sourceDigest === undefined) return fail("launcher_source_unrecorded")
    if (manifest.sourceDigest !== SandboxManifest.sha256(await readFile(source))) return fail("launcher_stale")
  }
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
  // Streaming is proved separately from one-shot confinement. A launcher that still executes a single
  // request but can no longer host a relay reports `streaming: false`, so the gateway keeps refusing
  // long-running surfaces instead of routing them to a mode that does not work.
  const streaming = await runStreamingSelfTest(launcherPath)

  const verification: Verified = {
    enforced: true,
    launcherPath,
    sha256,
    version,
    protocolVersion,
    verifiedAt: Date.now(),
    selfTestMs: Date.now() - started,
    capabilities: { ...capabilities, streaming: streaming.ok },
    streaming,
  }
  cached = verification
  cacheKey = key
  lastReason = ""
  // Startup is the natural recovery point: whatever a crashed host left behind is finished here,
  // once per process, and never at the cost of the verification that just succeeded.
  if (!swept) {
    swept = true
    void sweepStaleProfiles({ launcherPath }).catch(() => undefined)
  }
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
    return { ok: false, reason: spawnFailureReason(error) }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

const STREAM_MARKER = "STREAM_MARKER"

/**
 * Proves the relay by using it: a real confined worker is started, driven over its stdin and asked to
 * exit with a distinctive code. `cmd /q` is started inside the same AppContainer and with the same
 * grants the one-shot self-test uses, so this exercises the confinement rather than a host process.
 */
async function runStreamingSelfTest(launcherPath: string): Promise<StreamingTest> {
  const root = await mkdtemp(join(tmpdir(), "openbots-sandbox-stream-"))
  const workspace = join(root, "workspace")
  const temp = join(root, "temp")
  const systemRoot = process.env.SystemRoot ?? "C:\\Windows"
  let session: SandboxStream.Session | undefined
  try {
    await mkdir(workspace)
    await mkdir(temp)
    session = SandboxStream.open({
      launcherPath,
      startupTimeoutMs: SELF_TEST_TIMEOUT_MS,
      maxOutputBytes: 1024 * 1024,
      request: {
        executionId: "verify-stream",
        projectId: "openbots-driver-verify",
        executable: join(systemRoot, "System32", "cmd.exe"),
        arguments: ["/d", "/q"],
        workingDirectory: workspace,
        tempDirectory: temp,
        filesystemRoots: [{ path: workspace, mode: "read-write" }],
        timeoutMs: SELF_TEST_TIMEOUT_MS * 2,
        budget: { maxProcesses: 4 },
      },
    })
    let output = ""
    session.subscribe((channel, data) => {
      if (channel === "stdout" && output.length < 64 * 1024) output += Buffer.from(data).toString("utf8")
    })
    const admitted = await Promise.race([
      session.ready.then(
        () => true,
        () => false,
      ),
      delay(SELF_TEST_TIMEOUT_MS).then(() => false),
    ])
    if (!admitted) return { ok: false, reason: "stream_ready_unconfirmed" }

    session.write(Buffer.from(`echo ${STREAM_MARKER}\r\n`))
    if (!(await poll(() => output.includes(STREAM_MARKER), SELF_TEST_TIMEOUT_MS)))
      return { ok: false, reason: "stream_echo_failed" }
    session.write(Buffer.from("exit 3\r\n"))
    const exit = await session.exited
    if (exit.status !== "ok") return { ok: false, reason: `stream_exit_${exit.status}` }
    if (exit.exitCode !== 3) return { ok: false, reason: "stream_exit_code_mismatch" }
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: spawnFailureReason(error) }
  } finally {
    await session?.stop()
    await rm(root, { recursive: true, force: true })
  }
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

async function poll(predicate: () => boolean, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return true
    await delay(50)
  }
  return predicate()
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
  args: readonly string[] = [],
): Promise<{ readonly code: number | null; readonly stdout: string; readonly stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(launcherPath, [...args], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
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

/**
 * Why a launch never started. Windows reports a code-integrity refusal (Smart App Control, WDAC) as
 * an ordinary spawn failure, and libuv has no status for "CreateProcess was refused", so it surfaces
 * EACCES or EUNKNOWN. Naming that case keeps the refusal actionable instead of leaking an errno.
 */
export function spawnFailureReason(error: unknown): string {
  if (!(error instanceof Error)) return "self_test_error"
  const code = (error as NodeJS.ErrnoException).code

  if (code === "ENOENT") return "launcher_missing"
  // The code is kept: a permission failure and an unexplained CreateProcess refusal need different
  // advice, and collapsing them into one reason makes the caller guess which one it received.
  if (code === "EACCES" || code === "EPERM" || code === "EUNKNOWN") return `launcher_blocked:${code}`
  if (error.message === "launcher_timeout") return "launcher_timeout"

  return "self_test_error"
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
