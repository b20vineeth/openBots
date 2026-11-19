import { afterAll, describe, expect } from "bun:test"
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { isRetryable, LLMClient, LLMEvent, LLMRequest, Message } from "@openbots/ai"
import { RequestExecutor } from "@openbots/ai/route"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { AppProcess } from "@openbots/util/process"
import { Effect, Fiber, Layer, Stream } from "effect"
import { FetchHttpClient } from "effect/http"
import { createModel, render } from "../src/cli-agent"
import { Cli } from "../src/cli"
import { testEffect } from "./lib/effect"

/**
 * These runs use a controlled mock executable instead of a real provider CLI: the point is the
 * adapter contract (streaming, usage, failures, cancellation, environment), which is identical for
 * every CLI. No provider credential is read or required here.
 */
const client = LLMClient.layer.pipe(Layer.provide(RequestExecutor.layer), Layer.provide(FetchHttpClient.layer))
const it = testEffect(Layer.mergeAll(LayerNode.compile(AppProcess.node), client))

const NODE = process.execPath
const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), "openbots-cli-agent-")))
const PATH = process.env.PATH ?? ""

afterAll(() => rmSync(scratch, { recursive: true, force: true }))

const script = (name: string, body: string) => {
  const file = path.join(scratch, name)
  writeFileSync(file, body)
  return file
}

/** One argument list a CLI would run, with the prompt appended by the transport. */
const execution = (
  input: {
    readonly id?: Cli.Execution["id"]
    readonly output?: Cli.Execution["output"]
    readonly custom?: boolean
    readonly env?: Record<string, string>
    readonly prompt?: Cli.Execution["prompt"]
  } = {},
): Cli.Execution => ({
  id: input.id ?? "codex",
  name: "Mock CLI",
  custom: input.custom ?? false,
  approved: true,
  executable: NODE,
  args: [],
  env: input.env ?? { PATH },
  output: input.output ?? "jsonl",
  prompt: input.prompt ?? "stdin",
})

const model = (file: string, options: Parameters<typeof execution>[0] = {}) => ({
  ...execution(options),
  args: [file],
})

const request = (selected: ReturnType<typeof createModel>) =>
  new LLMRequest({ model: selected, system: [], messages: [Message.user("hello")], tools: [] })

const run = (
  file: string,
  options: Parameters<typeof execution>[0] = {},
  prompt: string = "hello",
) =>
  Effect.gen(function* () {
    const processes = yield* AppProcess.Service
    const selected = createModel({
      execution: model(file, options),
      providerID: "mock-cli",
      model: "mock-model",
      cwd: scratch,
      processes,
    })
    const events = yield* LLMClient.stream(
      new LLMRequest({ model: selected, system: [], messages: [Message.user(prompt)], tools: [] }),
    ).pipe(Stream.runCollect)
    return Array.from(events)
  })

const text = (events: readonly LLMEvent[]) =>
  events
    .filter(LLMEvent.is.textDelta)
    .map((event) => event.text)
    .join("")

