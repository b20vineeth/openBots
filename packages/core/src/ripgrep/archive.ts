import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { copyFile, readFile, rm } from "node:fs/promises"
import path from "node:path"
import { promisify } from "node:util"
import { VERSION, type Release } from "./release.js"

const execFileAsync = promisify(execFile)

const ASCII = /^[\x20-\x7e]+$/

export function sha256(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex")
}

export async function sha256File(file: string) {
  return sha256(new Uint8Array(await readFile(file)))
}

/**
 * Extracts a release archive without a shell. Every path is passed as its own argument, never
 * interpolated into a command line, so an archive name cannot become part of a command.
 */
export async function extractArchive(input: {
  readonly archive: string
  readonly target: Release
  readonly directory: string
}) {
  if (process.platform === "win32") return extractWindows(input)
  const [command, args] = posixExtractor(input.target, input.archive, input.directory)
  await execFileAsync(command, args, { windowsHide: true })
}

/**
 * Windows zips are read by the bsdtar in System32: `tar` on PATH is GNU tar on Git installs and
 * cannot read zip, and PowerShell may be blocked by policy.
 *
 * bsdtar decodes its arguments in the ANSI code page, so a path such as `C:\Users\用户` reaches it as
 * `C:\Users\??`. The extraction directory therefore travels as the process working directory (an OS
 * call, not argv) and the archive is staged under an ASCII name, so nothing outside ASCII reaches it.
 */
async function extractWindows(input: { readonly archive: string; readonly target: Release; readonly directory: string }) {
  const staged = await stageArchive(input)
  try {
    await execFileAsync(
      path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"),
      ["-xf", staged.name],
      { cwd: input.directory, windowsHide: true },
    )
  } finally {
    // Removing the copy must not replace the extraction result, and a leftover copy is inert.
    if (staged.staged) await rm(path.join(input.directory, staged.name), { force: true }).catch(() => undefined)
  }
}

/**
 * Returns the name to hand to bsdtar. An archive already sitting beside the extraction directory with
 * an ASCII name is used in place; anything else is copied in, including the build case where the
 * archive and the extraction directory are different paths.
 */
async function stageArchive(input: { readonly archive: string; readonly target: Release; readonly directory: string }) {
  const name = path.basename(input.archive)
  const sameDirectory = path.dirname(path.resolve(input.archive)) === path.resolve(input.directory)
  if (sameDirectory && ASCII.test(name)) return { name, staged: false }

  const staged = `ripgrep-${VERSION}-${input.target.triple}.${input.target.extension}`
  await copyFile(input.archive, path.join(input.directory, staged))
  return { name: staged, staged: true }
}

function posixExtractor(target: Release, archive: string, directory: string): readonly [string, readonly string[]] {
  if (target.extension === "tar.gz") return ["tar", ["-xzf", archive, "-C", directory]]
  return ["unzip", ["-q", "-o", archive, "-d", directory]]
}

/** Every release archive nests the executable under `ripgrep-<version>-<triple>/`. */
export function extractedExecutable(directory: string, target: Release) {
  return path.join(directory, `ripgrep-${VERSION}-${target.triple}`, target.triple.includes("windows") ? "rg.exe" : "rg")
}
