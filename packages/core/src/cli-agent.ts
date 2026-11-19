export * as CliAgent from "./cli-agent.js"

import {
  AIError,
  AuthenticationError,
  InvalidRequestError,
  LLMEvent,
  LanguageModel,
  ProviderInternalError,
  type LLMRequest,
  type UsageInput,
} from "@openbots/ai"
import { Auth, Endpoint, Route, type ProtocolDef, type TransportDef } from "@openbots/ai/route"
import { makeLocationNode } from "@openbots/util/effect/app-node"
import { AppProcess, collectStream } from "@openbots/util/process"
import { ChildProcess } from "effect/process"
import { Context, Effect, Fiber, Layer, Schema, Stream } from "effect"
import { Cli, redact } from "./cli.js"
import { CliEnvironment } from "./cli-environment.js"
import { Location } from "./location.js"
import { ProjectApproval } from "./permission/approval.js"
import { CriticalAction } from "./permission/critical.js"

/**
 * A local provider CLI used as a chat agent.
 *
 * OpenBots keeps the conversation, so every step renders the request into one prompt and runs the
 * CLI in its documented non-interactive print mode. That keeps context handling identical across
 * CLIs that persist sessions differently, and means no CLI-specific session store becomes a second
 * source of truth for history.
 *
 * The CLI supplies its own tools and its own sandbox policy; OpenBots advertises no tools to these
 * models, so it cannot grant a tool permission on the CLI's behalf. Execution reuses the secured
 * launcher from `Cli.execution`: an allowlisted environment, a validated executable, and the
 * approval policy for custom providers. Nothing about the executable or its arguments comes from
 * project config — only the CLI id and model id do.
 *
 * Because the CLI acts on its own from then on, this is an unmediated boundary: the project's
 * policy can refuse to start one (an explicit deny) but cannot review what it does afterwards, and
 * the session records that limitation instead of presenting the run as approved per action.
 */

/** Virtual provider package for catalog models that run through a local CLI. */
export const PACKAGE = "@openbots/core/cli-agent"

/** Provider id for one CLI, kept distinct from the direct API provider it signs in for. */
export const providerID = (cli: string) => `${cli}-cli`

/** Stdout grammar each built-in adapter emits. A custom provider is plain text. */
type Family = "codex" | "claude" | "gemini" | "text"

/**
 * Picks the parser from the declared output grammar, not the provider name, so a configured argument
 * list that overrides a built-in adapter's chat mode is read as the plain text it now prints.
 */
const family = (execution: Cli.Execution): Family => {
  if (execution.output === "text") return "text"
  if (execution.output === "json") return "gemini"
  return execution.id === "claude" ? "claude" : "codex"
}

type Output = Cli.Execution["output"]

type Chunk =
  | { readonly type: "message" }
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "reasoning"; readonly text: string }
  /** Text that must only be used when the CLI streamed none of its own. */
  | { readonly type: "final"; readonly text: string }
  | { readonly type: "usage"; readonly usage: UsageInput }
  | { readonly type: "error"; readonly message: string }

type State = {
  readonly family: Family
  readonly output: Output
  readonly buffered: string[]
  started: boolean
  blocks: number
  text?: { readonly id: string; value: string }
  reasoning?: { readonly id: string; value: string }
  usage?: UsageInput
  textSeen: boolean
  error?: string
}

const stop = { normalized: "stop" as const }

const initial = (family: Family, output: Output): State => ({
  family,
  output,
  buffered: [],
  started: false,
  blocks: 0,
  textSeen: false,
})

const readString = (value: unknown) => (typeof value === "string" && value.length > 0 ? value : undefined)

const readNumber = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined)

const readRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined

const parseJson = (value: string): Record<string, unknown> | undefined => {
  try {
    return readRecord(JSON.parse(value))
  } catch {
    return undefined
  }
}

const diagnosticMessage = (value: string) => {
  const parsed = parseJson(value)
  return readString(readRecord(parsed?.error)?.message) ?? readString(parsed?.message) ?? value
}

