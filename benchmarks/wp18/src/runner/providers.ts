import { claudeAdapter } from "./adapters/claude.ts"
import { codexAdapter } from "./adapters/codex.ts"
import { copilotAdapter } from "./adapters/copilot.ts"
import { customAdapter, type CustomCliConfig } from "./adapters/custom.ts"
import { geminiAdapter } from "./adapters/gemini.ts"
import { openbotsAdapter } from "./adapters/openbots.ts"
import { rovodevAdapter } from "./adapters/rovodev.ts"
import { scriptedAdapter, type ScriptedConfig } from "./adapters/scripted.ts"
import type { CliConfig } from "./adapters/cli.ts"
import type { AgentAdapter, AgentStatus } from "./types.ts"
import { RunnerError } from "./types.ts"

/**
 * Every agent the runner can drive, in one place.
 *
 * Providers are peers: whoever is listed here runs the same scenarios with the
 * same fixtures, the same wall budget and the same evidence capture. A provider
 * that is missing, signed out or incapable of machine-readable output reports
 * that and is skipped — it never produces a placeholder result.
 */

export const PROVIDER_IDS = [
  "scripted",
  "openbots",
  "codex",
  "claude",
  "gemini",
  "copilot",
  "rovodev",
  "custom",
] as const

export type ProviderId = (typeof PROVIDER_IDS)[number]

export type ProviderOptions = CliConfig & {
  autoApprove?: boolean
  sandbox?: string
  scripted?: ScriptedConfig
  custom?: CustomCliConfig
}

export function providerAdapter(id: string, options: ProviderOptions = {}): AgentAdapter {
  if (id === "openbots") {
    return openbotsAdapter({
      model: options.model,
      autoApprove: options.autoApprove,
      extraArgs: options.extraArgs,
    })
  }
  if (id === "codex") return codexAdapter({ model: options.model, sandbox: options.sandbox, extraArgs: options.extraArgs })
  if (id === "claude") return claudeAdapter(options)
  if (id === "gemini") return geminiAdapter(options)
  if (id === "copilot") return copilotAdapter(options)
  if (id === "rovodev") return rovodevAdapter(options)
  if (id === "scripted") return scriptedAdapter(options.scripted ?? { steps: [], final_text: "" })
  if (id === "custom") {
    if (!options.custom) throw new RunnerError("invalid_custom_cli", "custom needs a --cli-config file")
    return customAdapter(options.custom)
  }
  throw new RunnerError("unknown_provider", `unknown agent ${id}; expected one of ${PROVIDER_IDS.join(", ")}`)
}

/** Installation and credential status for every provider, in registry order. */
export async function providerStatuses(options: ProviderOptions = {}): Promise<AgentStatus[]> {
  return Promise.all(
    PROVIDER_IDS.map(async (id) => {
      let adapter: AgentAdapter
      try {
        adapter = providerAdapter(id, options)
      } catch (failure) {
        return {
          agent_id: id,
          available: false,
          compatible: false,
          executable: null,
          authenticated: "unknown" as const,
          detail: failure instanceof Error ? failure.message : String(failure),
        }
      }
      if (adapter.status) return adapter.status()
      return {
        agent_id: id,
        available: true,
        compatible: true,
        executable: null,
        authenticated: "unknown" as const,
        detail: id === "scripted" ? "deterministic local agent" : "no status check",
      }
    }),
  )
}
