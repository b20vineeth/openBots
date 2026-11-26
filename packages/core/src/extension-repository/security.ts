export * as ExtensionSecurity from "./security.js"

import { Permission } from "@openbots/schema/permission"
import type { ExtensionRepository } from "@openbots/schema/extension-repository"
import { redact } from "./git.js"

/**
 * Installation authorization is decided in the backend, once, from the project's existing approval
 * policy. The dialog only collects an answer: nothing here trusts the renderer to classify risk, and
 * no category that can execute code, read credentials, or fetch dependencies is ever answered by the
 * "allow critical actions" mode on its own.
 */

export type Operation = "install" | "uninstall" | "update"

export type Plan = {
  readonly operation: Operation
  readonly id: string
  readonly kind: ExtensionRepository.Kind
  readonly name: string
  readonly source: string
  readonly commit: string
  readonly scripts: readonly string[]
  readonly dependencies: readonly string[]
  readonly environment: readonly string[]
  readonly execute: boolean
  readonly submodules: boolean
  /** Set when the preview could not prove the component is safe, which caps the answer at "ask". */
  readonly review: boolean
}

export type Decision = {
  readonly effect: Permission.CategoryPermission
  readonly categories: readonly Permission.CriticalCategory[]
  readonly reason: "policy_allowed" | "approval_requested" | "policy_denied"
}

/** Categories whose effect is administrative: automatic approval may cover them. */
const administrative: ReadonlySet<Permission.CriticalCategory> = new Set([
  "extension.install",
  "extension.uninstall",
  "extension.update",
  "extension.source",
])

/**
 * Categories that always need a person. "Allow critical actions" is an automation policy, not a
 * consent to run unknown code, receive secrets, or install dependencies: those stay ask.
 */
const humanOnly: ReadonlySet<Permission.CriticalCategory> = new Set([
  "extension.execute",
  "extension.dependencies",
  "extension.credentials",
  "extension.submodules",
])

export function planFor(
  candidate: ExtensionRepository.Candidate,
  preview: ExtensionRepository.Preview,
  operation: Operation = "install",
): Plan {
  const dependencies = candidate.requirements.filter((item) => item.kind === "dependency").map((item) => item.name)
  const environment = candidate.requirements.filter((item) => item.kind === "environment").map((item) => item.name)
  return {
    operation,
    id: candidate.id,
    kind: candidate.kind,
    name: candidate.name,
    source: preview.repository.webUrl,
    commit: preview.commit,
    scripts: candidate.scripts.map((script) => script.name),
    dependencies,
    environment,
    execute:
      candidate.kind === "plugin" ||
      candidate.scripts.length > 0 ||
      (candidate.kind === "mcp" && candidate.transport === "stdio"),
    submodules: candidate.warnings.some((warning) => /submodule/i.test(warning)),
    review: candidate.compatibility === "needs-review",
  }
}

export function categories(plan: Plan): Permission.CriticalCategory[] {
  const result = new Set<Permission.CriticalCategory>(plan.operation === "install" ? ["extension.install"] : [`extension.${plan.operation}`])
  result.add("extension.source")
  if (plan.execute) result.add("extension.execute")
  if (plan.dependencies.length) result.add("extension.dependencies")
  if (plan.environment.length) result.add("extension.credentials")
  if (plan.submodules) result.add("extension.submodules")
  return Array.from(result)
}

/**
 * The category answer. `allow` mode may answer administrative categories automatically; custom mode
 * answers per category; every human-only category falls back to asking even when the mode or the
 * category says allow, and an unproven component is never allowed without a person.
 *
 * There is no `approved` input: this decides what the policy allows. Whether a person said yes is
 * not a value a caller can supply; the installer spends a server-issued approval record for it.
 */
export function decide(input: { readonly policy: Permission.ApprovalSettings; readonly plan: Plan }): Decision {
  const requested = categories(input.plan)
  const answer = (category: Permission.CriticalCategory): Permission.CategoryPermission => {
    if (humanOnly.has(category)) return "ask"
    if (input.policy.mode === "allow") return administrative.has(category) ? "allow" : "ask"
    if (input.policy.mode === "ask") return "ask"
    return input.policy.categories[category] ?? "ask"
  }
  const answers = requested.map(answer)
  if (answers.includes("deny")) return { effect: "deny", categories: requested, reason: "policy_denied" }
  if (input.plan.review || answers.includes("ask")) {
    return { effect: "ask", categories: requested, reason: "approval_requested" }
  }
  return { effect: "allow", categories: requested, reason: "policy_allowed" }
}

export function approvalRequest(
  candidate: ExtensionRepository.Candidate,
  preview: ExtensionRepository.Preview,
  plan: Plan = planFor(candidate, preview),
): ExtensionRepository.ApprovalRequest {
  return {
    candidate: candidate.id,
    kind: candidate.kind,
    name: candidate.name,
    source: redact(preview.repository.webUrl),
    commit: preview.commit,
    scope: "project",
    compatibility: candidate.compatibility,
    permissions: categories(plan),
    files: [...candidate.files],
    commands: candidate.entrypoint ? [candidate.entrypoint, ...(candidate.args ?? [])] : [],
    scripts: candidate.scripts,
    dependencies: plan.dependencies,
    environment: plan.environment,
    credentials: plan.environment.length > 0,
    submodules: plan.submodules,
    warnings: [
      ...candidate.warnings,
      ...(candidate.kind === "plugin"
        ? ["Plugins run as trusted code inside the server process; there is no sandbox."]
        : []),
    ],
  }
}

export type AuditEvent = {
  readonly at: number
  readonly event:
    | "installation.requested"
    | "source.inspected"
    | "component.selected"
    | "approval.granted"
    | "approval.denied"
    | "installation.started"
    | "installation.completed"
    | "installation.failed"
    | "installation.cancelled"
  readonly operation: Operation
  readonly id: string
  readonly candidate: string
  readonly kind: ExtensionRepository.Kind
  readonly source: string
  readonly commit: string
  readonly permissions: readonly string[]
  readonly decision?: string
  readonly result?: string
}

export type Audit = {
  readonly record: (event: Omit<AuditEvent, "at">) => AuditEvent
  readonly list: () => readonly AuditEvent[]
}

/**
 * An append-only, secret-free trail. Only identifiers, the credential-free source, the commit, the
 * permission categories, and the outcome are stored: never commands, file contents, or environment
 * values, so a shared log cannot leak what a component would receive.
 */
export function createAudit(sink?: (event: AuditEvent) => void, limit = 500): Audit {
  const events: AuditEvent[] = []
  return {
    record: (event) => {
      const entry: AuditEvent = { at: Date.now(), ...event, source: redact(event.source) }
      events.push(entry)
      if (events.length > limit) events.splice(0, events.length - limit)
      sink?.(entry)
      return entry
    },
    list: () => [...events],
  }
}

/** Command safety for downloaded MCP servers: a program and arguments, never a shell string. */
export function assertSafeCommand(command: string, args: readonly string[] = []) {
  const unsafe = (value: string) => /[;&|`$><\n\r\0]/.test(value) || value.includes("..")
  if (!command.trim() || unsafe(command)) throw new Error("The MCP server command is not a plain executable name.")
  if (args.some(unsafe)) throw new Error("The MCP server arguments contain shell syntax.")
  return [command, ...args]
}
