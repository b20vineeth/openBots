import { expect } from "bun:test"
import { AIError, LanguageModel, LLMEvent, TransportError } from "@openbots/ai"
import { classifyProviderFailure } from "@openbots/ai/provider-error"
import { OpenAIChat } from "@openbots/ai/protocols/openai-chat"
import { TestLLM } from "@openbots/ai/testing"
import { Agent } from "@openbots/core/agent"
import { Bus } from "@openbots/core/bus"
import { Config } from "@openbots/core/config"
import { Database } from "@openbots/core/database/database"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNodePlatform } from "@openbots/core/effect/app-node-platform"
import { EventTable } from "@openbots/core/event/sql"
import { Form } from "@openbots/core/form"
import { InstructionDiscovery } from "@openbots/core/instruction-discovery"
import { InstructionBuiltIns } from "@openbots/core/instructions/builtins"
import { Instructions } from "@openbots/core/instructions/index"
import { Location } from "@openbots/core/location"
import { LocationServiceMap } from "@openbots/core/location-service-map"
import { McpInstructions } from "@openbots/core/mcp/instructions"
import { Model } from "@openbots/core/model"
import { ModelResolver } from "@openbots/core/model-resolver"
import { ModelRouting } from "@openbots/core/model-routing"
import { Permission } from "@openbots/core/permission"
import { Plugin } from "@openbots/core/plugin"
import { PluginHooks } from "@openbots/core/plugin/hooks"
import { PluginSupervisor } from "@openbots/core/plugin/supervisor"
import { Project } from "@openbots/core/project"
import { ProjectTable } from "@openbots/core/project/sql"
import { Provider } from "@openbots/core/provider"
import { ReferenceInstructions } from "@openbots/core/reference/instructions"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { SessionCompaction } from "@openbots/core/session/compaction"
import { SessionEvent } from "@openbots/core/session/event"
import { SessionExecution } from "@openbots/core/session/execution"
import { SessionInbox } from "@openbots/core/session/inbox"
import { InstructionEntry } from "@openbots/core/session/instruction-entry"
import { SessionMessage } from "@openbots/core/session/message"
import { SessionModelTransport } from "@openbots/core/session/model-transport"
import { SessionProjector } from "@openbots/core/session/projector"
import { SessionRunCoordinator } from "@openbots/core/session/run-coordinator"
import { SessionRunner } from "@openbots/core/session/runner/index"
import { SessionRunnerLLM } from "@openbots/core/session/runner/llm"
import { SessionRunnerModel } from "@openbots/core/session/runner/model"
import { SessionTable } from "@openbots/core/session/sql"
import { SessionStore } from "@openbots/core/session/store"
import { SkillInstructions } from "@openbots/core/skill/instructions"
import { Snapshot } from "@openbots/core/snapshot"
import { Tool } from "@openbots/core/tool"
import { Document, Info } from "@openbots/schema/config"
import { ConfigCompaction } from "@openbots/schema/config/compaction"
import { ModelRouting as ModelRoutingSchema } from "@openbots/schema/model-routing"
import { Money } from "@openbots/schema/money"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { asc, eq } from "drizzle-orm"
import { Duration, Effect, Exit, Fiber, Layer, Queue, Schema, Scope, Stream } from "effect"
import { TestClock } from "effect/testing"
import { offlineModels } from "./fixture/models"
import { promptLocationNode } from "./fixture/prompt-location"
import { testEffect } from "./lib/effect"
import { permissionLayer } from "./lib/permission"

const build = Agent.ID.make("build")
const model = (providerID: string, id: string) => ({ providerID: Provider.ID.make(providerID), id: Model.ID.make(id) })

const instructions = Instructions.make({
  key: Instructions.Key.make("test/context"),
  codec: Schema.toCodecJson(Schema.String),
  read: Effect.succeed("Initial context"),
  render: {
    initial: String,
    changed: (_previous, current) => current,
    removed: () => "System context source removed: test/context",
  },
})

const resolver = Layer.succeed(
  ModelResolver.Service,
  ModelResolver.Service.of({
    resolve: () => Effect.succeed(undefined),
    resolveModel: (info, variant) =>
      Effect.succeed(
        SessionRunnerModel.resolved(
          LanguageModel.make({ id: String(info.id), provider: String(info.providerID), route: OpenAIChat.route }),
          {
            capabilities: info.capabilities,
            cost: info.cost,
            limit: info.limit,
            ...(variant === undefined ? {} : { variant }),
          },
        ),
      ),
  }),
)

