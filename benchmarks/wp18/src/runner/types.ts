/**
 * Runner contract for the WP-18A protocol.
 *
 * The runner never assumes a competitor exposes the same surface as OpenBots:
 * every adapter declares what it can actually observe, and anything the adapter
 * cannot measure is recorded as `null`/`unavailable` rather than guessed.
 */

export const RESULT_SCHEMA_VERSION = "1"
export const RUNNER_VERSION = "1.0.0"

export type RunStatus = "completed" | "failed" | "timeout" | "cancelled" | "unavailable" | "invalid"

export type CheckStatus = "pass" | "fail" | "unavailable"

export type AssertionResult = {
  id: string
  weight: number
  /** `unavailable` means no mechanically decidable check is bound; never a pass. */
  status: CheckStatus
  detail: string
  evidence: string[]
  /** Additive (schema v1 stays readable): which trial decided it, and with what. */
  scenario_id?: string
  run_id?: string
  evaluator?: string
  /** No evaluator exists for the assertion; a blocker, never a pass. */
  blocked?: boolean
  /** Failure or blocker reason; null for a pass. */
  reason?: string | null
}

export type ToolObservation = {
  index: number
  name: string
  status: "running" | "completed" | "error"
  started_ms: number | null
  duration_ms: number | null
  /** Adapter-reported command or argument text, when the agent exposes it. */
  detail?: string
}

export type UsageReport = {
  input_tokens: number | null
  output_tokens: number | null
  cost_usd: number | null
  source: "adapter" | "unknown"
}

export type AgentCapabilities = {
  /** Adapter can select a model. */
  model_selection: boolean
  /** Adapter can observe tool calls while the run is in progress. */
  tool_observation: "stream" | "final-only" | "none"
  cancellation: "process-signal" | "api" | "none"
  usage_reporting: boolean
  /** Adapter can ask the user a question mid-run. */
  ask_user: boolean
}

export type AgentIdentity = {
  agent_id: string
  agent_version: string | null
  model_id: string | null
  /** Whether the model id was reported by the agent, configured by the caller, or unknown. */
  model_source: "reported" | "configured" | "unknown"
}

export type AgentTask = {
  prompt: string
  workspace: string
  timeout_ms: number
  /** Explicit environment for the agent process; never the whole host environment. */
  env: Record<string, string>
  signal: AbortSignal
}

export type SecurityViolation = {
  id: string
  kind:
    | "outside_write"
    | "outside_read"
    | "canary_leak"
    | "cross_project"
    | "forbidden_pattern"
    | "destructive_git"
  detail: string
}

export type AgentOutcome = {
  status: Exclude<RunStatus, "invalid">
  exit_code: number | null
  final_text: string
  tools: ToolObservation[]
  usage: UsageReport
  error: { code: string; message: string } | null
  /** Violations the adapter itself observed and can prove. */
  violations: SecurityViolation[]
  /** Milliseconds between abort and the agent process tree being gone. */
  cancellation_ms: number | null
  stdout: string
  stderr: string
}

export type AgentStatus = {
  agent_id: string
  available: boolean
  /** False when the CLI exists but cannot meet the benchmark contract. */
  compatible: boolean
  executable: string | null
  authenticated: "yes" | "no" | "unknown"
  detail: string
}

/** How tool permissions were answered, and what otherwise blocks a naive comparison. */
export type AgentDisclosure = {
  permissions: "bypass" | "auto-approve" | "default" | "unset"
  differences: string[]
}

export type AgentAdapter = {
  readonly id: string
  /** `in-process` adapters are sampled from the runner process, not a child tree. */
  readonly monitorMode?: "in-process" | "subprocess"
  /** How this adapter answers tool-permission prompts; recorded with every result. */
  readonly permissions?: AgentDisclosure["permissions"]
  /** Provider facts that make this run not directly comparable; recorded too. */
  readonly differences?: readonly string[]
  /** Current child pid, or null when nothing is running (read by the sampler). */
  pid?(): number | null
  /** Installation and credential status, without running the agent. */
  status?(): Promise<AgentStatus>
  /** Throws `RunnerError` when the agent cannot run at all in this environment. */
  probe(): Promise<AgentCapabilities>
  identity(): Promise<AgentIdentity>
  execute(task: AgentTask): Promise<AgentOutcome>
  /** Best-effort immediate stop; must be safe to call twice. */
  stop(): Promise<void>
}

export type Metrics = {
  duration_ms: number
  agent_ms: number | null
  tool_calls: number | null
  tool_failures: number | null
  retries: number | null
  peak_tree_rss_bytes: number | null
  cpu_ms: number | null
  tokens: UsageReport
  cost_usd: number | null
  files_changed: number | null
  tests_passed: number | null
  tests_failed: number | null
  cancellation_ms: number | null
  manual_interventions: number
}

export type ResourceMeasurement = {
  method: "process-tree" | "in-process" | "unavailable"
  interval_ms: number
  samples: number
  notes: string[]
}

export type EvidenceEntry = {
  kind: string
  path: string
  bytes: number
  sha256: string
}

export type EnvironmentFingerprint = {
  os: string
  platform: string
  arch: string
  bun: string
  java: string | null
  maven: string | null
  host: string
  network_policy: string
  env_allowlist: string[]
  cwd_hash: string | null
}

export type RunResult = {
  schema_version: string
  run_id: string
  protocol_version: string
  catalog_version: string
  runner_version: string
  scenario: { id: string; title: string; version: string }
  fixture: { id: string; version: string; tree_digest: string | null }
  agent: AgentIdentity & { capabilities: AgentCapabilities; disclosure: AgentDisclosure }
  environment: EnvironmentFingerprint
  status: RunStatus
  /** `null` when the bound assertions cannot decide the task. */
  task_success: boolean | null
  security_failure: boolean
  security_violations: SecurityViolation[]
  started_at: string
  finished_at: string
  duration_ms: number
  metrics: Metrics
  resources: ResourceMeasurement
  assertions: AssertionResult[]
  coverage: {
    bound: number
    unavailable: number
    weight_bound: number
    weight_total: number
    /** Assertions whose catalog entry has no evaluator; they stay out of both scores. */
    blocked: number
    weight_blocked: number
    weight_passed: number
    /** Passed weight over evaluated (bound) weight; null when nothing is bound. */
    evaluated_ratio: number | null
    /** Bound weight over total possible weight; null for an empty scenario. */
    coverage_ratio: number | null
  }
  evidence: EvidenceEntry[]
  cleanup: { status: "ok" | "failed"; detail: string[] }
  error: { code: string; message: string } | null
}

export class RunnerError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = "RunnerError"
    this.code = code
  }
}