/** Concatenates the documented usage fields of one CLI into the shared token breakdown. */
const usage = (input: {
  input?: unknown
  output?: unknown
  cached?: unknown
  written?: unknown
  reasoning?: unknown
}): UsageInput | undefined => {
  const inputTokens = readNumber(input.input)
  const outputTokens = readNumber(input.output)
  if (inputTokens === undefined && outputTokens === undefined) return
  const cacheReadInputTokens = readNumber(input.cached)
  const cacheWriteInputTokens = readNumber(input.written)
  const nonCachedInputTokens =
    inputTokens === undefined
      ? undefined
      : Math.max(0, inputTokens - (cacheReadInputTokens ?? 0) - (cacheWriteInputTokens ?? 0))
  return {
    inputTokens,
    outputTokens,
    nonCachedInputTokens,
    cacheReadInputTokens,
    cacheWriteInputTokens,
    reasoningTokens: readNumber(input.reasoning),
  }
}

/**
 * Translates one stdout line into normalized chunks. Only fields the vendor documents are read, and
 * an unrecognized line is ignored so a newer CLI build degrades to fewer events instead of failing.
 */
function line(family: Family, value: string): Chunk[] {
  if (family === "text") return [{ type: "text", text: `${value}\n` }]
  const event = parseJson(value)
  if (!event) return []
  if (family === "codex") return codex(event)
  if (family === "claude") return claude(event)
  return []
}

function codex(event: Record<string, unknown>): Chunk[] {
  switch (event.type) {
    case "item.completed": {
      const item = readRecord(event.item)
      if (!item) return []
      const text = readString(item.text)
      if (!text) return []
      if (item.type === "agent_message") return [{ type: "message" }, { type: "text", text }]
      if (item.type === "reasoning") return [{ type: "reasoning", text }]
      return []
    }
    case "turn.completed": {
      const reported = usage({
        input: readRecord(event.usage)?.input_tokens,
        output: readRecord(event.usage)?.output_tokens,
        cached: readRecord(event.usage)?.cached_input_tokens,
        written: readRecord(event.usage)?.cache_write_input_tokens,
        reasoning: readRecord(event.usage)?.reasoning_output_tokens,
      })
      return reported ? [{ type: "usage", usage: reported }] : []
    }
    case "turn.failed":
      return [
        {
          type: "error",
          message:
            readString(readRecord(event.error)?.message) ?? "The Codex CLI reported a failed turn.",
        },
      ]
    case "error":
      return [{ type: "error", message: readString(event.message) ?? "The Codex CLI reported an error." }]
    default:
      return []
  }
}

function claude(event: Record<string, unknown>): Chunk[] {
  switch (event.type) {
    case "assistant": {
      const content = readRecord(event.message)?.content
      if (!Array.isArray(content)) return []
      return content.flatMap((raw): Chunk[] => {
        const block = readRecord(raw)
        if (!block) return []
        const text = readString(block.text)
        if (block.type === "text" && text) return [{ type: "message" }, { type: "text", text }]
        const thinking = readString(block.thinking)
        if (block.type === "thinking" && thinking) return [{ type: "reasoning", text: thinking }]
        // Tool blocks belong to the CLI's own loop; OpenBots did not advertise those tools.
        return []
      })
    }
    case "result": {
      const reported = usage({
        input: readRecord(event.usage)?.input_tokens,
        output: readRecord(event.usage)?.output_tokens,
        cached: readRecord(event.usage)?.cache_read_input_tokens,
        written: readRecord(event.usage)?.cache_creation_input_tokens,
      })
      const chunks: Chunk[] = reported ? [{ type: "usage", usage: reported }] : []
      if (event.is_error === true) {
        chunks.push({
          type: "error",
          message: readString(event.result) ?? "Claude Code reported an error.",
        })
        return chunks
      }
      const text = readString(event.result)
      return text ? [...chunks, { type: "final", text }] : chunks
    }
    case "system":
      return []
    default:
      return []
  }
}

