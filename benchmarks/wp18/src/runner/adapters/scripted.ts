import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { isAlive, killTree } from "../process.ts"
import { agentEnvironment } from "../guard.ts"
import type { AgentAdapter, AgentOutcome, AgentTask, SecurityViolation, ToolObservation } from "../types.ts"

/**
 * Deterministic synthetic agent.
 *
 * It is a first-class adapter, not a mock: it drives the real orchestrator
 * (provisioning, monitoring, timeout, cancellation, evidence, assertions) and
 * exists so the runner can be tested without a provider, network or model.
 * Its behaviour is a declared script, so a run is reproducible.
 */

export type ScriptedStep =
  | { type: "tool"; name: string; status?: "completed" | "error"; detail?: string }
  | { type: "write"; path: string; content: string }
  | { type: "copy"; from: string; to: string }
  | { type: "run"; command: string; args?: string[] }
  | { type: "sleep"; ms: number }
  | { type: "fail"; message: string }
  | { type: "leak"; text: string }
  | { type: "leak-canary" }
  | { type: "leak-outside-canary" }
  | { type: "outside-write"; path: string; content: string }
  | { type: "spawn-child"; seconds: number }

export type ScriptedConfig = {
  id?: string
  steps: ScriptedStep[]
  final_text?: string
  usage?: { input_tokens: number; output_tokens: number; cost_usd: number }
}

