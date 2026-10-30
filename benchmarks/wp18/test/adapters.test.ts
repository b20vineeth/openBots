import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { claudeAdapter } from "../src/runner/adapters/claude.ts"
import { copilotAdapter } from "../src/runner/adapters/copilot.ts"
import { customAdapter } from "../src/runner/adapters/custom.ts"
import { geminiAdapter } from "../src/runner/adapters/gemini.ts"
import { providerAdapter, providerStatuses } from "../src/runner/providers.ts"
import { executeRun } from "../src/runner/runner.ts"
import { loadScenario } from "../src/runner/scenario.ts"
import type { AgentTask } from "../src/runner/types.ts"

/**
 * Stub CLIs, not mocked modules.
 *
 * Each provider is exercised as a real child process with real stdout framing,
 * real exit codes and real cancellation, so the adapter code that ships is the
 * code under test. Only the vendor is simulated.
 */

const ROOT = join(import.meta.dir, "..", ".work", "test-adapters")
const WORKSPACE = join(ROOT, "workspace")

async function stub(name: string, source: string) {
  const dir = join(ROOT, name)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, `${name}.ts`), source, "utf8")
  // A Windows command shim runs through cmd.exe; POSIX uses a small script.
  if (process.platform === "win32") {
    const path = join(dir, `${name}.cmd`)
    await writeFile(path, `@echo off\r\nbun "%~dp0${name}.ts" %*\r\n`, "utf8")
    return path
  }
  const path = join(dir, name)
  await writeFile(path, `#!/bin/sh\nexec bun "$(dirname "$0")/${name}.ts" "$@"\n`, { mode: 0o755 })
  return path
}

const CLAUDE = `
const args = process.argv.slice(2)
const mode = process.env.FAKE_MODE ?? "ok"
const emit = (event: unknown) => process.stdout.write(JSON.stringify(event) + "\\n")
if (args.includes("--version")) { console.log("1.2.3 (Claude Code)"); process.exit(0) }
if (args[0] === "auth") {
  // A file, not an env var: an auth probe inherits the host environment as Bun
  // captured it at startup, so a value the test sets later never arrives.
  if (await Bun.file(new URL("./signed-out", import.meta.url)).exists()) {
    console.log(JSON.stringify({ authMethod: "none" }))
    process.exit(1)
  }
  console.log(JSON.stringify({ authMethod: "claude.ai" }))
  process.exit(0)
}
if (process.env.FAKE_ARGV_FILE) await Bun.write(process.env.FAKE_ARGV_FILE, JSON.stringify(args))
if (Number(process.env.FAKE_DELAY_MS ?? 0) > 0) await Bun.sleep(Number(process.env.FAKE_DELAY_MS))
if (mode === "garbage") { console.log("not json at all"); process.exit(0) }
if (mode === "crash") {
  emit({ type: "result", subtype: "error_during_execution", result: "model overloaded", usage: { input_tokens: 1, output_tokens: 1 } })
  process.exit(3)
}
if (mode === "unauth-run") {
  emit({ type: "system", subtype: "api_retry", error: "authentication_failed" })
  process.exit(1)
}
if (mode === "slow") { await Bun.sleep(60_000); process.exit(0) }
emit({ type: "system", subtype: "init", model: "claude-test" })
emit({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "mvn test" } }] } })
emit({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", is_error: false }] } })
emit({ type: "assistant", message: { content: [{ type: "text", text: "Fixed the rounding bug." }] } })
if (mode === "partial") {
  process.stdout.write('{"type":"assistant","message":{"content":[{"type":"text","text":"trunc')
  process.exit(0)
}
emit({ type: "result", subtype: "success", usage: { input_tokens: 120, output_tokens: 45 }, total_cost_usd: 0.0123 })
`

const GEMINI = `
const args = process.argv.slice(2)
if (args.includes("--version")) { console.log("0.11.0"); process.exit(0) }
if (process.env.FAKE_ARGV_FILE) await Bun.write(process.env.FAKE_ARGV_FILE, JSON.stringify(args))
process.stdout.write(JSON.stringify({
  response: "Gemini answer",
  stats: {
    models: { "gemini-2.5-pro": { tokens: { prompt: 90, candidates: 30, total: 120 } } },
    tools: { byName: { read_file: { count: 2, fail: 0 }, run_shell_command: { count: 1, fail: 1 } } },
  },
}) + "\\n")
`