/** Parses the single JSON object Gemini CLI prints once the run finishes. */
function payload(value: Record<string, unknown> | undefined): Chunk[] {
  if (!value) {
    return [{ type: "error", message: "The CLI exited without a JSON result." }]
  }
  const failure = readRecord(value.error)
  if (failure) {
    return [
      {
        type: "error",
        message: readString(failure.message) ?? "The CLI reported an error.",
      },
    ]
  }
  const chunks: Chunk[] = []
  const models = readRecord(readRecord(value.stats)?.models)
  if (models) {
    const tokens = Object.values(models)
      .map((model) => readRecord(readRecord(model)?.tokens))
      .filter((item): item is Record<string, unknown> => item !== undefined)
    const reported = usage({
      input: tokens.reduce<number | undefined>(
        (total, item) => sum(total, readNumber(item.prompt)),
        undefined,
      ),
      output: tokens.reduce<number | undefined>(
        (total, item) => sum(total, readNumber(item.candidates)),
        undefined,
      ),
      cached: tokens.reduce<number | undefined>(
        (total, item) => sum(total, readNumber(item.cached)),
        undefined,
      ),
      reasoning: tokens.reduce<number | undefined>(
        (total, item) => sum(total, readNumber(item.thoughts)),
        undefined,
      ),
    })
    if (reported) chunks.push({ type: "usage", usage: reported })
  }
  const text = readString(value.response)
  if (text) chunks.push({ type: "final", text })
  return chunks
}

const sum = (total: number | undefined, value: number | undefined) =>
  value === undefined ? total : (total ?? 0) + value

const closing = (state: State): LLMEvent[] => {
  const events: LLMEvent[] = []
  if (state.reasoning) {
    events.push(LLMEvent.reasoningEnd({ id: state.reasoning.id }))
    state.reasoning = undefined
  }
  if (state.text) {
    events.push(LLMEvent.textEnd({ id: state.text.id }))
    state.text = undefined
  }
  return events
}

function apply(state: State, chunk: Chunk): LLMEvent[] {
  switch (chunk.type) {
    case "message":
      state.blocks += 1
      return closing(state)
    case "text":
      return text(state, chunk.text)
    case "reasoning":
      return reasoning(state, chunk.text)
    case "final":
      // Claude reports the same answer as a final `result` after streaming it, so the authoritative
      // copy is only used when no assistant message arrived.
      return state.textSeen ? [] : text(state, chunk.text)
    case "usage":
      state.usage = chunk.usage
      return []
    case "error":
      state.error = chunk.message
      return []
  }
}

function text(state: State, value: string): LLMEvent[] {
  const events: LLMEvent[] = []
  if (!state.started) {
    state.started = true
    events.push(LLMEvent.stepStart({ index: 0 }))
  }
  if (state.reasoning) {
    events.push(LLMEvent.reasoningEnd({ id: state.reasoning.id }))
    state.reasoning = undefined
  }
  if (!state.text) {
    state.text = { id: `cli-text-${state.blocks}`, value: "" }
    events.push(LLMEvent.textStart({ id: state.text.id }))
  }
  state.text.value += value
  state.textSeen = true
  events.push(LLMEvent.textDelta({ id: state.text.id, text: value }))
  return events
}

function reasoning(state: State, value: string): LLMEvent[] {
  const events: LLMEvent[] = []
  if (!state.started) {
    state.started = true
    events.push(LLMEvent.stepStart({ index: 0 }))
  }
  if (state.text) {
    events.push(LLMEvent.textEnd({ id: state.text.id }))
    state.text = undefined
  }
  if (!state.reasoning) {
    state.reasoning = { id: `cli-reasoning-${state.blocks}`, value: "" }
    events.push(LLMEvent.reasoningStart({ id: state.reasoning.id }))
  }
  state.reasoning.value += value
  events.push(LLMEvent.reasoningDelta({ id: state.reasoning.id, text: value }))
  return events
}

function consume(state: State, value: string): LLMEvent[] {
  if (state.output === "json") {
    state.buffered.push(value)
    return []
  }
  return line(state.family, value).flatMap((chunk) => apply(state, chunk))
}

/** Ends the run: either a terminal provider error, or a finished step with the reported usage. */
function flush(state: State): LLMEvent[] {
  const pending =
    state.output === "json" ? payload(parseJson(state.buffered.join("\n"))) : ([] satisfies Chunk[])
  const events = pending.flatMap((chunk) => apply(state, chunk))
  if (state.error) {
    // `provider-error` is terminal, so no finish event may follow it.
    return [...events, LLMEvent.providerError({ message: state.error })]
  }
  if (!state.started) {
    state.started = true
    events.push(LLMEvent.stepStart({ index: 0 }))
  }
  events.push(...closing(state))
  events.push(LLMEvent.stepFinish({ index: 0, reason: stop, usage: state.usage }))
  events.push(LLMEvent.finish({ reason: stop, usage: state.usage }))
  return events
}

