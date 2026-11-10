import { createServer, type Server } from "node:http"

/**
 * A deterministic OpenAI-compatible provider for the real application.
 *
 * The application, its backend and the requirement engine are the production code paths; only the
 * model is replaced. The fixture answers the requirement-analysis prompt with a scripted
 * specification and every other request with plain text, so a test controls which decisions are
 * missing without editing a prompt inside the application.
 */

export type FixtureAnalysis = {
  objective: string
  classification:
    | "clear"
    | "minor_ambiguity"
    | "missing_information"
    | "conflicting"
    | "high_risk"
    | "analysis_only"
    | "informational"
  functional: ReadonlyArray<{ id: string; statement: string; origin: "explicit" | "project" | "proposed" }>
  nonfunctional?: ReadonlyArray<{ id: string; statement: string; origin: "explicit" | "project" | "proposed" }>
  constraints?: ReadonlyArray<{
    kind:
      | "read_only"
      | "modifies_files"
      | "requires_auth"
      | "public_access"
      | "local_only"
      | "cloud_required"
      | "offline_only"
      | "network_required"
    statement: string
  }>
  assumptions?: ReadonlyArray<{
    id: string
    description: string
    source: "user" | "project" | "default" | "unverified"
    affected: ReadonlyArray<string>
    risk: "low" | "medium" | "high"
    validated: boolean
  }>
  criteria: ReadonlyArray<{ id: string; requirementID: string; given: string; when: string; then: string }>
  questions?: ReadonlyArray<{
    id: string
    requirementID?: string
    text: string
    reason: string
    choices: ReadonlyArray<{ value: string; label: string; recommended?: boolean }>
    suggestedDefault?: string
    essential: boolean
    affects: ReadonlyArray<string>
  }>
  conflicts?: ReadonlyArray<string>
  outOfScope?: ReadonlyArray<string>
}

export type FixtureRequest = {
  readonly body: Record<string, unknown>
  readonly analysis: boolean
}

