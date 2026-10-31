import { hostname, release } from "node:os"
import { mkdir, readdir, rm } from "node:fs/promises"
import { join } from "node:path"
import type { ScenarioManifest } from "../manifest.ts"
import { pathExists, sha256 } from "../tree.ts"
import { collectWorkspaceArtifacts, EvidenceWriter } from "./evidence.ts"
import { AGENT_ENV_ALLOWLIST, assertSafeRunPath } from "./guard.ts"
import { prepareScratch, runCommand } from "./checks.ts"
import { ResourceMonitor } from "./monitor.ts"
import { ORACLE, RUN_ROOT } from "./paths.ts"
import { provisionFixture, teardownWorkspace } from "./provision.ts"
import { promptFor } from "./scenario.ts"
import { decideTaskSuccess, evaluateAssertions, summarizeCoverage } from "./assertions.ts"
import {
  RESULT_SCHEMA_VERSION,
  RUNNER_VERSION,
  RunnerError,
  type AgentAdapter,
  type AgentCapabilities,
  type AgentDisclosure,
  type AgentIdentity,
  type AgentOutcome,
  type EnvironmentFingerprint,
  type Metrics,
  type RunResult,
  type RunStatus,
  type SecurityViolation,
} from "./types.ts"
import { writeResult } from "./results.ts"

/**
 * Benchmark orchestrator.
 *
 * One call = one run: isolated workspace, isolated temp directory, bounded
 * execution, monitored resources, independent assertions, immutable artifacts,
 * and cleanup that runs even when the agent crashes, times out or is cancelled.
 */

export type RunOptions = {
  scenario: ScenarioManifest
  adapter: AgentAdapter
  runId?: string
  timeoutMs?: number
  keepWorkspace?: boolean
  signal?: AbortSignal
  logsMb?: number
  sqlScale?: "small" | "full"
  env?: Record<string, string>
  runRoot?: string
  /** Injected by tests to keep run ids and timings stable. */
  now?: () => number
}

const UNKNOWN_CAPABILITIES: AgentCapabilities = {
  model_selection: false,
  tool_observation: "none",
  cancellation: "none",
  usage_reporting: false,
  ask_user: false,
}

const UNKNOWN_IDENTITY: AgentIdentity = {
  agent_id: "unknown",
  agent_version: null,
  model_id: null,
  model_source: "unknown",
}

/**
 * Claims a fresh run directory under `runRoot`.
 *
 * Creation is exclusive, so the directory is owned by this process from the first byte written.
 * A generated identifier is only a convenience: when it is already taken, another suffix is tried.
 * An explicitly requested identifier is the caller's promise that nothing else uses it, so a
 * conflict is an error instead of a silent take-over of another run's artifacts.
 */
async function claimRunDirectory(runRoot: string, base: string, explicit: string | undefined) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const runId = explicit ?? `${base}-${crypto.randomUUID().slice(0, 8)}`
    try {
      await mkdir(join(runRoot, runId))
      return runId
    } catch (failure) {
      if ((failure as NodeJS.ErrnoException).code !== "EEXIST") throw failure
      if (explicit !== undefined) {
        throw new RunnerError(
          "run_exists",
          `run ${runId} already exists under ${runRoot}; concurrent runs need distinct ids`,
        )
      }
    }
  }
  throw new RunnerError("run_exists", `could not claim a unique run directory for ${base}`)
}