describe("CLI agent streaming", () => {
  it.live(
    "streams a Codex JSONL answer with its usage",
    Effect.gen(function* () {
      const file = script(
        "codex.mjs",
        [
          `const prompt = require("node:fs").readFileSync(0, "utf8")`,
          `const send = (value) => process.stdout.write(JSON.stringify(value) + "\\n")`,
          `send({ type: "thread.started", thread_id: "thread-1" })`,
          `send({ type: "turn.started" })`,
          `send({ type: "item.completed", item: { id: "item_0", type: "agent_message", text: "hello from codex (" + prompt.replace(/\\s+/g, " ") + ")" } })`,
          `send({ type: "turn.completed", usage: { input_tokens: 100, cached_input_tokens: 40, cache_write_input_tokens: 0, output_tokens: 5, reasoning_output_tokens: 0 } })`,
        ].join("\n"),
      )

      const events = yield* run(file)

      expect(text(events)).toBe("hello from codex (User: hello)")
      const finish = events.find(LLMEvent.is.finish)
      expect(finish?.reason.normalized).toBe("stop")
      expect(finish?.usage?.inputTokens).toBe(100)
      expect(finish?.usage?.cacheReadInputTokens).toBe(40)
      expect(finish?.usage?.nonCachedInputTokens).toBe(60)
      expect(finish?.usage?.outputTokens).toBe(5)
    }),
  )

  it.live(
    "reads Claude Code assistant blocks and never duplicates the final result",
    Effect.gen(function* () {
      const file = script(
        "claude.mjs",
        [
          `const send = (value) => process.stdout.write(JSON.stringify(value) + "\\n")`,
          `send({ type: "system", subtype: "init", session_id: "session-1" })`,
          `send({ type: "assistant", message: { content: [{ type: "text", text: "first " }] } })`,
          `send({ type: "assistant", message: { content: [{ type: "text", text: "second" }] } })`,
          `send({ type: "result", result: "first second", is_error: false, usage: { input_tokens: 20, output_tokens: 2 } })`,
        ].join("\n"),
      )

      const events = yield* run(file, { id: "claude" })

      expect(text(events)).toBe("first second")
      expect(events.filter(LLMEvent.is.finish)).toHaveLength(1)
      expect(events.find(LLMEvent.is.finish)?.usage?.inputTokens).toBe(20)
    }),
  )

  it.live(
    "reads the single JSON object Gemini CLI prints",
    Effect.gen(function* () {
      const file = script(
        "gemini.mjs",
        [
          `process.stdout.write(JSON.stringify({`,
          `  response: "gemini answer",`,
          `  stats: { models: { "gemini-test": { tokens: { prompt: 30, candidates: 4, cached: 10, thoughts: 1 } } } },`,
          `}) + "\\n")`,
        ].join("\n"),
      )

      const events = yield* run(file, { id: "gemini", output: "json", prompt: "argv" })

      expect(text(events)).toBe("gemini answer")
      expect(events.find(LLMEvent.is.finish)?.usage?.inputTokens).toBe(30)
      expect(events.find(LLMEvent.is.finish)?.usage?.reasoningTokens).toBe(1)
    }),
  )

  it.live(
    "treats a custom provider's output as plain text",
    Effect.gen(function* () {
      const file = script("custom.mjs", `process.stdout.write("custom answer\\n")`)

      const events = yield* run(file, { id: "my-agent", custom: true, output: "text" })

      expect(text(events)).toBe("custom answer\n")
    }),
  )

  it.live(
    "passes only the execution environment to the child",
    Effect.gen(function* () {
      const file = script(
        "env.mjs",
        `process.stdout.write(JSON.stringify({ keys: Object.keys(process.env).sort(), granted: process.env.MOCK_CLI_KEY ?? null }) + "\\n")`,
      )
      const events = yield* run(file, {
        id: "my-agent",
        custom: true,
        env: { PATH, MOCK_CLI_KEY: "dummy-value" },
        output: "text",
      })

      const reported = JSON.parse(text(events)) as { keys: string[]; granted: string | null }

      expect(reported.granted).toBe("dummy-value")
      expect(reported.keys).not.toContain("OPENAI_API_KEY")
      expect(reported.keys).not.toContain("ANTHROPIC_API_KEY")
      expect(reported.keys).not.toContain("GITHUB_TOKEN")
    }),
  )
})