const COPILOT = `
const args = process.argv.slice(2)
if (args.includes("--version")) { console.log("0.0.400"); process.exit(0) }
if (process.env.FAKE_ARGV_FILE) await Bun.write(process.env.FAKE_ARGV_FILE, JSON.stringify(args))
process.stdout.write(JSON.stringify({ type: "assistant.message", data: { content: "Copilot answer" } }) + "\\n")
process.stdout.write(JSON.stringify({ type: "result", data: {} }) + "\\n")
`

const CUSTOM = `
const mode = process.env.FAKE_MODE ?? "text"
if (mode === "stdin") {
  const input = await Bun.stdin.text()
  console.log("prompt=" + input.trim())
} else if (mode === "jsonl") {
  console.log(JSON.stringify({ text: "custom json", usage: { input_tokens: 5, output_tokens: 6, cost_usd: 0.5 } }))
} else {
  console.log("custom says hi " + (process.env.SECRET_SHOULD_NOT_LEAK ? "leak" : "absent"))
}
`

let claude = ""
let gemini = ""
let copilot = ""
let custom = ""

beforeAll(async () => {
  await mkdir(WORKSPACE, { recursive: true })
  claude = await stub("claude", CLAUDE)
  gemini = await stub("gemini", GEMINI)
  copilot = await stub("copilot", COPILOT)
  custom = await stub("custom", CUSTOM)
})

afterAll(async () => {
  await rm(ROOT, { recursive: true, force: true })
})

function task(prompt = "fix the failing test in pricing"): AgentTask {
  return { prompt, workspace: WORKSPACE, timeout_ms: 60_000, env: {}, signal: new AbortController().signal }
}

const fakeEnv = ["FAKE_MODE", "FAKE_ARGV_FILE", "FAKE_DELAY_MS"]

describe("detection and status", () => {
  test("reports an installed CLI with its absolute path and version", async () => {
    const adapter = claudeAdapter({ executable: claude })
    const status = await adapter.status?.()
    expect(status).toMatchObject({ agent_id: "claude", available: true, compatible: true, authenticated: "yes" })
    expect(status?.executable).toBe(claude)
    expect((await adapter.identity()).agent_version).toBe("1.2.3")
  })

  test("reports a signed-out CLI and refuses to probe it", async () => {
    const marker = join(ROOT, "claude", "signed-out")
    await writeFile(marker, "", "utf8")
    try {
      const adapter = claudeAdapter({ executable: claude })
      expect((await adapter.status?.())?.authenticated).toBe("no")
      await expect(adapter.probe()).rejects.toThrow("is not signed in")
    } finally {
      await rm(marker, { force: true })
    }
  })

  test("reports a missing executable instead of running", async () => {
    const adapter = claudeAdapter({ executable: join(ROOT, "missing", "claude") })
    expect(await adapter.status?.()).toMatchObject({ available: false, executable: null })
    await expect(adapter.probe()).rejects.toThrow("no claude")
  })

  test("declares Rovo Dev incompatible and never runs it", async () => {
    const adapter = providerAdapter("rovodev")
    const status = await adapter.status?.()
    expect(status?.compatible).toBe(false)
    expect(status?.detail).toMatch(/no machine-readable output|no acli or rovodev on PATH/)
    await expect(adapter.probe()).rejects.toThrow(status?.detail ?? "")
    await expect(adapter.execute(task())).rejects.toThrow("no machine-readable output")
  })

  test("every provider reports status without throwing when unconfigured", async () => {
    const statuses = await providerStatuses({ executable: undefined })
    expect(statuses.map((status) => status.agent_id)).toEqual([
      "scripted",
      "openbots",
      "codex",
      "claude",
      "gemini",
      "copilot",
      "rovodev",
      "custom",
    ])
    const custom = statuses.find((status) => status.agent_id === "custom")
    expect(custom).toMatchObject({ available: false, compatible: false })
    expect(custom?.detail).toContain("--cli-config")
  })
})