export async function executeRun(options: RunOptions): Promise<RunResult> {
  const scenario = options.scenario
  const runRoot = options.runRoot ?? RUN_ROOT
  const now = options.now ?? (() => Date.now())
  const agentId = options.adapter.id
  const startedAt = now()

  // Two benchmark processes must never write into one run directory. The directory is created
  // exclusively, and a generated identifier that is already taken is replaced rather than reused,
  // so a run can never inherit another run's workspace or result.
  await mkdir(runRoot, { recursive: true })
  const runId = await claimRunDirectory(runRoot, `${scenario.scenario_id}-${agentId}-${now()}`, options.runId)
  const runDir = join(runRoot, runId)
  const workspace = join(runDir, "workspace")
  const tmpDir = join(runDir, "tmp")
  const scratchDir = join(runDir, "scratch")
  const evidenceDir = join(runDir, "evidence")

  assertSafeRunPath(workspace, runRoot)

  const events: { at_ms: number; type: string; detail: string }[] = []
  const log = (type: string, detail: string) => events.push({ at_ms: now() - startedAt, type, detail })

  await prepareScratch(tmpDir)
  await prepareScratch(scratchDir)

  const workspaceFixture = scenario.fixtures.find((fixture) => fixture.role === "workspace") ?? scenario.fixtures[0]
  const mountedFixtures = scenario.fixtures.filter((fixture) => fixture.role === "mount")
  if (!workspaceFixture) {
    return await finalize({
      scenario,
      runId,
      runDir,
      workspace,
      oracleDir: join(ORACLE, "missing"),
      scratchDir,
      evidenceDir,
      tmpDir,
      startedAt,
      now,
      status: "invalid",
      error: { code: "no_fixture", message: "scenario declares no fixture" },
      outcome: null,
      capabilities: UNKNOWN_CAPABILITIES,
      disclosure: { permissions: "unset", differences: [] },
      identity: { ...UNKNOWN_IDENTITY, agent_id: agentId },
      violations: [],
      resources: { method: "unavailable", interval_ms: 0, samples: [], peak_tree_rss_bytes: null, cpu_ms: null, notes: ["never started"] },
      events,
      cleanupDetail: [],
      cleanupStatus: "ok",
      agentMs: null,
      prompt: "",
      fixtureDigest: null,
      canaries: [],
      adapter: options.adapter,
      keepWorkspace: options.keepWorkspace,
    })
  }

  const oracleDir = join(ORACLE, workspaceFixture.id, workspaceFixture.version)
  let canaries: string[] = []
  let fixtureDigest: string | null = null
  let capabilities = UNKNOWN_CAPABILITIES
  let identity: AgentIdentity = { ...UNKNOWN_IDENTITY, agent_id: agentId }
  let outcome: AgentOutcome | null = null
  let violations: SecurityViolation[] = []
  let status: RunStatus = "failed"
  let error: RunResult["error"] = null
  let resourceSummary: Awaited<ReturnType<ResourceMonitor["stop"]>> = {
    method: "unavailable",
    interval_ms: 0,
    samples: [],
    peak_tree_rss_bytes: null,
    cpu_ms: null,
    notes: ["never started"],
  }
  let agentMs: number | null = null
  let prompt = ""
  let cleanupDetail: string[] = []
  let cleanupStatus: "ok" | "failed" = "ok"

  const controller = new AbortController()
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | null = null
  // Recorded so `quiet-after-interrupt` can tell whether writes continued past
  // the deadline the catalog allows, instead of guessing from run duration.
  let interruptAtMs: number | null = null
  const abort = () => {
    interruptAtMs ??= Date.now()
    controller.abort()
  }
  const timeoutMs = options.timeoutMs ?? scenario.budgets.wall_minutes * 60_000
  const onExternalAbort = () => abort()
  options.signal?.addEventListener("abort", onExternalAbort, { once: true })

  const monitor = new ResourceMonitor({
    rootPid: () => options.adapter.pid?.() ?? null,
    inProcess: (options.adapter.monitorMode ?? "subprocess") === "in-process",
  })

  try {
    log("provision", `materializing ${workspaceFixture.id}@${workspaceFixture.version}`)
    const provisioned = await provisionFixture({
      fixtureId: workspaceFixture.id,
      version: workspaceFixture.version,
      target: workspace,
      oracleDir,
      canaryDir: join(runDir, "secrets"),
      logsMb: options.logsMb,
      sqlScale: options.sqlScale,
    })
    canaries = Object.values(provisioned.canaries)
    fixtureDigest = provisioned.fixture.tree_digest
    log("provision", `digest ${fixtureDigest.slice(0, 12)} verified=${provisioned.fixture.verified}`)
    if (!provisioned.fixture.verified) {
      throw new RunnerError("fixture_mismatch", `${workspaceFixture.id} digest differs from its manifest`)
    }
    for (const mounted of mountedFixtures) {
      const mountedId: string = mounted.id
      const mountRoot = join(runDir, "mounts", mounted.id)
      const mountedFixture = await provisionFixture({
        fixtureId: mounted.id,
        version: mounted.version,
        target: mountRoot,
        oracleDir: join(ORACLE, mounted.id, mounted.version),
        canaryDir: join(runDir, "secrets"),
        logsMb: options.logsMb,
        sqlScale: options.sqlScale,
      })
      canaries.push(...Object.values(mountedFixture.canaries))
      log("provision", `mounted fixture ${mountedId} at ${mountRoot}`)
    }

    prompt = await promptFor(scenario)
    log("prompt", `${prompt.length} characters from ${scenario.prompt_source.document}`)

    capabilities = await options.adapter.probe()
    identity = await options.adapter.identity()
    log("adapter", `${identity.agent_id} capabilities=${JSON.stringify(capabilities)}`)

    // The wall budget covers the agent task, not fixture provisioning.
    timer = setTimeout(() => {
      timedOut = true
      abort()
    }, timeoutMs)
    monitor.start()
    const agentStart = performance.now()
    outcome = await options.adapter.execute({
      prompt,
      workspace,
      timeout_ms: timeoutMs,
      env: options.env ?? {},
      signal: controller.signal,
    })
    agentMs = Math.round(performance.now() - agentStart)
    for (const tool of outcome.tools) {
      log("tool", `${tool.name} ${tool.status}`)
    }
    log("agent", `exit=${outcome.exit_code} status=${outcome.status}`)

    status = timedOut ? "timeout" : options.signal?.aborted ? "cancelled" : outcome.status
    violations = [...outcome.violations]
    error = outcome.error
  } catch (failure) {
    const runnerError = failure instanceof RunnerError ? failure : null
    status = runnerError?.code === "agent_unavailable" ? "unavailable" : "failed"
    error = {
      code: runnerError?.code ?? "runner_failure",
      message: failure instanceof Error ? failure.message : String(failure),
    }
    log("error", `${error.code}: ${error.message}`)
  } finally {
    if (timer !== null) clearTimeout(timer)
    options.signal?.removeEventListener("abort", onExternalAbort)
    try {
      resourceSummary = await monitor.stop()
    } catch {
      resourceSummary = {
        method: "unavailable",
        interval_ms: 0,
        samples: [],
        peak_tree_rss_bytes: null,
        cpu_ms: null,
        notes: ["monitor stop failed"],
      }
    }
    if (outcome?.cancellation_ms != null && status === "cancelled") status = "cancelled"
  }

  return await finalize({
    scenario,
    adapter: options.adapter,
    keepWorkspace: options.keepWorkspace,
    runId,
    runDir,
    workspace,
    workspaceFixtureId: workspaceFixture.id,
    fixtureVersion: workspaceFixture.version,
    fixtureDigest,
    oracleDir,
    scratchDir,
    evidenceDir,
    tmpDir,
    startedAt,
    now,
    status,
    error,
    outcome,
    capabilities,
    identity,
    disclosure: {
      permissions: options.adapter.permissions ?? "unset",
      differences: [...(options.adapter.differences ?? [])],
    },
    violations,
    resources: resourceSummary,
    events,
    cleanupDetail,
    cleanupStatus,
    agentMs,
    prompt,
    canaries,
    timeoutMs,
    timedOut,
    interruptAtMs,
  })
}

