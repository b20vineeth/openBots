import type { CliListOutput, CliModelsOutput } from "@openbots/client/promise"

export type CliInfo = CliListOutput[number]
export type CliModel = CliModelsOutput["models"][number]
export type CliCapability = CliModel["capabilities"][number]
export type CliStatus = CliInfo["status"]

/** Providers with a CLI adapter. Detection decides whether the action is usable, not its presence. */
export const CLI_PROVIDER_IDS: Readonly<Record<string, CliInfo["id"]>> = {
  openai: "codex",
  anthropic: "claude",
  google: "gemini",
  "github-copilot": "copilot",
  atlassian: "acli",
}

export const CLI_CAPABILITIES: readonly CliCapability[] = [
  "text",
  "reasoning",
  "vision",
  "tools",
  "structured-output",
]

const STATUS_LABELS = {
  not_installed: "cli.status.notInstalled",
  not_authenticated: "cli.status.notAuthenticated",
  connecting: "cli.status.connecting",
  connected: "cli.status.connected",
  expired: "cli.status.expired",
  error: "cli.status.error",
  unsupported_version: "cli.status.unsupportedVersion",
  unverified: "cli.status.unverified",
} as const satisfies Record<CliStatus, string>

export function statusLabelKey(status: CliStatus) {
  return STATUS_LABELS[status]
}

export function statusTone(status: CliStatus): "success" | "warning" | "danger" | "muted" {
  if (status === "connected") return "success"
  if (status === "error" || status === "expired" || status === "unsupported_version") return "danger"
  if (status === "unverified") return "warning"
  return "muted"
}

export function statusIconName(status: CliStatus) {
  if (status === "connected") return "check-circle-2"
  if (status === "error" || status === "expired" || status === "unsupported_version") return "alert-circle"
  return "plug"
}

const CAPABILITY_LABELS = {
  text: "cli.models.capability.text",
  reasoning: "cli.models.capability.reasoning",
  vision: "cli.models.capability.vision",
  tools: "cli.models.capability.tools",
  "structured-output": "cli.models.capability.structuredOutput",
} as const satisfies Record<CliCapability, string>

export function capabilityLabelKey(capability: CliCapability) {
  return CAPABILITY_LABELS[capability]
}

/** Search and capability filtering share one predicate so both browsers behave identically. */
export function matchesModel(
  model: Pick<CliModel, "id" | "name" | "providerID"> & { capabilities: readonly CliCapability[] },
  search: string,
  capabilities: readonly CliCapability[],
) {
  if (capabilities.length > 0 && !capabilities.every((capability) => model.capabilities.includes(capability))) {
    return false
  }
  const query = search.trim().toLowerCase()
  if (!query) return true
  return `${model.name} ${model.id} ${model.providerID}`.toLowerCase().includes(query)
}

export function filterModels(
  models: readonly CliModel[],
  search: string,
  capabilities: readonly CliCapability[],
) {
  return models.filter((model) => matchesModel(model, search, capabilities))
}

/** Format a context window without claiming a unit the catalog did not report. */
export function formatContextWindow(tokens: number | undefined) {
  if (tokens === undefined) return
  if (tokens >= 1_000_000) return `${Number((tokens / 1_000_000).toFixed(1))}M`
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}K`
  return String(tokens)
}
