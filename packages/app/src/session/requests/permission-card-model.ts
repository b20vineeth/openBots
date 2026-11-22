import type { PermissionRequest } from "@openbots/client/promise"
import type { IconProps } from "@openbots/ui/icon"
import { Permission } from "@openbots/schema/permission"

export type PermissionCardCategory =
  | "terminal"
  | "file_read"
  | "file_write"
  | "file_delete"
  | "external_directory"
  | "git"
  | "browser"
  | "script"
  | "mcp"
  | "utcp"
  | "openapi"
  | "plugin"
  | "skill"
  | "subagent"
  | "network"
  | "environment"
  | "database"
  | "cloud"
  | "container"
  | "security"
  | "question"
  | "todo"
  | "search"
  | "code"
  | "generic"

export type PermissionCardTone = "danger" | "warning" | "info" | "neutral"

export type PermissionCardDetail = {
  labelKey: string
  value?: string
  valueKey?: string
  code?: boolean
}

export type PermissionCardModel = {
  category: PermissionCardCategory
  icon: IconProps["name"]
  tone: PermissionCardTone
  titleKey: string
  descriptionKey: string
  details: PermissionCardDetail[]
  notes: string[]
  hintKey: string
  warningKey?: string
  destructive: boolean
  /** The backend stores a standing rule only when it has a save pattern and low/medium risk. */
  allowAlways: boolean
}

/** Ordered from the most consequential, so an operation is named by what it destroys first. */
const severity: readonly Permission.CriticalCategory[] = [
  "project_worktree_delete",
  "bulk_delete",
  "folder_delete",
  "file_delete",
  "sensitive_overwrite",
  "security_credential_change",
  "destructive_git",
  "database_change",
  "destructive_shell",
  "mcp_operation",
  "external_cli_operation",
  "browser_action",
  "extension.install",
  "extension.uninstall",
  "extension.update",
  "extension.source",
  "extension.execute",
  "extension.dependencies",
  "extension.credentials",
  "extension.submodules",
]

const criticalTitles: Partial<Record<Permission.CriticalCategory, string>> = {
  file_delete: "session.permission.inline.title.file_delete",
  folder_delete: "session.permission.inline.title.folder_delete",
  bulk_delete: "session.permission.inline.title.bulk_delete",
  project_worktree_delete: "session.permission.inline.title.project_worktree_delete",
  sensitive_overwrite: "session.permission.inline.title.sensitive_overwrite",
  destructive_git: "session.permission.inline.title.destructive_git",
  database_change: "session.permission.inline.title.database_change",
  mcp_operation: "session.permission.inline.title.mcp_operation",
  external_cli_operation: "session.permission.inline.title.external_cli_operation",
  browser_action: "session.permission.inline.title.browser_action",
  security_credential_change: "session.permission.inline.title.security_credential_change",
}

const categoryIcons: Record<PermissionCardCategory, IconProps["name"]> = {
  terminal: "terminal",
  file_read: "filetree",
  file_write: "edit",
  file_delete: "trash",
  external_directory: "folder",
  git: "branch",
  browser: "globe",
  script: "code",
  mcp: "mcp",
  utcp: "plug",
  openapi: "plug",
  plugin: "extensions",
  skill: "graduation-cap",
  subagent: "subagent",
  network: "globe",
  environment: "key-round",
  database: "server",
  cloud: "cloud-upload",
  container: "cube",
  security: "shield",
  question: "help",
  todo: "checklist",
  search: "magnifying-glass",
  code: "code",
  generic: "status",
}

const categoryTones: Record<PermissionCardCategory, PermissionCardTone> = {
  terminal: "danger",
  file_read: "info",
  file_write: "warning",
  file_delete: "danger",
  external_directory: "warning",
  git: "warning",
  browser: "warning",
  script: "danger",
  mcp: "info",
  utcp: "info",
  openapi: "info",
  plugin: "info",
  skill: "info",
  subagent: "info",
  network: "info",
  environment: "danger",
  database: "danger",
  cloud: "danger",
  container: "danger",
  security: "danger",
  question: "info",
  todo: "info",
  search: "info",
  code: "info",
  generic: "neutral",
}