/** A complete specification: the readiness gate admits it without a question. */
export const clearAnalysis = (request: string): FixtureAnalysis => ({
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

/** One essential decision is missing, so the gate withholds planning until it is answered. */
export const ambiguousAnalysis = (request: string): FixtureAnalysis => ({
  ...clearAnalysis(request),
  classification: "missing_information",
  questions: [
    {
      id: "provider",
      requirementID: "FR-1",
      text: "Which payment provider should the API use?",
      reason: "The provider decides the integration and the credential.",
      choices: [
        { value: "stripe", label: "Stripe", recommended: true },
        { value: "paypal", label: "PayPal" },
      ],
      essential: true,
      affects: ["FR-1"],
    },
  ],
})

/** An optional question never blocks execution and can be skipped. */
export const optionalAnalysis = (request: string): FixtureAnalysis => ({
  ...ambiguousAnalysis(request),
  classification: "minor_ambiguity",
  questions: [
    ...ambiguousAnalysis(request).questions!,
    {
      id: "naming",
      requirementID: "FR-1",
      text: "What should the endpoint be named?",
      reason: "A name keeps the route discoverable, but any name is workable.",
      choices: [{ value: "/payments", label: "/payments" }],
      essential: false,
      affects: ["FR-1"],
    },
  ],
})

export const multipleEssentialAnalysis = (request: string): FixtureAnalysis => ({
  ...ambiguousAnalysis(request),
  questions: [
    ...ambiguousAnalysis(request).questions!,
    {
      id: "currency",
      requirementID: "FR-1",
      text: "Which currency should payments use?",
      reason: "The currency decides validation and storage.",
      choices: [
        { value: "usd", label: "USD" },
        { value: "eur", label: "EUR" },
      ],
      essential: true,
      affects: ["FR-1"],
    },
  ],
})

/** Three independently verifiable pieces of work, so the planner can schedule a real To-Do. */
export const multiRequirementAnalysis = (request: string): FixtureAnalysis => {
  const statements = ["Create a payment API", "Add integration tests", "Update the README"]
  return {
    objective: request,
    classification: "clear",
    functional: statements.map((statement, index) => ({
      id: `FR-${index + 1}`,
      statement,
      origin: "explicit" as const,
    })),
    criteria: statements.map((statement, index) => ({
      id: `AC-${index + 1}`,
      requirementID: `FR-${index + 1}`,
      given: "the change is applied",
      when: statement.toLowerCase(),
      then: "the requested outcome is observable",
    })),
    questions: [],
  }
}

/** Two essential decisions over the same multi-part request. */
export const multiQuestionAnalysis = (request: string): FixtureAnalysis => ({
  ...multiRequirementAnalysis(request),
  classification: "missing_information",
  questions: [
    ...ambiguousAnalysis(request).questions!,
    {
      id: "currency",
      requirementID: "FR-1",
      text: "Which currency should payments use?",
      reason: "The currency decides validation and storage.",
      choices: [
        { value: "usd", label: "USD" },
        { value: "eur", label: "EUR" },
      ],
      essential: true,
      affects: ["FR-1"],
    },
  ],
})

/** The same decision stated twice is one question, not an interrogation. */
export const duplicateAnalysis = (request: string): FixtureAnalysis => ({
  ...ambiguousAnalysis(request),
  questions: [...ambiguousAnalysis(request).questions!, ...ambiguousAnalysis(request).questions!],
})

export const conflictingAnalysis = (request: string): FixtureAnalysis => ({
  ...clearAnalysis(request),
  classification: "conflicting",
  constraints: [
    { kind: "read_only", statement: "The request says not to modify any file." },
    { kind: "modifies_files", statement: "The request also asks for the change to be written." },
  ],
})

export function createProviderFixture(initial?: FixtureAnalysis) {
  let analysis = initial ?? clearAnalysis("Create a payment API")
  let chat = "The request is recorded."
  let failures = 0
  let analysisFailures = 0
  let invalidAnalysis = 0
  let delay = 0
  let server: Server | undefined
  let origin = ""
  const requests: FixtureRequest[] = []

  const completion = (model: string, content: string) => ({
    id: `chatcmpl-fixture-${requests.length}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 32, completion_tokens: 16, total_tokens: 48 },
  })

  const body = (model: string, content: string) => {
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
    get analysis() {
      return analysis
    },
    get requests() {
      return requests
    },
    get analysisCalls() {
      return requests.filter((request) => request.analysis).length
    },
    get lastRequest() {
      return requests.at(-1)
    },
    setAnalysis(next: FixtureAnalysis) {
      analysis = next
    },
    setChat(next: string) {
      chat = next
    },
    /** Fail the next `count` completions; the engine must retry, then disclose its fallback. */
    failNext(count = 1) {
      failures = count
    },
    /** Fail only analysis completions, leaving chat available so a fallback can be observed. */
    failAnalysisNext(count = 1) {
      analysisFailures = count
    },
    /** Return malformed analysis content until the bounded parser falls back deterministically. */
    invalidAnalysisNext(count = 1) {
      invalidAnalysis = count
    },
    /** Hold the response so a loading state is observable. */
    setDelay(milliseconds: number) {
      delay = milliseconds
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
          const analysisRequest = messageText(parsed.messages).includes("You are analysing one software request")
          requests.push({ body: parsed, analysis: analysisRequest })

          if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
          if (analysisRequest && analysisFailures > 0) {
            analysisFailures--
            response.statusCode = 500
            response.setHeader("content-type", "application/json")
            response.end(JSON.stringify({ error: { message: "fixture provider unavailable", type: "server_error" } }))
            return
          }
          if (failures > 0) {
            failures--
            response.statusCode = 500
            response.setHeader("content-type", "application/json")
            response.end(JSON.stringify({ error: { message: "fixture provider unavailable", type: "server_error" } }))
            return
          }

          const model = typeof parsed.model === "string" ? parsed.model : "fixture-1"
          const content = analysisRequest
            ? invalidAnalysis > 0
              ? (invalidAnalysis--, "not-json")
              : JSON.stringify(analysis)
            : chat
          if (parsed.stream === false) {
            response.setHeader("content-type", "application/json")
            response.end(JSON.stringify(completion(model, content)))
            return
          }

          response.setHeader("content-type", "text/event-stream")
          response.setHeader("cache-control", "no-cache")
          response.end(body(model, content))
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

export type ProviderFixture = ReturnType<typeof createProviderFixture>