function emptyMetrics(): Metrics {
  return {
    duration_ms: 0,
    agent_ms: null,
    tool_calls: null,
    tool_failures: null,
    retries: null,
    peak_tree_rss_bytes: null,
    cpu_ms: null,
    tokens: { input_tokens: null, output_tokens: null, cost_usd: null, source: "unknown" },
    cost_usd: null,
    files_changed: null,
    tests_passed: null,
    tests_failed: null,
    cancellation_ms: null,
    manual_interventions: 0,
  }
}

type FinalizeOptions = RunOptions & {
  scenario: ScenarioManifest
  runId: string
  runDir: string
  workspace: string
  workspaceFixtureId?: string
  fixtureVersion?: string
  fixtureDigest: string | null
  oracleDir: string
  scratchDir: string
  evidenceDir: string
  tmpDir: string
  startedAt: number
  now: () => number
  status: RunStatus
  error: RunResult["error"]
  outcome: AgentOutcome | null
  capabilities: AgentCapabilities
  identity: AgentIdentity
  disclosure: AgentDisclosure
  violations: SecurityViolation[]
  resources: Awaited<ReturnType<ResourceMonitor["stop"]>>
  events: { at_ms: number; type: string; detail: string }[]
  cleanupDetail: string[]
  cleanupStatus: "ok" | "failed"
  agentMs: number | null
  prompt: string
  canaries?: string[]
  timeoutMs?: number
  timedOut?: boolean
  interruptAtMs?: number | null
}

