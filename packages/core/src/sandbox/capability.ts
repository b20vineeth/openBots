export * as SandboxCapability from "./capability.js"

import type { Sandbox } from "@openbots/schema/sandbox"
import { CriticalAction } from "../permission/critical.js"

/** Actions that only read project files. */
const readers = new Set([
  "read",
  "glob",
  "grep",
  "skill",
  "external_directory",
  "parse_file",
  "find_symbol",
  "find_definition",
  "get_symbol_context",
  "list_symbols",
  "find_imports",
  "find_react_components",
  "index_project",
  "get_index_status",
])

const writers = new Set(["write", "edit", "patch"])

/** MCP resource tools name the server but not a tool, so they are matched by action instead. */
const mcpActions = new Set(["openbots_list_mcp_resources", "openbots_read_mcp_resource"])

export interface Input {
  readonly action: string
  readonly resources: ReadonlyArray<string>
  readonly metadata?: Record<string, unknown>
}

/**
 * The capabilities one permission request needs. A request that names no capability is not a
 * sandbox concern: the ordinary permission rules still decide it, exactly as before this layer
 * existed. The mapping is deliberately derived from the same structured action and metadata the
 * critical-action classifier reads, so a caller cannot reach a capability by renaming a tool.
 */
export function classify(input: Input): ReadonlyArray<Sandbox.Capability> {
  const capabilities = new Set<Sandbox.Capability>()
  const metadata = input.metadata ?? {}
  if (typeof metadata.server === "string" && typeof metadata.tool === "string") capabilities.add("mcp.execute")
  if (typeof metadata.server === "string" && typeof metadata.uri === "string") capabilities.add("mcp.execute")
  if (mcpActions.has(input.action)) capabilities.add("mcp.execute")
  if (readers.has(input.action)) capabilities.add("filesystem.read")
  if (writers.has(input.action)) capabilities.add("filesystem.write")
  if (input.action === "webfetch" || input.action === "websearch") capabilities.add("network.public")
  if (input.action === "network_private") capabilities.add("network.private")
  if (input.action === "external_cli" || input.action === "cli") capabilities.add("external-cli.execute")
  if (input.action.startsWith("extension.")) capabilities.add("plugin.execute")
  if (input.action === "shell") classifyShell(input, capabilities)
  return Array.from(capabilities)
}

/**
 * A shell request always needs `shell.execute`; what it does with the filesystem or Git is read from
 * the critical-action classifier, so `rm -rf` needs `filesystem.delete` as well. A Git command the
 * classifier does not recognize stays covered by `shell.execute` rather than being guessed at.
 */
function classifyShell(input: Input, capabilities: Set<Sandbox.Capability>) {
  capabilities.add("shell.execute")
  const categories =
    CriticalAction.classify({ action: input.action, resources: input.resources, metadata: input.metadata })?.categories ??
    []
  for (const category of categories) {
    if (
      category === "file_delete" ||
      category === "folder_delete" ||
      category === "bulk_delete" ||
      category === "project_worktree_delete"
    )
      capabilities.add("filesystem.delete")
    if (category === "destructive_git") capabilities.add("git.destructive")
    if (category === "sensitive_overwrite" || category === "security_credential_change")
      capabilities.add("filesystem.write")
  }
}