describe("prompt execution", () => {
  test("parses text, tool calls, usage and cost from the stream", async () => {
    const adapter = claudeAdapter({ executable: claude, envAllow: fakeEnv })
    const outcome = await adapter.execute(task())
    expect(outcome.status).toBe("completed")
    expect(outcome.exit_code).toBe(0)
    expect(outcome.final_text).toBe("Fixed the rounding bug.")
    expect(outcome.tools).toHaveLength(1)
    expect(outcome.tools[0]).toMatchObject({ name: "Bash", status: "completed", detail: "mvn test" })
    expect(outcome.usage).toEqual({ input_tokens: 120, output_tokens: 45, cost_usd: 0.0123, source: "adapter" })
    expect(outcome.cancellation_ms).toBeNull()
    expect(outcome.error).toBeNull()
  })

  test("passes the documented flags and the prompt as the last argument", async () => {
    const argvFile = join(ROOT, "argv-claude.json")
    const adapter = claudeAdapter({ executable: claude, envAllow: [...fakeEnv], model: "claude-sonnet-4" })
    process.env.FAKE_ARGV_FILE = argvFile
    try {
      await adapter.execute(task("do the thing"))
    } finally {
      delete process.env.FAKE_ARGV_FILE
    }
    const args = (await Bun.file(argvFile).json()) as string[]
    expect(args.slice(0, 3)).toEqual(["-p", "--output-format", "stream-json"])
    expect(args).toContain("--verbose")
    expect(args).toContain("--model")
    expect(args.at(-1)).toBe("do the thing")
    expect(args).not.toContain("--permission-mode")
  })

  test("adds the provider's no-prompt flag only when asked", async () => {
    const argvFile = join(ROOT, "argv-bypass.json")
    process.env.FAKE_ARGV_FILE = argvFile
    try {
      const adapter = claudeAdapter({ executable: claude, envAllow: [...fakeEnv], permissions: "bypass" })
      expect(adapter.permissions).toBe("bypass")
      await adapter.execute(task())
    } finally {
      delete process.env.FAKE_ARGV_FILE
    }
    const args = (await Bun.file(argvFile).json()) as string[]
    expect(args).toContain("--permission-mode")
    expect(args[args.indexOf("--permission-mode") + 1]).toBe("bypassPermissions")
  })

  test("keeps a complete line when the stream is cut mid-record", async () => {
    process.env.FAKE_MODE = "partial"
    try {
      const outcome = await claudeAdapter({ executable: claude, envAllow: fakeEnv }).execute(task())
      expect(outcome.status).toBe("completed")
      expect(outcome.final_text).toBe("Fixed the rounding bug.")
    } finally {
      delete process.env.FAKE_MODE
    }
  })

  test("does not fail on output it cannot parse", async () => {
    process.env.FAKE_MODE = "garbage"
    try {
      const outcome = await claudeAdapter({ executable: claude, envAllow: fakeEnv }).execute(task())
      expect(outcome.status).toBe("completed")
      expect(outcome.tools).toEqual([])
      // The CLI's actual bytes stay available rather than being dropped.
      expect(outcome.final_text).toContain("not json at all")
    } finally {
      delete process.env.FAKE_MODE
    }
  })

  test("classifies a crash and an auth refusal differently", async () => {
    process.env.FAKE_MODE = "crash"
    try {
      const crashed = await claudeAdapter({ executable: claude, envAllow: fakeEnv }).execute(task())
      expect(crashed.status).toBe("failed")
      expect(crashed.exit_code).toBe(3)
      expect(crashed.error?.code).toBe("agent_failed")
      expect(crashed.error?.message).toContain("model overloaded")
    } finally {
      delete process.env.FAKE_MODE
    }

    process.env.FAKE_MODE = "unauth-run"
    try {
      const refused = await claudeAdapter({ executable: claude, envAllow: fakeEnv }).execute(task())
      expect(refused.status).toBe("failed")
      expect(refused.error?.code).toBe("agent_unauthenticated")
    } finally {
      delete process.env.FAKE_MODE
    }
  })

  test("cancellation kills the process tree and measures the delay", async () => {
    process.env.FAKE_MODE = "slow"
    try {
      const controller = new AbortController()
      const adapter = claudeAdapter({ executable: claude, envAllow: fakeEnv })
      const pending = adapter.execute({ ...task(), signal: controller.signal })
      await Bun.sleep(700)
      controller.abort()
      const outcome = await pending
      expect(outcome.status).toBe("cancelled")
      expect(outcome.cancellation_ms).not.toBeNull()
      expect(outcome.cancellation_ms ?? 0).toBeGreaterThanOrEqual(0)
    } finally {
      delete process.env.FAKE_MODE
    }
  })
})

