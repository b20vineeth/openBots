export * as ExtensionInstall from "./install.js"

import { mkdir, rename, rm, stat, copyFile } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import path from "node:path"
import type { ExtensionRepository } from "@openbots/schema/extension-repository"

/**
 * Installation is the only stage that writes or registers anything, and it runs only after a person
 * approved specific candidates. The core exposes the pipeline but no route or UI calls it: enabling
 * production installation belongs to the permission and isolation work package that owns the security
 * gate, so an unapproved call is refused rather than silently performed.
 */

export class InstallFailure extends Error {
  constructor(
    readonly code: ExtensionRepository.ErrorCode,
    message: string,
    readonly detail?: string,
  ) {
    super(message)
    this.name = "InstallFailure"
  }
}

export type Adapters = {
  /** Existing MCP configuration writer, e.g. `Mcp.Service.add`. */
  readonly mcp?: { readonly add: (name: string, config: McpConfig) => Promise<void> }
  /** Existing plugin package installer, e.g. `Npm.Service.add`. */
  readonly plugin?: { readonly add: (spec: string) => Promise<void> }
}

export type McpConfig =
  | { readonly type: "local"; readonly command: readonly string[] }
  | { readonly type: "remote"; readonly url: string }

export type Input = {
  /** The checkout `inspectRepository` kept for this installation. */
  readonly checkout: string
  readonly preview: ExtensionRepository.Preview
  readonly destination: string
  readonly approval: ExtensionRepository.Approval
  readonly adapters?: Adapters
  readonly signal?: AbortSignal
  readonly onProgress?: (progress: ExtensionRepository.Progress) => void
}

const locks = new Map<string, Promise<unknown>>()

export async function install(input: Input): Promise<ExtensionRepository.Installed[]> {
  const selected = selectedCandidates(input)
  const installed: ExtensionRepository.Installed[] = []
  for (const candidate of selected) {
    if (input.signal?.aborted) throw new InstallFailure("CANCELLED", "The installation was cancelled.")
    if (candidate.compatibility === "unsupported") {
      throw new InstallFailure("INSTALLATION_FAILED", `${candidate.name} is not compatible with this application.`, candidate.compatibilityDetail)
    }
    if (candidate.scripts.length && !input.approval.allowScripts) {
      throw new InstallFailure(
        "INSTALLATION_DISABLED",
        `${candidate.name} declares install-time scripts. Approve scripts explicitly, or install it without them.`,
        candidate.scripts.map((script) => script.name).join(", "),
      )
    }
    input.onProgress?.({ phase: "installing", detail: candidate.name })
    installed.push(await exclusive(`${input.destination}:${candidate.kind}:${candidate.name}`, () => apply(input, candidate)))
  }
  input.onProgress?.({ phase: "completed" })
  return installed
}

async function apply(input: Input, candidate: ExtensionRepository.Candidate): Promise<ExtensionRepository.Installed> {
  if (candidate.kind === "skill") return installSkill(input, candidate)
  if (candidate.kind === "mcp") return installMcp(input, candidate)
  return installPlugin(input, candidate)
}

async function installSkill(
  input: Input,
  candidate: ExtensionRepository.Candidate,
): Promise<ExtensionRepository.Installed> {
  const name = requireName(candidate.name)
  const target = path.join(input.destination, name)
  if (await exists(target)) throw new InstallFailure("INSTALLATION_FAILED", `${target} already exists.`)
  const staging = path.join(input.destination, `.staging-${process.pid}-${randomUUID()}`)
  await mkdir(staging, { recursive: true })

  try {
    for (const file of candidate.files) {
      const relative = outside(candidate.directory, file)
      if (relative === undefined) throw new InstallFailure("PATH_TRAVERSAL", `${file} is outside the component directory.`)
      const destination = path.resolve(staging, relative)
      if (!inside(staging, destination)) throw new InstallFailure("PATH_TRAVERSAL", `${file} escapes the destination.`)
      await mkdir(path.dirname(destination), { recursive: true })
      await copyFile(path.join(input.checkout, file), destination)
    }
    input.onProgress?.({ phase: "registering", detail: candidate.name })
    await mkdir(input.destination, { recursive: true })
    await rename(staging, target)
  } catch (error) {
    await rm(staging, { recursive: true, force: true })
    await rm(target, { recursive: true, force: true })
    throw error instanceof InstallFailure ? error : new InstallFailure("INSTALLATION_FAILED", `Could not install ${candidate.name}.`, String(error))
  }

  input.onProgress?.({ phase: "verifying", detail: candidate.name })
  if (!(await exists(target))) throw new InstallFailure("VERIFICATION_FAILED", `${candidate.name} did not appear at ${target}.`)
  return { id: candidate.id, kind: "skill", name: candidate.name, location: target }
}