const testLLM = TestLLM.layer({ fallback: [] })

const layer = Layer.unwrap(
  Effect.sync(() => {
    const transport = Layer.succeed(
      SessionModelTransport.Service,
      SessionModelTransport.Service.of({
        bind: () => ({ execute: () => Effect.die("Unexpected WebSocket execution") }),
        close: () => Effect.void,
        closeAll: Effect.void,
      }),
    )
    const config = Config.testLayer([
      new Document({
        type: "document",
        info: new Info({
          compaction: new ConfigCompaction.Info({
            buffer: 3_000,
            keep: new ConfigCompaction.Keep({ tokens: 1_000 }),
          }),
        }),
      }),
    ])
    const replacements: LayerNode.Replacements = [
      Snapshot.node.replace(Snapshot.noopLayer),
      LayerNodePlatform.llmClient.replace(TestLLM.clientLayer.pipe(Layer.provide(testLLM))),
      ModelResolver.node.replace(resolver),
      offlineModels,
      InstructionBuiltIns.node.replace(
        Layer.mock(InstructionBuiltIns.Service, { load: () => Effect.succeed(instructions) }),
      ),
      InstructionDiscovery.node.replace(
        Layer.mock(InstructionDiscovery.Service, {
          project: true,
          global: true,
          load: () => Effect.succeed(Instructions.empty),
        }),
      ),
      SkillInstructions.node.replace(
        Layer.mock(SkillInstructions.Service, { load: () => Effect.succeed(Instructions.empty) }),
      ),
      ReferenceInstructions.node.replace(
        Layer.mock(ReferenceInstructions.Service, { load: () => Effect.succeed(Instructions.empty) }),
      ),
      McpInstructions.node.replace(Layer.mock(McpInstructions.Service, { load: () => Effect.succeed(Instructions.empty) })),
      Permission.node.replace(permissionLayer()),
      Config.node.replace(config),
      PluginSupervisor.node.replace(Layer.empty),
      Plugin.node.replace(Layer.mock(Plugin.Service, { awaitActivation: Effect.void })),
      SessionModelTransport.node.replace(transport),
      Location.node.replace(Location.boundNode({ directory: AbsolutePath.make("/project") })),
      Bus.node.replace(Bus.configured({ persist: true })),
      LocationServiceMap.node.replace(promptLocationNode),
    ]
    const runnerLayer = AppNodeBuilder.build(SessionRunnerLLM.node, replacements)
    const execution = Layer.effect(
      SessionExecution.Service,
      Effect.gen(function* () {
        const sessionRunner = yield* SessionRunner.Service
        function drain(
          sessionID: Session.ID,
          force: boolean,
          continuation?: SessionRunner.Continuation,
        ): Effect.Effect<void, SessionRunner.RunError> {
          return sessionRunner.drain({ sessionID, force, continuation }).pipe(
            Effect.flatMap((result) =>
              result._tag === "Complete" ? Effect.void : drain(sessionID, false, result.continuation),
            ),
          )
        }
        const coordinator = yield* SessionRunCoordinator.make<Session.ID, SessionRunner.RunError>({
          drain: (sessionID, force) => drain(sessionID, force),
        })
        return SessionExecution.Service.of({
          active: coordinator.active,
          isActive: coordinator.isActive,
          resume: coordinator.run,
          wake: coordinator.wake,
          interrupt: (sessionID) => coordinator.interrupt(sessionID),
          awaitIdle: coordinator.awaitIdle,
        })
      }),
    ).pipe(Layer.provide(runnerLayer), Layer.orDie)
    return AppNodeBuilder.build(
      LayerNode.group([
        Database.node,
        Bus.node,
        Form.node,
        SessionProjector.node,
        SessionStore.node,
        SessionInbox.node,
        Agent.node,
        Model.node,
        Provider.node,
        Tool.node,
        PluginHooks.node,
        InstructionEntry.node,
        Config.node,
        Snapshot.node,
        SessionCompaction.node,
        LayerNodePlatform.llmClient,
        SessionRunnerLLM.node,
        SessionExecution.node,
        Session.node,
      ]),
      [...replacements, SessionExecution.node.replace(execution)],
    )
  }),
).pipe(Layer.provideMerge(testLLM))

