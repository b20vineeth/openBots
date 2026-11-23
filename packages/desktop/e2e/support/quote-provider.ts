import { createServer, type Server } from "node:http"

/**
 * A deterministic OpenAI-compatible provider for quote scenarios.
 *
 * Every request is recorded so a scenario can assert what the model actually received, while the
 * requirement analysis the application runs before work answers with a complete specification.
 */

export type FixtureRequest = {
  readonly body: Record<string, unknown>
  readonly analysis: boolean
  /** A task-proposal request: the application asking for a structured plan of the request. */
  readonly proposal: boolean
}

const analysis = (request: string) =>
  JSON.stringify({
    objective: request,
    classification: "clear",
    functional: [{ id: "FR-1", statement: request, origin: "explicit" }],
    criteria: [
      {
        id: "AC-1",
        requirementID: "FR-1",
        given: "the request is executed",
        when: "the change is applied",
        then: "the requested behaviour is observable",
      },
    ],
    questions: [],
  })

/**
 * The task proposal the model returns for the deterministic Employee REST API scenario, and an empty
 * list for anything else, so unrelated suites keep their single-agent behaviour.
 */
const proposal = (request: string) =>
  JSON.stringify({
    tasks: /Employee REST API|Java 17/i.test(request)
      ? [
          { description: "Scaffold the Spring Boot 3 project on Java 17", type: "implementation" },
          { description: "Implement the Employee CRUD REST endpoints", type: "implementation", dependsOn: [0] },
          { description: "Add MockMvc integration tests for the endpoints", type: "verification", dependsOn: [1] },
          { description: "Document the endpoints in the README", type: "documentation" },
        ]
      : [],
  })