const protocol = (family: Family, output: Output): ProtocolDef<Body, string, string, State> => ({
  id: "cli",
  body: {
    schema: Schema.Struct({ prompt: Schema.String }),
    from: (request) => Effect.succeed({ prompt: render(request) }),
  },
  stream: {
    event: Schema.String,
    initial: () => initial(family, output),
    step: (state, value) => Effect.succeed([state, consume(state, value)]),
    onHalt: (state) => Effect.succeed(flush(state)),
  },
})

type Body = { readonly prompt: string }
type Prepared = { readonly prompt: string; readonly args: readonly string[] }

/**
 * Renders the whole request as one prompt. The CLI already owns a system prompt and its own tools,
 * so OpenBots contributes only the conversation and the instruction it is answering.
 */
export function render(request: LLMRequest) {
  const sections: string[] = []
  const system = request.system
    .map((part) => part.text.trim())
    .filter(Boolean)
    .join("\n\n")
  if (system) sections.push(system)

  const history = request.messages.flatMap((message) => {
    const body = message.content.flatMap((part): string[] => {
      switch (part.type) {
        case "text":
          return part.text.trim() ? [part.text] : []
        case "reasoning":
          return []
        case "tool-call":
          return [`[called ${part.name} with ${JSON.stringify(part.input)}]`]
        case "tool-result":
          return [`[${part.name} result: ${resultText(part.result.value)}]`]
        case "media":
          return ["[an image was attached]"]
        default:
          return []
      }
    })
    if (body.length === 0) return []
    if (message.role === "system") return body
    if (message.role === "user") return [`User:\n${body.join("\n")}`]
    if (message.role === "assistant") return [`Assistant:\n${body.join("\n")}`]
    return [`Tool:\n${body.join("\n")}`]
  })
  if (history.length > 0) sections.push(history.join("\n\n"))
  return sections.join("\n\n")
}

const resultText = (value: unknown) =>
  typeof value === "string" ? value : (JSON.stringify(value) ?? String(value))

const exitFailure = (execution: Cli.Execution, code: number, stderr: string, reported?: string) => {
  const detail = redact(reported ?? stderr).split("\n").filter(Boolean).slice(-8).join(" ").slice(0, 600)
  const message = `${execution.name} exited with code ${code}${detail ? `: ${detail}` : "."}`
  if (/log ?in|sign ?in|auth|api key|credential|token/i.test(detail)) {
    return new AIError({ reason: new AuthenticationError({ message }) })
  }
  if (
    /model_not_found|unknown model|not supported when using|invalid (argument|option)|unrecognized (argument|option)|permission denied|operation not permitted|approval.*denied/i.test(
      detail,
    )
  )
    return new AIError({ reason: new InvalidRequestError({ message }) })
  return new AIError({ reason: new ProviderInternalError({ message }) })
}

const spawnFailure = (execution: Cli.Execution, cause: unknown) =>
  new AIError({
    reason: new ProviderInternalError({
      message: `${execution.name} could not be started (${cause instanceof Error ? cause.message : String(cause)}). Check the executable path in Settings → Providers.`,
    }),
  })

