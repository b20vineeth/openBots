export * as RuntimeVerification from "./verification.js"

import type { Mcp } from "@openbots/schema/mcp"
import type { Plugin } from "@openbots/schema/plugin"
import type { Verification } from "@openbots/schema/verification"

/**
 * Runtime verification answers what a component can actually do now. It reads the same state the
 * runtime already publishes — MCP status and discovered tools, skill registration, plugin inventory —
 * and never treats a successful installation as proof of a working component.
 */

export function verifyMcp(input: {
  readonly name: string
  readonly status: Mcp.Status
  readonly configured?: boolean
  readonly tools?: readonly Mcp.ToolInfo[]
  readonly resources?: readonly string[]
  readonly prompts?: readonly string[]
  readonly authorized?: boolean
}): Verification.Report {
  const base = {
    kind: "mcp" as const,
    id: input.name,
    name: input.name,
    installation: input.configured === false ? ("missing" as const) : ("configured" as const),
    authenticationRequired: false,
    configurationRequired: [] as string[],
    errors: [] as Verification.Report["errors"],
    restartRequired: false,
  }
  if (input.authorized === false)
    return failed(base, "not-running", "PERMISSION_DENIED", "This project does not authorize this MCP server.")

  switch (input.status.status) {
    case "disabled":
      return { ...base, runtime: "disabled", outcome: "not-run", capabilities: [], detail: "The server is disabled." }
    case "pending":
      return { ...base, runtime: "starting", outcome: "not-run", capabilities: [], detail: "The server is still connecting." }
    case "needs_auth":
      return {
        ...base,
        runtime: "auth-required",
        outcome: "needs-attention",
        capabilities: [],
        authenticationRequired: true,
        errors: [{ code: "MCP_AUTHENTICATION_REQUIRED", message: input.status.error }],
      }
    case "failed":
      return failed(base, "failed", "MCP_CONNECTION_FAILED", input.status.error)
    case "connected": {
      const capabilities: Verification.Capability[] = [
        ...(input.tools ?? []).map((tool) => ({ kind: "tool" as const, name: tool.name, available: true })),
        ...(input.resources ?? []).map((name) => ({ kind: "resource" as const, name, available: true })),
        ...(input.prompts ?? []).map((name) => ({ kind: "prompt" as const, name, available: true })),
      ]
      if (!capabilities.length)
        return {
          ...base,
          runtime: "ready",
          outcome: "needs-attention",
          capabilities,
          errors: [{ code: "MCP_NO_TOOLS", message: "The server is connected but reports no tools, resources, or prompts." }],
        }
      return { ...base, runtime: "ready", outcome: "verified", capabilities }
    }
  }
}

export function verifySkill(input: {
  readonly id: string
  readonly name: string
  readonly registered: boolean
  readonly enabled: boolean
  readonly content: string
  readonly authorized?: boolean
}): Verification.Report {
  const base = {
    kind: "skill" as const,
    id: input.id,
    name: input.name,
    installation: "installed" as const,
    authenticationRequired: false,
    configurationRequired: [] as string[],
    errors: [] as Verification.Report["errors"],
    restartRequired: false,
  }
  if (input.authorized === false)
    return failed(base, "not-running", "PERMISSION_DENIED", "This session does not authorize this skill.")
  if (!input.enabled) return { ...base, runtime: "disabled", outcome: "not-run", capabilities: [], detail: "The skill is disabled." }
  if (!input.registered)
    return failed(base, "not-running", "SKILL_NOT_REGISTERED", "Skill discovery does not include this skill.")
  if (!input.content.trim())
    return failed(base, "failed", "SKILL_INVALID", "The installed SKILL.md has no instructions.")
  return {
    ...base,
    runtime: "ready",
    outcome: "verified",
    capabilities: [{ kind: "skill", name: input.name, available: true }],
  }
}

export function verifyPlugin(input: {
  readonly id: string
  readonly source: Plugin.Source
  readonly state: Plugin.State
  readonly outdated?: boolean
  readonly features?: Plugin.Features
  /** Capabilities the plugin is expected to register, and the ones the runtime actually has. */
  readonly expected?: readonly string[]
  readonly registered?: readonly string[]
  readonly restartRequired?: boolean
  readonly authorized?: boolean
}): Verification.Report {
  const base = {
    kind: "plugin" as const,
    id: input.id,
    name: input.id,
    installation: input.source.type === "builtin" ? ("configured" as const) : ("installed" as const),
    authenticationRequired: false,
    configurationRequired: [] as string[],
    errors: [] as Verification.Report["errors"],
    restartRequired: input.restartRequired === true,
  }
  if (input.authorized === false)
    return failed(base, "not-running", "PERMISSION_DENIED", "This project does not authorize this plugin.")
  if (input.state.status === "failed")
    return failed(base, "failed", "PLUGIN_ACTIVATION_FAILED", input.state.error)

  const capabilities: Verification.Capability[] = [
    ...(input.features?.server ? [{ kind: "hook" as const, name: "server", available: true }] : []),
    ...(input.features?.tui ? [{ kind: "hook" as const, name: "tui", available: true }] : []),
    ...(input.features?.rpc ? [{ kind: "hook" as const, name: "rpc", available: true }] : []),
  ]
  const missing = (input.expected ?? []).filter((name) => !(input.registered ?? []).includes(name))
  if (missing.length)
    return {
      ...base,
      runtime: "ready",
      outcome: "needs-attention",
      capabilities,
      errors: [
        {
          code: "PLUGIN_CAPABILITIES_MISSING",
          message: `The plugin is active but did not register: ${missing.join(", ")}.`,
        },
      ],
    }
  if (input.outdated)
    return {
      ...base,
      runtime: "update-available",
      outcome: "needs-attention",
      capabilities,
      detail: "A newer package version is available.",
    }
  return { ...base, runtime: "ready", outcome: "verified", capabilities }
}

export function summarize(reports: readonly Verification.Report[]) {
  return {
    total: reports.length,
    verified: reports.filter((report) => report.outcome === "verified").length,
    attention: reports.filter((report) => report.outcome === "needs-attention").length,
    failed: reports.filter((report) => report.outcome === "failed").length,
    notRun: reports.filter((report) => report.outcome === "not-run").length,
    restartRequired: reports.filter((report) => report.restartRequired).length,
  }
}

function failed(
  base: Omit<Verification.Report, "runtime" | "outcome" | "capabilities">,
  runtime: Verification.Runtime,
  code: Verification.ErrorCode,
  message: string,
): Verification.Report {
  return { ...base, runtime, outcome: "failed", capabilities: [], errors: [{ code, message }] }
}
