import type { PermissionRequest } from "@openbots/client/promise"
import { Permission } from "@openbots/schema/permission"

/** This client's answer to a critical action, before the backend records it. */
export type InlinePermissionDecision = "allow" | "always" | "deny" | "cancel"

/** A critical action that renders under its tool call, with this client's answer when it has one. */
export type InlinePermissionEntry = {
  request: PermissionRequest
  /** The server still lists it as awaiting an answer. */
  pending: boolean
  decision?: InlinePermissionDecision
  /** The provider that asked, from the assistant message that made the call. */
  providerID?: string
}

/** The operation a critical-action prompt is about, as its category decides it. */
export type InlinePermissionOperation = {
  /** The most consequential category, which names the operation and explains it. */
  category: Permission.CriticalCategory
  /** The path or paths the operation acts on, when the tool arguments name them. */
  target?: string
  /** The exact command line, for the tools that run one. */
  command?: string
}

/** What the card reports, which separates a pending decision from the tool's own execution. */
export type InlinePermissionStatus =
  | "pending"
  | "approved"
  | "denied"
  | "cancelled"
  | "expired"
  | "executing"
  | "completed"
  | "failed"

/** Ordered from the most consequential, so an operation is named by what it destroys first. */
const severity: readonly Permission.CriticalCategory[] = [
  "project_worktree_delete",
  "bulk_delete",
  "folder_delete",
  "file_delete",
  "sensitive_overwrite",
  "security_credential_change",
  "destructive_git",
  "database_change",
  "destructive_shell",
  "mcp_operation",
  "external_cli_operation",
  "browser_action",
]

/** Categories whose loss is final, so their prompt says so. */
const permanent = new Set<Permission.CriticalCategory>([
  "project_worktree_delete",
  "bulk_delete",
  "folder_delete",
  "file_delete",
  "sensitive_overwrite",
  "database_change",
])

const removal = new Set<Permission.CriticalCategory>([
  "project_worktree_delete",
  "bulk_delete",
  "folder_delete",
  "file_delete",
])

export function operationTitle(category: Permission.CriticalCategory) {
  return `session.permission.inline.title.${category}` as const
}

export function operationWarning(category: Permission.CriticalCategory) {
  return `session.permission.inline.warning.${category}` as const
}

export function operationPermanent(category: Permission.CriticalCategory) {
  return permanent.has(category)
}

/**
 * Reads the request's own classification, then the tool arguments, so the prompt names the
 * operation the backend classified rather than a guess from the rendered command.
 */
export function describeOperation(
  request: PermissionRequest,
  input: Record<string, unknown>,
): InlinePermissionOperation | undefined {
  const category = severity.find((value) => requestCategories(request).includes(value))

  if (!category) return undefined

  return {
    category,
    target: operationTarget(request, input, category),
    command: typeof input.command === "string" ? input.command : undefined,
  }
}

/**
 * The reply the backend accepts for a decision. Neither denying nor cancelling grants anything, and
 * approving answers this one request only: saving a rule stays with the project's settings.
 */
export function permissionReply(decision: InlinePermissionDecision): "once" | "always" | "reject" {
  if (decision === "allow") return "once"
  if (decision === "always") return "always"
  return "reject"
}

/** Approval answers for the request; execution only answers after the tool itself finished. */
export function permissionStatus(
  entry: InlinePermissionEntry,
  tool: { status?: string; error?: string },
): InlinePermissionStatus {
  if (entry.decision === "deny") return "denied"
  if (entry.decision === "cancel") return "cancelled"
  if (entry.decision === "allow" || entry.decision === "always") {
    if (tool.status === "error" || tool.error) return "failed"
    // The card reports the decision that was made, not the tool's execution outcome: an approved
    // action that has already run is still an approval, and only a failed run overrides it. That
    // keeps `approved` observable instead of existing solely between the reply and completion.
    if (tool.status === "completed") return "approved"
    return entry.pending ? "approved" : "executing"
  }
  // A request that left the pending list without this client answering it was answered elsewhere.
  return entry.pending ? "pending" : "expired"
}

function requestCategories(request: PermissionRequest) {
  const critical = request.metadata?.critical

  if (!Array.isArray(critical)) return []
  const known = new Set<string>(Permission.CriticalCategories)

  return critical.filter((value): value is Permission.CriticalCategory => typeof value === "string" && known.has(value))
}

function operationTarget(
  request: PermissionRequest,
  input: Record<string, unknown>,
  category: Permission.CriticalCategory,
) {
  if (typeof input.path === "string") return input.path
  if (!removal.has(category)) return undefined
  const command = typeof input.command === "string" ? input.command : request.resources[0]

  if (!command) return undefined
  // The first word is the executable and any flags follow it, so what remains is what it removes.
  const words = command.trim().split(/\s+/)
  const heads = words[0]?.toLowerCase() === "git" ? 2 : 1
  const targets = words.slice(heads).filter((word) => word.length > 0 && !word.startsWith("-"))

  if (targets.length === 0) return undefined
  return targets.slice(0, 3).join(", ")
}