const categoryWarnings: Partial<Record<PermissionCardCategory, string>> = {
  file_delete: "session.permission.inline.warning.file_delete",
  git: "session.permission.card.warning.git",
  plugin: "session.permission.card.warning.extension",
  environment: "session.permission.card.warning.environment",
  database: "session.permission.card.warning.database",
  cloud: "session.permission.card.warning.cloud",
  container: "session.permission.card.warning.container",
  security: "session.permission.card.warning.security",
  script: "session.permission.card.warning.script",
}

export function permissionCardModel(
  request: PermissionRequest,
  input: Record<string, unknown> = {},
  options: { readonly project?: string; readonly notes?: readonly string[] } = {},
): PermissionCardModel {
  const metadata = request.metadata ?? {}
  const critical = requestCategories(request)
  const first = severity.find((value) => critical.includes(value))
  const command =
    stringValue(input.command) ??
    stringValue(metadata.command) ??
    (request.resources.length > 0 ? request.resources.filter((value) => value !== "*").join("\n") : undefined)
  const workdir = stringValue(input.workdir) ?? stringValue(metadata.workdir)
  const category = categoryFor(request, input, critical, first, command)
  // A script is named for what it is, not for the worst category its source happens to match: the
  // approval is one plan covering content, runtime, grants and credentials together.
  const titleKey =
    category === "script"
      ? "session.permission.card.title.script"
      : first === undefined
        ? `session.permission.card.title.${category}`
        : (criticalTitles[first] ?? `session.permission.card.title.${category}`)
  const descriptionKey =
    category === "script"
      ? "session.permission.card.description.script"
      : first?.startsWith("extension.") === true
        ? "session.permission.card.description.extension"
        : `session.permission.card.description.${category}`
  const warningKey =
    category === "script"
      ? "session.permission.card.warning.script"
      : first === undefined
        ? categoryWarnings[category]
        : first.startsWith("extension.")
          ? "session.permission.card.warning.extension"
          : `session.permission.inline.warning.${first}`
  const notes = [...(options.notes ?? []), ...stringArray(metadata.summary)]
    .map((value) => redactSensitiveText(value))
    .filter((value) => value.trim() !== "")

  return {
    category,
    icon: categoryIcons[category],
    tone: categoryTones[category],
    titleKey,
    descriptionKey,
    details: detailsFor(request, input, metadata, category, command, workdir, options.project),
    notes,
    hintKey: "session.permission.card.hint",
    ...(warningKey === undefined ? {} : { warningKey }),
    destructive: warningKey !== undefined,
    allowAlways: permitsPermanent(request),
  }
}

function categoryFor(
  request: PermissionRequest,
  input: Record<string, unknown>,
  critical: readonly Permission.CriticalCategory[],
  first: Permission.CriticalCategory | undefined,
  command: string | undefined,
): PermissionCardCategory {
  if (request.metadata?.kind === "script_execute") return "script"
  if (
    first === "project_worktree_delete" ||
    first === "bulk_delete" ||
    first === "folder_delete" ||
    first === "file_delete"
  )
    return "file_delete"
  if (first === "sensitive_overwrite") return "environment"
  if (first === "destructive_git") return "git"
  if (first === "destructive_shell") return "terminal"
  if (first === "database_change") return "database"
  if (first === "mcp_operation") return "mcp"
  if (first === "external_cli_operation") return "plugin"
  if (first === "browser_action") return "browser"
  if (first === "security_credential_change") return "security"
  if (first?.startsWith("extension.") === true || critical.some((value) => value.startsWith("extension."))) return "plugin"

  const action = request.action.toLowerCase()
  const metadata = request.metadata ?? {}
  if (metadata.server !== undefined && metadata.tool !== undefined) return "mcp"
  if (typeof metadata.source === "string" && /utcp/i.test(metadata.source)) return "utcp"
  if (typeof metadata.source === "string" && /openapi/i.test(metadata.source)) return "openapi"
  if (action.startsWith("playwright.")) return "browser"
  if (action.startsWith("mcp.") || action === "openbots_list_mcp_resources" || action === "openbots_read_mcp_resource")
    return "mcp"
  if (action === "utcp" || action.startsWith("utcp.")) return "utcp"
  if (action === "openapi" || action.startsWith("openapi.")) return "openapi"
  if (action === "shell" || command !== undefined) {
    if (isGit(command)) return "git"
    if (isDatabase(command)) return "database"
    if (isContainer(command)) return "container"
    if (isCloud(command)) return "cloud"
    if (action === "shell") return "terminal"
  }
  if (action === "webfetch" || action === "websearch") return "network"
  if (action === "read" || action === "openbots_read")
    return isCredentialPath(pathOf(request, input)) ? "environment" : "file_read"
  if (action === "edit" || action === "write" || action === "patch") {
    const path = pathOf(request, input)
    return isCredentialPath(path) ? "environment" : "file_write"
  }
  if (action === "external_directory") return "external_directory"
  if (action === "skill") return "skill"
  if (action === "subagent") return "subagent"
  if (action === "question") return "question"
  if (action === "todo") return "todo"
  if (action === "glob" || action === "grep" || action === "list") return "search"
  if (action === "external_cli" || action === "cli") return "plugin"
  if (
    action.startsWith("parse_file") ||
    action.startsWith("find_") ||
    action.startsWith("list_symbols") ||
    action.startsWith("get_") ||
    action.startsWith("index_project")
  )
    return "code"
  return "generic"
}

