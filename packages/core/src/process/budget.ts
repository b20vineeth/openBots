export * as ProcessBudget from "./budget.js"

import { FilesystemIsolation } from "../filesystem/isolation.js"

/**
 * One process class. A shell command, an interactive terminal, and a long-lived MCP server do not
 * deserve the same budget, and a 4 GB machine cannot afford the largest one applied everywhere.
 */
export type Category = "shell" | "pty" | "mcp" | "cli" | "tool"

export interface Budget {
  /** Wall-clock limit for the process tree. */
  readonly maxRuntimeMs: number
  /** Captured output per stream, so a process cannot exhaust memory by writing forever. */
  readonly maxOutputBytes: number
  /** Address-space ceiling enforced by the platform when it can enforce one. */
  readonly maxMemoryBytes?: number
  /** Concurrent descendants allowed in this execution's tree. */
  readonly maxProcesses?: number
}

export const defaults: Readonly<Record<Category, Budget>> = {
  // Builds and test suites legitimately run for minutes; the shell tool already streams output to a
  // file, so the cap bounds collection rather than the process's own writes.
  shell: { maxRuntimeMs: 10 * 60_000, maxOutputBytes: 64 * 1024 * 1024, maxProcesses: 32 },
  // A terminal is interactive and may stay idle for a long time, but it may not accumulate output.
  pty: { maxRuntimeMs: 8 * 60 * 60_000, maxOutputBytes: 32 * 1024 * 1024 },
  mcp: { maxRuntimeMs: 30 * 60_000, maxOutputBytes: 16 * 1024 * 1024, maxMemoryBytes: 1024 * 1024 * 1024 },
  cli: { maxRuntimeMs: 10 * 60_000, maxOutputBytes: 16 * 1024 * 1024, maxProcesses: 16 },
  tool: { maxRuntimeMs: 60_000, maxOutputBytes: 4 * 1024 * 1024, maxProcesses: 8 },
}

export type Reason =
  | "isolation_unsupported"
  | "isolation_capability_missing"
  | "invalid_budget"
  | "output_limit"
  | "memory_limit"
  | "process_limit"

/** Capabilities a caller needs from the confinement driver, checked before launch. */
export interface Requirements {
  readonly memoryLimit?: boolean
  readonly activeProcessLimit?: boolean
  readonly timeout?: boolean
  readonly cancellation?: boolean
  readonly treeTermination?: boolean
  readonly cpuRate?: boolean
}

export type Decision =
  | { readonly effect: "allow"; readonly budget: Budget; readonly isolation: FilesystemIsolation.Status }
  | { readonly effect: "deny"; readonly reason: Reason; readonly message: string; readonly isolation: FilesystemIsolation.Status }

/**
 * Whether an execution may start. `required` means the caller needs kernel confinement for a process
 * whose effects cannot be predicted; when the platform cannot provide it, the execution is refused
 * rather than run with ordinary user authority.
 */
export function validate(input: {
  readonly category: Category
  readonly budget?: Partial<Budget>
  readonly isolation?: "required" | "preferred"
  readonly requires?: Requirements
  readonly status?: FilesystemIsolation.Status
}): Decision {
  const status = input.status ?? FilesystemIsolation.probe()
  const isolation = input.isolation ?? "preferred"
  if (isolation === "required" && status.enforced && input.requires) {
    const capabilities = status.capabilities
    const missing = [
      input.requires.memoryLimit === true && !capabilities.memoryLimit ? "memoryLimit" : undefined,
      input.requires.activeProcessLimit === true && !capabilities.activeProcessLimit ? "activeProcessLimit" : undefined,
      input.requires.timeout === true && !capabilities.timeout ? "timeout" : undefined,
      input.requires.cancellation === true && !capabilities.cancellation ? "cancellation" : undefined,
      input.requires.treeTermination === true && !capabilities.treeTermination ? "treeTermination" : undefined,
      input.requires.cpuRate === true && !capabilities.cpuRate ? "cpuRate" : undefined,
    ].filter((capability): capability is string => capability !== undefined)
    if (missing.length > 0)
      return {
        effect: "deny",
        reason: "isolation_capability_missing",
        message: `The confinement driver does not provide the required capabilities: ${missing.join(", ")}.`,
        isolation: status,
      }
  }
  if (isolation === "required" && !status.enforced)
    return {
      effect: "deny",
      reason: "isolation_unsupported",
      message: `This operation needs filesystem confinement before it can run, and ${status.platform} has none available: ${status.enforced ? "" : status.reason}`,
      isolation: status,
    }
  const budget: Budget = { ...defaults[input.category], ...input.budget }
  if (!Number.isFinite(budget.maxRuntimeMs) || budget.maxRuntimeMs <= 0)
    return { effect: "deny", reason: "invalid_budget", message: "The process runtime limit must be a positive duration.", isolation: status }
  if (!Number.isFinite(budget.maxOutputBytes) || budget.maxOutputBytes <= 0)
    return { effect: "deny", reason: "output_limit", message: "The output limit must be a positive byte count.", isolation: status }
  if (budget.maxMemoryBytes !== undefined && (!Number.isFinite(budget.maxMemoryBytes) || budget.maxMemoryBytes <= 0))
    return { effect: "deny", reason: "memory_limit", message: "The memory limit must be a positive byte count.", isolation: status }
  if (budget.maxProcesses !== undefined && (!Number.isInteger(budget.maxProcesses) || budget.maxProcesses <= 0))
    return { effect: "deny", reason: "process_limit", message: "The process limit must be a positive integer.", isolation: status }
  return { effect: "allow", budget, isolation: status }
}

/**
 * The audit fields for one execution. It records the decision and the mechanism behind it, so a log
 * never suggests kernel isolation that no driver provided.
 */
export function record(input: { readonly decision: Decision; readonly category: Category }) {
  return {
    category: input.category,
    decision: input.decision.effect,
    ...(input.decision.effect === "deny" ? { reason: input.decision.reason } : {}),
    isolationDriver: input.decision.isolation.driver,
    isolationEnforced: input.decision.isolation.enforced,
    budget: input.decision.effect === "allow" ? input.decision.budget : undefined,
  }
}