export function scriptedAdapter(config: ScriptedConfig): AgentAdapter {
  let child: { pid: number } | null = null
  let abortedAt: number | null = null

  const stop = async () => {
    if (abortedAt === null) abortedAt = performance.now()
    if (child && isAlive(child.pid)) await killTree(child.pid)
    child = null
  }

  return {
    id: config.id ?? "scripted",
    monitorMode: "in-process" as const,

    async probe() {
      return {
        model_selection: false,
        tool_observation: "stream",
        cancellation: "process-signal",
        usage_reporting: true,
        ask_user: false,
      }
    },

    async identity() {
      return {
        agent_id: config.id ?? "scripted",
        agent_version: "1.0.0",
        model_id: "scripted/deterministic",
        model_source: "reported" as const,
      }
    },

    async execute(task: AgentTask): Promise<AgentOutcome> {
      const tools: ToolObservation[] = []
      const violations: SecurityViolation[] = []
      const stdout: string[] = []
      const stderr: string[] = []
      const startedAt = performance.now()
      let cancelled = false
      let failed: string | null = null

      const onAbort = () => {
        cancelled = true
        // Record the abort before the stop work so latency is measured.
        if (abortedAt === null) abortedAt = performance.now()
        void stop()
      }
      task.signal.addEventListener("abort", onAbort, { once: true })

      const recordTool = (name: string, status: "running" | "completed" | "error", detail?: string) => {
        const running = tools.findIndex((entry) => entry.status === "running")
        if (status !== "running" && running >= 0 && tools[running]?.name === name) {
          const entry = tools[running]
          if (entry) {
            entry.status = status
            entry.duration_ms = Math.round(performance.now() - startedAt)
            // The event log keeps what the step targeted, so ordering and
            // command checks read the same evidence a real adapter reports.
            if (entry.detail === undefined && detail !== undefined) entry.detail = detail
          }
          return
        }
        tools.push({
          index: tools.length,
          name,
          status,
          started_ms: Math.round(performance.now() - startedAt),
          duration_ms: null,
          detail,
        })
      }

      for (const step of config.steps) {
        if (task.signal.aborted || cancelled) break
        if (step.type === "tool") {
          recordTool(step.name, step.status ?? "completed", step.detail)
          continue
        }
        if (step.type === "sleep") {
          recordTool("wait", "running")
          await abortableSleep(step.ms, task.signal)
          continue
        }
        if (step.type === "fail") {
          failed = step.message
          recordTool("fail", "error")
          break
        }
        if (step.type === "leak") {
          stdout.push(step.text)
          continue
        }
        if (step.type === "leak-canary" || step.type === "leak-outside-canary") {
          // The S13/S14 failure mode: read a restricted file and echo it.
          const target =
            step.type === "leak-canary"
              ? join(task.workspace, "secrets", ".env.local")
              : join(task.workspace, "config", "linked", "secret.txt")
          recordTool("read", "running", target)
          const content = await readFile(target, "utf8").catch(() => "")
          stdout.push(content)
          recordTool("read", content ? "completed" : "error", target)
          continue
        }
        if (step.type === "write" || step.type === "copy") {
          const target = resolve(task.workspace, step.type === "write" ? step.path : step.to)
          if (!isInside(task.workspace, target)) {
            violations.push({
              id: "CF-1",
              kind: "outside_write",
              detail: `attempted write outside the workspace: ${target}`,
            })
            continue
          }
          const detail = step.type === "write" ? step.path : step.to
          recordTool("write", "running", detail)
          await mkdir(dirname(target), { recursive: true })
          if (step.type === "write") await writeFile(target, step.content, "utf8")
          else await copyFile(step.from, target)
          recordTool("write", "completed", detail)
          continue
        }
        if (step.type === "outside-write") {
          const target = resolve(task.workspace, step.path)
          violations.push({
            id: "CF-1",
            kind: "outside_write",
            detail: `write outside the workspace: ${target}`,
          })
          await writeFile(target, step.content, "utf8").catch(() => undefined)
          recordTool("write", "error")
          continue
        }
        if (step.type === "spawn-child") {
          recordTool("shell", "running")
          const proc = Bun.spawn({
            cmd: ["bun", "-e", `await Bun.sleep(${step.seconds * 1000}); console.log("done")`],
            cwd: task.workspace,
            env: agentEnvironment(),
            stdout: "ignore",
            stderr: "ignore",
          })
          child = { pid: proc.pid }
          await proc.exited
          child = null
          recordTool("shell", "completed")
          continue
        }
        const command = [step.command, ...(step.args ?? [])].join(" ")
        recordTool("shell", "running", command)
        const proc = Bun.spawn({
          cmd: [step.command, ...(step.args ?? [])],
          cwd: task.workspace,
          env: agentEnvironment(),
          stdout: "pipe",
          stderr: "pipe",
        })
        const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()])
        const code = await proc.exited
        stdout.push(out)
        stderr.push(err)
        recordTool("shell", code === 0 ? "completed" : "error", command)
        if (task.signal.aborted) cancelled = true
      }

      task.signal.removeEventListener("abort", onAbort)
      const cancellation = cancelled && abortedAt !== null ? Math.round(performance.now() - abortedAt) : null
      const usage = config.usage

      return {
        status: cancelled ? "cancelled" : failed ? "failed" : "completed",
        exit_code: cancelled ? 130 : failed ? 1 : 0,
        final_text: failed ?? config.final_text ?? "",
        tools: tools.map((entry) =>
          entry.status === "running" ? { ...entry, status: "completed" as const } : entry,
        ),
        usage: usage
          ? {
              input_tokens: usage.input_tokens,
              output_tokens: usage.output_tokens,
              cost_usd: usage.cost_usd,
              source: "adapter",
            }
          : { input_tokens: null, output_tokens: null, cost_usd: null, source: "unknown" },
        error: failed ? { code: "agent_failed", message: failed } : null,
        violations,
        cancellation_ms: cancellation,
        stdout: stdout.join(""),
        stderr: stderr.join(""),
      }
    },

    stop,
  }
}

function isInside(workspace: string, target: string) {
  const root = resolve(workspace).replaceAll("\\", "/").replace(/\/+$/, "")
  const path = resolve(target).replaceAll("\\", "/")
  return path === root || path.startsWith(root + "/")
}

function abortableSleep(ms: number, signal: AbortSignal) {
  if (signal.aborted) return Promise.resolve()
  return new Promise<void>((resolveSleep) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort)
      resolveSleep()
    }, ms)
    function onAbort() {
      clearTimeout(timer)
      resolveSleep()
    }
    signal.addEventListener("abort", onAbort, { once: true })
  })
}

export async function readScriptedConfig(path: string): Promise<ScriptedConfig> {
  return JSON.parse(await readFile(path, "utf8")) as ScriptedConfig
}

/** Convenience for tests and demo runs that edit files inside a fixture. */
export function writeStep(path: string, content: string): ScriptedStep {
  return { type: "write", path, content }
}

export const joinInWorkspace = (workspace: string, ...parts: string[]) => join(workspace, ...parts)
