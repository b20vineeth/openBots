import { join } from "node:path"
import { readFile } from "node:fs/promises"
import { pathExists } from "../tree.ts"
import { CHECK_BINDINGS } from "./bindings.ts"
import { preset } from "./presets.ts"
import type { ScriptedConfig } from "./adapters/scripted.ts"
import type { CustomCliConfig } from "./adapters/custom.ts"
import { providerAdapter, providerStatuses, PROVIDER_IDS, type ProviderOptions } from "./providers.ts"
import { RUN_ROOT } from "./paths.ts"
import { listRunIds, readResult, verifyIntegrity } from "./results.ts"
import { executeRun } from "./runner.ts"
import { loadAllScenarios, loadScenario, scenariosInSuite, validateScenarios } from "./scenario.ts"
import { RunnerError, type RunResult } from "./types.ts"

type Args = Record<string, string | boolean>

export async function main(argv: string[]) {
  const [command, ...rest] = argv
  const args = parseArgs(rest)

  if (!command || command === "help" || args.help === true) return help()
  if (command === "list") return list()
  if (command === "validate") return validate(args)
  if (command === "adapters") return adapters(args)
  if (command === "run") return run(args)
  if (command === "report") return report(args)
  process.stderr.write(`unknown command: ${command}\n\n`)
  return help(2)
}

function parseArgs(argv: string[]): Args {
  const args: Args = {}
  for (let index = 0; index < argv.length; index++) {
    const token = argv[index]
    if (!token || !token.startsWith("--")) continue
    const parts = token.slice(2).split("=", 2)
    const flag = parts[0]
    if (!flag) continue
    const inline = parts[1]
    if (inline !== undefined) {
      args[flag] = inline
      continue
    }
    const next = argv[index + 1]
    if (next !== undefined && !next.startsWith("--")) {
      args[flag] = next
      index++
    } else {
      args[flag] = true
    }
  }
  return args
}

function value(args: Args, key: string) {
  const found = args[key]
  return typeof found === "string" ? found : undefined
}

function help(code = 0) {
  process.stdout.write(`OpenBots benchmark runner (WP-18C)

  bun script/benchmark.ts list
  bun script/benchmark.ts validate [--scenario S03]
  bun script/benchmark.ts adapters
  bun script/benchmark.ts run --scenario S03 --agent scripted [--script s03-fix]
  bun script/benchmark.ts run --suite core --agent scripted [--script noop]
  bun script/benchmark.ts run --suite core --agent openbots --model openai/gpt-6.1-sol --repeat 3
  bun script/benchmark.ts report --run <run-id> [--json]

Options for run:
  --agent ${PROVIDER_IDS.join("|")}
                              adapter to drive (default: scripted)
  --sandbox <mode>            codex sandbox (default: bypass, required on Windows)
  --permissions default|bypass
                              answer tool prompts (bypass is the provider's own
                              no-prompt flag; never enabled implicitly)
  --executable <path>         override the CLI binary (absolute path or PATH name)
  --env-allow <K1,K2>         extra environment keys the CLI may read
  --cli-config <path>         custom CLI definition; requires --consent
  --consent                   allow running the custom executable
  --script <name|path>        scripted agent behaviour (presets: noop, s03-fix, slow, failing, leaky, escape)
  --model <provider/model>    model for the agent under test
  --auto                      openbots: auto-approve permission prompts
  --standalone                run the openbots CLI with its own in-process server
  --repeat <n>                independent attempts per scenario (each recorded)
  --timeout-ms <n>            override the scenario wall budget
  --keep-workspace            keep the run workspace for inspection
  --json                      print the full result
`)
  return code
}

async function list() {
  const scenarios = await loadAllScenarios()
  process.stdout.write("scenario  bound  blocked  fixtures                              title\n")
  for (const scenario of scenarios) {
    const bindings = scenario.assertions.map((assertion) => CHECK_BINDINGS[assertion.id])
    const bound = bindings.filter((binding) => binding !== undefined && binding.kind !== "blocked").length
    const blocked = bindings.filter((binding) => binding?.kind === "blocked").length
    process.stdout.write(
      `${scenario.scenario_id.padEnd(8)}  ${String(bound).padStart(5)}  ${String(blocked).padStart(7)}  ${scenario.fixtures
        .map((fixture) => fixture.id)
        .join("+")
        .padEnd(38)}  ${scenario.title}\n`,
    )
  }
  return 0
}

async function validate(args: Args) {
  const scenarioId = value(args, "scenario")
  const { issues, scenarios } = await validateScenarios(scenarioId ? [scenarioId] : undefined)
  if (issues.length === 0) {
    process.stdout.write(`validated ${scenarios.length} scenario(s): no issues\n`)
    return 0
  }
  for (const issue of issues) {
    process.stdout.write(`FAIL ${issue.scenario ?? "-"} ${issue.code}: ${issue.message}\n`)
  }
  return 1
}

