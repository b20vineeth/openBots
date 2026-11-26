export * as ExtensionInstall from "./install.js"

import { mkdir, rename, rm, stat, copyFile } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import path from "node:path"
import { Permission } from "@openbots/schema/permission"
import type { ExtensionRepository } from "@openbots/schema/extension-repository"
import { redact } from "./git.js"
import { assertSafeCommand, categories, decide, planFor, type Audit, type Operation } from "./security.js"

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

/**
 * The operation as the approval service states it. It is what the caller spends: the record's
 * fingerprint is computed from these fields, so an approval for one source, commit or permission set
 * cannot authorize another.
 */
export type Demand = {
  readonly operation: Operation
  readonly kind: ExtensionRepository.Kind
  readonly target: string
  readonly source: string
  readonly commit: string
  readonly permissions: readonly string[]
  readonly dependencies: readonly string[]
  readonly scripts: readonly string[]
  readonly credentials: readonly string[]
}

/**
 * Spends the server-issued approval record for exactly this demand. The caller supplies it from the
 * approval service, so nothing in this pipeline decides that a person agreed: an approval that is
 * missing, expired, already used or for other content fails here and the installation stops.
 */
export type Spend = (demand: Demand) => Promise<void>

export type Input = {
  /** The checkout `inspectRepository` kept for this installation. */
  readonly checkout: string
  readonly preview: ExtensionRepository.Preview
  readonly destination: string
  readonly approval: ExtensionRepository.Approval
  readonly spend: Spend
  /** The project's existing approval policy. Absent means ask before every installation. */
  readonly policy?: Permission.ApprovalSettings
  readonly operation?: Operation
  readonly audit?: Audit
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
    const plan = planFor(candidate, input.preview, input.operation ?? "install")
    const decision = decide({ policy: input.policy ?? Permission.ApprovalDefault, plan })
    const base = {
      operation: plan.operation,
      id: plan.id,
      candidate: candidate.name,
      kind: candidate.kind,
      source: plan.source,
      commit: plan.commit,
      permissions: decision.categories,
    }
    input.audit?.record({ event: "installation.requested", ...base })
    input.audit?.record({ event: "component.selected", ...base })
    if (decision.effect === "deny") {
      input.audit?.record({ event: "approval.denied", ...base, decision: decision.reason, result: "denied" })
      throw new InstallFailure(
        "PERMISSION_DENIED",
        `This project's permission settings deny ${candidate.name} (${decision.categories.join(", ")}).`,
      )
    }
    if (decision.effect === "ask") {
      try {
        await input.spend(demand(candidate, plan, input.preview))
      } catch (error) {
        input.audit?.record({ event: "approval.denied", ...base, decision: decision.reason, result: "not_approved" })
        throw new InstallFailure(
          "INSTALLATION_DISABLED",
          error instanceof Error ? error.message : `${candidate.name} requires explicit approval before it is installed.`,
        )
      }
    }
    input.audit?.record({ event: "approval.granted", ...base, decision: decision.reason })
    if (plan.dependencies.length && !input.approval.allowDependencies) {
      throw new InstallFailure(
        "INSTALLATION_DISABLED",
        `${candidate.name} requires dependencies. Approve dependency installation explicitly, or it is not installed.`,
        plan.dependencies.join(", "),
      )
    }
    if (plan.environment.length && !input.approval.allowCredentials) {
      throw new InstallFailure(
        "INSTALLATION_DISABLED",
        `${candidate.name} needs credentials. Approve sharing them explicitly, or it is not installed.`,
        plan.environment.join(", "),
      )
    }
    if (candidate.scripts.length && !input.approval.allowScripts) {
      throw new InstallFailure(
        "INSTALLATION_DISABLED",
        `${candidate.name} declares install-time scripts. Approve scripts explicitly, or install it without them.`,
        candidate.scripts.map((script) => script.name).join(", "),
      )
    }
    input.audit?.record({ event: "installation.started", ...base })
    input.onProgress?.({ phase: "installing", detail: candidate.name })
    try {
      const result = await exclusive(`${input.destination}:${candidate.kind}:${candidate.name}`, () => apply(input, candidate))
      input.audit?.record({ event: "installation.completed", ...base, result: "installed" })
      installed.push(result)
    } catch (error) {
      input.audit?.record({
        event: (error as InstallFailure)?.code === "CANCELLED" ? "installation.cancelled" : "installation.failed",
        ...base,
        result: (error as InstallFailure)?.code ?? "unknown",
      })
      throw error
    }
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

/** The operation a person is asked about, as the approval service records it. */
function demand(
  candidate: ExtensionRepository.Candidate,
  plan: ReturnType<typeof planFor>,
  preview: ExtensionRepository.Preview,
): Demand {
  return {
    operation: plan.operation,
    kind: candidate.kind,
    target: candidate.name,
    source: redact(preview.repository.webUrl),
    commit: preview.commit,
    permissions: categories(plan),
    dependencies: [...plan.dependencies],
    scripts: [...plan.scripts],
    credentials: [...plan.environment],
  }
}

/** The server configuration an approved MCP candidate would be registered with. */
export function mcpConfig(candidate: ExtensionRepository.Candidate): McpConfig {
  if (!candidate.entrypoint) throw new InstallFailure("INSTALLATION_FAILED", `${candidate.name} has no command or URL.`)
  if (candidate.transport === "stdio") {
    // A downloaded server is started as a program with arguments, never through a shell, and a value
    // that could be read as shell syntax is refused instead of escaped.
    try {
      return { type: "local", command: assertSafeCommand(candidate.entrypoint, candidate.args ?? []) }
    } catch (error) {
      throw new InstallFailure("PERMISSION_DENIED", String((error as Error).message ?? error))
    }
  }
  return { type: "remote", url: candidate.entrypoint }
}

/** The package spec an approved plugin candidate would be installed from, pinned to the inspected commit. */
export function pluginSpec(preview: ExtensionRepository.Preview) {
  return `git+${preview.repository.cloneUrl}#${preview.commit}`
}

function selectedCandidates(input: Input) {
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
