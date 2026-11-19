export * as SessionRunnerModel from "./model.js"

import { makeLocationNode } from "@openbots/util/effect/app-node"
import { LanguageModel } from "@openbots/ai"
import { Model } from "@openbots/schema/model"
import { Provider } from "@openbots/schema/provider"
import { Context, Effect, Layer, Schema } from "effect"
import { Agent } from "../../agent.js"
import { ModelResolver } from "../../model-resolver.js"
import { ModelRouting } from "../../model-routing.js"
import { ProviderHealth } from "../../provider-health.js"
import { SessionSchema } from "../schema.js"

export class ModelNotSelectedError extends Schema.TaggedError<ModelNotSelectedError>()(
  "SessionRunnerModel.ModelNotSelectedError",
  { sessionID: SessionSchema.ID },
) {
  override get message() {
    return `No model is available for session ${this.sessionID}`
  }
}

export class ModelUnavailableError extends Schema.TaggedError<ModelUnavailableError>()(
  "SessionRunnerModel.ModelUnavailableError",
  { providerID: Provider.ID, modelID: Model.ID },
) {
  override get message() {
    if (this.providerID === "openbots" || this.providerID === "openbots-go")
      return `Model unavailable: ${this.providerID}/${this.modelID}. openbots hosted cloud inference is disabled in OpenBots Editor. Please select an independent direct AI provider (Anthropic, OpenAI, Gemini, OpenRouter) or a local model (Ollama, LM Studio).`
    if (this.providerID === "azure-cognitive-services")
      return `Model unavailable: ${this.providerID}/${this.modelID}. This provider has been deprecated; use azure/${this.modelID} instead.`
    if (this.providerID === "google-vertex-anthropic")
      return `Model unavailable: ${this.providerID}/${this.modelID}. This provider has been deprecated; use google-vertex/${this.modelID} instead.`
    if (this.providerID === "github-copilot")
      return `Model unavailable: ${this.providerID}/${this.modelID}. GitHub Copilot has not verified this model. Refresh the provider's model list or select another available model.`
    return `Model unavailable: ${this.providerID}/${this.modelID}`
  }
}
export class ModelRoutingFailedError extends Schema.TaggedError<ModelRoutingFailedError>()(
  "SessionRunnerModel.ModelRoutingFailedError",
  { sessionID: SessionSchema.ID, mode: ModelRouting.Mode, reason: Schema.String },
) {
  override get message() {
    return `No model is eligible for ${this.mode} routing in session ${this.sessionID}: ${this.reason}`
  }
}
export type Error = ModelNotSelectedError | ModelUnavailableError | ModelRoutingFailedError | ModelResolver.Error
export type Resolved = ModelResolver.Resolved

export interface Interface {
  /** Availability is sampled lazily for each explicitly selected model resolution. */
  readonly resolve: (
    session: SessionSchema.Info,
    available: () => Effect.Effect<ReadonlyArray<Model.Info>>,
  ) => Effect.Effect<Resolved, Error>
  /**
   * The next model the policy selects once models this Step already failed are excluded. Returns
   * undefined when no candidate remains, so the caller keeps the failed model's own retry path.
   */
  readonly selectFallback: (input: {
    readonly policy: ModelRouting.Policy
    readonly models: ReadonlyArray<Model.Info>
    readonly exclude: ReadonlyArray<Model.Ref>
  }) => Effect.Effect<{ readonly model: Resolved; readonly decision: ModelRouting.Decision } | undefined, Error>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/SessionRunnerModel") {}

/** Builds a Resolved whose catalog identity mirrors the route model. Test or embedding seam. */
export const resolved = (
  model: LanguageModel,
  options: {
    readonly capabilities: Model.Capabilities
    readonly variant?: Model.VariantID
    readonly cost: Model.Info["cost"]
    readonly limit: Model.Info["limit"]
    readonly compaction?: Provider.Compaction
    readonly transport?: Provider.Transport
  },
): Resolved => ({
  model,
  ref: Model.Ref.make({
    id: Model.ID.make(model.id),
    providerID: Provider.ID.make(model.provider),
    ...(options.variant === undefined ? {} : { variant: options.variant }),
  }),
  capabilities: options.capabilities,
  cost: options.cost,
  limit: options.limit,
  compaction: options.compaction,
  transport: options.transport,
})

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const resolver = yield* ModelResolver.Service
    const agents = yield* Agent.Service
    const providerHealth = yield* ProviderHealth.Service
    return Service.of({
      resolve: Effect.fn("SessionRunnerModel.resolve")(function* (session, available) {
        // Location plugins populate and filter the catalog asynchronously during layer startup.
        if (!session.model) {
          const agent = (yield* agents.select(session.agent)).info
          const models = yield* available()
          // A routing policy replaces the agent's fixed reference, but never the session's own
          // selection: an explicit model chosen for this conversation always wins.
          if (agent?.routing) {
            // Fixed policies are explicit user choices and bypass cached health. Automatic and
            // preferred routing only excludes providers whose cached probe already failed.
            const decision = ModelRouting.select(
              agent.routing,
              models,
              agent.routing.mode === "fixed" ? {} : yield* providerHealth.routing(models),
            )
            if (decision instanceof ModelRouting.NoEligibleModelError)
              return yield* new ModelRoutingFailedError({
                sessionID: session.id,
                mode: decision.mode,
                reason: decision.reason,
              })
            const selected = models.find(
              (model) => model.providerID === decision.selection.providerID && model.id === decision.selection.id,
            )
            if (!selected)
              return yield* new ModelUnavailableError({
                providerID: decision.selection.providerID,
                modelID: decision.selection.id,
              })
            return yield* resolver.resolveModel(selected, decision.selection.variant)
          }
          const preferred =
            agent?.model &&
            models.find((model) => model.providerID === agent.model!.providerID && model.id === agent.model!.id)
          const resolved = preferred
            ? yield* resolver.resolveModel(preferred, agent?.model?.variant)
            : yield* resolver.resolve()
          if (resolved) return resolved
          return yield* new ModelNotSelectedError({ sessionID: session.id })
        }
        const selected = (yield* available()).find(
          (model) => model.providerID === session.model?.providerID && model.id === session.model.id,
        )
        if (!selected)
          return yield* new ModelUnavailableError({
            providerID: session.model.providerID,
            modelID: session.model.id,
          })
        return yield* resolver.resolveModel(selected, session.model.variant)
      }),
      selectFallback: Effect.fn("SessionRunnerModel.selectFallback")(function* (input) {
        // The routing engine owns eligibility; the exclusions re-apply capability, privacy,
        // provider and cost checks instead of a second policy implementation here.
        const decision = ModelRouting.select(
          {
            ...input.policy,
            denyModels: [...(input.policy.denyModels ?? []), ...input.exclude],
          },
          input.models,
          input.policy.mode === "fixed" ? {} : yield* providerHealth.routing(input.models),
        )
        if (decision instanceof ModelRouting.NoEligibleModelError) return undefined
        const selected = input.models.find(
          (model) => model.providerID === decision.selection.providerID && model.id === decision.selection.id,
        )
        if (!selected) return undefined
        return { model: yield* resolver.resolveModel(selected, decision.selection.variant), decision }
      }),
    })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [ModelResolver.node, Agent.node, ProviderHealth.node],
})
