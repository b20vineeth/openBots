import { asRecord, asString, cliAdapter, lastJsonObject, numberOrNull } from "./cli.ts"
import type { CliConfig } from "./cli.ts"
import type { AgentAdapter } from "../types.ts"

/**
 * Gemini CLI.
 *
 * `gemini -p <prompt> --output-format json` returns one object with `response`,
 * `stats` and an optional `error`. `-p/--prompt` takes the prompt as its value,
 * so the prompt is placed by the core rather than appended.
 *
 * The CLI publishes no per-call tool stream in this format — `stats.tools`
 * aggregates calls by name — so tool observation is declared `final-only`
 * instead of being presented as a stream. No cost is reported, and token
 * counts come from `stats.models.*.tokens`.
 *
 * There is no `gemini auth status` command: credentials are cached from an
 * interactive login or supplied through the documented environment variables,
 * so authentication is `unknown` unless one of those variables is present.
 */

const AUTH_ENV = [
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "GOOGLE_APPLICATION_CREDENTIALS",
  "GOOGLE_GENAI_USE_VERTEXAI",
]

export function geminiAdapter(config: CliConfig = {}): AgentAdapter {
  return cliAdapter(
    {
      id: "gemini",
      executables: ["gemini"],
      versionArgs: ["--version"],
      output: "json",
      prompt: { flag: "-p" },
      env: AUTH_ENV,
      capabilities: {
        model_selection: true,
        tool_observation: "final-only",
        cancellation: "process-signal",
        usage_reporting: true,
        ask_user: false,
      },
      differences: [
        "Gemini's JSON mode reports aggregate tool statistics, not a per-call stream, so tool ordering is unavailable.",
        "No cost is reported; only prompt and candidate token counts.",
      ],
      args: (config) => {
        const args = ["--output-format", "json"]
        if (config.model) args.push("--model", config.model)
        if (config.permissions === "bypass") args.push("--approval-mode", "yolo")
        return args
      },
      async auth() {
        // Documented headless credentials; cached interactive logins are invisible here.
        return AUTH_ENV.some((key) => (process.env[key] ?? "").length > 0) ? "yes" : "unknown"
      },
      parse(text, sink) {
        const parsed = lastJsonObject(text)
        if (!parsed) return
        const response = asString(parsed.response)
        if (response) sink.message(response)
        const stats = asRecord(parsed.stats)
        const models = asRecord(stats?.models)
        if (models) {
          let input: number | null = null
          let output: number | null = null
          for (const entry of Object.values(models)) {
            const tokens = asRecord(asRecord(entry)?.tokens)
            input = (input ?? 0) + (numberOrNull(tokens?.prompt) ?? 0)
            output = (output ?? 0) + (numberOrNull(tokens?.candidates) ?? 0)
          }
          if (input !== null || output !== null) sink.totals(input, output, null)
        }
        const byName = asRecord(asRecord(stats?.tools)?.byName)
        for (const [name, entry] of Object.entries(byName ?? {})) {
          const calls = numberOrNull(asRecord(entry)?.count) ?? 0
          const failures = numberOrNull(asRecord(entry)?.fail) ?? 0
          sink.tool(name, failures > 0 && failures === calls ? "error" : "completed", `${calls} call(s), ${failures} failed`)
        }
        const error = asRecord(parsed.error)
        if (error) sink.fail(`${asString(error.type) ?? "error"}: ${asString(error.message) ?? "gemini failed"}`)
      },
    },
    config,
  )
}