function detailsFor(
  request: PermissionRequest,
  input: Record<string, unknown>,
  metadata: Record<string, unknown>,
  category: PermissionCardCategory,
  command: string | undefined,
  workdir: string | undefined,
  project: string | undefined,
): PermissionCardDetail[] {
  const path = pathOf(request, input)
  const target = targetOf(request, input)
  const operation = operationFor(category, request.action, command)

  switch (category) {
    case "terminal":
      return compact([
        detail("session.permission.card.label.command", command, undefined, true),
        detail("session.permission.card.label.workingDirectory", workdir),
        detail("session.permission.card.label.project", project),
      ])
    case "file_read":
      return compact([
        detail("session.permission.card.label.path", path),
        detail("session.permission.card.label.operation", undefined, "session.permission.card.operation.readFile"),
        detail("session.permission.card.label.project", project),
      ])
    case "file_write":
      return compact([
        detail("session.permission.card.label.path", path),
        detail("session.permission.card.label.operation", undefined, "session.permission.card.operation.modifyFile"),
        detail("session.permission.card.label.project", project),
      ])
    case "file_delete":
      return compact([
        detail("session.permission.card.label.path", path),
        detail("session.permission.card.label.target", targetFromCommand(command)),
        detail("session.permission.card.label.operation", undefined, "session.permission.card.operation.delete"),
        detail("session.permission.card.label.command", command, undefined, true),
        detail("session.permission.card.label.project", project),
      ])
    case "external_directory":
      return compact([
        detail("session.permission.card.label.path", path),
        detail("session.permission.card.label.operation", undefined, "session.permission.card.operation.accessFolder"),
        detail("session.permission.card.label.project", project),
      ])
    case "git":
      return compact([
        detail("session.permission.card.label.operation", operation.value, operation.valueKey),
        detail("session.permission.card.label.workingDirectory", workdir),
        detail("session.permission.card.label.command", command, undefined, true),
        detail("session.permission.card.label.project", project),
      ])
    case "script":
      return scriptDetails(request, metadata, command, workdir, project)
    case "browser":
      return compact([
        detail("session.permission.card.label.target", target),
        detail("session.permission.card.label.operation", operation.value, operation.valueKey),
        detail("session.permission.card.label.browserContext", stringValue(input.session) ?? stringValue(metadata.session)),
        detail("session.permission.card.label.project", project),
      ])
    case "mcp":
      return compact([
        detail("session.permission.card.label.integration", stringValue(metadata.server)),
        detail("session.permission.card.label.tool", stringValue(metadata.tool) ?? request.action),
        detail("session.permission.card.label.operation", undefined, "session.permission.card.operation.callTool"),
        detail("session.permission.card.label.target", targetFromUnknown(metadata.input)),
        detail("session.permission.card.label.project", project),
      ])
    case "utcp":
      return compact([
        detail("session.permission.card.label.integration", stringValue(metadata.provider) ?? stringValue(metadata.source)),
        detail("session.permission.card.label.tool", stringValue(metadata.tool) ?? request.action),
        detail("session.permission.card.label.transport", stringValue(metadata.transport)),
        detail("session.permission.card.label.operation", undefined, "session.permission.card.operation.callIntegration"),
        detail("session.permission.card.label.target", targetFromUnknown(metadata.input)),
        detail("session.permission.card.label.project", project),
      ])
    case "openapi":
      return compact([
        detail("session.permission.card.label.connection", stringValue(metadata.connection)),
        detail("session.permission.card.label.operation", stringValue(metadata.operation) ?? request.action),
        detail(
          "session.permission.card.label.method",
          [stringValue(metadata.method), stringValue(metadata.path)].filter(Boolean).join(" ") || undefined,
        ),
        detail("session.permission.card.label.project", project),
      ])
    case "plugin":
      return compact([
        detail("session.permission.card.label.operation", request.action),
        detail("session.permission.card.label.scope", scopeOf(request)),
        detail("session.permission.card.label.project", project),
      ])
    case "skill":
      return compact([
        detail("session.permission.card.label.skill", scopeOf(request)),
        detail("session.permission.card.label.operation", undefined, "session.permission.card.operation.loadSkill"),
        detail("session.permission.card.label.project", project),
      ])
    case "subagent":
      return compact([
        detail("session.permission.card.label.agent", scopeOf(request)),
        detail("session.permission.card.label.operation", undefined, "session.permission.card.operation.delegate"),
        detail("session.permission.card.label.project", project),
      ])
    case "network":
      return compact([
        detail("session.permission.card.label.target", target ?? scopeOf(request)),
        detail(
          "session.permission.card.label.operation",
          undefined,
          request.action === "websearch" ? "session.permission.card.operation.search" : "session.permission.card.operation.fetch",
        ),
        detail("session.permission.card.label.project", project),
      ])
    case "environment":
      return compact([
        detail("session.permission.card.label.path", path),
        detail("session.permission.card.label.operation", undefined, "session.permission.card.operation.accessCredentials"),
        detail("session.permission.card.label.project", project),
        detail("session.permission.card.label.command", command === path ? undefined : command, undefined, true),
      ])
    case "database":
      return compact([
        detail("session.permission.card.label.operation", undefined, "session.permission.card.operation.queryDatabase"),
        detail("session.permission.card.label.command", command, undefined, true),
        detail("session.permission.card.label.workingDirectory", workdir),
        detail("session.permission.card.label.project", project),
      ])
    case "cloud":
      return compact([
        detail("session.permission.card.label.operation", undefined, "session.permission.card.operation.cloudOperation"),
        detail("session.permission.card.label.command", command, undefined, true),
        detail("session.permission.card.label.workingDirectory", workdir),
        detail("session.permission.card.label.project", project),
      ])
    case "container":
      return compact([
        detail("session.permission.card.label.operation", undefined, "session.permission.card.operation.containerOperation"),
        detail("session.permission.card.label.command", command, undefined, true),
        detail("session.permission.card.label.workingDirectory", workdir),
        detail("session.permission.card.label.project", project),
      ])
    case "security":
      return compact([
        detail("session.permission.card.label.operation", request.action),
        detail("session.permission.card.label.scope", scopeOf(request)),
        detail("session.permission.card.label.project", project),
      ])
    case "question":
      return compact([
        detail("session.permission.card.label.operation", undefined, "session.permission.card.operation.askQuestion"),
        detail("session.permission.card.label.project", project),
      ])
    case "todo":
      return compact([
        detail("session.permission.card.label.operation", undefined, "session.permission.card.operation.updateTodos"),
        detail("session.permission.card.label.project", project),
      ])
    case "search":
      return compact([
        detail("session.permission.card.label.query", scopeOf(request)),
        detail("session.permission.card.label.operation", undefined, "session.permission.card.operation.searchFiles"),
        detail("session.permission.card.label.project", project),
      ])
    case "code":
      return compact([
        detail("session.permission.card.label.operation", request.action),
        detail("session.permission.card.label.target", target),
        detail("session.permission.card.label.project", project),
      ])
    case "generic":
      return compact([
        detail("session.permission.card.label.operation", request.action),
        detail("session.permission.card.label.scope", scopeOf(request)),
        detail("session.permission.card.label.project", project),
      ])
  }
}

