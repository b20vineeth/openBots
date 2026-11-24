import { Capabilities } from "./capabilities"

/**
 * The privileged app capabilities, keyed by the host accessor that exposes them.
 *
 * The manifest names these strings; this map is what makes a name mean something. An accessor that
 * is not listed here is not privileged on its own: logging, translating, contributing menu items and
 * serving one's own Ipc are how an extension does its job, not ways to reach the person's machine.
 *
 * An application-scoped accessor reaches the app itself. A project-scoped accessor reaches the
 * person's workspace, a server credential or another app surface on their behalf, so it is only
 * admitted for the exact project the invocation was authorized for.
 */
export const required = {
  storage: { permission: "storage.extension", scope: "application" },
  cli: { permission: "process.cli", scope: "application" },
  serverEndpoints: { permission: "server.endpoints", scope: "project" },
  embeds: { permission: "window.embed", scope: "project" },
  restart: { permission: "app.restart", scope: "application" },
  projectInfo: { permission: "project.read", scope: "project" },
  filesystemRead: { permission: "filesystem.read", scope: "project" },
  filesystemWrite: { permission: "filesystem.write", scope: "project" },
  filesystemDelete: { permission: "filesystem.delete", scope: "project" },
} as const

export type Capability = keyof typeof required

/** What an accessor or a declared permission reaches. */
export type Scope = Capabilities.Scope

/**
 * Declared permission names this build classifies. A name outside both sets is unknown: the host
 * refuses to approve it, because a capability whose reach nobody decided must not become reachable.
 */
export const application = new Set([
  "storage.extension",
  "process.cli",
  "app.restart",
  "ai.model",
  "http.request",
  "workflow.execute",
])

export const project = new Set([
  "server.endpoints",
  "window.embed",
  "filesystem.read",
  "filesystem.write",
  "filesystem.delete",
  "context.read",
  "project.read",
  "shell.execute",
  "browser.automation",
  "screenshot.capture",
  "credential.reference",
  "document.read",
  "document.write",
  "spreadsheet.read",
  "spreadsheet.write",
])

export function classify(permission: string): Scope | undefined {
  if (project.has(permission)) return "project"
  if (application.has(permission)) return "application"
  return undefined
}

/** The declared permissions that need a project approval, so a project invocation can check them all at once. */
export function projectPermissions(declared: ReadonlyArray<string>) {
  return declared.filter((permission) => classify(permission) === "project")
}

export type Reason =
  | "disabled"
  | "uninstalled"
  | "undeclared"
  | "unknown_permission"
  | "missing_grant"
  | "denied"
  | "missing_project"
  | "removed_project"
  | "installation"
  | "stale_invocation"

export type Decision =
  | { readonly allowed: true; readonly journal: Capabilities.Journal }
  | {
      readonly allowed: false
      readonly journal: Capabilities.Journal
      readonly denied: Capabilities.Denied
      readonly reason: Reason
    }

/**
 * Decides one privileged access and returns the journal with the decision audited.
 *
 * A built-in is trusted by installation: it ships inside the app. An installed extension must both
 * declare the permission and hold an approval for it in the access's scope, and the declaration is
 * checked first, so a stale approval can never authorize something the current manifest does not
 * name. A project-scoped access needs the trusted project the invocation was authorized for; without
 * it, or after that project is gone, the answer is a refusal. Every decision, allowed or not, leaves
 * one entry naming the extension, the permission, the scope, the project, the invocation and the time.
 */
export function decide(input: {
  readonly journal: Capabilities.Journal
  readonly extension: string
  readonly declared: ReadonlyArray<string>
  readonly capability: Capability
  readonly at: number
  /** The installed version that is running now. */
  readonly installation?: string
  /** The trusted project the invocation was authorized for; absent for an app-scoped access. */
  readonly project?: string
  readonly invocation?: string
  readonly trusted?: boolean
  readonly enabled?: boolean
  readonly installed?: boolean
  /** False when the trusted resolver says the project no longer exists. */
  readonly projectKnown?: boolean
  /** True when the invocation context is past its deadline or was cancelled. */
  readonly stale?: boolean
}): Decision {
  if (input.trusted) return { allowed: true, journal: input.journal }

  const scope = required[input.capability].scope
  const permission = required[input.capability].permission
  const target = scope === "project" ? input.project : undefined
  const reason = refusal(input, scope, permission, target)
  const journal = Capabilities.record(input.journal, {
    extension: input.extension,
    permission,
    action: reason === undefined ? "allowed" : "denied",
    at: input.at,
    scope,
    ...(input.project === undefined ? {} : { project: input.project }),
    ...(input.invocation === undefined ? {} : { invocation: input.invocation }),
    ...(reason === undefined ? {} : { reason }),
  })

  if (reason === undefined) return { allowed: true, journal }

  return {
    allowed: false,
    journal,
    reason,
    denied: new Capabilities.Denied(input.extension, permission, reason, input.project),
  }
}

/** Why this access is refused, or undefined when it is admitted. */
function refusal(
  input: Parameters<typeof decide>[0],
  scope: Scope,
  permission: string,
  target: string | undefined,
): Reason | undefined {
  if (input.enabled === false) return "disabled"
  if (input.installed === false) return "uninstalled"
  if (input.stale) return "stale_invocation"
  if (!input.declared.includes(permission)) return "undeclared"
  if (classify(permission) === undefined) return "unknown_permission"
  if (scope === "project") {
    if (input.project === undefined) return "missing_project"
    if (input.projectKnown === false) return "removed_project"
  }

  // A project approval is only meaningful for the installation it was made for.
  if (scope === "project" && input.installation !== undefined) {
    const recorded = Capabilities.installation(input.journal, input.extension, target)

    if (recorded !== undefined && recorded !== "" && recorded !== input.installation) return "installation"
  }

  if (Capabilities.denied(input.journal, input.extension, target).includes(permission)) return "denied"
  if (Capabilities.granted(input.journal, input.extension, target).includes(permission)) return undefined

  return "missing_grant"
}