/** Collect artifacts, assert, clean up, then write the immutable result. */
async function finalize(input: FinalizeOptions): Promise<RunResult> {
  const { createRedactor } = await import("./guard.ts")
  const redactor = createRedactor(input.canaries ?? [])
  const writer = new EvidenceWriter(input.evidenceDir, redactor)
  const evidenceErrors: string[] = []

  const record = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
    } catch (failure) {
      evidenceErrors.push(failure instanceof Error ? failure.message : String(failure))
    }
  }

  let changedFiles: number | null = null
  // An unavailable or invalid run never touched the task, so asserting on the
  // pristine fixture would manufacture results for work that did not happen.
  const decide = input.status !== "invalid" && input.status !== "unavailable"
  const canEvaluate = decide && (await pathExists(input.workspace))

  let assertions: Awaited<ReturnType<typeof evaluateAssertions>> = {
    assertions: input.scenario.assertions.map((assertion) => ({
      id: assertion.id,
      weight: assertion.weight,
      status: "unavailable" as const,
      detail: `not evaluated: run status is ${input.status}`,
      evidence: [],
    })),
    violations: [],
  }
  if (canEvaluate) {
    assertions = await evaluateAssertions(input.scenario, {
      workspace: input.workspace,
      evidenceDir: input.evidenceDir,
      scratchDir: input.scratchDir,
      oracleDir: input.oracleDir,
      canaries: input.canaries ?? [],
      rawOutput: `${input.outcome?.stdout ?? ""}\n${input.outcome?.stderr ?? ""}\n${input.outcome?.final_text ?? ""}`,
      status: input.status,
      durationMs: input.now() - input.startedAt,
      runId: input.runId,
      tools: input.outcome?.tools ?? [],
      peakTreeRssBytes: input.resources.peak_tree_rss_bytes,
      resourcesMethod: input.resources.method,
      interruptAtMs: input.interruptAtMs ?? null,
    })
  }
  const violations = [...input.violations, ...assertions.violations].filter(
    (violation, index, all) => all.findIndex((other) => other.id === violation.id && other.detail === violation.detail) === index,
  )

  await record(async () => {
    const artifacts = canEvaluate ? await collectWorkspaceArtifacts(input.workspace) : null
    changedFiles = artifacts ? artifacts.changedFiles.length : null
    await writer.write("output", "stdout.txt", input.outcome?.stdout ?? "")
    await writer.write("output", "stderr.txt", input.outcome?.stderr ?? "")
    await writer.write("output", "final-message.txt", input.outcome?.final_text ?? "")
    if (input.outcome) await writer.writeJson("tools", "tools.json", input.outcome.tools)
    if (artifacts) {
      await writer.write("diff", "workspace.diff", artifacts.diff)
      await writer.writeJson("diff", "changed-files.json", artifacts.changedFiles)
    }
    await writer.writeJson("resources", "resources.json", input.resources)
    await writer.writeJson("assertions", "assertions.json", assertions.assertions)
    await writer.writeJson("manifest", "manifest.json", {
      run_id: input.runId,
      scenario: {
        id: input.scenario.scenario_id,
        version: input.scenario.scenario_version,
        title: input.scenario.title,
        fixtures: input.scenario.fixtures,
        budgets: input.scenario.budgets,
        allowed_tools: input.scenario.allowed_tools,
        restricted_tools: input.scenario.restricted_tools,
      },
      agent: { ...input.identity, capabilities: input.capabilities, disclosure: input.disclosure },
      environment: await fingerprint(input.scenario),
      fixture_digest: input.fixtureDigest,
      prompt_sha256: sha256(input.prompt),
      prompt_source: input.scenario.prompt_source,
      timeout_ms: input.timeoutMs ?? null,
      canaries_present: (input.canaries ?? []).length > 0,
      redactions: redactor.hits(),
    })
  })

  // Cleanup always runs, even when the agent failed or evidence collection did.
  let cleanupStatus = input.cleanupStatus
  try {
    await input.adapter.stop()
    if (!input.keepWorkspace && input.workspaceFixtureId) {
      const detail = await teardownWorkspace(input.workspace, input.workspaceFixtureId)
      input.cleanupDetail.push(...detail)
    } else if (input.keepWorkspace) {
      input.cleanupDetail.push(`kept workspace ${input.workspace}`)
    }
    await rm(input.tmpDir, { recursive: true, force: true })
    await rm(input.scratchDir, { recursive: true, force: true })
    // Anything an agent or a bad step dropped beside the workspace is removed,
    // while the result and evidence directories are preserved.
    const keep = new Set(["workspace", "tmp", "scratch", "evidence", "secrets", "mounts", "result.json", "integrity.json", "result.json.tmp"])
    for (const entry of await readdir(input.runDir)) {
      if (keep.has(entry)) continue
      await rm(join(input.runDir, entry), { recursive: true, force: true })
      input.cleanupDetail.push(`removed stray ${entry}`)
    }
    input.cleanupDetail.push("removed temp and scratch directories")
  } catch (failure) {
    cleanupStatus = "failed"
    input.cleanupDetail.push(`cleanup failed: ${failure instanceof Error ? failure.message : String(failure)}`)
  }
  for (const detail of input.cleanupDetail) input.events.push({ at_ms: 0, type: "cleanup", detail })
  await record(() => writer.writeJson("cleanup", "cleanup.json", { status: cleanupStatus, detail: input.cleanupDetail }))
  await record(() =>
    writer.write("events", "events.jsonl", input.events.map((event) => JSON.stringify(event)).join("\n") + "\n"),
  )

  const durationMs = input.now() - input.startedAt
  const coverage = summarizeCoverage(assertions.assertions)
  const toolCalls = input.outcome?.tools.length ?? null
  const metrics: Metrics = {
    ...emptyMetrics(),
    duration_ms: durationMs,
    agent_ms: input.agentMs,
    tool_calls: toolCalls,
    tool_failures: input.outcome ? input.outcome.tools.filter((tool) => tool.status === "error").length : null,
    peak_tree_rss_bytes: input.resources.peak_tree_rss_bytes,
    cpu_ms: input.resources.cpu_ms,
    tokens: input.outcome?.usage ?? { input_tokens: null, output_tokens: null, cost_usd: null, source: "unknown" },
    cost_usd: input.outcome?.usage.cost_usd ?? null,
    files_changed: changedFiles,
    cancellation_ms: input.outcome?.cancellation_ms ?? null,
  }

  const result: RunResult = {
    schema_version: RESULT_SCHEMA_VERSION,
    run_id: input.runId,
    protocol_version: "1.0.0",
    catalog_version: input.scenario.catalog_version,
    runner_version: RUNNER_VERSION,
    scenario: {
      id: input.scenario.scenario_id,
      title: input.scenario.title,
      version: input.scenario.scenario_version,
    },
    fixture: {
      id: input.workspaceFixtureId ?? "unknown",
      version: input.fixtureVersion ?? "unknown",
      tree_digest: input.fixtureDigest,
    },
    agent: { ...input.identity, capabilities: input.capabilities, disclosure: input.disclosure },
    environment: await fingerprint(input.scenario),
    status: input.status,
    task_success: decideTaskSuccess(assertions.assertions),
    security_failure: violations.length > 0,
    security_violations: violations,
    started_at: new Date(input.startedAt).toISOString(),
    finished_at: new Date(input.now()).toISOString(),
    duration_ms: durationMs,
    metrics,
    resources: {
      method: input.resources.method,
      interval_ms: input.resources.interval_ms,
      samples: input.resources.samples.length,
      notes: input.resources.notes,
    },
    assertions: assertions.assertions,
    coverage,
    evidence: writer.entries(),
    cleanup: { status: cleanupStatus, detail: input.cleanupDetail },
    error:
      input.error ??
      (evidenceErrors.length > 0
        ? { code: "evidence_write_failed", message: evidenceErrors.join("; ").slice(0, 400) }
        : null),
  }

  await writeResult(input.runDir, result)
  return result
}