/**
 * One plan, stated in the user's terms. A script's approval is bound to its content hash plus every
 * field shown here, so a changed byte, argument, directory, runtime or credential name is a new
 * request instead of a reused answer.
 */
function scriptDetails(
  request: PermissionRequest,
  metadata: Record<string, unknown>,
  command: string | undefined,
  workdir: string | undefined,
  project: string | undefined,
): PermissionCardDetail[] {
  const script = isRecord(metadata.script) ? metadata.script : {}
  const args = Array.isArray(script.args)
    ? script.args.filter((value): value is string => typeof value === "string")
    : []
  const credentials = Array.isArray(script.credentials)
    ? script.credentials.filter((value): value is string => typeof value === "string")
    : []
  const timeout = typeof script.timeoutMs === "number" ? `${script.timeoutMs} ms` : undefined
  const preview = command === undefined ? undefined : truncatePreview(command)

  return compact([
    detail("session.permission.script.purpose", stringValue(script.purpose)),
    detail("session.permission.script.language", stringValue(script.language)),
    detail("session.permission.script.runtime", stringValue(script.runtime)),
    detail("session.permission.card.label.workingDirectory", stringValue(script.workdir) ?? workdir),
    detail(
      "session.permission.script.arguments",
      args.length === 0 ? "—" : args.join(" "),
      undefined,
      args.length > 0,
    ),
    detail("session.permission.script.filesystem", stringValue(script.filesystem)),
    detail("session.permission.script.network", stringValue(script.network)),
    detail(
      "session.permission.script.credentials",
      credentials.length === 0 ? "—" : credentials.join(", "),
    ),
    detail("session.permission.script.timeout", timeout),
    detail("session.permission.script.risk", stringValue(metadata.risk)),
    detail("session.permission.script.hash", stringValue(script.scriptHash) ?? request.resources[0]),
    detail("session.permission.script.preview", preview, undefined, true),
    detail("session.permission.card.label.project", project),
  ])
}