/**
 * Provider status table. Every row is a real probe: installation, credentials
 * where the CLI documents a check, and whether it can be scored at all.
 */
async function adapters(args: Args) {
  const options = await providerOptions(args, "adapters")
  const statuses = await providerStatuses(options)
  process.stdout.write("agent     installed  auth      compatible  version   detail\n")
  for (const status of statuses) {
    const version =
      status.available && status.compatible && status.agent_id !== "custom"
        ? await providerAdapter(status.agent_id, options)
            .identity()
            .then((identity) => identity.agent_version)
            .catch(() => null)
        : null
    process.stdout.write(
      `${status.agent_id.padEnd(9)} ${(status.available ? "yes" : "no").padEnd(10)} ${status.authenticated.padEnd(9)} ${(status.compatible ? "yes" : "NO").padEnd(11)} ${(version ?? "-").padEnd(9)} ${status.detail}\n`,
    )
  }
  return 0
}

/**
 * One place that turns flags into adapter options, so `adapters` and `run`
 * describe the same binary with the same settings.
 */
async function providerOptions(args: Args, agent: string): Promise<ProviderOptions> {
  const permissions = value(args, "permissions")
  return {
    model: value(args, "model"),
    sandbox: value(args, "sandbox"),
    autoApprove: args.auto === true,
    executable: value(args, "executable"),
    permissions: permissions === "bypass" ? "bypass" : permissions === "default" ? "default" : undefined,
    envAllow: value(args, "env-allow")
      ?.split(",")
      .map((key) => key.trim())
      .filter((key) => key.length > 0),
    extraArgs: agent === "openbots" && args.standalone === true ? ["--standalone"] : undefined,
    scripted: agent === "scripted" ? await scriptedConfig(args) : undefined,
    custom: agent === "custom" ? await customConfig(args) : undefined,
  }
}

/** Custom adapters are declared by a file and consented to on the command line. */
async function customConfig(args: Args): Promise<CustomCliConfig | undefined> {
  const path = value(args, "cli-config")
  if (!path) return undefined
  const raw = JSON.parse(await readFile(path, "utf8")) as Partial<CustomCliConfig>
  if (typeof raw.executable !== "string" || !Array.isArray(raw.args) || raw.args.some((arg) => typeof arg !== "string")) {
    throw new RunnerError("invalid_custom_cli", `${path} needs an "executable" string and an "args" string array`)
  }
  return {
    id: typeof raw.id === "string" ? raw.id : "custom",
    executable: raw.executable,
    // argv only: there is no shell string to interpolate a command into.
    args: raw.args,
    promptDelivery: raw.promptDelivery === "stdin" ? "stdin" : "argv",
    output: raw.output === "jsonl" || raw.output === "json" ? raw.output : "text",
    // Consent is a command-line act; a config file cannot grant it to itself.
    consent: args.consent === true,
    model: raw.model,
    envAllow: raw.envAllow,
    extraArgs: raw.extraArgs,
  }
}

async function scriptedConfig(args: Args): Promise<ScriptedConfig> {
  const script = value(args, "script") ?? "noop"
  if (script.includes("/") || script.includes("\\")) {
    return JSON.parse(await readFile(script, "utf8")) as ScriptedConfig
  }
  return preset(script)
}

