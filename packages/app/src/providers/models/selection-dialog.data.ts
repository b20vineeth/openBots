import { matchesModelSearch } from "./search"

export type ModelCapability = "text" | "reasoning" | "vision" | "tools" | "structured-output"

/** Where a model entry came from. The set is open for future adapters, but labels stay explicit. */
export type ModelSource = "account" | "api" | "env" | "config" | "custom" | "cli" | "local" | "other"

/**
 * `verified` is reserved for a source that proved account access to this model. A documented or
 * catalog-listed identifier is `unverified`, and a source that reports nothing is `unknown`.
 */
export type ModelAvailability = "verified" | "unverified" | "unknown"

export type ModelSelectionEntry = {
  /** Stable row identity inside one connection, used for keyboard highlighting. */
  key: string
  /** Model identifier as reported by the provider or CLI. Never rewritten for display. */
  id: string
  name: string
  providerID: string
  providerName: string
  source: ModelSource
  availability: ModelAvailability
  /** Undefined when the source does not report capabilities. Capabilities are never inferred. */
  capabilities?: readonly ModelCapability[]
  contextWindow?: number
  isDefault?: boolean
  isSelected?: boolean
}

export const MODEL_CAPABILITY_ORDER: readonly ModelCapability[] = [
  "text",
  "vision",
  "tools",
  "reasoning",
  "structured-output",
]

const SOURCE_LABELS = {
  account: "model.dialog.source.account",
  api: "model.dialog.source.api",
  env: "model.dialog.source.env",
  config: "model.dialog.source.config",
  custom: "model.dialog.source.custom",
  cli: "model.dialog.source.cli",
  local: "model.dialog.source.local",
  other: "model.dialog.source.other",
} as const satisfies Record<ModelSource, string>

const AVAILABILITY_LABELS = {
  verified: "model.dialog.availability.verified",
  unverified: "model.dialog.availability.unverified",
  unknown: "model.dialog.availability.unknown",
} as const satisfies Record<ModelAvailability, string>

export function modelSourceLabelKey(source: ModelSource) {
  return SOURCE_LABELS[source]
}

export function modelAvailabilityLabelKey(availability: ModelAvailability) {
  return AVAILABILITY_LABELS[availability]
}

/** Filters are offered only for capabilities the source actually reports for at least one model. */
export function capabilityFilterOptions(entries: readonly ModelSelectionEntry[]) {
  const reported = new Set(entries.flatMap((entry) => entry.capabilities ?? []))

  return MODEL_CAPABILITY_ORDER.filter((capability) => reported.has(capability))
}

/**
 * Search matches the display name and the model identifier. Capability filters require every
 * selected capability; a model whose capabilities are unknown cannot satisfy a filter.
 */
export function visibleModelEntries(
  entries: readonly ModelSelectionEntry[],
  search: string,
  capabilities: readonly ModelCapability[],
) {
  return entries.filter((entry) => {
    if (capabilities.length > 0 && !entry.capabilities) return false

    if (capabilities.length > 0 && !capabilities.every((capability) => entry.capabilities?.includes(capability))) {
      return false
    }

    return matchesModelSearch(search, [entry.name, entry.id])
  })
}

/** Catalog-level status without claiming more than the rows report individually. */
export function aggregateAvailability(entries: readonly ModelSelectionEntry[]) {
  if (entries.length === 0) return

  const first = entries[0].availability

  return entries.every((entry) => entry.availability === first) ? first : ("mixed" as const)
}