export function createProviderFixture() {
  let chat = [
    "I'll implement the Employee REST API with Java 17 and Spring Boot.",
    "",
    "1. Inspect the existing project layout.",
    "2. Add the controller and service layers.",
    "3. Run the tests and report the results.",
  ].join("\n")
  let script: readonly Step[] = []
  let step = 0
  let server: Server | undefined
  let origin = ""
  const requests: FixtureRequest[] = []
  // A held reply keeps the running turn open so a scenario can queue prompts behind it.
  let gate: Promise<void> | undefined
  let openGate: (() => void) | undefined

  const completion = (model: string, calls?: Step["toolCalls"]) => ({
    id: `chatcmpl-fixture-${requests.length}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [
      calls === undefined
        ? { index: 0, message: { role: "assistant", content: chat }, finish_reason: "stop" }
        : {
            index: 0,
            message: {
              role: "assistant",
              content: null,
              tool_calls: calls.map((call, index) => ({
                id: `call_${index + 1}`,
                type: "function",
                function: { name: call.name, arguments: JSON.stringify(call.args) },
              })),
            },
            finish_reason: "tool_calls",
          },
    ],
    usage: { prompt_tokens: 32, completion_tokens: 16, total_tokens: 48 },
  })

  const stream = (model: string, content: string, calls?: Step["toolCalls"]) => {
    const chunk = (delta: Record<string, unknown>, finish: string | null) =>
      JSON.stringify({
        id: `chatcmpl-fixture-${requests.length}`,
        object: "chat.completion.chunk",
        created: Math.floor(Date.now() / 1000),
        model,
        choices: [{ index: 0, delta, finish_reason: finish }],
      })
    const head = chunk(calls === undefined ? { role: "assistant", content } : { role: "assistant" }, null)
    // OpenAI streams one tool call per delta; the provider reassembles them by index.
    const tool = (calls ?? []).map((call, index) =>
      chunk(
        {
          tool_calls: [
            {
              index,
              id: `call_${index + 1}`,
              type: "function",
              function: { name: call.name, arguments: JSON.stringify(call.args) },
            },
          ],
        },
        null,
      ),
    )
    const tail = JSON.stringify({
      id: `chatcmpl-fixture-${requests.length}`,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [{ index: 0, delta: {}, finish_reason: calls === undefined ? "stop" : "tool_calls" }],
      usage: { prompt_tokens: 32, completion_tokens: 16, total_tokens: 48 },
    })

    // SSE events are separated by a blank line; merging them would deliver one malformed event.
    return [...[head, ...tool, tail, "[DONE]"].map((entry) => `data: ${entry}`), "", ""].join("\n\n")
  }

  const messageText = (messages: unknown) =>
    Array.isArray(messages)
      ? messages
          .flatMap((message) => {
            if (typeof message !== "object" || message === null) return []
            const content = (message as { content?: unknown }).content
            if (typeof content === "string") return [content]
            if (!Array.isArray(content)) return []
            return content.flatMap((part) =>
              typeof part === "object" && part !== null && typeof (part as { text?: unknown }).text === "string"
                ? [(part as { text: string }).text]
                : [],
            )
          })
          .join("\n")
      : ""

  const fixture = {
    get requests() {
      return requests
    },
    get reply() {
      return chat
    },
    setChat(next: string) {
      chat = next
    },
    /** Scripts what the model asks to run, one step per chat request; each step runs once. */
    setScript(next: readonly Step[]) {
      script = next
      step = 0
    },
    /** Holds every assistant reply open until `releaseChat`, keeping the turn running. */
    holdChat() {
      if (gate !== undefined) return
      gate = new Promise<void>((resolve) => {
        openGate = resolve
      })
    },
    releaseChat() {
      openGate?.()
      gate = undefined
      openGate = undefined
    },
    /** The joined message text of every chat request received so far, excluding planning calls. */
    chatTexts() {
      return requests
        .filter((request) => !request.analysis && !request.proposal)
        .map((request) => messageText(request.body.messages))
    },
    url() {
      if (!origin) throw new Error("The provider fixture is not running")
      return origin
    },
    async start() {
      if (server !== undefined) return fixture
      server = createServer(async (request, response) => {
        try {
          const url = new URL(request.url ?? "/", "http://127.0.0.1")
          if (request.method !== "POST" || !url.pathname.endsWith("/chat/completions")) {
            response.statusCode = 404
            response.end("not found")
            return
          }

          const chunks: Buffer[] = []
          for await (const chunk of request) chunks.push(Buffer.from(chunk))
          const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<string, unknown>
          const requestText = messageText(parsed.messages)
          const analysisRequest = requestText.includes("You are analysing one software request before any work starts.")
          const proposalRequest = requestText.includes(
            "You are decomposing one software request into the tasks that carry it out.",
          )
          const titleRequest = requestText.includes("Reply with only the title.")
          requests.push({ body: parsed, analysis: analysisRequest, proposal: proposalRequest })
          // Diagnostics for a stuck turn: the count and kind of requests show whether the failure is
          // upstream of the model call or in what it answered, and `tools`/`step` show whether a
          // scripted step could reach this request at all.
          console.log(
            `[e2e-fixture] request ${requests.length} kind=${analysisRequest ? "analysis" : proposalRequest ? "proposal" : titleRequest ? "title" : "chat"} model=${String(parsed.model)} stream=${parsed.stream !== false} tools=${Array.isArray(parsed.tools) ? parsed.tools.length : 0} step=${step}`,
          )
          // Only the assistant turn waits; analysis and plan proposals stay responsive so the request
          // is admitted and its plan can be proposed while the reply is held.
          if (!analysisRequest && !proposalRequest && gate !== undefined) await gate

          const model = typeof parsed.model === "string" ? parsed.model : "fixture-1"
          const content = analysisRequest
            ? analysis(analysisOf(requestText))
            : proposalRequest
              ? proposal(analysisOf(requestText))
              : titleRequest
                ? titleOf(requestText)
                : chat
          // Only a chat that advertises tools can run one. Title and other auxiliary requests omit
          // them, so a scripted step is never consumed by a call the tools cannot reach.
          const call = Array.isArray(parsed.tools) && parsed.tools.length > 0 ? script[step++] : undefined
          const calls = call?.toolCalls
          if (parsed.stream === false) {
            response.setHeader("content-type", "application/json")
            response.end(JSON.stringify(completion(model, calls)))
            return
          }

          response.setHeader("content-type", "text/event-stream")
          response.setHeader("cache-control", "no-cache")
          response.end(stream(model, content, calls))
        } catch (error) {
          response.statusCode = 500
          response.end(error instanceof Error ? error.message : String(error))
        }
      })

      await new Promise<void>((resolve, reject) => {
        server!.once("error", reject)
        server!.listen(0, "127.0.0.1", resolve)
      })
      const address = server.address()
      if (address === null || typeof address === "string") throw new Error("The provider fixture did not bind")
      origin = `http://127.0.0.1:${address.port}`
      return fixture
    },
    stop() {
      server?.close()
      server = undefined
    },
  }

  return fixture
}

export type QuoteProvider = ReturnType<typeof createProviderFixture>

export type Step = {
  /** Real tool calls the model asks for on this turn; the next request sees their results. */
  readonly toolCalls?: ReadonlyArray<{ readonly name: string; readonly args: Record<string, unknown> }>
}

function analysisOf(request: string) {
  const match = request.match(/<request>\n([\s\S]*?)\n<\/request>/)
  return (match?.[1] ?? request).trim()
}

/** A short conversation name for title-generation calls, never the assistant reply. */
function titleOf(request: string) {
  const message = request.match(/<message>\n([\s\S]*?)\n<\/message>/)?.[1] ?? request
  const line = message.split("\n").find((entry) => entry.trim())?.trim() ?? "New chat"
  return line.replace(/^I'll implement (the )?/i, "").replace(/\s+with .*$/i, "").slice(0, 100)
}
