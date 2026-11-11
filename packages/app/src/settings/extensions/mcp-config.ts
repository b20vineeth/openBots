import type { ConfigEntry } from "@openbots/client/promise"
import type { Mcp } from "@openbots/schema/mcp"

export type McpConfigScope = "global" | "project"
export type McpTransport = "local" | "remote"

type ServerConfig = Mcp.ServerConfig
type TimeoutConfig = Mcp.TimeoutConfig

export type ConfiguredMcpServer = {
  name: string
  config: ServerConfig
  /** The document that supplies the definition; a later document overrides an earlier one. */
  scope: McpConfigScope
  document?: string
}

export type McpSecretRow = { key: string; value: string }

export const mcpServerNamePattern = /^[a-zA-Z0-9_-]+$/

const supportedSchemes = new Set(["http:", "https:"])

export function isMcpServerName(value: string) {
  return mcpServerNamePattern.test(value)
}

/**
 * Merges the configured servers of every configuration document in precedence order: the highest-precedence
 * definition of a name wins, and its document decides whether the definition is project or global scope.
 */
export function configuredMcpServers(
  entries: readonly ConfigEntry[],
  directory: string | undefined,
): ConfiguredMcpServer[] {
  const merged = entries.reduce((servers, entry) => {
    if (entry.type !== "document") return servers
    const definitions = entry.info.mcp?.servers
    if (!definitions) return servers

    return Object.entries(definitions).reduce((next, [name, config]) => {
      next.set(name, { name, config, scope: documentScope(entry.path, directory), document: entry.path })

      return next
    }, servers)
  }, new Map<string, ConfiguredMcpServer>())

  return [...merged.values()].toSorted((a, b) => a.name.localeCompare(b.name))
}

/**
 * Splits an argument string into argv tokens the way a shell would quote them, without involving a shell:
 * the result is passed to the process spawner as an argument vector, so no quoting can start another command.
 */
export function parseArguments(input: string): string[] {
  const args: string[] = []
  let current = ""
  let quoted: '"' | "'" | undefined
  let escaped = false
  let started = false

  const flush = () => {
    if (started) args.push(current)
    current = ""
    started = false
  }

  for (const character of input) {
    if (escaped) {
      current += character
      escaped = false
      started = true
      continue
    }

    // Only unquoted backslashes escape; inside double quotes a backslash is a path separator, as it is in shells.
    if (character === "\\" && !quoted) {
      escaped = true
      continue
    }

    if (quoted) {
      if (character === quoted) quoted = undefined
      else current += character
      started = true
      continue
    }

    if (character === '"' || character === "'") {
      quoted = character
      started = true
      continue
    }

    if (/\s/.test(character)) {
      flush()
      continue
    }

    current += character
    started = true
  }

  if (escaped) current += "\\"
  flush()

  return args
}

/**
 * Values for the rows the user did not change. An untouched row keeps the value already in the document, so a
 * stored secret never has to be rendered to be preserved.
 */
export function resolveSecretRows(rows: readonly McpSecretRow[], stored: Record<string, string> | undefined) {
  return rows.reduce<Record<string, string>>((result, row) => {
    const key = row.key.trim()
    if (!key) return result
    result[key] = row.value || stored?.[key] || ""

    return result
  }, {})
}

/** Rows for editing an existing map, with values left blank so stored secrets stay masked. */
export function secretRows(stored: Record<string, string> | undefined): McpSecretRow[] {
  return Object.keys(stored ?? {}).map((key) => ({ key, value: "" }))
}

