import { agentEnvironment } from "../guard.ts"
import { isAlive, killTree, waitForExit } from "../process.ts"
import type { AgentAdapter, AgentOutcome, AgentTask, ToolObservation, UsageReport } from "../types.ts"
import { RunnerError } from "../types.ts"

/**
 * Codex CLI adapter.
 *
 * Drives `codex exec --json`, which emits JSONL items on stdout. Every metric
 * comes from that stream or from the process; nothing is inferred.
 *
 * Two configuration choices are deliberate and recorded in the run manifest:
 * `--dangerously-bypass-approvals-and-sandbox` because the sandboxed mode
 * rejects command execution on Windows, and because the OpenBots baseline ran
 * auto-approved without a sandbox either; `--ignore-user-config` and
 * `--ephemeral` so a developer's Codex config or leftover session cannot change
 * behaviour or record history.
 */

export type CodexConfig = {
  binary?: string
  model?: string
  sandbox?: string
  /** `bypass` (the default for parity with the OpenBots baseline) adds the skip-approvals flag. */
  permissions?: "default" | "bypass"
  extraArgs?: string[]
  envAllow?: string[]
}

const TOOL_ITEMS = new Set(["command_execution", "file_change", "mcp_tool_call", "web_search"])

export function codexAdapter(config: CodexConfig): AgentAdapter {
  const binary = config.binary ?? "codex"
  let current: { pid: number } | null = null
  let abortedAt: number | null = null

  const stop = async () => {
    abortedAt = performance.now()
    if (current && isAlive(current.pid)) await killTree(current.pid)
  }

  const bypass = config.sandbox === undefined && config.permissions !== "default"

  return {
    id: "codex",
    monitorMode: "subprocess" as const,
    permissions: bypass ? ("bypass" as const) : ("default" as const),
    differences: [
      bypass
        ? "Runs with --dangerously-bypass-approvals-and-sandbox: the sandboxed mode rejects command execution on Windows."
        : `Runs with --sandbox ${config.sandbox}, which may refuse command execution on Windows.`,
    ],
    pid: () => current?.pid ?? null,

    async status() {
      const executable = Bun.which(binary)
      if (!executable) {
        return {
          agent_id: "codex",
          available: false,
          compatible: true,
          executable: null,
          authenticated: "unknown" as const,
          detail: "codex binary not found on PATH",
        }
      }
      // Codex keeps its own login state; there is no documented status command.
      return {
        agent_id: "codex",
        available: true,
        compatible: true,
        executable,
        authenticated: "unknown" as const,
        detail: "installed; authentication not checked",
      }
    },

    async probe() {
      if (!Bun.which(binary)) {
        throw new RunnerError("agent_unavailable", `codex binary not found on PATH`)
      }
      const version = await Bun.spawn({ cmd: [binary, "--version"], stdout: "pipe", stderr: "pipe", stdin: "ignore" })
      const text = (await new Response(version.stdout).text()).trim()
      if ((await version.exited) !== 0) {
        throw new RunnerError("agent_unavailable", `codex --version failed: ${text.slice(0, 200)}`)
      }
      return {
        model_selection: true,
        tool_observation: "stream" as const,
        cancellation: "process-signal" as const,
        usage_reporting: true,
        ask_user: false,
      }
    },

    async identity() {
      const version = Bun.spawn({ cmd: [binary, "--version"], stdout: "pipe", stderr: "pipe", stdin: "ignore" })
      const text = (await new Response(version.stdout).text()).trim()
      await version.exited
      const reported = /(\d+\.\d+\.\d+)/.exec(text)?.[1] ?? null
      return {
        agent_id: "codex",
        agent_version: reported,
        model_id: config.model ?? null,
        model_source: config.model ? ("configured" as const) : ("unknown" as const),
      }
    },

    async execute(task: AgentTask): Promise<AgentOutcome> {
      const args = ["exec", "--json", "--ephemeral", "--ignore-user-config", "--skip-git-repo-check"]
      if (config.sandbox) args.push("--sandbox", config.sandbox)
      if (bypass) args.push("--dangerously-bypass-approvals-and-sandbox")
      if (config.model) args.push("--model", config.model)
      args.push(...(config.extraArgs ?? []), task.prompt)

      const proc = Bun.spawn({
        cmd: [binary, ...args],
        cwd: task.workspace,
        env: { ...agentEnvironment(config.envAllow), ...task.env },
        // Without closed stdin `codex exec` blocks reading additional input.
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
      })
      current = { pid: proc.pid }

      const tools: ToolObservation[] = []
      const messages: string[] = []
      const errors: string[] = []
      let usage: UsageReport = { input_tokens: null, output_tokens: null, cost_usd: null, source: "unknown" }
      let cancelled = false

      const onAbort = () => {
        cancelled = true
        void stop()
      }
      task.signal.addEventListener("abort", onAbort, { once: true })

      const stderrPromise = new Response(proc.stderr).text()
      let buffer = ""

      const handle = (line: string) => {
        if (!line.trim()) return
        let event: Record<string, unknown>
        try {
          event = JSON.parse(line) as Record<string, unknown>
        } catch {
          return
        }
        const type = typeof event.type === "string" ? event.type : ""
        const item = asRecord(event.item)
        if (item) {
          const itemType = typeof item.type === "string" ? item.type : ""
          if (TOOL_ITEMS.has(itemType)) {
            const name = itemType === "command_execution" ? "command" : itemType
            const completed = type === "item.completed"
            const running = tools.findIndex((entry) => entry.status === "running" && entry.name === name)
            if (completed && running >= 0) {
              const entry = tools[running]
              // Codex reports `failed` for any non-zero exit, including a grep
              // that simply found nothing; the metric is agent-reported and is
              // not comparable with another agent's tool-error definition.
              if (entry) entry.status = item.status === "failed" ? "error" : "completed"
            } else if (!completed) {
              tools.push({
                index: tools.length,
                name,
                status: "running",
                started_ms: null,
                duration_ms: null,
                detail: typeof item.command === "string" ? item.command.slice(0, 2_000) : undefined,
              })
            }
            return
          }
          if (itemType === "agent_message" && type === "item.completed" && typeof item.text === "string") {
            messages.push(item.text)
            return
          }
        }
        if (type === "turn.completed") {
          const reported = asRecord(event.usage)
          if (reported) {
            const input = numberOrNull(reported.input_tokens)
            const output = numberOrNull(reported.output_tokens)
            usage = {
              input_tokens: (usage.input_tokens ?? 0) + (input ?? 0),
              output_tokens: (usage.output_tokens ?? 0) + (output ?? 0),
              cost_usd: null,
              source: "adapter",
            }
          }
          return
        }
        if (type === "error" || type === "turn.failed") {
          const error = asRecord(event.error) ?? event
          errors.push(typeof error.message === "string" ? error.message : "codex error")
        }
      }

      const decoder = new TextDecoder()
      for await (const chunk of proc.stdout) {
        buffer += decoder.decode(chunk, { stream: true })
        const lines = buffer.split("\n")
        buffer = lines.pop() ?? ""
        for (const line of lines) handle(line)
      }
      handle(buffer)

      const exitCode = await proc.exited
      const stderr = await stderrPromise
      task.signal.removeEventListener("abort", onAbort)
      current = null

      const abortTime = abortedAt
      const cancellationMs =
        cancelled && abortTime !== null
          ? await waitForExit(proc.pid, 15_000).then((waited) => waited ?? Math.round(performance.now() - abortTime))
          : null

      const status = cancelled ? "cancelled" : exitCode === 0 ? "completed" : "failed"
      const finalText = messages.at(-1) ?? messages.join("\n")

      return {
        status,
        exit_code: exitCode,
        final_text: finalText,
        tools: tools.map((entry) => (entry.status === "running" ? { ...entry, status: "completed" as const } : entry)),
        usage,
        error:
          status === "failed"
            ? {
                code: "agent_failed",
                message: errors.at(-1) ?? (stderr.trim().slice(0, 500) || "codex exited non-zero"),
              }
            : null,
        violations: [],
        cancellation_ms: cancellationMs,
        stdout: messages.join("\n"),
        stderr,
      }
    },

    stop,
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function numberOrNull(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : null
}
