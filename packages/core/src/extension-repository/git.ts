export * as ExtensionGit from "./git.js"

import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { lstat, readFile, readdir, realpath, writeFile } from "node:fs/promises"
import path from "node:path"
import type { ExtensionRepository } from "@openbots/schema/extension-repository"

export type Git = {
  readonly executable: string
  readonly version: string
}

export class GitError extends Error {
  constructor(
    readonly code: ExtensionRepository.ErrorCode,
    message: string,
    readonly detail?: string,
  ) {
    super(message)
    this.name = "GitError"
  }
}

const defaultTimeout = 120_000
const defaultOutput = 256 * 1024

/**
 * Configuration every Git command carries. Hooks are disabled rather than trusted, fsmonitor cannot
 * launch a program, an init template cannot inject one, and a redirect may only be the initial one.
 */
const safeConfig = [
  "-c",
  "core.hooksPath=",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "init.templateDir=",
  "-c",
  "http.followRedirects=initial",
] as const

/**
 * Finds a Git executable without borrowing another application's copy: the caller's explicit path, then
 * `PATH`, then the platform's standard install locations. Every candidate is proven with `--version`.
 */
export async function findGit(options: { readonly executable?: string } = {}): Promise<Git> {
  const candidates = options.executable ? [options.executable] : [resolveOnPath("git"), ...standardLocations()]
  const tried: string[] = []
  for (const candidate of candidates) {
    if (!candidate || tried.includes(candidate)) continue
    tried.push(candidate)
    const version = await runGit({ executable: candidate, args: ["--version"], timeoutMs: 15_000 })
      .then((result) => (result.exitCode === 0 ? result.stdout.match(/git version (\S+)/)?.[1] : undefined))
      .catch(() => undefined)
    if (version) return { executable: candidate, version }
  }
  throw new GitError(
    "GIT_UNAVAILABLE",
    "Git is not installed or could not be started. Install Git, or set a Git executable path.",
    tried.length ? `Tried: ${tried.join(", ")}` : undefined,
  )
}

/**
 * Runs Git with a bounded lifetime and a sanitized environment. The caller supplies credentials through
 * `env`; nothing else from the parent process is inherited, so unrelated provider tokens never reach a
 * repository's hooks or credential helper.
 */
export async function runGit(input: {
  readonly executable: string
  readonly args: readonly string[]
  readonly cwd?: string
  readonly env?: Readonly<Record<string, string>>
  readonly timeoutMs?: number
  readonly signal?: AbortSignal
  readonly maxOutputBytes?: number
}): Promise<{ readonly stdout: string; readonly stderr: string; readonly exitCode: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(input.executable, [...input.args], {
      cwd: input.cwd,
      env: { ...environment(), ...input.env },
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    })
    const limit = input.maxOutputBytes ?? defaultOutput
    let stdout = ""
    let stderr = ""
    let settled = false
    const settle = (run: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      input.signal?.removeEventListener("abort", abort)
      run()
    }
    const stop = (error: GitError) => {
      child.kill("SIGKILL")
      settle(() => reject(error))
    }
    const timer = setTimeout(
      () => stop(new GitError("CLONE_TIMEOUT", `Git did not finish within ${input.timeoutMs ?? defaultTimeout} ms.`)),
      input.timeoutMs ?? defaultTimeout,
    )
    const abort = () => stop(new GitError("CANCELLED", "The operation was cancelled."))
    input.signal?.addEventListener("abort", abort, { once: true })
    if (input.signal?.aborted) return abort()

    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdout.length < limit) stdout += chunk.toString()
    })
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < limit) stderr += chunk.toString()
    })
    child.on("error", (error) =>
      settle(() =>
        reject(
          new GitError(
            input.executable ? "GIT_UNAVAILABLE" : "CLONE_FAILED",
            `Git could not be started: ${error.message}`,
            input.executable,
          ),
        ),
      ),
    )
    child.on("close", (code) => settle(() => resolve({ stdout, stderr, exitCode: code ?? 1 })))
  })
}

