import { asRecord, asString, cliAdapter, contentBlocks, describeToolInput, numberOrNull, parseJson, runCaptured } from "./cli.ts"
import type { CliConfig } from "./cli.ts"
import type { AgentAdapter } from "../types.ts"

/**
 * Claude Code CLI.
 *
 * `claude -p <prompt> --output-format stream-json --verbose` is the documented
 * one-shot form; the prompt is a positional argument because `-p/--print` is a
 * flag, not an option with a value. `--verbose` is always passed: every
 * official stream-json example includes it, and current releases reject
 * `--print --output-format stream-json` without it.
 *
 * Tool permission prompts are only answered with `--permission-mode
 * bypassPermissions` when the caller asks for `permissions: "bypass"` — the
 * documented equivalent of `--dangerously-skip-permissions`.
 */

export function claudeAdapter(config: CliConfig = {}): AgentAdapter {
  return cliAdapter(
    {
      id: "claude",
      executables: ["claude"],
      versionArgs: ["--version"],
      output: "jsonl",
      env: ["ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN"],
      capabilities: {
        model_selection: true,
        tool_observation: "stream",
        cancellation: "process-signal",
        usage_reporting: true,
        ask_user: false,
      },
      differences: [
        "Usage and cost are the CLI's own estimates; subagent tokens appear in total_cost_usd but not in usage.",
      ],
      args: (config) => {
        const args = ["-p", "--output-format", "stream-json", "--verbose"]
        if (config.model) args.push("--model", config.model)
        if (config.permissions === "bypass") args.push("--permission-mode", "bypassPermissions")
        return args
      },
      async auth(executable) {
        // `claude auth status` exits 0 when signed in and 1 when not.
        const result = await runCaptured(executable, ["auth", "status"])
        if (result.code !== 0) return "no"
        const parsed = parseJson(result.stdout) ?? parseJson(result.stderr)
        return parsed?.authMethod === "none" ? "no" : "yes"
      },
      parse(line, sink) {
        const event = parseJson(line)
        if (!event) return
        const type = asString(event.type) ?? ""
        if (type === "assistant") {
          const message = asRecord(event.message)
          const inner = asRecord(message?.message) ?? message
          for (const block of contentBlocks(inner?.content)) {
            const kind = asString(block.type)
            if (kind === "text") {
              const text = asString(block.text)
              if (text) sink.message(text)
            }
            if (kind === "tool_use") sink.tool(asString(block.name) ?? "tool", "running", describeToolInput(block.input))
          }
          return
        }
        if (type === "user") {
          const message = asRecord(event.message)
          const inner = asRecord(message?.message) ?? message
          for (const block of contentBlocks(inner?.content)) {
            if (asString(block.type) === "tool_result") sink.result(block.is_error === true)
          }
          return
        }
        if (type === "system" && asString(event.subtype) === "api_retry") {
          const reason = asString(event.error)
          if (reason === "authentication_failed") sink.fail(`authentication_failed: ${reason}`)
          return
        }
        if (type === "result") {
          const usage = asRecord(event.usage)
          sink.totals(
            numberOrNull(usage?.input_tokens),
            numberOrNull(usage?.output_tokens),
            numberOrNull(event.total_cost_usd),
          )
          const subtype = asString(event.subtype)
          if (subtype && subtype !== "success") sink.fail(asString(event.result) ?? subtype)
        }
      },
    },
    config,
  )
}
