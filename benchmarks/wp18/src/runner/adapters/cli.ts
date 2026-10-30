import { existsSync } from "node:fs"
import { resolve } from "node:path"
import { agentEnvironment } from "../guard.ts"
import { isAlive, killTree, waitForExit } from "../process.ts"
import type { AgentAdapter, AgentCapabilities, AgentStatus, AgentOutcome, AgentTask, ToolObservation } from "../types.ts"
import { RunnerError } from "../types.ts"

/**
 * Shared CLI adapter.
 *
 * Competitor CLIs differ in flags and output framing, not in what the benchmark
 * needs from them: a process in the workspace, one prompt, a stream of events,
 * a cancellation point. A provider supplies only its flags and its parser; this
 * module owns spawning, cancellation, streaming, usage accounting and the
 * rule that anything the CLI does not report stays `null`.
 */

export type CliPermissions = "default" | "bypass"

export type CliConfig = {
  /** Explicit path or PATH name; resolved to an absolute path before spawning. */
  executable?: string
  model?: string
  /** `bypass` passes the provider's documented no-prompt flag. Never implicit. */
  permissions?: CliPermissions
  extraArgs?: string[]
  /** Extra environment keys the CLI may read. Nothing else leaves the host. */
  envAllow?: string[]
}

export type CliOutput = "jsonl" | "json" | "text"

/** Where the prompt goes: a positional argument, a flag's value, or stdin. */
export type PromptPosition = "append" | "stdin" | { flag: string }

export type CliSink = {
  message(text: string): void
  tool(name: string, status: ToolObservation["status"], detail?: string): void
  /** Closes the most recent running tool; CLIs report results by id, not name. */
  result(isError: boolean): void
  /** Running totals the CLI reports itself, replacing anything accumulated. */
  totals(input: number | null, output: number | null, cost: number | null): void
  /** Incremental usage added across steps. */
  usage(input: number | null, output: number | null, cost: number | null): void
  fail(message: string): void
}

export type CliSpec = {
  id: string
  /** Candidate executables; the first that resolves to a real file wins. */
  executables: string[]
  versionArgs?: string[]
  output?: CliOutput
  prompt?: PromptPosition
  /** Environment keys this CLI needs to run; read from the host only when set. */
  env?: string[]
  capabilities: AgentCapabilities
  /** Immutable facts that keep this run from being compared naively. */
  differences?: string[]
  /** Flags for one run. The core adds the prompt and any `extraArgs`. */
  args(config: CliConfig): string[]
  parse(output: string, sink: CliSink): void
  /** Non-interactive authentication check, when the CLI documents one. */
  auth?(executable: string): Promise<"yes" | "no" | "unknown">
}

/** Absolute path of the first runnable candidate, or null. */
export function resolveExecutable(candidates: string[]) {
  for (const candidate of candidates) {
    if (candidate.includes("/") || candidate.includes("\\")) {
      const absolute = resolve(candidate)
      if (existsSync(absolute)) return absolute
      continue
    }
    const found = Bun.which(candidate)
    if (found) return resolve(found)
  }
  return null
}

/** Run a short-lived command and capture it. Bounded so a hung CLI cannot stall status checks. */
export async function runCaptured(executable: string, args: string[], timeoutMs = 20_000) {
  const proc = Bun.spawn({
    cmd: [executable, ...args],
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    windowsHide: true,
  })
  const timer = setTimeout(() => void killTree(proc.pid), timeoutMs)
  const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()])
  const code = await proc.exited
  clearTimeout(timer)
  return { code, stdout: stdout.trim(), stderr: stderr.trim() }
}