/** The card scrolls its code block, but the approval itself always covers the whole content hash. */
function truncatePreview(source: string) {
  const limit = 2_000
  return source.length <= limit
    ? source
    : `${source.slice(0, limit)}\n… ${source.length - limit} more characters (the approval covers the full script hash).`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function operationFor(
  category: PermissionCardCategory,
  action: string,
  command: string | undefined,
): { value?: string; valueKey?: string } {
  if (category === "git") {
    const subcommand = command?.match(/\bgit\s+(?:-\S+\s+)*([a-z][a-z-]*)/i)?.[1]
    return subcommand === undefined
      ? { valueKey: "session.permission.card.operation.gitCommand" }
      : { value: `git ${subcommand}` }
  }
  if (category === "browser") {
    const name = action.startsWith("playwright.") ? action.slice("playwright.".length) : action
    return name.length === 0
      ? { valueKey: "session.permission.card.operation.browserAction" }
      : { value: name }
  }
  return {}
}

function permitsPermanent(request: PermissionRequest) {
  const risk = stringValue(request.metadata?.risk)
  const save = request.save

  return Array.isArray(save) && save.length > 0 && (risk === "low" || risk === "medium")
}

function requestCategories(request: PermissionRequest): Permission.CriticalCategory[] {
  const critical = request.metadata?.critical

  if (!Array.isArray(critical)) return []
  const known = new Set<string>(Permission.CriticalCategories)

  return critical.filter(
    (value): value is Permission.CriticalCategory => typeof value === "string" && known.has(value),
  )
}

function detail(labelKey: string, value?: string, valueKey?: string, code = false): PermissionCardDetail | undefined {
  if (value === undefined && valueKey === undefined) return undefined

  return {
    labelKey,
    ...(value === undefined ? {} : { value: redactSensitiveText(value) }),
    ...(valueKey === undefined ? {} : { valueKey }),
    ...(code ? { code: true } : {}),
  }
}

function compact(details: ReadonlyArray<PermissionCardDetail | undefined>): PermissionCardDetail[] {
  return details.filter((value): value is PermissionCardDetail => value !== undefined)
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []
}

function scopeOf(request: PermissionRequest) {
  const resources = request.resources.map((value) => value.trim()).filter((value) => value !== "" && value !== "*")

  return resources.length === 0 ? undefined : resources.slice(0, 4).join(", ")
}

function pathOf(request: PermissionRequest, input: Record<string, unknown>) {
  return (
    stringValue(input.path) ??
    stringValue(input.file) ??
    stringValue(request.metadata?.filepath) ??
    (request.action === "read" || request.action === "edit" || request.action === "write" || request.action === "patch"
      ? scopeOf(request)
      : undefined)
  )
}

function targetOf(request: PermissionRequest, input: Record<string, unknown>) {
  return (
    stringValue(input.url) ??
    stringValue(input.query) ??
    targetFromUnknown(input) ??
    targetFromUnknown(request.metadata?.input) ??
    scopeOf(request)
  )
}

function targetFromUnknown(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined

  for (const key of ["url", "uri", "path", "file", "resource", "id", "query", "name"]) {
    const candidate = stringValue((value as Record<string, unknown>)[key])

    if (candidate !== undefined) return candidate
  }
}

function targetFromCommand(command: string | undefined) {
  if (command === undefined) return
  const words = command.trim().split(/\s+/)
  const heads = words[0]?.toLowerCase() === "git" ? 2 : 1
  const targets = words
    .slice(heads)
    .filter((word) => word.length > 0 && !word.startsWith("-") && !/^\/[a-z]$/i.test(word))

  return targets.length === 0 ? undefined : targets.slice(0, 3).join(", ")
}

function isCredentialPath(path: string | undefined) {
  return path !== undefined && /(^|[\\/])(\.env(\..+)?|\.npmrc|\.netrc|\.pypirc|id_rsa|id_ed25519|credentials|secrets)([\\/]|$)/i.test(path)
}

function isGit(command: string | undefined) {
  return command !== undefined && /^\s*git(?:\s|$)/i.test(command)
}

function isDatabase(command: string | undefined) {
  if (command === undefined) return false

  return /^\s*(psql|mysql|sqlite3?|sqlcmd|mongosh?|redis-cli)\b/i.test(command) ||
    /\b(drop\s+(table|database)|truncate\s+table|delete\s+from|alter\s+table)\b/i.test(command)
}

function isContainer(command: string | undefined) {
  return command !== undefined && /^\s*(docker|podman|kubectl|helm)\b/i.test(command)
}

function isCloud(command: string | undefined) {
  return command !== undefined && /^\s*(aws|gcloud|az|terraform|pulumi|vercel|flyctl|heroku)\b/i.test(command)
}

/** Secrets stay out of the transcript even when the command or target carries them. */
export function redactSensitiveText(value: string) {
  return value
    .replace(/(https?:\/\/)([^/\s:@]+):([^/\s@]+)@/gi, "$1$2:[redacted]@")
    .replace(/([?&](?:token|key|api_key|apikey|access_token|secret|password|signature|sig)=)[^&\s]+/gi, "$1[redacted]")
    .replace(/\bAuthorization:\s*(?:Bearer|Basic)?\s*[^\s'"]+/gi, "Authorization: [redacted]")
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, "$1[redacted]")
    .replace(/(--(?:password|passwd|token|secret|api-key|access-key|client-secret)(?:\s+|=))([^\s]+)/gi, "$1[redacted]")
    .replace(
      /(?<![?&])\b(password|passwd|pass|token|secret|api[_-]?key|access[_-]?key|client[_-]?secret|private[_-]?key)(\s*[=:]\s*)(["']?)([^"'\s&]+)\3/gi,
      "$1$2$3[redacted]$3",
    )
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, "[redacted]")
    .replace(/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, "[redacted]")
}
