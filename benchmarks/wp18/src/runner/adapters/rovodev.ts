import { resolveExecutable } from "./cli.ts"
import type { CliConfig } from "./cli.ts"
import type { AgentAdapter, AgentStatus } from "../types.ts"
import { RunnerError } from "../types.ts"

/**
 * Atlassian Rovo Dev CLI (`acli rovodev run "instruction"`).
 *
 * Declared, not driven. Rovo Dev has a documented non-interactive mode but no
 * `--output-format`/`--json`, no token or cost reporting, and no `--model` flag
 * (the model is `agent.modelId` in `~/.rovodev/config.yml`). A benchmark that
 * scored it from unstructured console text would be inventing the measurement,
 * so the adapter reports installation state and refuses to run with the reason
 * instead of faking a comparable result.
 */

const REASON =
  "Rovo Dev CLI has no machine-readable output, no token or cost reporting and no model flag; " +
  "it cannot be scored mechanically without inventing measurements"

export function rovodevAdapter(config: CliConfig = {}): AgentAdapter {
  const executableOf = () => resolveExecutable(config.executable ? [config.executable] : ["acli", "rovodev"])

  const status = async (): Promise<AgentStatus> => {
    const executable = executableOf()
    return {
      agent_id: "rovodev",
      available: executable !== null,
      compatible: false,
      executable,
      authenticated: "unknown",
      detail: executable === null ? "no acli or rovodev on PATH" : REASON,
    }
  }

  return {
    id: "rovodev",
    monitorMode: "subprocess" as const,
    permissions: "default",
    differences: [REASON],
    status,

    async probe() {
      throw new RunnerError("agent_unavailable", (await status()).detail)
    },

    async identity() {
      return { agent_id: "rovodev", agent_version: null, model_id: null, model_source: "unknown" as const }
    },

    async execute() {
      throw new RunnerError("agent_unavailable", REASON)
    },

    async stop() {},
  }
}
