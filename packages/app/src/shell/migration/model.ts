import type { ServerNamespaceMigrationExperimentalMigrationNamespaceStatusOutput } from "@openbots/client/promise"
import { Option, Schema } from "effect"

export type MigrationStatus = ServerNamespaceMigrationExperimentalMigrationNamespaceStatusOutput

export type MigrationCategory = "projects" | "conversations" | "settings" | "providers" | "skills" | "plans"

/**
 * The stage names shown while a restore runs. Each one is a step the client actually performs, and the
 * backend reports no finer-grained progress for the copy, so no intermediate percentages are shown.
 */
export type MigrationStage = "checking" | "restoring" | "verifying" | "refreshing"

export type MigrationPanel = "offer" | "details" | "decline" | "progress" | "conflict" | "error" | "complete"

/**
 * `available` and `conflict` are the two phases that still hold legacy data the canonical tree does not.
 * `failed` is included only when legacy data is still present, so a retry is offered instead of a silent
 * empty workspace. `running` is the server applying a previous request, which the dialog reports but
 * never starts again.
 */
export function needsAttention(status: MigrationStatus) {
  if (status.phase === "available" || status.phase === "conflict" || status.phase === "running") return true

  if (status.phase === "failed") return status.legacy.config || status.legacy.data

  return false
}

/** Every category is derived from a count the status endpoint reports, never from a guess. */
export function detectedCategories(status: MigrationStatus): MigrationCategory[] {
  const categories: MigrationCategory[] = []

  if (status.counts.projects > 0) categories.push("projects")

  if (status.counts.databases > 0) categories.push("conversations")

  if (status.counts.config > 0) categories.push("settings", "providers")

  if (status.counts.skills > 0) categories.push("skills")

  if (status.counts.plans > 0) categories.push("plans")

  return categories
}

export function categoryCount(status: MigrationStatus, category: MigrationCategory) {
  if (category === "projects") return status.counts.projects

  if (category === "conversations") return status.counts.databases

  if (category === "skills") return status.counts.skills

  if (category === "plans") return status.counts.plans

  return status.counts.config
}

/**
 * A restore is only successful when the reported phase is `completed` and no conflict is left over.
 * Anything else must stay visible as an incomplete restore.
 */
export function restoreOutcome(status: MigrationStatus): "completed" | "conflict" | "failed" {
  if (status.conflicts.length > 0) return "conflict"

  if (status.phase === "completed") return "completed"

  return "failed"
}

/**
 * The deferral is recorded beside migration status, not folded into it: the status endpoint keeps
 * reporting `available`, and the record is only used to explain the earlier choice in Settings.
 */
export const Deferral = Schema.Struct({ at: Schema.String, server: Schema.String })

export type Deferral = typeof Deferral.Type

const DEFERRAL_KEY = "openbots.migration.deferral"

export function readDeferral(server: string): Deferral | undefined {
  if (typeof localStorage === "undefined") return

  const raw = localStorage.getItem(DEFERRAL_KEY)

  if (!raw) return

  const value = Schema.decodeUnknownOption(Schema.fromJsonString(Deferral))(raw)

  if (Option.isNone(value) || value.value.server !== server) return

  return value.value
}

export function recordDeferral(server: string, at = new Date().toISOString()) {
  if (typeof localStorage === "undefined") return

  localStorage.setItem(DEFERRAL_KEY, JSON.stringify({ at, server } satisfies Deferral))
}

/** Hides the offer for this application run only, so a later launch asks again. */
const dismissalPrefix = "openbots.migration.dismissed:"

export function dismissedThisRun(server: string) {
  return typeof sessionStorage !== "undefined" && sessionStorage.getItem(dismissalPrefix + server) === "1"
}

export function dismissForRun(server: string) {
  if (typeof sessionStorage === "undefined") return

  sessionStorage.setItem(dismissalPrefix + server, "1")
}

/**
 * The apply request is guarded by one promise per server so a second click, a second mounted gate or
 * the Settings entry cannot start a second copy while the first is still running.
 */
const inflight = new Map<string, Promise<unknown>>()

export function startOnce<Value>(key: string, run: () => Promise<Value>) {
  const existing = inflight.get(key)

  if (existing) {
    // SAFETY: the only writer for this key ran this call's callback, whose promise resolves a Value.
    const promise = existing as Promise<Value>

    return { started: false as const, promise }
  }

  const promise = run().finally(() => inflight.delete(key))

  inflight.set(key, promise)

  return { started: true as const, promise }
}
