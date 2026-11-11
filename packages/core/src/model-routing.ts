export * as ModelRouting from "./model-routing.js"

import { Model } from "@openbots/schema/model"
import { ModelRouting } from "@openbots/schema/model-routing"
import { Schema, Types } from "effect"

export const Mode = ModelRouting.Mode
export const Policy = ModelRouting.Policy
export const RejectionCode = ModelRouting.RejectionCode
export type Mode = ModelRouting.Mode
export type Policy = ModelRouting.Policy
export type Rejection = ModelRouting.Rejection
export type RejectionCode = ModelRouting.RejectionCode
export type Decision = ModelRouting.Decision

/** Agent state is edited in place, so a configured policy is copied out of its readonly shape. */
export function mutablePolicy(policy: Policy): Types.DeepMutable<Policy> {
  return {
    mode: policy.mode,
    ...(policy.preferred === undefined
      ? {}
      : {
          preferred: {
            id: policy.preferred.id,
            providerID: policy.preferred.providerID,
            ...(policy.preferred.variant === undefined ? {} : { variant: policy.preferred.variant }),
          },
        }),
    ...(policy.allowProviders === undefined ? {} : { allowProviders: [...policy.allowProviders] }),
    ...(policy.denyProviders === undefined ? {} : { denyProviders: [...policy.denyProviders] }),
    ...(policy.denyModels === undefined ? {} : { denyModels: policy.denyModels.map((model) => ({ ...model })) }),
    ...(policy.requireTools === undefined ? {} : { requireTools: policy.requireTools }),
    ...(policy.requireInput === undefined ? {} : { requireInput: [...policy.requireInput] }),
    ...(policy.minContext === undefined ? {} : { minContext: policy.minContext }),
    ...(policy.maxInputCostPerMillionTokens === undefined
      ? {}
      : { maxInputCostPerMillionTokens: policy.maxInputCostPerMillionTokens }),
  }
}

/** Operational signals for one model; absent signals are treated as unknown, never as healthy. */
export type Health = {
  readonly failures?: number
  readonly latencyMs?: number
  /** Circuit breaker tripped by repeated recoverable failures. */
  readonly circuitOpen?: boolean
}

export type HealthMap = Readonly<Record<string, Health | undefined>>

export const healthKey = (ref: Model.Ref) => `${ref.providerID}/${ref.id}`

export class NoEligibleModelError extends Schema.TaggedError<NoEligibleModelError>()(
  "ModelRouting.NoEligibleModelError",
  {
    mode: Mode,
    reason: Schema.String,
    rejected: Schema.Array(Schema.Struct({ model: Model.Ref, code: RejectionCode })),
  },
) {
  override get message() {
    return `No eligible model for ${this.mode} routing: ${this.reason}`
  }
}

const ref = (model: Model.Info): Model.Ref => ({ id: model.id, providerID: model.providerID })

const sameRef = (left: Model.Ref, right: Model.Ref) => left.providerID === right.providerID && left.id === right.id

/** Cheapest input price across tiered pricing, or undefined when the catalog has no price. */
export function inputCost(model: Model.Info) {
  return model.cost.reduce<number | undefined>(
    (cheapest, cost) => (cheapest === undefined || cost.input < cheapest ? cost.input : cheapest),
    undefined,
  )
}

/** The first reason this model cannot serve the policy, or undefined when it is eligible. */
export function ineligible(policy: Policy, model: Model.Info, health?: Health): RejectionCode | undefined {
  if (!model.enabled) return "disabled"
  if (policy.requireTools && !model.capabilities.tools) return "missing_tools"
  if (
    (policy.requireInput ?? []).some(
      (input) => !model.capabilities.input.some((item) => item === input || item.startsWith(`${input}/`)),
    )
  )
    return "missing_input"
  if (policy.minContext !== undefined && model.limit.context < policy.minContext) return "context_too_small"
  if (policy.allowProviders !== undefined && !policy.allowProviders.includes(model.providerID))
    return "provider_not_allowed"
  if (policy.denyProviders?.includes(model.providerID)) return "provider_denied"
  if (policy.denyModels?.some((denied) => sameRef(denied, ref(model)))) return "model_denied"
  if (health?.circuitOpen) return "circuit_open"
  const cost = inputCost(model)
  if (
    policy.maxInputCostPerMillionTokens !== undefined &&
    cost !== undefined &&
    cost > policy.maxInputCostPerMillionTokens
  )
    return "over_budget"
  return undefined
}

type Ranked = {
  readonly model: Model.Info
  readonly cost?: number
  readonly latency?: number
  readonly failures: number
}

const rank = (models: readonly Model.Info[], health: HealthMap) =>
  models
    .map((model): Ranked => {
      const signal = health[healthKey(ref(model))]
      return {
        model,
        ...(inputCost(model) === undefined ? {} : { cost: inputCost(model) }),
        ...(signal?.latencyMs === undefined ? {} : { latency: signal.latencyMs }),
        failures: signal?.failures ?? 0,
      }
    })
    // Price first, then observed latency, then reliability, then the larger window, and finally the
    // catalog identity so the same inputs always produce the same model.
    .sort(
      (left, right) =>
        (left.cost ?? Infinity) - (right.cost ?? Infinity) ||
        (left.latency ?? Infinity) - (right.latency ?? Infinity) ||
        left.failures - right.failures ||
        right.model.limit.context - left.model.limit.context ||
        compare(left.model.providerID, right.model.providerID) ||
        compare(left.model.id, right.model.id),
    )

const compare = (left: string, right: string) => (left < right ? -1 : left > right ? 1 : 0)

/**
 * Selects one model for a request. Candidates are filtered by policy before ranking, so an
 * ineligible provider can never win on price, and every rejection carries a reason.
 */
export function select(
  policy: Policy,
  models: readonly Model.Info[],
  health: HealthMap = {},
): Decision | NoEligibleModelError {
  const rejected: Rejection[] = []
  const eligible = models.filter((model) => {
    const code = ineligible(policy, model, health[healthKey(ref(model))])
    if (code) rejected.push({ model: ref(model), code })
    return code === undefined
  })

  if (policy.mode === "fixed") {
    if (!policy.preferred)
      return new NoEligibleModelError({ mode: policy.mode, reason: "no preferred model", rejected })
    const selected = models.find((model) => sameRef(ref(model), policy.preferred!))
    if (!selected)
      return new NoEligibleModelError({
        mode: policy.mode,
        reason: `fixed model ${policy.preferred.providerID}/${policy.preferred.id} is not available`,
        rejected,
      })
    const code = ineligible(policy, selected, health[healthKey(ref(selected))])
    if (code) return new NoEligibleModelError({ mode: policy.mode, reason: `fixed model rejected: ${code}`, rejected })
    return { selection: policy.preferred, mode: policy.mode, reason: "fixed", rejected }
  }

  if (policy.mode === "preferred" && !policy.preferred)
    return new NoEligibleModelError({ mode: policy.mode, reason: "no preferred model", rejected })

  const preferred = policy.preferred && eligible.find((model) => sameRef(ref(model), policy.preferred!))
  if (preferred) return { selection: ref(preferred), mode: policy.mode, reason: "preferred", rejected }

  const [best] = rank(eligible, health)
  if (!best) return new NoEligibleModelError({ mode: policy.mode, reason: "no candidate passed eligibility", rejected })
  return {
    selection: ref(best.model),
    mode: policy.mode,
    reason: policy.preferred ? "preferred_fallback" : "ranked",
    rejected,
  }
}