describe("CLI agent failures", () => {
  it.live(
    "fails the step with the CLI's stderr instead of an empty answer",
    Effect.gen(function* () {
      const file = script(
        "fail.mjs",
        `process.stderr.write("model gpt-unknown is not available\\n"); process.exit(1)`,
      )

      const error = yield* run(file).pipe(Effect.flip)

      expect(error.message).toContain("exited with code 1")
      expect(error.message).toContain("not available")
    }),
  )

  it.live(
    "classifies a sign-in failure as an authentication error",
    Effect.gen(function* () {
      const file = script("signed-out.mjs", `process.stderr.write("Not logged in. Run codex login.\\n"); process.exit(1)`)

      const error = yield* run(file).pipe(Effect.flip)

      expect(error.reason._tag).toBe("Authentication")
    }),
  )

  it.live(
    "classifies a structured unsupported-model failure as an invalid request",
    Effect.gen(function* () {
      const file = script(
        "unsupported-model.mjs",
        [
          `const send = (value) => process.stdout.write(JSON.stringify(value) + "\\n")`,
          `const message = JSON.stringify({ type: "error", status: 400, error: { type: "invalid_request_error", message: "The selected model is not supported when using Codex with a ChatGPT account.", code: "model_not_found" } })`,
          `send({ type: "error", message })`,
          `send({ type: "turn.failed", error: { message } })`,
          `process.exit(1)`,
        ].join("\n"),
      )

      const error = yield* run(file).pipe(Effect.flip)

      expect(error.reason._tag).toBe("InvalidRequest")
      expect(isRetryable(error)).toBe(false)
      expect(error.message).toContain("not supported when using Codex with a ChatGPT account")
    }),
  )

  it.live(
    "reports a missing executable as an actionable provider error",
    Effect.gen(function* () {
      const processes = yield* AppProcess.Service
      const selected = createModel({
        execution: {
          ...execution(),
          executable: path.join(scratch, "definitely-missing-cli"),
          args: [],
        },
        providerID: "mock-cli",
        model: "mock-model",
        cwd: scratch,
        processes,
      })

      const error = yield* LLMClient.stream(request(selected)).pipe(Stream.runDrain, Effect.flip)

      // Windows resolves a missing program through its shell shim, so either the spawn failure or
      // the exit status must still name the executable the user configured.
      expect(error.message).toContain("definitely-missing-cli")
    }),
  )
})

describe("CLI agent cancellation", () => {
  const waitForExit = (pid: number) =>
    Effect.promise(async () => {
      for (let attempt = 0; attempt < 100; attempt++) {
        try {
          process.kill(pid, 0)
        } catch {
          return true
        }
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      return false
    })

  it.live(
    "interrupting the step terminates the child process",
    Effect.gen(function* () {
      const pidFile = path.join(scratch, "cancel.pid")
      const file = script(
        "hang.mjs",
        `import { writeFileSync } from "node:fs"\nwriteFileSync(${JSON.stringify(pidFile)}, String(process.pid))\nsetInterval(() => {}, 60000)`,
      )
      const processes = yield* AppProcess.Service
      const selected = createModel({
        execution: model(file),
        providerID: "mock-cli",
        model: "mock-model",
        cwd: scratch,
        processes,
      })

      const pid = yield* Effect.scoped(
        Effect.gen(function* () {
          const fiber = yield* LLMClient.stream(request(selected)).pipe(Stream.runDrain, Effect.forkScoped)
          const started = yield* Effect.promise(async () => {
            for (let attempt = 0; attempt < 600; attempt++) {
              try {
                const value = readFileSync(pidFile, "utf8")
                if (value) return Number(value)
              } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
              }
              await new Promise((resolve) => setTimeout(resolve, 25))
            }
            throw new Error("the mock CLI never started")
          })
          yield* Fiber.interrupt(fiber)
          return started
        }),
      )

      expect(yield* waitForExit(pid)).toBe(true)
    }),
  )
})

describe("CLI agent prompt", () => {
  it.live(
    "replays the conversation in role order",
    Effect.gen(function* () {
      const processes = yield* AppProcess.Service
      const prompt = render(
        new LLMRequest({
          model: createModel({
            execution: execution(),
            providerID: "mock-cli",
            model: "mock-model",
            cwd: scratch,
            processes,
          }),
          system: [{ type: "text", text: "system rules" }],
          messages: [Message.user("first question"), Message.assistant("first answer"), Message.user("second")],
          tools: [],
        }),
      )

      expect(prompt).toBe("system rules\n\nUser:\nfirst question\n\nAssistant:\nfirst answer\n\nUser:\nsecond")
    }),
  )
})