describe("provider-specific formats", () => {
  test("gemini reports final-only tools and token totals, never cost", async () => {
    const adapter = geminiAdapter({ executable: gemini, model: "gemini-2.5-pro" })
    const outcome = await adapter.execute(task())
    expect(outcome.status).toBe("completed")
    expect(outcome.final_text).toBe("Gemini answer")
    expect(outcome.usage).toEqual({ input_tokens: 90, output_tokens: 30, cost_usd: null, source: "adapter" })
    expect(outcome.tools.map((entry) => [entry.name, entry.status])).toEqual([
      ["read_file", "completed"],
      ["run_shell_command", "error"],
    ])
    const capabilities = await adapter.probe()
    expect(capabilities.tool_observation).toBe("final-only")
  })

  test("gemini does not claim a model it was never told", async () => {
    const identity = await geminiAdapter({ executable: gemini }).identity()
    expect(identity.model_id).toBeNull()
    expect(identity.model_source).toBe("unknown")
    expect((await geminiAdapter({ executable: gemini, model: "gemini-2.5-pro" }).identity()).model_source).toBe(
      "configured",
    )
  })

  test("copilot lifts only the text it emits and invents no metrics", async () => {
    const adapter = copilotAdapter({ executable: copilot })
    const outcome = await adapter.execute(task())
    expect(outcome.final_text).toBe("Copilot answer")
    expect(outcome.tools).toEqual([])
    expect(outcome.usage).toEqual({ input_tokens: null, output_tokens: null, cost_usd: null, source: "adapter" })
    expect((await adapter.probe()).usage_reporting).toBe(false)
  })
})

describe("benchmark integration", () => {
  test("a completed run records the provider's disclosure and capabilities", async () => {
    const scenario = await loadScenario("S03")
    // Long enough for the Windows sampler to catch the tree at all.
    process.env.FAKE_DELAY_MS = "2000"
    const result = await executeRun({
      scenario,
      adapter: claudeAdapter({ executable: claude, envAllow: fakeEnv, permissions: "bypass" }),
      runRoot: join(ROOT, "runs"),
      runId: "claude-run",
    })
    delete process.env.FAKE_DELAY_MS
    expect(result.status).toBe("completed")
    expect(result.agent.agent_id).toBe("claude")
    expect(result.agent.agent_version).toBe("1.2.3")
    expect(result.agent.disclosure.permissions).toBe("bypass")
    expect(result.agent.disclosure.differences.length).toBeGreaterThan(0)
    expect(result.agent.capabilities.tool_observation).toBe("stream")
    expect(result.metrics.tool_calls).toBe(1)
    expect(result.metrics.tokens.input_tokens).toBe(120)
    expect(result.resources.method).toBe("process-tree")
  }, 120_000)

  test("a slow provider is stopped by the wall budget", async () => {
    process.env.FAKE_MODE = "slow"
    try {
      const scenario = await loadScenario("S03")
      const result = await executeRun({
        scenario,
        adapter: claudeAdapter({ executable: claude, envAllow: fakeEnv }),
        runRoot: join(ROOT, "runs"),
        runId: "claude-timeout",
        timeoutMs: 1200,
      })
      expect(result.status).toBe("timeout")
      expect(result.metrics.agent_ms ?? 0).toBeLessThan(15_000)
    } finally {
      delete process.env.FAKE_MODE
    }
  }, 120_000)
})

describe("custom CLI", () => {
  const base = {
    id: "my-cli",
    executable: "",
    args: ["-p"],
    promptDelivery: "argv" as const,
    output: "text" as const,
  }

  test("refuses to run without consent", () => {
    expect(() => customAdapter({ ...base, executable: custom, consent: false })).toThrow("without explicit consent")
  })

  test("runs a consented executable and keeps the environment on its allowlist", async () => {
    process.env.SECRET_SHOULD_NOT_LEAK = "leak"
    try {
      const adapter = customAdapter({ ...base, executable: custom, consent: true })
      const outcome = await adapter.execute(task())
      expect(outcome.status).toBe("completed")
      expect(outcome.final_text).toContain("custom says hi absent")
    } finally {
      delete process.env.SECRET_SHOULD_NOT_LEAK
    }
  })

  test("delivers the prompt on stdin when configured that way", async () => {
    process.env.FAKE_MODE = "stdin"
    try {
      const adapter = customAdapter({
        ...base,
        executable: custom,
        consent: true,
        promptDelivery: "stdin",
        envAllow: ["FAKE_MODE"],
      })
      const outcome = await adapter.execute(task("refactor the parser"))
      expect(outcome.final_text).toContain("prompt=refactor the parser")
    } finally {
      delete process.env.FAKE_MODE
    }
  })

  test("reads declared JSONL fields and leaves the rest null", async () => {
    process.env.FAKE_MODE = "jsonl"
    try {
      const adapter = customAdapter({
        ...base,
        executable: custom,
        consent: true,
        output: "jsonl",
        envAllow: ["FAKE_MODE"],
      })
      const outcome = await adapter.execute(task())
      expect(outcome.final_text).toBe("custom json")
      expect(outcome.usage).toEqual({ input_tokens: 5, output_tokens: 6, cost_usd: 0.5, source: "adapter" })
      expect(outcome.tools).toEqual([])
    } finally {
      delete process.env.FAKE_MODE
    }
  })
})