/** Clones one revision shallowly, without submodules or LFS content, and reports the commit it landed on. */
export async function clone(input: {
  readonly git: Git
  readonly url: string
  readonly directory: string
  /** The host the URL was validated for; a redirect elsewhere is refused. */
  readonly expectedHost?: string
  readonly reference?: ExtensionRepository.GitReference
  readonly timeoutMs?: number
  readonly signal?: AbortSignal
  readonly env?: Readonly<Record<string, string>>
}): Promise<{ readonly commit: string }> {
  const pinned = input.reference?.type === "commit"
  const args = [
    ...safeConfig,
    "-c",
    "protocol.ext.allow=never",
    "-c",
    "submodule.recurse=false",
    "-c",
    "advice.detachedHead=false",
    "clone",
    // Nothing is written to the working tree until the repository's own configuration has been
    // replaced, so a filter or hook named by the checkout cannot run first.
    "--no-checkout",
    ...(pinned ? [] : ["--depth", "1", "--single-branch", "--no-tags", "--no-recurse-submodules"]),
    ...(input.reference && !pinned ? ["--branch", input.reference.value] : []),
    "--",
    input.url,
    input.directory,
  ]
  const cloned = await runGit({ ...input, executable: input.git.executable, args })
  if (cloned.exitCode !== 0) throw classify(cloned.stderr, cloned.stdout)

  // A local fixture has no host to redirect to; every network clone is checked against the host the
  // URL was validated for.
  if (input.expectedHost && input.expectedHost !== "file") await assertOrigin(input.git, input.directory, input.expectedHost)
  const hardened = await neutralizeConfig(input.directory)

  if (pinned) {
    // A commit can live on any branch, so this clone keeps history and detaches at the requested value.
    const checked = await runGit({
      ...input,
      executable: input.git.executable,
      cwd: input.directory,
      env: hardened,
      args: [...safeConfig, "checkout", "--detach", input.reference!.value],
    })
    if (checked.exitCode !== 0) {
      throw new GitError(
        "UNSUPPORTED_REFERENCE",
        `Commit ${input.reference!.value} could not be checked out.`,
        redact(checked.stderr).trim() || undefined,
      )
    }
  }

  if (!pinned) {
    const checked = await runGit({
      ...input,
      executable: input.git.executable,
      cwd: input.directory,
      env: hardened,
      args: [...safeConfig, "checkout", "--force", "HEAD"],
    })
    if (checked.exitCode !== 0) {
      throw new GitError("CLONE_FAILED", "The checked-out revision could not be written.", redact(checked.stderr).trim() || undefined)
    }
  }

  const head = await runGit({
    ...input,
    executable: input.git.executable,
    cwd: input.directory,
    env: hardened,
    args: [...safeConfig, "rev-parse", "HEAD"],
  })
  const commit = head.stdout.trim()
  if (head.exitCode !== 0 || !/^[0-9a-f]{40}$/.test(commit)) {
    throw new GitError("CLONE_FAILED", "The cloned repository did not report a commit.")
  }
  return { commit }
}

/**
 * Replaces the repository's local configuration with the minimum Git needs to read the checkout.
 * A cloned repository cannot ship this file, but a hostile global configuration or a crafted remote
 * can influence it, and the file is the place where hooks, filters, credential helpers, includes,
 * fsmonitor programs, and URL rewrites would be declared.
 */
export async function neutralizeConfig(directory: string) {
  const file = path.join(directory, ".git", "config")
  const original = await readFile(file, "utf8").catch(() => "")
  const format = original.match(/repositoryformatversion\s*=\s*(\d+)/i)?.[1] ?? "0"
  const objectFormat = original.match(/objectformat\s*=\s*(sha1|sha256)/i)?.[1]
  const config = [
    "[core]",
    `\trepositoryformatversion = ${format}`,
    "\tfilemode = false",
    "\tsymlinks = false",
    "\tbare = false",
    "\thooksPath =",
    "\tfsmonitor = false",
    ...(objectFormat ? ["[extensions]", `\tobjectFormat = ${objectFormat.toLowerCase()}`] : []),
    "",
  ].join("\n")
  await writeFile(file, config)
  // Post-clone commands read no user or system configuration either, so an unrelated credential
  // helper, filter, or hook definition cannot run while the checkout is written.
  const empty = path.join(directory, ".git", "openbots-empty-config")
  await writeFile(empty, "")
  return { GIT_CONFIG_GLOBAL: empty, GIT_CONFIG_NOSYSTEM: "1" } as const
}

/** A clone that ends up on another host than the validated one is refused before it is read. */
export async function assertOrigin(git: Git, directory: string, expectedHost: string) {
  const result = await runGit({
    executable: git.executable,
    cwd: directory,
    args: [...safeConfig, "remote", "get-url", "origin"],
  })
  const remote = result.stdout.trim()
  const host = remote.includes("://") ? URL.parse(remote)?.hostname : remote.match(/^(?:[^@/]+@)?([^:/]+):/)?.[1]
  if (!host || host.toLowerCase() !== expectedHost.toLowerCase()) {
    throw new GitError("CLONE_FAILED", "The repository redirected to a different host than the one that was validated.", remote)
  }
}

/**
 * Reads the checkout without executing anything from it: rejects submodules, sums file sizes, and proves
 * every symlink resolves inside the checkout. Returns repository-relative POSIX paths for detection.
 */
