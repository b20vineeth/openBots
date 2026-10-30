import { asRecord, asString, cliAdapter, numberOrNull, parseJson } from "./cli.ts"
import type { CliConfig } from "./cli.ts"
import type { AgentAdapter } from "../types.ts"

/**
 * GitHub Copilot CLI.
 *
 * `copilot -p <prompt> --output-format json` prints JSONL, but GitHub documents
 * only that framing, not the event or field schema, and the CLI reports no
 * token counts or cost in that mode. The adapter therefore declares
 * `tool_observation: "none"` and `usage_reporting: false`, lifts only string
 * text the CLI actually emitted, and leaves every unreported metric `null`
 * rather than reconstructing it from an undocumented shape.
 *
 * Tool approval is only granted with `--allow-all-tools` when the caller asks
 * for `permissions: "bypass"`; the default run gets no approval flag.
 */

const AUTH_ENV = ["COPILOT_GITHUB_TOKEN", "GH_TOKEN", "GITHUB_TOKEN"]

export function copilotAdapter(config: CliConfig = {}): AgentAdapter {
  return cliAdapter(
    {
      id: "copilot",
      executables: ["copilot"],
      versionArgs: ["--version"],
      output: "jsonl",
      prompt: { flag: "-p" },
      env: AUTH_ENV,
      capabilities: {
        model_selection: true,
        tool_observation: "none",
        cancellation: "process-signal",
        usage_reporting: false,
        ask_user: false,
      },
      differences: [
        "Copilot's JSONL event schema is undocumented: tool calls and token usage are not captured, only the final text.",
      ],
      args: (config) => {
        const args = ["--output-format", "json"]
        if (config.model) args.push("--model", config.model)
        if (config.permissions === "bypass") args.push("--allow-all-tools")
        return args
      },
      async auth() {
        // No documented auth-status command; headless tokens are the only
        // signal available without starting a session.
        return AUTH_ENV.some((key) => (process.env[key] ?? "").length > 0) ? "yes" : "unknown"
      },
      parse(line, sink) {
        const event = parseJson(line)
        if (!event) {
          // Decoration around the JSON is kept as text, not discarded silently.
          const text = line.trim()
          if (text) sink.message(text)
          return
        }
        for (const record of [event, asRecord(event.data), asRecord(event.result)]) {
          if (!record) continue
          for (const key of ["content", "text", "message", "response", "output"]) {
            const text = asString(record[key])
            if (text) sink.message(text)
          }
          const usage = asRecord(record.usage)
          if (usage) {
            const input = numberOrNull(usage.input_tokens ?? usage.prompt_tokens)
            const output = numberOrNull(usage.output_tokens ?? usage.completion_tokens)
            if (input !== null || output !== null) sink.usage(input, output, null)
          }
        }
        if (asString(event.type) === "error") {
          sink.fail(asString(asRecord(event.error)?.message) ?? asString(event.message) ?? "copilot error")
        }
      },
    },
    config,
  )
}