export function buildMcpServerConfig(input: {
  transport: McpTransport
  command: string
  arguments: string
  directory: string
  url: string
  timeout: string
  environment: Record<string, string>
  headers: Record<string, string>
  /** The definition being edited; its unexposed properties are carried over. */
  original?: ServerConfig
}): ServerConfig {
  const original = input.original
  const timeout = buildTimeout(original?.timeout, input.timeout)
  // Only properties that carry a value are present, so saving never writes empty placeholders into the document.
  const shared = {
    ...(original?.disabled === undefined ? {} : { disabled: original.disabled }),
    ...(original?.codemode === undefined ? {} : { codemode: original.codemode }),
    ...(original?.protocol === undefined ? {} : { protocol: original.protocol }),
    ...(timeout === undefined ? {} : { timeout }),
  }

  if (input.transport === "local") {
    const directory = input.directory.trim()

    return {
      ...shared,
      type: "local",
      command: [input.command.trim(), ...parseArguments(input.arguments)].filter((item) => item.length > 0),
      ...(directory ? { cwd: directory } : {}),
      ...(Object.keys(input.environment).length > 0 ? { environment: input.environment } : {}),
    }
  }

  return {
    ...shared,
    type: "remote",
    url: input.url.trim(),
    ...(Object.keys(input.headers).length > 0 ? { headers: input.headers } : {}),
    // OAuth settings only describe a remote server, so they survive an edit that stays remote.
    ...(original?.type === "remote" && original.oauth !== undefined ? { oauth: original.oauth } : {}),
  }
}

export function buildTimeout(original: TimeoutConfig | undefined, startup: string): TimeoutConfig | undefined {
  const value = startup.trim()

  if (!value) return original && Object.keys(original).length > 0 ? original : undefined

  return { ...original, startup: Number(value) }
}

export type McpDraftErrors = Partial<Record<"name" | "scope" | "command" | "url" | "timeout", string>>

/** Validation messages are translation keys so the dialog stays the only place that formats text. */
export function validateMcpDraft(input: {
  name: string
  scope: McpConfigScope
  /** The project whose configuration would receive a project-scope definition. */
  directory: string | undefined
  transport: McpTransport
  command: string
  url: string
  timeout: string
  /** Names already defined in the scope being written, excluding the server being edited. */
  taken: readonly string[]
}): McpDraftErrors {
  const errors: McpDraftErrors = {}
  const name = input.name.trim()

  if (!name) errors.name = "settings.mcp.error.nameRequired"
  else if (!isMcpServerName(name)) errors.name = "settings.mcp.error.nameInvalid"
  else if (input.taken.includes(name)) errors.name = "settings.mcp.error.nameTaken"

  // Project scope writes the nearest project document, so the form needs a project to target.
  if (input.scope === "project" && !input.directory) errors.scope = "settings.mcp.error.scopeUnavailable"

  if (input.transport === "local") {
    if (!input.command.trim()) errors.command = "settings.mcp.error.commandRequired"
  } else {
    const url = input.url.trim()

    if (!url) errors.url = "settings.mcp.error.urlRequired"
    else if (!isSupportedUrl(url)) errors.url = "settings.mcp.error.urlInvalid"
  }

  const timeout = input.timeout.trim()
  if (timeout && !(Number.isInteger(Number(timeout)) && Number(timeout) > 0)) errors.timeout = "settings.mcp.error.timeoutInvalid"

  return errors
}

export function isSupportedUrl(value: string) {
  try {
    return supportedSchemes.has(new URL(value).protocol)
  } catch {
    return false
  }
}

/** The command line a saved local server runs, shown read-only in the server list. */
export function describeCommand(config: ServerConfig) {
  return config.type === "local" ? config.command.join(" ") : config.url
}

export function transportLabel(config: ServerConfig | undefined) {
  if (!config) return "settings.mcp.transport.unknown"
  return config.type === "local" ? "settings.mcp.transport.local" : "settings.mcp.transport.remote"
}

function documentScope(path: string | undefined, directory: string | undefined): McpConfigScope {
  if (!path || !directory) return "global"
  const file = normalizePath(path)
  const root = normalizePath(directory)

  return file === root || file.startsWith(`${root}/`) ? "project" : "global"
}

// Windows and default macOS filesystems compare paths case-insensitively, and documents may use either separator.
function normalizePath(value: string) {
  return value.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()
}