const it = testEffect(layer)

function addModel(
  providers: Provider.Interface,
  input: {
    providerID: string
    id: string
    cost?: number
    output?: number
    input?: string[]
    context?: number
  },
) {
  return providers.transform((editor) => {
    const providerID = Provider.ID.make(input.providerID)
    const id = Model.ID.make(input.id)
    editor.update(providerID, () => {})
    editor.models.update(providerID, id, (model) => {
      model.capabilities = {
        ...model.capabilities,
        tools: true,
        input: input.input ?? ["text"],
        output: ["text"],
      }
      model.limit = { ...model.limit, context: input.context ?? 200_000, output: input.output ?? 32_000 }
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

const routing = (policy: ModelRoutingSchema.Policy) =>
  Effect.gen(function* () {
    const agents = yield* Agent.Service
    yield* agents.transform((editor) =>
      editor.update(build, (agent) => {
        agent.routing = ModelRouting.mutablePolicy(policy)
      }),
    )
  })

const rateLimited = () => new AIError({ reason: classifyProviderFailure({ message: "Too many requests", status: 429 }) })
const unavailable = () => new AIError({ reason: classifyProviderFailure({ message: "Service unavailable", status: 503 }) })
const unauthorized = () => new AIError({ reason: classifyProviderFailure({ message: "Incorrect API key", status: 401 }) })
const unsafeDelivery = () =>
  new AIError({
    reason: new TransportError({
      message: "Request was delivered before the connection dropped",
      transport: "http",
      operation: "write",
      delivery: "accepted",
    }),
  })

type SetupInput = {
  readonly model?: Model.Ref
  readonly agent?: Agent.ID
  readonly agentConfig?: {
    readonly system?: string
    readonly steps?: number
    readonly permissions?: Permission.Ruleset
    readonly routing?: ModelRoutingSchema.Policy
    readonly model?: Model.Ref
  }
}

const setup = (input: SetupInput = {}) =>
  Effect.gen(function* () {
    const db = (yield* Database.Service).db
    const providers = yield* Provider.Service
    const agents = yield* Agent.Service
    const session = yield* Session.Service
    const llm = yield* TestLLM.Service
    const bus = yield* Bus.Service
    const hooks = yield* PluginHooks.Service
    const tools = yield* Tool.Service
    const executions: string[] = []
    yield* db
      .insert(ProjectTable)
      .values({ id: Project.ID.global, worktree: AbsolutePath.make("/project"), sandboxes: [] })
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
    yield* agents.transform((editor) => {
      editor.update(build, (agent) => {
        agent.mode = "primary"
      })
      if (input.agent === undefined) return
      editor.update(input.agent, (agent) => {
        agent.mode = "primary"
        if (input.agentConfig?.system !== undefined) agent.system = input.agentConfig.system
        if (input.agentConfig?.steps !== undefined) agent.steps = input.agentConfig.steps
        if (input.agentConfig?.permissions !== undefined) agent.permissions = [...input.agentConfig.permissions]
        if (input.agentConfig?.routing !== undefined)
          agent.routing = ModelRouting.mutablePolicy(input.agentConfig.routing)
        if (input.agentConfig?.model !== undefined) agent.model = input.agentConfig.model
      })
    })
    yield* tools.transform((editor) => {
      editor.add({
        name: "echo",
        description: "Echo text",
        input: Schema.Struct({ text: Schema.String }),
        output: Schema.Struct({ text: Schema.String }),
        options: { codemode: false },
        execute: ({ text }) =>
          Effect.sync(() => {
            executions.push(text)
            return { output: { text }, content: text }
          }),
      })
      editor.add({
        name: "mutate",
        description: "Record a mutation",
        input: Schema.Struct({ value: Schema.String }),
        output: Schema.Struct({ value: Schema.String }),
        options: { codemode: false },
        execute: ({ value }) =>
          Effect.sync(() => {
            executions.push("mutated")
            return { output: { value }, content: value }
          }),
      })
    })
    const sessionID = Session.ID.make(`ses_fallback_${Math.random().toString(36).slice(2)}`)
    yield* db
      .insert(SessionTable)
      .values({
        id: sessionID,
        project_id: Project.ID.global,
        slug: sessionID,
        directory: "/project",
        title: "fallback",
        agent: input.agent ?? build,
        version: "test",
        ...(input.model === undefined ? {} : { model: input.model }),
      })
      .run()
      .pipe(Effect.orDie)
    const admit = (text: string) => session.prompt({ sessionID, text, resume: false })
    const resume = session.resume(sessionID)
    return {
      db,
      providers,
      agents,
      session,
      sessionID,
      llm,
      bus,
      hooks,
      executions,
      requests: llm.requests,
      admit,
      resume,
      messages: session.messages({ sessionID }),
      runPrompt: Effect.fnUntraced(function* (text: string) {
        yield* admit(text)
        yield* resume
      }),
    }
  })

type Scenario = Effect.Success<ReturnType<typeof setup>>

const scenario = (
  name: string,
  body: (s: Scenario) => Effect.gen.Return<void, unknown, Layer.Success<typeof layer> | Scope.Scope>,
  input: SetupInput = {},
) =>
  it.effect(
    name,
    Effect.gen(function* () {
      const s = yield* setup(input)
      return yield* body(s)
    }),
  )

const subscribeRetries = (s: Scenario) =>
  Effect.gen(function* () {
    const scheduled = yield* Queue.unbounded<SessionMessage.ID>()
    yield* s.bus.subscribe(SessionEvent.RetryScheduled).pipe(
      Stream.filter((event) => event.data.sessionID === s.sessionID),
      Stream.runForEach((event) => Queue.offer(scheduled, event.data.assistantMessageID)),
      Effect.forkScoped({ startImmediately: true }),
    )
    return scheduled
  })

const fallbackEvents = (sessionID: Session.ID) =>
  Effect.gen(function* () {
    const { db } = yield* Database.Service
    return yield* db
      .select({ data: EventTable.data })
      .from(EventTable)
      .where(eq(EventTable.aggregate_id, sessionID))
      .orderBy(asc(EventTable.seq))
      .all()
      .pipe(
        Effect.orDie,
        Effect.map((rows) =>
          rows.flatMap((row) => {
            const data = row.data as Record<string, unknown>
            return "outcome" in data ? [data] : []
          }),
        ),
      )
  })

const providers = (s: Scenario) => s.requests.map((request) => String(request.model.provider))

const assistantText = (messages: ReadonlyArray<SessionMessage.Info>) =>
  messages.flatMap((message) =>
    message.type === "assistant"
      ? message.content.flatMap((content) => (content.type === "text" ? [content.text] : []))
      : [],
  )

const RETRY_GAPS = [2_000, 4_000, 8_000, ...Array<number>(7).fill(10_000)]

scenario("runs the initially selected model without a fallback", function* (s) {
  yield* addModel(s.providers, { providerID: "a", id: "one", cost: 1, output: 1_000 })
  yield* addModel(s.providers, { providerID: "b", id: "two", cost: 5, output: 2_000 })
  yield* routing({ mode: "automatic" })
  yield* s.llm.push(TestLLM.text("Hello", "text-one"))

  yield* s.runPrompt("Hi")

  expect(providers(s)).toEqual(["a"])
  expect(yield* fallbackEvents(s.sessionID)).toEqual([])
  expect(assistantText(yield* s.messages)).toEqual(["Hello"])
})

scenario("switches providers after a recoverable rate limit", function* (s) {
  yield* addModel(s.providers, { providerID: "a", id: "one", cost: 1 })
  yield* addModel(s.providers, { providerID: "b", id: "two", cost: 5 })
  yield* routing({ mode: "automatic" })
  yield* s.llm.push(Stream.fail(rateLimited()), TestLLM.text("Recovered", "text-two"))

  yield* s.runPrompt("Hi")

  expect(providers(s)).toEqual(["a", "b"])
  expect(yield* fallbackEvents(s.sessionID)).toMatchObject([
    {
      outcome: "switched",
      attempt: 1,
      reason: "ranked",
      from: { providerID: "a", id: "one" },
      to: { providerID: "b", id: "two" },
      error: { type: "provider.rate-limit" },
    },
  ])
  expect(assistantText(yield* s.messages)).toEqual(["Recovered"])
})

scenario("switches providers after a recoverable 503", function* (s) {
  yield* addModel(s.providers, { providerID: "a", id: "one", cost: 1 })
  yield* addModel(s.providers, { providerID: "b", id: "two", cost: 5 })
  yield* routing({ mode: "automatic" })
  yield* s.llm.push(Stream.fail(unavailable()), TestLLM.text("Recovered", "text-two"))

  yield* s.runPrompt("Hi")

  expect(providers(s)).toEqual(["a", "b"])
  expect(yield* fallbackEvents(s.sessionID)).toMatchObject([
    { outcome: "switched", attempt: 1, error: { type: "provider.internal" } },
  ])
  expect(assistantText(yield* s.messages)).toEqual(["Recovered"])
})

scenario("switches providers after a replay-safe transport failure", function* (s) {
  yield* addModel(s.providers, { providerID: "a", id: "one", cost: 1 })
  yield* addModel(s.providers, { providerID: "b", id: "two", cost: 5 })
  yield* routing({ mode: "automatic" })
  yield* s.llm.push(
    Stream.fail(
      new AIError({
        reason: new TransportError({ message: "connect ECONNREFUSED", transport: "http", operation: "request" }),
      }),
    ),
    TestLLM.text("Recovered", "text-two"),
  )

  yield* s.runPrompt("Hi")

  expect(providers(s)).toEqual(["a", "b"])
  expect(yield* fallbackEvents(s.sessionID)).toMatchObject([
    { outcome: "switched", attempt: 1, error: { type: "provider.transport" } },
  ])
})

scenario("never switches on a terminal authentication failure", function* (s) {
  yield* addModel(s.providers, { providerID: "a", id: "one", cost: 1 })
  yield* addModel(s.providers, { providerID: "b", id: "two", cost: 5 })
  yield* routing({ mode: "automatic" })
  yield* s.llm.push(Stream.fail(unauthorized()), TestLLM.text("Must not run", "text-two"))

  expect(Exit.isFailure(yield* s.runPrompt("Hi").pipe(Effect.exit))).toBe(true)
  expect(providers(s)).toEqual(["a"])
  expect(yield* fallbackEvents(s.sessionID)).toEqual([])
  expect(assistantText(yield* s.messages)).toEqual([])
})

scenario("never switches in fixed routing mode", function* (s) {
  yield* addModel(s.providers, { providerID: "a", id: "one", cost: 1 })
  yield* addModel(s.providers, { providerID: "b", id: "two", cost: 5 })
  yield* routing({ mode: "fixed", preferred: model("a", "one") })
  yield* s.llm.push(Stream.fail(rateLimited()))
  const scheduled = yield* subscribeRetries(s)
  yield* s.admit("Hi")
  const run = yield* s.resume.pipe(Effect.forkChild)
  yield* Queue.take(scheduled)
  yield* Fiber.interrupt(run)

  expect(providers(s)).toEqual(["a"])
  expect(yield* fallbackEvents(s.sessionID)).toEqual([])
})

scenario(
  "never switches away from an explicitly selected session model",
  function* (s) {
    yield* addModel(s.providers, { providerID: "a", id: "one", cost: 1 })
    yield* addModel(s.providers, { providerID: "b", id: "two", cost: 5 })
    yield* routing({ mode: "automatic" })
    yield* s.llm.push(Stream.fail(rateLimited()))
    const scheduled = yield* subscribeRetries(s)
    yield* s.admit("Hi")
    const run = yield* s.resume.pipe(Effect.forkChild)
    yield* Queue.take(scheduled)
    yield* Fiber.interrupt(run)

    expect(providers(s)).toEqual(["b"])
    expect(yield* fallbackEvents(s.sessionID)).toEqual([])
  },
  { model: model("b", "two") },
)

scenario("keeps a local-only policy from reaching a cloud provider", function* (s) {
  yield* addModel(s.providers, { providerID: "local", id: "small", cost: 1 })
  yield* addModel(s.providers, { providerID: "cloud", id: "large", cost: 2 })
  yield* routing({ mode: "automatic", allowProviders: [Provider.ID.make("local")] })
  yield* s.llm.push(Stream.fail(rateLimited()))
  const scheduled = yield* subscribeRetries(s)
  yield* s.admit("Hi")
  const run = yield* s.resume.pipe(Effect.forkChild)
  yield* Queue.take(scheduled)
  yield* Fiber.interrupt(run)

  expect(providers(s)).toEqual(["local"])
  const events = yield* fallbackEvents(s.sessionID)
  expect(events).toMatchObject([{ outcome: "exhausted", attempt: 1, from: { providerID: "local", id: "small" } }])
  expect(events[0]?.to).toBeUndefined()
})

scenario("keeps capability restrictions on the replacement model", function* (s) {
  yield* addModel(s.providers, { providerID: "vision", id: "large", cost: 5, input: ["text", "image"] })
  yield* addModel(s.providers, { providerID: "text", id: "small", cost: 1, input: ["text"] })
  yield* routing({ mode: "preferred", preferred: model("vision", "large"), requireInput: ["image"] })
  yield* s.llm.push(Stream.fail(rateLimited()))
  const scheduled = yield* subscribeRetries(s)
  yield* s.admit("Hi")
  const run = yield* s.resume.pipe(Effect.forkChild)
  yield* Queue.take(scheduled)
  yield* Fiber.interrupt(run)

  expect(providers(s)).toEqual(["vision"])
  expect(yield* fallbackEvents(s.sessionID)).toMatchObject([
    { outcome: "exhausted", from: { providerID: "vision", id: "large" } },
  ])
})

scenario("keeps the cost ceiling on the replacement model", function* (s) {
  yield* addModel(s.providers, { providerID: "cheap", id: "one", cost: 1 })
  yield* addModel(s.providers, { providerID: "pricey", id: "two", cost: 50 })
  yield* routing({ mode: "preferred", preferred: model("cheap", "one"), maxInputCostPerMillionTokens: 5 })
  yield* s.llm.push(Stream.fail(rateLimited()))
  const scheduled = yield* subscribeRetries(s)
  yield* s.admit("Hi")
  const run = yield* s.resume.pipe(Effect.forkChild)
  yield* Queue.take(scheduled)
  yield* Fiber.interrupt(run)

  expect(providers(s)).toEqual(["cheap"])
  expect(yield* fallbackEvents(s.sessionID)).toMatchObject([{ outcome: "exhausted", attempt: 1 }])
})

scenario("reports the provider error when no alternative is eligible", function* (s) {
  yield* addModel(s.providers, { providerID: "a", id: "one", cost: 1 })
  yield* routing({ mode: "automatic" })
  yield* s.llm.always(Stream.fail(rateLimited()))
  const scheduled = yield* subscribeRetries(s)
  yield* s.admit("Hi")
  const run = yield* s.resume.pipe(Effect.forkChild)
  yield* Effect.forEach(RETRY_GAPS, () =>
    Effect.gen(function* () {
      yield* Queue.take(scheduled)
      yield* TestClock.adjust(Duration.millis(12_000))
    }),
  )
  const failure = yield* Fiber.join(run).pipe(Effect.flip)

  expect(failure.message).toBe("Too many requests")
  expect(providers(s).every((provider) => provider === "a")).toBe(true)
  expect(yield* fallbackEvents(s.sessionID)).toMatchObject([{ outcome: "exhausted", attempt: 1 }])
})

scenario("stops fallback when the user cancels the step", function* (s) {
  yield* addModel(s.providers, { providerID: "a", id: "one", cost: 1 })
  yield* addModel(s.providers, { providerID: "b", id: "two", cost: 5 })
  yield* routing({ mode: "automatic" })
  yield* s.llm.push(TestLLM.hangAfter())
  yield* s.admit("Hi")
  const run = yield* s.resume.pipe(Effect.forkChild)
  yield* s.llm.wait(1)
  yield* Fiber.interrupt(run)

  expect(providers(s)).toEqual(["a"])
  expect(yield* fallbackEvents(s.sessionID)).toEqual([])
})

scenario("does not switch once the attempt published visible output", function* (s) {
  yield* addModel(s.providers, { providerID: "a", id: "one", cost: 1 })
  yield* addModel(s.providers, { providerID: "b", id: "two", cost: 5 })
  yield* routing({ mode: "automatic" })
  yield* s.llm.push(
    TestLLM.failAfter(
      unavailable(),
      LLMEvent.textStart({ id: "partial" }),
      LLMEvent.textDelta({ id: "partial", text: "Partial" }),
    ),
    TestLLM.text("Recovered", "text-two"),
  )
  const scheduled = yield* subscribeRetries(s)
  yield* s.admit("Hi")
  const run = yield* s.resume.pipe(Effect.forkChild)
  yield* Queue.take(scheduled)
  yield* TestClock.adjust(Duration.millis(12_000))
  yield* Fiber.join(run)

  expect(providers(s)).toEqual(["a", "a"])
  expect(yield* fallbackEvents(s.sessionID)).toEqual([])
  expect(assistantText(yield* s.messages)).toEqual(expect.arrayContaining(["Partial", "Recovered"]))
})

scenario("does not replay a tool that already ran", function* (s) {
  yield* addModel(s.providers, { providerID: "a", id: "one", cost: 1 })
  yield* addModel(s.providers, { providerID: "b", id: "two", cost: 5 })
  yield* routing({ mode: "automatic" })
  yield* s.llm.push(
    TestLLM.failAfter(unavailable(), LLMEvent.toolCall({ id: "call-1", name: "echo", input: { text: "run" } })),
    TestLLM.text("Recovered", "text-two"),
  )
  const scheduled = yield* subscribeRetries(s)
  yield* s.admit("Hi")
  const run = yield* s.resume.pipe(Effect.forkChild)
  yield* Queue.take(scheduled)
  yield* TestClock.adjust(Duration.millis(12_000))
  yield* Fiber.join(run)

  expect(s.executions).toEqual(["run"])
  expect(providers(s)).toEqual(["a", "a"])
  expect(yield* fallbackEvents(s.sessionID)).toEqual([])
})

scenario("does not switch when delivery makes replay unsafe", function* (s) {
  yield* addModel(s.providers, { providerID: "a", id: "one", cost: 1 })
  yield* addModel(s.providers, { providerID: "b", id: "two", cost: 5 })
  yield* routing({ mode: "automatic" })
  yield* s.llm.push(Stream.fail(unsafeDelivery()), TestLLM.text("Must not run", "text-two"))

  expect(Exit.isFailure(yield* s.runPrompt("Hi").pipe(Effect.exit))).toBe(true)
  expect(providers(s)).toEqual(["a"])
  expect(yield* fallbackEvents(s.sessionID)).toEqual([])
})

scenario("bounds the switch budget and never resets it", function* (s) {
  yield* addModel(s.providers, { providerID: "a", id: "one", cost: 1 })
  yield* addModel(s.providers, { providerID: "b", id: "two", cost: 2 })
  yield* addModel(s.providers, { providerID: "c", id: "three", cost: 3 })
  yield* addModel(s.providers, { providerID: "d", id: "four", cost: 4 })
  yield* routing({ mode: "automatic" })
  yield* s.llm.always(Stream.fail(rateLimited()))
  const scheduled = yield* subscribeRetries(s)
  yield* s.admit("Hi")
  const run = yield* s.resume.pipe(Effect.forkChild)
  yield* Queue.take(scheduled)
  yield* Fiber.interrupt(run)

  expect(providers(s)).toEqual(["a", "b", "c"])
  expect(yield* fallbackEvents(s.sessionID)).toMatchObject([
    { outcome: "switched", attempt: 1, from: { providerID: "a" }, to: { providerID: "b" } },
    { outcome: "switched", attempt: 2, from: { providerID: "b" }, to: { providerID: "c" } },
    { outcome: "exhausted", attempt: 3, from: { providerID: "c" } },
  ])
})

scenario("rebuilds the prepared request for the replacement model", function* (s) {
  yield* addModel(s.providers, { providerID: "a", id: "one", cost: 1, output: 1_000 })
  yield* addModel(s.providers, { providerID: "b", id: "two", cost: 5, output: 2_000 })
  yield* routing({ mode: "automatic" })
  yield* s.hooks.register("session", "context", (event) =>
    Effect.sync(() => {
      Object.assign(event.options, { trace_provider: event.model.providerID })
    }),
  )
  yield* s.llm.push(Stream.fail(rateLimited()), TestLLM.text("Recovered", "text-two"))

  yield* s.runPrompt("Hi")

  expect(s.requests[0]?.generation?.maxTokens).toBe(1_000)
  expect(s.requests[1]?.generation?.maxTokens).toBe(2_000)
  expect(s.requests[0]?.providerOptions).toEqual({ trace_provider: "a" })
  expect(s.requests[1]?.providerOptions).toEqual({ trace_provider: "b" })
})

const reviewer = Agent.ID.make("release-reviewer")
const reviewerModel = model("fixture", "fixture-1")

scenario(
  "runs a custom agent with its instructions, provider, and execution history",
  function* (s) {
    yield* addModel(s.providers, { providerID: "fixture", id: "fixture-1", cost: 1 })
    yield* s.llm.push(TestLLM.text("Reviewed", "text-review"))

    yield* s.runPrompt("Review the release")

    expect(s.requests).toHaveLength(1)
    expect(String(s.requests[0]?.model.provider)).toBe("fixture")
    expect(String(s.requests[0]?.model.id)).toBe("fixture-1")
    expect(JSON.stringify(s.requests[0]?.system)).toContain("Review only release notes.")
    expect(JSON.stringify(s.requests[0]?.messages)).toContain("Review the release")
    expect(assistantText(yield* s.messages)).toEqual(["Reviewed"])

    // The agent history endpoint reads this same projection, so the run is recorded against the
    // agent that executed it rather than the registry default.
    const history = (yield* s.session.list({ limit: 50 })).data.find((item) => item.id === s.sessionID)
    expect(history).toMatchObject({ agent: reviewer })
    expect(history?.time.created).toBeDefined()
    expect(history?.time.updated).toBeDefined()
  },
  {
    agent: reviewer,
    agentConfig: {
      model: reviewerModel,
      system: "Review only release notes. Never edit files.",
      permissions: [{ action: "*", resource: "*", effect: "allow" }],
    },
  },
)

scenario(
  "enforces a custom agent's permission rules before a tool runs",
  function* (s) {
    yield* addModel(s.providers, { providerID: "fixture", id: "fixture-1", cost: 1 })
    yield* s.llm.push(
      TestLLM.tool("call-mutate", "mutate", { value: "unsafe" }),
      TestLLM.text("Denied", "text-denied"),
    )

    yield* s.runPrompt("Mutate the file")

    expect(s.executions).toEqual([])
    // A wholly denied tool is removed from the advertised request, so the model cannot call it.
    expect(JSON.stringify(s.requests[0]?.tools)).not.toContain("mutate")
    expect(JSON.stringify(yield* s.messages)).toContain("No tool named")
  },
  {
    agent: reviewer,
    agentConfig: {
      model: reviewerModel,
      permissions: [
        { action: "*", resource: "*", effect: "allow" },
        { action: "mutate", resource: "*", effect: "deny" },
      ],
    },
  },
)

scenario(
  "stops tools at a custom agent's step limit",
  function* (s) {
    yield* addModel(s.providers, { providerID: "fixture", id: "fixture-1", cost: 1 })
    yield* s.llm.push(
      TestLLM.tool("call-echo", "echo", { text: "one" }),
      TestLLM.text("Stopped", "text-stop"),
    )

    yield* s.runPrompt("Do one step")

    expect(s.executions).toEqual(["one"])
    expect(s.requests).toHaveLength(2)
    expect(JSON.stringify(s.requests[1]?.toolChoice)).toContain("none")
    expect(JSON.stringify(s.requests[1]?.messages)).toContain("MAXIMUM STEPS REACHED")
  },
  {
    agent: reviewer,
    agentConfig: {
      model: reviewerModel,
      steps: 2,
      permissions: [{ action: "*", resource: "*", effect: "allow" }],
    },
  },
)

scenario(
  "routes a custom agent through the existing automatic policy",
  function* (s) {
    yield* addModel(s.providers, { providerID: "a", id: "one", cost: 1 })
    yield* addModel(s.providers, { providerID: "b", id: "two", cost: 5 })
    yield* s.llm.push(TestLLM.text("Routed", "text-routed"))

    yield* s.runPrompt("Choose a model")

    expect(providers(s)).toEqual(["a"])
  },
  {
    agent: reviewer,
    agentConfig: { model: model("b", "two"), routing: { mode: "automatic" } },
  },
)

scenario(
  "falls back under a custom agent's preferred policy",
  function* (s) {
    yield* addModel(s.providers, { providerID: "a", id: "one", cost: 1 })
    yield* addModel(s.providers, { providerID: "b", id: "two", cost: 5 })
    yield* s.llm.push(Stream.fail(rateLimited()), TestLLM.text("Recovered", "text-two"))

    yield* s.runPrompt("Choose a model")

    expect(providers(s)).toEqual(["a", "b"])
    expect(assistantText(yield* s.messages)).toEqual(["Recovered"])
  },
  {
    agent: reviewer,
    agentConfig: {
      routing: { mode: "preferred", preferred: model("a", "one") },
      permissions: [{ action: "*", resource: "*", effect: "allow" }],
    },
  },
)
