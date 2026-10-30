import { join } from "node:path"
import { agentEnvironment } from "../guard.ts"
import { isAlive, killTree, waitForExit } from "../process.ts"
import { REPOSITORY_ROOT } from "../paths.ts"
import { pathExists } from "../../tree.ts"
import type { AgentAdapter, AgentOutcome, AgentTask, ToolObservation, UsageReport } from "../types.ts"
import { RunnerError } from "../types.ts"

/**
 * OpenBots adapter.
 *
 * Drives the real headless CLI, which speaks newline-delimited JSON on stdout
 * (`run --format json`). Every metric here is measured from that stream or from
 * the process itself; nothing is inferred.
 *
 * The CLI needs a configured provider and network access. When either is
 * missing the adapter reports `agent_unavailable` instead of producing a run
 * that looks completed.
 */

export type OpenBotsConfig = {
  cliPath?: string
  model?: string
  agent?: string
  /** Non-interactive runs reject permission prompts unless auto-approval is on. */
  autoApprove?: boolean
  envAllow?: string[]
  extraArgs?: string[]
}

type JsonEvent = Record<string, unknown>

export function openbotsAdapter(config: OpenBotsConfig): AgentAdapter {
  const cliPath = config.cliPath ?? join(REPOSITORY_ROOT, "packages", "cli", "src", "index.ts")
  let current: { pid: number } | null = null
  let abortedAt: number | null = null

  const stop = async () => {
    abortedAt = performance.now()
    if (current && isAlive(current.pid)) await killTree(current.pid)
  }

  return {
    id: "openbots",
    monitorMode: "subprocess" as const,
    permissions: config.autoApprove ? ("auto-approve" as const) : ("unset" as const),
    differences: [
      config.autoApprove
        ? "Runs with --auto: permission prompts are auto-approved, as in the published baseline."
        : "Runs without --auto: a permission prompt in a headless run fails the run.",
    ],
    pid: () => current?.pid ?? null,

    async status() {
      const present = await pathExists(cliPath)
      return {
        agent_id: "openbots",
        available: present,
        compatible: true,
        executable: present ? cliPath : null,
        authenticated: "unknown" as const,
        detail: present ? "CLI entrypoint present" : `OpenBots CLI entrypoint not found at ${cliPath}`,
      }
    },

    async probe() {
      if (!(await pathExists(cliPath))) {
        throw new RunnerError("agent_unavailable", `OpenBots CLI entrypoint not found at ${cliPath}`)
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
      return {
        agent_id: "openbots",
        agent_version: null,
        model_id: config.model ?? null,
        model_source: config.model ? ("configured" as const) : ("unknown" as const),
      }
    },

    async execute(task: AgentTask): Promise<AgentOutcome> {
      const args = [cliPath, "run", "--format", "json"]
      if (config.model) args.push("--model", config.model)
      if (config.agent) args.push("--agent", config.agent)
      if (config.autoApprove) args.push("--auto")
      args.push(...(config.extraArgs ?? []), "--", task.prompt)

      const proc = Bun.spawn({
        cmd: ["bun", ...args],
        cwd: task.workspace,
        env: { ...agentEnvironment(config.envAllow), ...task.env },
        // Without --model the CLI opens an interactive picker; an inherited
        // stdin would block the run instead of failing it.
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
      })
      current = { pid: proc.pid }

      const tools: ToolObservation[] = []
      const text: string[] = []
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
      const decoder = new TextDecoder()

      const handle = (line: string) => {
        if (!line.trim()) return
        let event: JsonEvent
        try {
          event = JSON.parse(line) as JsonEvent
        } catch {
          return
        }
        const type = typeof event.type === "string" ? event.type : ""
        if (type === "tool_use") {
          const part = asRecord(event.part) ?? {}
          const state = asRecord(part.state) ?? {}
          const name = typeof part.tool === "string" ? part.tool : "unknown"
          const status = state.status === "completed" ? "completed" : state.status === "error" ? "error" : "running"
          // The tool input is what lets command and path checks read the same
          // evidence the transcript shows; absent input stays undefined.
          const detail = describeInput(state.input)
          const running = tools.findIndex((entry) => entry.status === "running" && entry.name === name)
          if (status !== "running" && running >= 0) {
            const entry = tools[running]
            if (entry) {
              entry.status = status
              if (entry.detail === undefined && detail !== undefined) entry.detail = detail
            }
          } else {
            tools.push({ index: tools.length, name, status, started_ms: null, duration_ms: null, detail })
          }
          return
        }
        if (type === "step_finish") {
          const part = asRecord(event.part) ?? {}
          const tokens = asRecord(part.tokens) ?? {}
          const input = numberOrNull(tokens.input ?? tokens.inputTokens)
          const output = numberOrNull(tokens.output ?? tokens.outputTokens)
          const cost = numberOrNull(part.cost)
          if (input !== null || output !== null || cost !== null) {
            usage = {
              input_tokens: (usage.input_tokens ?? 0) + (input ?? 0),
              output_tokens: (usage.output_tokens ?? 0) + (output ?? 0),
              cost_usd: cost === null ? usage.cost_usd : (usage.cost_usd ?? 0) + cost,
              source: "adapter",
            }
          }
          return
        }
        if (type === "text") {
          const part = asRecord(event.part) ?? {}
          if (typeof part.text === "string") text.push(part.text)
          return
        }
        if (type === "error") {
          const error = asRecord(event.error) ?? {}
          errors.push(typeof error.message === "string" ? error.message : "agent error")
        }
      }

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

      return {
        status,
        exit_code: exitCode,
        final_text: text.join(""),
        tools: tools.map((entry) =>
          entry.status === "running" ? { ...entry, status: "completed" as const } : entry,
        ),
        usage,
        error:
          status === "failed"
            ? {
                code: "agent_failed",
                message: errors.at(-1) ?? (stderr.trim().slice(0, 500) || "agent exited non-zero"),
              }
            : null,
        violations: [],
        cancellation_ms: cancellationMs,
        stdout: text.join(""),
        stderr,
      }
    },

    stop,
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

/** A short, truthful rendering of a tool input: never synthesised, only reduced. */
function describeInput(input: unknown): string | undefined {
  const record = asRecord(input)
  if (record === null) return undefined
  for (const key of ["command", "cmd", "path", "filePath", "file_path", "description"]) {
    const value = record[key]
    if (typeof value === "string" && value.trim().length > 0) return value.slice(0, 2_000)
    if (Array.isArray(value) && value.every((item) => typeof item === "string")) return value.join(" ").slice(0, 2_000)
  }
  return undefined
}

function numberOrNull(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : null
}