function transport(input: {
  readonly execution: Cli.Execution
  readonly cwd: string
  readonly processes: AppProcess.Interface
}): TransportDef<Body, Prepared, string> {
  return {
    id: `cli-${input.execution.id}`,
    prepare: ({ body }) => Effect.succeed({ prompt: body.prompt, args: input.execution.args }),
    execute: ({ prompt, args }) =>
      Effect.gen(function* () {
        const execution = input.execution
        const command = ChildProcess.make(
          execution.executable,
          execution.prompt === "argv" ? [...args, prompt] : [...args],
          {
            cwd: input.cwd,
            env: execution.env,
            stdin:
              execution.prompt === "stdin" ? Stream.make(new TextEncoder().encode(prompt)) : "ignore",
          },
        )
        // The prompt is user content, so only the adapter's fixed arguments and the credential
        // names the child could see are recorded.
        yield* Effect.logInfo(
          "cli.chat",
          CliEnvironment.audit({
            provider: execution.id,
            executable: execution.executable,
            args,
            cwd: input.cwd,
            env: execution.env,
            custom: execution.custom,
            approved: execution.approved,
          }),
        )
        const handle = yield* input.processes
          .spawn(command)
          .pipe(Effect.mapError((cause) => spawnFailure(execution, cause)))
        const diagnostics = yield* Effect.forkScoped(collectStream(handle.stderr, 64 * 1_024))
        let reported: string | undefined
        const frames: Stream.Stream<string, AIError> = handle.stdout.pipe(
          Stream.decodeText(),
          Stream.splitLines,
          Stream.filter((value) => value.length > 0),
          Stream.tap((value) =>
            Effect.sync(() => {
              const failure = line(family(execution), value).find((chunk) => chunk.type === "error")
              if (failure?.type === "error") reported = diagnosticMessage(failure.message)
            }),
          ),
          Stream.mapError((cause) => spawnFailure(execution, cause)),
        )
        // Awaiting the exit status after stdout drains keeps a failed run from looking like an
        // empty successful answer.
        const tail: Stream.Stream<string, AIError> = Stream.unwrap(
          Effect.gen(function* () {
            const code = yield* handle.exitCode.pipe(Effect.mapError((cause) => spawnFailure(execution, cause)))
            if (code === 0) return Stream.empty
            const stderr = Buffer.from(
              (yield* Fiber.join(diagnostics).pipe(Effect.mapError((cause) => spawnFailure(execution, cause)))).buffer,
            ).toString("utf8")
            const failure = exitFailure(execution, code, stderr, reported)
            yield* Effect.logWarning("cli chat failed", {
              provider: execution.id,
              exitCode: code,
              error: failure.message,
            })
            return Stream.fail(failure)
          }),
        )
        return { frames: Stream.concat(frames, tail) }
      }),
  }
}

/**
 * Builds the runtime model around one already-resolved execution.
 *
 * Production always reaches this through `Cli.execution`, which re-derives the executable, its
 * arguments, and the approval policy from machine-local settings. Tests use the same path with a
 * controlled executable, so nothing about the route is exercised differently there.
 */
export function createModel(input: {
  readonly execution: Cli.Execution
  readonly providerID: string
  readonly model: string
  readonly cwd: string
  readonly processes: AppProcess.Interface
}): LanguageModel {
  const route = Route.make({
    id: `cli-${input.execution.id}`,
    provider: input.providerID,
    protocol: protocol(family(input.execution), input.execution.output),
    // The CLI is local: there is no URL, no header auth, and no HTTP response to frame.
    endpoint: Endpoint.path(""),
    auth: Auth.none,
    transport: transport({ execution: input.execution, cwd: input.cwd, processes: input.processes }),
  })
  return LanguageModel.make({ id: input.model, provider: input.providerID, route })
}

export interface Interface {
  /** Builds the runtime model for one catalog model that runs through a local CLI. */
  readonly model: (input: {
    readonly cli: string
    readonly providerID: string
    readonly model: string
  }) => Effect.Effect<LanguageModel, AIError>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/CliAgent") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const cli = yield* Cli.Service
    const processes = yield* AppProcess.Service
    const location = yield* Location.Service
    const approvals = yield* ProjectApproval.Service

    const model = Effect.fn("CliAgent.model")(function* (input: {
      readonly cli: string
      readonly providerID: string
      readonly model: string
    }) {
      // The owning project decides whether a process OpenBots cannot supervise may run here. A
      // project that does not deny it still gets an audit line rather than a false claim of
      // per-action approval.
      const policy = CriticalAction.externalCli(yield* approvals.get(location.project.id))
      if (policy.blocked)
        return yield* new AIError({ reason: new ProviderInternalError({ message: policy.message }) })
      yield* Effect.logDebug("external CLI actions are not mediated by project permissions", {
        projectID: location.project.id,
        cli: input.cli,
        providerID: input.providerID,
      })
      const execution = yield* cli.execution({ id: input.cli, model: input.model }).pipe(
        Effect.mapError(
          (error) => new AIError({ reason: new ProviderInternalError({ message: error.message }) }),
        ),
      )
      return createModel({
        execution,
        providerID: input.providerID,
        model: input.model,
        cwd: location.directory,
        processes,
      })
    })

    return Service.of({ model })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Cli.node, AppProcess.node, Location.node, ProjectApproval.node],
})