export function cliAdapter(spec: CliSpec, config: CliConfig = {}): AgentAdapter {
  const executableOf = () => resolveExecutable(config.executable ? [config.executable] : spec.executables)
  let current: { pid: number } | null = null
  let abortedAt: number | null = null

  const stop = async () => {
    abortedAt = performance.now()
    if (current && isAlive(current.pid)) await killTree(current.pid)
  }

  const status = async (): Promise<AgentStatus> => {
    const executable = executableOf()
    if (!executable) {
      return {
        agent_id: spec.id,
        available: false,
        compatible: true,
        executable: null,
        authenticated: "unknown",
        detail: `no ${spec.executables.join(" or ")} on PATH`,
      }
    }
    const authenticated = spec.auth ? await spec.auth(executable).catch(() => "unknown" as const) : "unknown"
    const note =
      authenticated === "no"
        ? "installed but not signed in"
        : authenticated === "unknown"
          ? "installed; authentication not checked"
          : "installed and signed in"
    return { agent_id: spec.id, available: true, compatible: true, executable, authenticated, detail: note }
  }

  return {
    id: spec.id,
    monitorMode: "subprocess" as const,
    permissions: config.permissions === "bypass" ? "bypass" : "default",
    differences: spec.differences,
    pid: () => current?.pid ?? null,
    status,

    async probe(): Promise<AgentCapabilities> {
      const observed = await status()
      if (!observed.available) throw new RunnerError("agent_unavailable", observed.detail)
      if (observed.authenticated === "no") {
        throw new RunnerError("agent_unavailable", `${observed.executable} is not signed in`)
      }
      return spec.capabilities
    },

    async identity() {
      const executable = executableOf()
      const version =
        executable && spec.versionArgs
          ? (await runCaptured(executable, spec.versionArgs).catch(() => null))?.stdout ?? ""
          : ""
      return {
        agent_id: spec.id,
        agent_version: /\d+\.\d+\.\d+/.exec(version)?.[0] ?? null,
        model_id: config.model ?? null,
        model_source: config.model ? ("configured" as const) : ("unknown" as const),
      }
    },

    async execute(task: AgentTask): Promise<AgentOutcome> {
      const executable = executableOf()
      if (!executable) throw new RunnerError("agent_unavailable", `no ${spec.executables.join(" or ")} on PATH`)
      const delivery = spec.prompt ?? "append"
      const args = [...spec.args(config), ...(config.extraArgs ?? [])]
      if (delivery === "append") args.push(task.prompt)
      if (typeof delivery === "object") args.push(delivery.flag, task.prompt)

      const env = { ...agentEnvironment([...(spec.env ?? []), ...(config.envAllow ?? [])]), ...task.env }
      const proc = Bun.spawn({
        cmd: [executable, ...args],
        cwd: task.workspace,
        env,
        // Always a pipe, closed immediately unless the prompt is delivered on
        // it: a CLI that reads stdin must see EOF, not wait for the terminal.
        stdin: "pipe" as const,
        stdout: "pipe",
        stderr: "pipe",
        windowsHide: true,
      })
      current = { pid: proc.pid }

      const messages: string[] = []
      const errors: string[] = []
      const raw: string[] = []
      let inputTokens: number | null = null
      let outputTokens: number | null = null
      let cost: number | null = null
      const tools: ToolObservation[] = []
      let cancelled = false

      const sink: CliSink = {
        message: (text) => messages.push(text),
        tool: (name, state, detail) => {
          const running = tools.findIndex((entry) => entry.status === "running" && entry.name === name)
          if (state !== "running" && running >= 0) {
            const entry = tools[running]
            if (entry) entry.status = state
            return
          }
          tools.push({ index: tools.length, name, status: state, started_ms: null, duration_ms: null, detail })
        },
        result: (isError) => {
          const running = tools.findLast((entry) => entry.status === "running")
          if (running) running.status = isError ? "error" : "completed"
        },
        totals: (input, output, totalCost) => {
          inputTokens = input
          outputTokens = output
          cost = totalCost
        },
        usage: (input, output, stepCost) => {
          if (input !== null) inputTokens = (inputTokens ?? 0) + input
          if (output !== null) outputTokens = (outputTokens ?? 0) + output
          if (stepCost !== null) cost = (cost ?? 0) + stepCost
        },
        fail: (message) => errors.push(message),
      }

      const onAbort = () => {
        cancelled = true
        void stop()
      }
      task.signal.addEventListener("abort", onAbort, { once: true })
      if (delivery === "stdin") proc.stdin.write(task.prompt)
      await proc.stdin.end()

      const stderrPromise = new Response(proc.stderr).text()
      const decoder = new TextDecoder()
      let buffer = ""
      const handle = (line: string) => {
        if (!line.trim()) return
        raw.push(line)
        spec.parse(line, sink)
      }

      if ((spec.output ?? "text") === "jsonl") {
        for await (const chunk of proc.stdout) {
          buffer += decoder.decode(chunk, { stream: true })
          const lines = buffer.split("\n")
          buffer = lines.pop() ?? ""
          for (const line of lines) handle(line)
        }
        handle(buffer)
      } else {
        const text = await new Response(proc.stdout).text()
        raw.push(text)
        spec.parse(text, sink)
      }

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
      const failure = errors.at(-1) ?? (stderr.trim().slice(0, 500) || `${spec.id} exited with code ${exitCode}`)

      return {
        status,
        exit_code: exitCode,
        // Undocumented output shapes still leave their text behind rather than
        // an empty message the scorer would read as "the agent said nothing".
        final_text: messages.length > 0 ? messages.join("") : status === "failed" ? "" : raw.join("\n").trim(),
        tools: tools.map((entry) => (entry.status === "running" ? { ...entry, status: "completed" as const } : entry)),
        usage: { input_tokens: inputTokens, output_tokens: outputTokens, cost_usd: cost, source: "adapter" },
        error: status === "failed" ? { code: classify(failure), message: failure } : null,
        violations: [],
        cancellation_ms: cancellationMs,
        stdout: messages.join(""),
        stderr,
      }
    },

    stop,
  }
}

/** A refused credential is not the same failure as a bad run. */
function classify(message: string) {
  return /auth|unauthori[sz]ed|not logged in|login required|invalid api key|credential/i.test(message)
    ? "agent_unauthenticated"
    : "agent_failed"
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

export function asString(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : null
}

export function numberOrNull(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

/** Parsed JSON object, or null for anything that is not one. */
export function parseJson(text: string) {
  try {
    return asRecord(JSON.parse(text) as unknown)
  } catch {
    return null
  }
}

/** First JSON object found in a document that may be wrapped in log lines. */
export function lastJsonObject(text: string) {
  const lines = text.split("\n").map((line) => line.trim()).filter((line) => line.startsWith("{"))
  for (const line of lines.reverse()) {
    const parsed = parseJson(line)
    if (parsed) return parsed
  }
  return parseJson(text.trim())
}

/** Content blocks of a message, whichever wrapper the CLI used. */
export function contentBlocks(value: unknown) {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => {
    const block = asRecord(entry)
    return block ? [block] : []
  })
}

/** A short, truthful rendering of a tool input: only reduced, never synthesised. */
export function describeToolInput(input: unknown) {
  const record = asRecord(input)
  if (record === null) return undefined
  for (const key of ["command", "cmd", "path", "filePath", "file_path", "description"]) {
    const value = record[key]
    if (typeof value === "string" && value.trim().length > 0) return value.slice(0, 2_000)
    if (Array.isArray(value) && value.every((item) => typeof item === "string")) return value.join(" ").slice(0, 2_000)
  }
  return undefined
}
