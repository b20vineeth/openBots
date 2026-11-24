export * as RuntimeSandbox from "./sandbox.js"

/**
 * Verifies the Windows AppContainer launcher before the extension runtime may use it.
 *
 * The desktop does not import `@openbots/core` (the server package), so this keeps its own small
 * check of the same contract: a build-time manifest beside the artifact, the exact SHA-256 of the
 * bytes on disk, protocol 2, and a live self-test proving an allowed read succeeds while a user-owned
 * file outside the grant is denied. A file that merely exists never counts as confinement.
 */

import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

const selfTestTimeout = 20_000

export type Verified = {
  readonly available: true
  readonly mode: "process"
  readonly launcher: string
  readonly sha256: string
  readonly protocol: 2
  readonly selfTestMs: number
}

export type Blocked = {
  readonly available: false
  readonly mode: "blocked"
  readonly reason: string
}

export type Status = Verified | Blocked

type Manifest = {
  readonly sha256?: string
  readonly protocolVersion?: number
}

let cached: Verified | undefined
let last: Status = {
  available: false,
  mode: "blocked",
  reason: "The extension runtime has not verified an execution boundary.",
}

export function current() {
  return last
}

export function reset() {
  cached = undefined
  last = { available: false, mode: "blocked", reason: "The extension runtime boundary is being re-verified." }
}

/** The launcher beside the running executable, then the workspace build. */
export function candidates() {
  return [
    process.env.OPENBOTS_SANDBOX_LAUNCHER,
    process.resourcesPath ? path.join(process.resourcesPath, "openbots-sandbox.exe") : undefined,
    path.join(path.dirname(process.execPath), "openbots-sandbox.exe"),
    path.join(process.cwd(), "packages", "core", "native", "windows-sandbox", "bin", "openbots-sandbox.exe"),
    path.join(process.cwd(), "core", "native", "windows-sandbox", "bin", "openbots-sandbox.exe"),
    path.join(process.cwd(), "..", "core", "native", "windows-sandbox", "bin", "openbots-sandbox.exe"),
    path.join(process.cwd(), "..", "..", "packages", "core", "native", "windows-sandbox", "bin", "openbots-sandbox.exe"),
    path.join(process.cwd(), "native", "windows-sandbox", "bin", "openbots-sandbox.exe"),
  ].filter((value): value is string => typeof value === "string" && value.length > 0)
}

export async function verify(input: { readonly launcher?: string; readonly policyKey?: string } = {}) {
  if (process.platform !== "win32")
    return block("Installed extensions need Windows AppContainer confinement; this platform has no verified runtime.")

  const launcher = input.launcher ?? candidates().find((value) => existsSync(value))
  if (!launcher || !existsSync(launcher)) return block("The Windows AppContainer launcher is not installed.")
  if (!existsSync(launcher + ".manifest.json")) return block("The sandbox launcher has no integrity manifest.")

  const manifest = await readFile(launcher + ".manifest.json", "utf8")
    .then((text) => JSON.parse(text) as Manifest)
    .catch(() => undefined)
  if (!manifest || manifest.protocolVersion !== 2 || typeof manifest.sha256 !== "string")
    return block("The sandbox launcher manifest is invalid or names an unsupported protocol.")

  const sha256 = createHash("sha256")
    .update(await readFile(launcher))
    .digest("hex")
  if (sha256.toLowerCase() !== manifest.sha256.toLowerCase())
    return block("The sandbox launcher does not match its integrity manifest.")

  if (cached && cached.launcher === launcher && cached.sha256 === sha256) return cached

  const started = Date.now()
  const selfTest = await runSelfTest(launcher)
  if (selfTest !== undefined) return block(selfTest)

  cached = {
    available: true,
    mode: "process",
    launcher,
    sha256,
    protocol: 2,
    selfTestMs: Date.now() - started,
  }
  last = cached

  return cached
}

function block(reason: string): Blocked {
  cached = undefined
  last = { available: false, mode: "blocked", reason }

  return last
}

/**
 * One real launch: the container may read a granted marker, and must be denied a user-owned file
 * outside the grant. `cmd.exe` performs the reads, so no path check in this process is involved.
 */
async function runSelfTest(launcher: string) {
  const root = await mkdtemp(path.join(tmpdir(), "openbots-extension-verify-"))
  const workspace = path.join(root, "workspace")
  const temp = path.join(root, "temp")
  const protectedDirectory = path.join(root, "protected")

  try {
    await mkdir(workspace)
    await mkdir(temp)
    await mkdir(protectedDirectory)
    await writeFile(path.join(workspace, "allowed.txt"), "ALLOWED_MARKER")
    await writeFile(path.join(protectedDirectory, "secret.txt"), "PROTECTED_MARKER")

    const allowed = path.join(workspace, "allowed.out")
    const denied = path.join(workspace, "denied.out")
    const systemRoot = process.env.SystemRoot ?? "C:\\Windows"
    const request = {
      protocolVersion: 2,
      executionId: "extension-verify",
      projectId: "extension-runtime-verify",
      executable: path.join(systemRoot, "System32", "cmd.exe"),
      arguments: [
        "/c",
        `type ${path.join(workspace, "allowed.txt")} > ${allowed} & type ${path.join(protectedDirectory, "secret.txt")} > ${denied} 2>&1`,
      ],
      workingDirectory: workspace,
      tempDirectory: temp,
      filesystemRoots: [{ path: workspace, mode: "read-write" }],
      timeoutMs: 10_000,
      outputRoot: workspace,
      outputFile: path.join(workspace, "session.out"),
    }
    const result = await run(launcher, request)
    if (result.code !== 0) return "The sandbox launcher self-test did not complete."
    const response = parse(result.stdout)
    if (
      !response ||
      response.status !== "ok" ||
      response.driver !== "windows-appcontainer" ||
      response.confinementVerified !== true
    )
      return "The sandbox launcher did not confirm AppContainer confinement."

    const allowedText = await readFile(allowed, "utf8").catch(() => "")
    if (allowedText.trim() !== "ALLOWED_MARKER") return "The sandbox self-test could not read its authorized file."
    const deniedText = await readFile(denied, "utf8").catch(() => "")
    if (!/denied/i.test(deniedText)) return "The sandbox self-test did not deny a file outside the grant."

    return undefined
  } catch {
    return "The sandbox launcher self-test failed to run."
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

function parse(text: string) {
  try {
    const value: unknown = JSON.parse(text)
    if (typeof value !== "object" || value === null) return undefined

    return value as {
      readonly status?: string
      readonly driver?: string
      readonly confinementVerified?: boolean
    }
  } catch {
    return undefined
  }
}

function run(launcher: string, request: unknown) {
  return new Promise<{ readonly code: number | null; readonly stdout: string }>((resolve, reject) => {
    const child = spawn(launcher, [], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
    let stdout = ""
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error("self test timed out"))
    }, selfTestTimeout)

    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString()
    })
    child.on("error", (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      resolve({ code, stdout })
    })
    child.stdin.end(JSON.stringify(request))
  })
}
