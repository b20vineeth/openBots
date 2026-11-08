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
  let chat = "Recorded."
  let server: Server | undefined
  let origin = ""
  const requests: FixtureRequest[] = []

  const completion = (model: string) => ({
    id: `chatcmpl-fixture-${requests.length}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message: { role: "assistant", content: chat }, finish_reason: "stop" }],
    usage: { prompt_tokens: 32, completion_tokens: 16, total_tokens: 48 },
  })

  const stream = (model: string, content: string) => {
    const head = JSON.stringify({
      id: `chatcmpl-fixture-${requests.length}`,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [{ index: 0, delta: { role: "assistant", content }, finish_reason: null }],
    })
    const tail = JSON.stringify({
      id: `chatcmpl-fixture-${requests.length}`,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      usage: { prompt_tokens: 32, completion_tokens: 16, total_tokens: 48 },
    })

    return `data: ${head}\n\ndata: ${tail}\n\ndata: [DONE]\n\n`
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
          requests.push({ body: parsed, analysis: analysisRequest, proposal: proposalRequest })

          const model = typeof parsed.model === "string" ? parsed.model : "fixture-1"
          const content = analysisRequest
            ? analysis(analysisOf(requestText))
            : proposalRequest
              ? proposal(analysisOf(requestText))
              : chat
          if (parsed.stream === false) {
            response.setHeader("content-type", "application/json")
            response.end(JSON.stringify(completion(model)))
            return
          }

          response.setHeader("content-type", "text/event-stream")
          response.setHeader("cache-control", "no-cache")
          response.end(stream(model, content))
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

function analysisOf(request: string) {
  const match = request.match(/<request>\n([\s\S]*?)\n<\/request>/)
  return (match?.[1] ?? request).trim()
}
