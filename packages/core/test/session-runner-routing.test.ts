import { expect } from "bun:test"
import { OpenAIChat } from "@openbots/ai/protocols"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { Agent } from "@openbots/core/agent"
import { Location } from "@openbots/core/location"
import { Model } from "@openbots/core/model"
import { ModelResolver } from "@openbots/core/model-resolver"
import { Project } from "@openbots/core/project"
import { Provider } from "@openbots/core/provider"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { SessionRunnerModel } from "@openbots/core/session/runner/model"
import { Money } from "@openbots/schema/money"
import { ModelRouting } from "@openbots/core/model-routing"
import { ModelRouting as ModelRoutingSchema } from "@openbots/schema/model-routing"
import { DateTime, Effect, Layer } from "effect"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { location } from "./fixture/location"
import { it } from "./lib/effect"

const ref = location({ directory: AbsolutePath.make("test") })
const build = Agent.ID.make("build")

// Every resolved model is recorded here so a test can assert the routing outcome instead of a
// language-model identity, which needs a provider package.
const requested: string[] = []
const resolver = {
  resolve: () => Effect.succeed(undefined),
  resolveModel: (model: Model.Info, variant: Model.VariantID | undefined) =>
    Effect.sync(() => {
      requested.push(`${model.providerID}/${model.id}`)
      return SessionRunnerModel.resolved(
        OpenAIChat.route.model({ id: String(model.id), provider: String(model.providerID) }),
        {
          capabilities: model.capabilities,
          cost: model.cost,
          limit: model.limit,
          ...(variant === undefined ? {} : { variant }),
        },
      )
    }),
}

const layer = AppNodeBuilder.build(
  LayerNode.group([Provider.node, Model.node, ModelResolver.node, SessionRunnerModel.node, Agent.node]),
  [
    Location.node.replace(Layer.succeed(Location.Service, Location.Service.of(ref))),
    ModelResolver.node.replace(Layer.succeed(ModelResolver.Service, resolver)),
  ],
)

const model = (providerID: string, id: string) => ({ providerID: Provider.ID.make(providerID), id: Model.ID.make(id) })

function addModel(
  providers: Provider.Interface,
  input: { providerID: string; id: string; cost?: number; tools?: boolean; input?: string[]; context?: number },
) {
  return providers.transform((editor) => {
    const providerID = Provider.ID.make(input.providerID)
    const id = Model.ID.make(input.id)
    editor.update(providerID, () => {})
    editor.models.update(providerID, id, (model) => {
      model.capabilities = {
        ...model.capabilities,
        tools: input.tools ?? true,
        input: input.input ?? ["text"],
        output: ["text"],
      }
      model.limit = { ...model.limit, context: input.context ?? 200_000 }
      model.cost =
        input.cost === undefined
          ? []
          : [
              {
                input: Money.USDPerMillionTokens.make(input.cost),
                output: Money.USDPerMillionTokens.zero,
                cache: { read: Money.USDPerMillionTokens.zero, write: Money.USDPerMillionTokens.zero },
              },
            ]
    })
  })
}

function session(options: { model?: Model.Ref; agent?: string } = {}) {
  return Session.Info.make({
    id: Session.ID.make(`ses_routing_${Math.random().toString(36).slice(2)}`),
    projectID: Project.ID.global,
    title: "routing",
    cost: Money.USD.zero,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: DateTime.makeUnsafe(0), updated: DateTime.makeUnsafe(0) },
    location: ref,
    ...(options.model === undefined ? {} : { model: options.model }),
    ...(options.agent === undefined ? {} : { agent: build }),
  })
}

function routing(policy: ModelRoutingSchema.Policy | undefined) {
  return Effect.gen(function* () {
    const agents = yield* Agent.Service
    yield* agents.transform((editor) =>
      editor.update(build, (agent) => {
        agent.routing = policy === undefined ? undefined : ModelRouting.mutablePolicy(policy)
      }),
    )
  })
}

const resolve = Effect.fnUntraced(function* () {
  const models = yield* Model.Service
  const runner = yield* SessionRunnerModel.Service
  return yield* runner.resolve(session(), models.available)
})

it.effect("automatic routing resolves the cheapest eligible model", () =>
  Effect.gen(function* () {
    requested.length = 0
    const providers = yield* Provider.Service
    yield* addModel(providers, { providerID: "expensive", id: "large", cost: 30 })
    yield* addModel(providers, { providerID: "cheap", id: "small", cost: 1 })
    yield* routing({ mode: "automatic" })
    yield* resolve()
    expect(requested).toEqual(["cheap/small"])
  }).pipe(Effect.provide(layer)),
)