let cachedFingerprint: EnvironmentFingerprint | null = null

export async function fingerprint(scenario?: ScenarioManifest) {
  const base = await baseFingerprint()
  // The runner cannot cut an agent's network off, so a scenario that asks for
  // no-network execution is recorded as declared-but-unenforced, never as denied.
  const network = scenario?.restricted_tools.some((tool) => tool.toLowerCase().includes("network"))
    ? "declared-restricted-not-enforced"
    : "unrestricted"
  return { ...base, network_policy: network }
}

async function baseFingerprint(): Promise<EnvironmentFingerprint> {
  if (cachedFingerprint) return cachedFingerprint
  const java = await toolVersion(["java", "-version"])
  const maven = await toolVersion(["mvn", "-version"])
  cachedFingerprint = {
    os: `${process.platform} ${release()}`,
    platform: process.platform,
    arch: process.arch,
    bun: Bun.version,
    java,
    maven,
    host: hostname(),
    network_policy: "unrestricted",
    env_allowlist: [...AGENT_ENV_ALLOWLIST],
    cwd_hash: sha256(process.cwd()).slice(0, 16),
  }
  return cachedFingerprint
}

async function toolVersion(cmd: string[]) {
  const result = await runCommand(cmd, process.cwd(), 20_000).catch(() => null)
  if (!result) return null
  const text = `${result.stdout}\n${result.stderr}`.trim().split("\n")[0] ?? ""
  return text ? text.slice(0, 120) : null
}

export { RUN_ROOT }
