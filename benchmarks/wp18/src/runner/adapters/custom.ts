import { asRecord, asString, cliAdapter, numberOrNull, parseJson } from "./cli.ts"
import type { CliConfig, CliOutput } from "./cli.ts"
import type { AgentAdapter } from "../types.ts"
import { RunnerError } from "../types.ts"

/**
 * User-defined CLI adapter.
 *
 * The executable and its arguments are supplied literally — there is no shell
 * string anywhere, so quoting, pipes and redirection cannot appear by accident.
 * Running a user-chosen binary is an explicit act: without `consent: true` the
 * adapter refuses to exist, before anything is spawned.
 *
 * Output is one of three contracts the user chooses knowingly: plain text, one
 * JSON document, or JSONL whose `text`/`input_tokens`/`output_tokens`/`cost_usd`
 * fields are read when present. Anything absent stays `null`.
 */

export type CustomCliConfig = CliConfig & {
  id: string
  /** Literal argv; the prompt is appended or piped, never interpolated. */
  args: string[]
  promptDelivery: "argv" | "stdin"
  output: CliOutput
  /** Explicit consent to execute this binary. Required. */
  consent: boolean
}

export function customAdapter(config: CustomCliConfig): AgentAdapter {
  if (config.consent !== true) {
    throw new RunnerError(
      "consent_required",
      `refusing to run custom CLI ${config.id} without explicit consent`,
    )
  }
  if (!config.executable) throw new RunnerError("invalid_custom_cli", "a custom CLI needs an executable path")
  if (config.args.some((arg) => arg.length === 0)) {
    throw new RunnerError("invalid_custom_cli", "custom CLI arguments must not contain empty strings")
  }

  return cliAdapter(
    {
      id: config.id,
      executables: [config.executable],
      output: config.output,
      prompt: config.promptDelivery === "stdin" ? "stdin" : "append",
      capabilities: {
        model_selection: false,
        tool_observation: "none",
        cancellation: "process-signal",
        usage_reporting: config.output !== "text",
        ask_user: false,
      },
      differences: [
        `Custom CLI ${config.id}: capabilities, output format and prompt delivery are declared by the operator, not by a vendor.`,
      ],
      args: () => [...config.args],
      parse(text, sink) {
        if (config.output === "text" || config.output === "json") {
          const document = config.output === "json" ? parseJson(text.trim()) : null
          if (document) {
            const message = asString(document.text) ?? asString(document.response) ?? asString(document.content)
            if (message) sink.message(message)
            readUsage(document, sink)
            return
          }
          if (text.trim()) sink.message(text)
          return
        }
        const event = parseJson(text)
        if (!event) {
          if (text.trim()) sink.message(text)
          return
        }
        const message = asString(event.text) ?? asString(event.content) ?? asString(event.message)
        if (message) sink.message(message)
        readUsage(event, sink)
        const error = asRecord(event.error)
        if (error) sink.fail(asString(error.message) ?? "custom CLI error")
      },
    },
    { ...config, extraArgs: [...(config.extraArgs ?? [])] },
  )
}

function readUsage(document: Record<string, unknown>, sink: { usage(input: number | null, output: number | null, cost: number | null): void }) {
  const usage = asRecord(document.usage) ?? document
  const input = numberOrNull(usage.input_tokens)
  const output = numberOrNull(usage.output_tokens)
  const cost = numberOrNull(usage.cost_usd)
  if (input !== null || output !== null || cost !== null) sink.usage(input, output, cost)
}