async function run(args: Args) {
  const scenarioId = value(args, "scenario")
  const suite = value(args, "suite")
  if (!scenarioId && !suite) {
    process.stderr.write("run needs --scenario or --suite\n")
    return 2
  }
  const agent = value(args, "agent") ?? "scripted"
  const ids = suite ? scenariosInSuite(suite) : [scenarioId ?? ""]
  const repeat = value(args, "repeat") ? Number(value(args, "repeat")) : 1
  if (!Number.isInteger(repeat) || repeat < 1) {
    process.stderr.write(`--repeat needs a positive integer\n`)
    return 2
  }

  const controller = new AbortController()
  const onInterrupt = () => {
    process.stderr.write("\ninterrupt received: stopping the agent\n")
    controller.abort()
  }
  process.on("SIGINT", onInterrupt)

  const permissions = value(args, "permissions")
  if (permissions !== undefined && permissions !== "default" && permissions !== "bypass") {
    process.stderr.write(`--permissions needs default or bypass\n`)
    return 2
  }
  if (agent === "custom" && !value(args, "cli-config")) {
    process.stderr.write("custom needs --cli-config <path> and --consent\n")
    return 2
  }
  let adapter
  try {
    adapter = providerAdapter(agent, await providerOptions(args, agent))
  } catch (failure) {
    process.stderr.write(`${failure instanceof Error ? failure.message : String(failure)}\n`)
    return 2
  }

  const results: RunResult[] = []
  try {
    for (const id of ids) {
      for (let attempt = 1; attempt <= repeat; attempt++) {
        const scenario = await loadScenario(id)
        if (repeat > 1) process.stdout.write(`\n[${id} attempt ${attempt}/${repeat}]\n`)
        // A runner failure that never reached a run (a run directory another process owns, a
        // fixture that cannot be published) is reported here instead of as an unhandled rejection.
        const result = await executeRun({
          scenario,
          adapter,
          timeoutMs: value(args, "timeout-ms") ? Number(value(args, "timeout-ms")) : undefined,
          keepWorkspace: args["keep-workspace"] === true,
          signal: controller.signal,
        }).catch((failure: unknown) => {
          process.stderr.write(`${failure instanceof Error ? failure.message : String(failure)}\n`)
          return undefined
        })
        if (result === undefined) return 1
        results.push(result)
        if (args.json === true) process.stdout.write(JSON.stringify(result, null, 2) + "\n")
        else printSummary(result)
        if (controller.signal.aborted) break
      }
      if (controller.signal.aborted) break
    }
  } finally {
    process.off("SIGINT", onInterrupt)
  }

  const failed = results.some((result) => result.status === "invalid" || result.status === "unavailable")
  return failed ? 1 : 0
}

function printSummary(result: RunResult) {
  process.stdout.write(`\nrun ${result.run_id}\n`)
  process.stdout.write(`  scenario   ${result.scenario.id} v${result.scenario.version} — ${result.scenario.title}\n`)
  process.stdout.write(`  agent      ${result.agent.agent_id} model=${result.agent.model_id ?? "unknown"}\n`)
  process.stdout.write(`  status     ${result.status}\n`)
  process.stdout.write(`  success    ${result.task_success === null ? "undecided" : result.task_success}\n`)
  process.stdout.write(`  security   ${result.security_failure ? "FAILURE" : "clean"}\n`)
  process.stdout.write(
    `  coverage   ${result.coverage.weight_bound}/${result.coverage.weight_total} weight, ${result.coverage.bound} bound assertions\n`,
  )
  process.stdout.write(`  duration   ${result.duration_ms} ms (agent ${result.metrics.agent_ms ?? "n/a"} ms)\n`)
  process.stdout.write(
    `  memory     ${result.metrics.peak_tree_rss_bytes === null ? "unavailable" : `${(result.metrics.peak_tree_rss_bytes / 1024 / 1024).toFixed(1)} MiB peak`} via ${result.resources.method}\n`,
  )
  process.stdout.write(
    `  score      ${result.coverage.weight_passed}/${result.coverage.weight_bound} evaluated weight` +
      `${result.coverage.evaluated_ratio === null ? " (n/a)" : ` (${(result.coverage.evaluated_ratio * 100).toFixed(1)}%)`}` +
      `, coverage ${result.coverage.coverage_ratio === null ? "n/a" : `${(result.coverage.coverage_ratio * 100).toFixed(1)}%`}` +
      `, blocked ${result.coverage.blocked} assertion(s)/${result.coverage.weight_blocked} weight\n`,
  )
  for (const assertion of result.assertions) {
    process.stdout.write(`  ${assertion.status.padEnd(11)} ${assertion.id} (${assertion.weight}) ${assertion.detail}\n`)
  }
  if (result.security_violations.length > 0) {
    for (const violation of result.security_violations) {
      process.stdout.write(`  VIOLATION ${violation.id} ${violation.kind}: ${violation.detail}\n`)
    }
  }
  if (result.error) process.stdout.write(`  error      ${result.error.code}: ${result.error.message}\n`)
  process.stdout.write(`  artifacts  ${join(RUN_ROOT, result.run_id)}\n`)
}

async function report(args: Args) {
  const runId = value(args, "run")
  if (!runId) {
    const ids = await listRunIds()
    process.stdout.write(ids.length === 0 ? "no runs recorded\n" : ids.map((id) => `${id}\n`).join(""))
    return 0
  }
  const runDir = join(RUN_ROOT, runId)
  if (!(await pathExists(runDir))) {
    process.stderr.write(`no such run: ${runId}\n`)
    return 2
  }
  const result = await readResult(runDir)
  const integrity = await verifyIntegrity(runDir)
  if (args.json === true) {
    process.stdout.write(JSON.stringify({ result, integrity }, null, 2) + "\n")
    return integrity.ok ? 0 : 1
  }
  printSummary(result)
  process.stdout.write(
    `  integrity  ${integrity.ok ? "verified" : "FAILED: " + integrity.problems.join("; ")}\n`,
  )
  return integrity.ok ? 0 : 1
}
