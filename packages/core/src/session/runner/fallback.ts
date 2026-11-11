export * as SessionRunnerFallback from "./fallback.js"

import { isRetryable, type AIError } from "@openbots/ai"
import type { Model } from "@openbots/schema/model"
import type { ModelRouting } from "@openbots/schema/model-routing"
import type { SessionRunnerModel } from "./model.js"

/** Models one Step may try. The initial selection is an attempt, so at most two switches follow it. */
export const MAX_ATTEMPTS = 3

export interface Signals {
  /** The attempt published visible output, which no later attempt may replace. */
  readonly outputStarted: boolean
  /** A tool call reached execution, so replaying the request would repeat its external effect. */
  readonly toolsStarted: boolean
  /** The user declined a permission or dismissed a question. */
  readonly declined: boolean
  /** The Step was cancelled, locally or by its Location closing. */
  readonly interrupted: boolean
  readonly locationClosed: boolean
}

/**
 * Whether a failed attempt may be replaced before it committed anything.
 *
 * `isRetryable` is the existing classification and already rejects terminal failures plus failures
 * whose delivery state makes a replay unsafe. An empty visible response proves nothing on its own,
 * so tool execution and interaction outcomes are checked here as well.
 */
export const replayable = (error: AIError, signals: Signals) =>
  isRetryable(error) &&
  !signals.outputStarted &&
  !signals.toolsStarted &&
  !signals.declined &&
  !signals.interrupted &&
  !signals.locationClosed

/**
 * Automatic fallback needs a routing mode that may leave its current model. Fixed mode never
 * switches: an ineligible or failing reference fails instead of spending another provider's tokens.
 */
export const permitted = (policy: ModelRouting.Policy) => policy.mode !== "fixed"

export interface Candidate {
  readonly model: SessionRunnerModel.Resolved
}

/** Refs of every model this Step already failed, oldest first, without duplicates. */
export const attempted = (failed: ReadonlyArray<Model.Ref>, current: Model.Ref) =>
  failed.some((ref) => ref.providerID === current.providerID && ref.id === current.id) ? failed : [...failed, current]