async function installMcp(input: Input, candidate: ExtensionRepository.Candidate): Promise<ExtensionRepository.Installed> {
  if (!input.adapters?.mcp) {
    throw new InstallFailure("INSTALLATION_DISABLED", "MCP registration is unavailable until the permission controls are enabled.")
  }
  const config = mcpConfig(candidate)
  input.onProgress?.({ phase: "registering", detail: candidate.name })
  await input.adapters.mcp.add(candidate.name, config)
  input.onProgress?.({ phase: "verifying", detail: candidate.name })
  return { id: candidate.id, kind: "mcp", name: candidate.name, location: `mcp:${candidate.name}` }
}

async function installPlugin(
  input: Input,
  candidate: ExtensionRepository.Candidate,
): Promise<ExtensionRepository.Installed> {
  if (!input.adapters?.plugin) {
    throw new InstallFailure("INSTALLATION_DISABLED", "Plugin installation is unavailable until the permission controls are enabled.")
  }
  const spec = `git+${input.preview.repository.cloneUrl}#${input.preview.commit}`
  input.onProgress?.({ phase: "registering", detail: candidate.name })
  await input.adapters.plugin.add(spec)
  input.onProgress?.({ phase: "verifying", detail: candidate.name })
  return { id: candidate.id, kind: "plugin", name: candidate.name, location: spec }
}

/** The server configuration an approved MCP candidate would be registered with. */
export function mcpConfig(candidate: ExtensionRepository.Candidate): McpConfig {
  if (!candidate.entrypoint) throw new InstallFailure("INSTALLATION_FAILED", `${candidate.name} has no command or URL.`)
  if (candidate.transport === "stdio") {
    return { type: "local", command: [candidate.entrypoint, ...(candidate.args ?? [])] }
  }
  return { type: "remote", url: candidate.entrypoint }
}

/** The package spec an approved plugin candidate would be installed from, pinned to the inspected commit. */
export function pluginSpec(preview: ExtensionRepository.Preview) {
  return `git+${preview.repository.cloneUrl}#${preview.commit}`
}

function selectedCandidates(input: Input) {
  if (!input.approval.approvedBy.trim()) {
    throw new InstallFailure("INSTALLATION_DISABLED", "Installation requires an approval that names the user who granted it.")
  }
  if (!input.approval.candidates.length) {
    throw new InstallFailure("INSTALLATION_DISABLED", "Installation requires at least one approved candidate.")
  }
  return input.approval.candidates.map((id) => {
    const candidate = input.preview.candidates.find((item) => item.id === id)
    if (!candidate) throw new InstallFailure("INSTALLATION_FAILED", `${id} is not part of this preview.`)
    return candidate
  })
}

/** Serializes installations that target the same name so two requests cannot stage into each other. */
function exclusive<T>(key: string, run: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve()
  const next = previous.catch(() => undefined).then(run)
  locks.set(key, next)
  void next
    .catch(() => undefined)
    .finally(() => {
      if (locks.get(key) === next) locks.delete(key)
    })
  return next
}

function outside(directory: string, file: string) {
  const relative = directory === "." ? file : path.posix.relative(directory, file)
  if (!relative || relative.startsWith("../") || relative === ".." || path.posix.isAbsolute(relative)) return undefined
  return relative
}

function inside(parent: string, child: string) {
  const relative = path.relative(parent, child)
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))
}

function requireName(name: string) {
  if (!name || name === "." || name === ".." || /[/\\\0]/.test(name)) {
    throw new InstallFailure("PATH_TRAVERSAL", `Invalid component name: ${name}`)
  }
  return name
}

async function exists(target: string) {
  return stat(target).then(
    () => true,
    () => false,
  )
}