it.effect("preferred routing uses its preference while it stays eligible", () =>
  Effect.gen(function* () {
    requested.length = 0
    const providers = yield* Provider.Service
    yield* addModel(providers, { providerID: "preferred", id: "large", cost: 30 })
    yield* addModel(providers, { providerID: "cheap", id: "small", cost: 1 })
    yield* routing({ mode: "preferred", preferred: model("preferred", "large") })
    yield* resolve()
    expect(requested).toEqual(["preferred/large"])
  }).pipe(Effect.provide(layer)),
)

it.effect("fixed routing fails instead of switching to an eligible provider", () =>
  Effect.gen(function* () {
    requested.length = 0
    const providers = yield* Provider.Service
    yield* addModel(providers, { providerID: "kept", id: "large", cost: 30 })
    yield* addModel(providers, { providerID: "cheap", id: "small", cost: 1 })
    yield* routing({ mode: "fixed", preferred: model("kept", "large"), denyProviders: [Provider.ID.make("kept")] })
    const failure = yield* resolve().pipe(Effect.flip)
    expect(failure).toMatchObject({ _tag: "SessionRunnerModel.ModelRoutingFailedError", mode: "fixed" })
    expect(requested).toEqual([])
  }).pipe(Effect.provide(layer)),
)

it.effect("an explicit session model overrides the agent's routing policy", () =>
  Effect.gen(function* () {
    requested.length = 0
    const providers = yield* Provider.Service
    yield* addModel(providers, { providerID: "session", id: "picked", cost: 40 })
    yield* addModel(providers, { providerID: "preferred", id: "large", cost: 1 })
    yield* routing({ mode: "preferred", preferred: model("preferred", "large") })
    const models = yield* Model.Service
    const runner = yield* SessionRunnerModel.Service
    yield* runner.resolve(session({ model: model("session", "picked") }), models.available)
    expect(requested).toEqual(["session/picked"])
  }).pipe(Effect.provide(layer)),
)

it.effect("agents without a policy keep their fixed model", () =>
  Effect.gen(function* () {
    requested.length = 0
    const providers = yield* Provider.Service
    yield* addModel(providers, { providerID: "legacy", id: "fixed", cost: 10 })
    yield* addModel(providers, { providerID: "other", id: "alternative", cost: 1 })
    const agents = yield* Agent.Service
    yield* agents.transform((editor) =>
      editor.update(build, (agent) => {
        agent.routing = undefined
        agent.model = model("legacy", "fixed")
      }),
    )
    yield* resolve()
    expect(requested).toEqual(["legacy/fixed"])
  }).pipe(Effect.provide(layer)),
)

it.effect("required capabilities filter the candidates before ranking", () =>
  Effect.gen(function* () {
    requested.length = 0
    const providers = yield* Provider.Service
    yield* addModel(providers, { providerID: "chat", id: "no-tools", cost: 1, tools: false })
    yield* addModel(providers, { providerID: "agent", id: "tools", cost: 20, tools: true })
    yield* routing({ mode: "automatic", requireTools: true })
    yield* resolve()
    expect(requested).toEqual(["agent/tools"])
  }).pipe(Effect.provide(layer)),
)

it.effect("a provider allowlist keeps work on the approved provider", () =>
  Effect.gen(function* () {
    requested.length = 0
    const providers = yield* Provider.Service
    yield* addModel(providers, { providerID: "cloud", id: "large", cost: 1 })
    yield* addModel(providers, { providerID: "local", id: "small", cost: 50 })
    yield* routing({ mode: "automatic", allowProviders: [Provider.ID.make("local")] })
    yield* resolve()
    expect(requested).toEqual(["local/small"])
  }).pipe(Effect.provide(layer)),
)

it.effect("no eligible model fails with the routing explanation", () =>
  Effect.gen(function* () {
    const providers = yield* Provider.Service
    yield* addModel(providers, { providerID: "small", id: "tiny", context: 8_000 })
    yield* routing({ mode: "automatic", minContext: 128_000 })
    const failure = yield* resolve().pipe(Effect.flip)
    expect(failure).toMatchObject({
      _tag: "SessionRunnerModel.ModelRoutingFailedError",
      mode: "automatic",
      reason: "no candidate passed eligibility",
    })
  }).pipe(Effect.provide(layer)),
)