export async function inspectTree(
  root: string,
  options: { readonly maxBytes?: number; readonly maxEntries?: number } = {},
): Promise<{ readonly files: string[]; readonly bytes: number }> {
  const maxBytes = options.maxBytes ?? 25 * 1024 * 1024
  const maxEntries = options.maxEntries ?? 20_000
  const canonical = await realpath(root)
  const files: string[] = []
  let bytes = 0
  const queue: string[] = [""]

  while (queue.length) {
    const relative = queue.pop()!
    const entries = await readdir(path.join(root, relative), { withFileTypes: true })
    for (const entry of entries) {
      if (entry.name === ".git") continue
      const child = relative ? `${relative}/${entry.name}` : entry.name
      if (files.length + queue.length >= maxEntries) {
        throw new GitError("REPOSITORY_TOO_LARGE", `The repository has more than ${maxEntries} entries.`)
      }
      if (entry.isDirectory()) {
        queue.push(child)
        continue
      }
      const absolute = path.join(root, child)
      const info = await lstat(absolute)
      if (info.isSymbolicLink()) {
        const target = await realpath(absolute).catch(() => undefined)
        if (!target || !inside(canonical, target)) {
          throw new GitError("INVALID_SYMLINK", `The symlink ${child} points outside the repository.`)
        }
        files.push(child)
        continue
      }
      files.push(child)
      bytes += info.size
      if (bytes > maxBytes) throw new GitError("REPOSITORY_TOO_LARGE", `The repository exceeds ${maxBytes} bytes.`)
      if (child === ".gitmodules") {
        throw new GitError("SUBMODULES_NOT_ALLOWED", "The repository declares Git submodules, which are not installed.")
      }
    }
  }

  return { files: files.toSorted(), bytes }
}

/** Git is never given a repository-controlled environment: only what it needs to run and authenticate. */
export function environment(extra: Readonly<Record<string, string>> = {}) {
  const allowed = [
    "PATH",
    "HOME",
    "USERPROFILE",
    "SystemRoot",
    "SYSTEMROOT",
    "TMPDIR",
    "TEMP",
    "TMP",
    "LANG",
    "LC_ALL",
    "SSH_AUTH_SOCK",
    "GIT_SSH_COMMAND",
  ]
  const inherited = Object.fromEntries(
    allowed.flatMap((key) => (process.env[key] === undefined ? [] : [[key, process.env[key]!]])),
  )
  return {
    ...inherited,
    GIT_TERMINAL_PROMPT: "0",
    GIT_LFS_SKIP_SMUDGE: "1",
    GIT_OPTIONAL_LOCKS: "0",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_ADVICE: "0",
    ...extra,
  }
}

export function redact(value: string) {
  return value
    .replace(/\/\/[^/@\s]+@/g, "//***@")
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr|glpat|atlassian)[_-][A-Za-z0-9_-]{8,}/gi, "***")
    .replace(/(?:password|token|secret)=\S+/gi, "$1=***")
}

export function classify(stderr: string, stdout: string): GitError {
  const output = `${stderr}\n${stdout}`
  if (/terminal prompts disabled|authentication failed|could not read username|permission denied \(publickey\)/i.test(output)) {
    return new GitError(
      "AUTHENTICATION_REQUIRED",
      "The repository requires authentication. Configure a Git credential helper or SSH agent, then retry.",
      redact(output).trim().slice(0, 600) || undefined,
    )
  }
  if (/repository .* not found|not found|does not appear to be a git repository|access denied/i.test(output)) {
    return new GitError(
      "REPOSITORY_NOT_FOUND",
      "The repository could not be found, or the account cannot see it.",
      redact(output).trim().slice(0, 600) || undefined,
    )
  }
  return new GitError(
    "CLONE_FAILED",
    "The repository could not be cloned.",
    redact(output).trim().slice(0, 600) || undefined,
  )
}

function inside(parent: string, child: string) {
  const relative = path.relative(parent, child)
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))
}

function standardLocations() {
  if (process.platform === "win32") {
    return [
      process.env.ProgramFiles && path.join(process.env.ProgramFiles, "Git", "cmd", "git.exe"),
      process.env["ProgramFiles(x86)"] && path.join(process.env["ProgramFiles(x86)"]!, "Git", "cmd", "git.exe"),
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "Git", "cmd", "git.exe"),
    ].filter((value): value is string => Boolean(value))
  }
  if (process.platform === "darwin") return ["/usr/bin/git", "/opt/homebrew/bin/git", "/usr/local/bin/git"]
  return ["/usr/bin/git", "/usr/local/bin/git"]
}

function resolveOnPath(name: string) {
  const extensions = process.platform === "win32" ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";") : [""]
  for (const directory of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!directory) continue
    for (const extension of extensions) {
      const candidate = path.join(directory, `${name}${extension.toLowerCase()}`)
      if (existsSync(candidate)) return candidate
    }
  }
  return undefined
}
