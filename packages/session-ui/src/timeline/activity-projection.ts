import type { SessionMessageAssistant, SessionMessageInfo, SessionStatus } from "@openbots/client/promise"
import type {
  ActivityDetail,
  ActivityGroup,
  ActivityItem,
  ActivityKind,
  ActivityProjection,
  ActivityStatus,
  ActivitySummary,
} from "./activity-event"

export const ACTIVITY_SHELL_OUTPUT_LIMIT = 64 * 1024

const SECRET_PATTERNS = [
  /(?:api[_-]?key|access[_-]?token|auth[_-]?token|secret|password|bearer\s+)[=:\s]+["']?([a-zA-Z0-9_\-\.]{12,})["']?/gi,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[a-zA-Z0-9]{36,}\b/g, // GitHub tokens
  /\bey[a-zA-Z0-9_\-]{20,}\.[a-zA-Z0-9_\-]{20,}\.[a-zA-Z0-9_\-]{20,}\b/g, // JWTs
]

/**
 * Redacts sensitive API keys, tokens, and credentials from displayable text.
 */
export function redactSensitiveData(input: string): string {
  if (!input) return input
  let redacted = input
  for (const pattern of SECRET_PATTERNS) {
    redacted = redacted.replace(pattern, (match, p1) => {
      if (typeof p1 === "string" && p1) {
        return match.replace(p1, "[REDACTED]")
      }
      return "[REDACTED]"
    })
  }
  return redacted
}

/**
 * Truncates terminal/shell output safely to 64 KB tail.
 */
export function truncateTail(content: string, limitBytes: number = ACTIVITY_SHELL_OUTPUT_LIMIT): string {
  if (!content) return ""
  if (content.length <= limitBytes) return content
  const excess = content.length - limitBytes
  return `[...truncated ${excess} bytes...]\n` + content.slice(-limitBytes)
}

function resolveActivityKind(name: string): ActivityKind {
  switch (name) {
    case "edit":
    case "write":
    case "patch":
      return "file_edit"
    case "read":
    case "glob":
    case "grep":
      return "file_read"
    case "shell":
      return "command"
    case "websearch":
    case "webfetch":
      return "search"
    case "browser":
    case "tabs.open":
    case "navigate":
    case "click":
    case "fill":
      return "browser"
    case "mcp":
    case "mcp-resource":
      return "mcp"
    case "subagent":
      return "subagent"
    default:
      if (name.startsWith("mcp_")) return "mcp"
      if (name.startsWith("browser_")) return "browser"
      return "generic_tool"
  }
}

function formatTitle(name: string, kind: ActivityKind, input: Record<string, unknown>): string {
  if (kind === "file_edit") {
    const file = String(input.path ?? input.file ?? input.filePath ?? "")
    return file ? `Edit ${file}` : `Edit file`
  }
  if (kind === "file_read") {
    if (name === "read") {
      const file = String(input.path ?? input.file ?? input.filePath ?? "")
      return file ? `Read ${file}` : `Read file`
    }
    if (name === "grep") {
      const pattern = String(input.pattern ?? input.query ?? "")
      return pattern ? `Grep for "${pattern}"` : `Search files`
    }
    if (name === "glob") {
      const pattern = String(input.pattern ?? "")
      return pattern ? `Find files "${pattern}"` : `Find files`
    }
  }
  if (kind === "command") {
    const cmd = String(input.command ?? input.cmd ?? "")
    return cmd ? `Run ${cmd}` : `Execute shell command`
  }
  if (kind === "search") {
    const q = String(input.query ?? input.url ?? "")
    return q ? `Search ${q}` : `Web search`
  }
  if (kind === "browser") {
    const action = String(input.action ?? name)
    const target = String(input.url ?? input.selector ?? "")
    return target ? `Browser ${action}: ${target}` : `Browser action (${action})`
  }
  if (kind === "mcp") {
    return `MCP: ${name}`
  }
  if (kind === "subagent") {
    const prompt = String(input.prompt ?? input.task ?? "")
    return prompt ? `Agent: ${prompt.slice(0, 40)}` : `Delegated subagent task`
  }
  return `Tool: ${name}`
}

function extractDetails(name: string, kind: ActivityKind, input: Record<string, unknown>, tool: any): ActivityDetail {
  if (kind === "file_edit") {
    const file = String(input.path ?? input.file ?? "")
    const patch = typeof input.patch === "string" ? input.patch : undefined
    return {
      type: "diff",
      file,
      patch,
    }
  }
  if (kind === "command") {
    const command = redactSensitiveData(String(input.command ?? ""))
    let rawOutput = ""
    if (tool.state.status === "completed" && Array.isArray(tool.state.content)) {
      rawOutput = tool.state.content
        .map((c: any) => (typeof c === "string" ? c : c?.text ?? JSON.stringify(c)))
        .join("\n")
    }
    const outputTail = rawOutput ? truncateTail(redactSensitiveData(rawOutput)) : undefined
    return {
      type: "command",
      command,
      outputTail,
      exitCode: tool.state.status === "completed" ? 0 : tool.state.status === "error" ? 1 : undefined,
    }
  }
  if (kind === "file_read") {
    const file = String(input.path ?? input.file ?? "")
    return {
      type: "read",
      files: file ? [file] : [],
    }
  }
  return {
    type: "generic",
    input,
    output: tool.state.status === "completed" ? tool.state.content : undefined,
  }
}

function buildSummary(items: readonly ActivityItem[], durationMs: number): ActivitySummary {
  let filesEdited = 0
  let filesRead = 0
  let commandsRun = 0

  for (const item of items) {
    if (item.kind === "file_edit") filesEdited++
    else if (item.kind === "file_read") filesRead++
    else if (item.kind === "command") commandsRun++
  }

  const parts: string[] = []
  if (filesEdited > 0) parts.push(`${filesEdited} file${filesEdited > 1 ? "s" : ""} edited`)
  if (filesRead > 0) parts.push(`${filesRead} file${filesRead > 1 ? "s" : ""} read`)
  if (commandsRun > 0) parts.push(`${commandsRun} command${commandsRun > 1 ? "s" : ""} run`)

  const text = parts.length > 0 ? parts.join(", ") : `${items.length} step${items.length > 1 ? "s" : ""}`
  return {
    filesEdited,
    filesRead,
    commandsRun,
    totalDurationMs: durationMs,
    text,
  }
}

export function projectActivities(
  messages: readonly SessionMessageInfo[],
  sessionStatus?: SessionStatus,
): ActivityProjection {
  const groups: ActivityGroup[] = []
  let totalActivities = 0

  // Filter only assistant messages (Never expose private reasoning)
  const assistantMessages = messages.filter(
    (msg): msg is SessionMessageAssistant => msg.type === "assistant" && Array.isArray(msg.content),
  )

  let turnIndex = 0
  for (const msg of assistantMessages) {
    turnIndex++
    const seenToolIDs = new Set<string>()
    const items: ActivityItem[] = []

    const turnStartedAt = msg.time.created ? new Date(msg.time.created).getTime() : Date.now()
    let turnCompletedAt = msg.time.completed ? new Date(msg.time.completed).getTime() : undefined

    for (const content of msg.content) {
      // STRICT PRIVACY: Ignore all model reasoning blocks
      if (content.type !== "tool") continue

      const tool = content
      if (seenToolIDs.has(tool.id)) continue
      seenToolIDs.add(tool.id)

      const input = (tool.state && typeof tool.state === "object" && "input" in tool.state && typeof tool.state.input === "object" && tool.state.input)
        ? (tool.state.input as Record<string, unknown>)
        : {}

      let status: ActivityStatus = "running"
      let error: { message: string; code?: string } | undefined

      if (tool.state.status === "completed") {
        status = "completed"
      } else if (tool.state.status === "error") {
        status = "failed"
        const errObj = tool.state.error
        error = {
          message: typeof errObj === "object" && errObj && "message" in errObj ? String(errObj.message) : "Tool error",
          code: typeof errObj === "object" && errObj && "type" in errObj ? String(errObj.type) : undefined,
        }
      } else if (sessionStatus?.type === "idle" && !tool.time.completed) {
        status = "cancelled"
      }

      const kind = resolveActivityKind(tool.name)
      const rawTitle = formatTitle(tool.name, kind, input)
      const title = redactSensitiveData(rawTitle)

      const startedAt = tool.time.created ? new Date(tool.time.created).getTime() : turnStartedAt
      const completedAt = tool.time.completed ? new Date(tool.time.completed).getTime() : undefined
      const durationMs = completedAt && startedAt ? Math.max(0, completedAt - startedAt) : undefined

      const details = extractDetails(tool.name, kind, input, tool)

      items.push({
        id: tool.id,
        messageID: msg.id,
        kind,
        name: tool.name,
        title,
        status,
        startedAt,
        completedAt,
        durationMs,
        error,
        details,
      })
    }

    if (items.length === 0) continue

    totalActivities += items.length

    let groupStatus: ActivityStatus = "completed"
    if (items.some((i) => i.status === "failed")) {
      groupStatus = "failed"
    } else if (items.some((i) => i.status === "cancelled")) {
      groupStatus = "cancelled"
    } else if (items.some((i) => i.status === "running")) {
      groupStatus = "running"
    }

    const groupDuration = (turnCompletedAt ?? Date.now()) - turnStartedAt
    const summary = buildSummary(items, Math.max(0, groupDuration))

    // Active/running groups expand by default; completed ones stay collapsed
    const isExpandedDefault = groupStatus === "running" || groupStatus === "failed"

    groups.push({
      id: `group_${msg.id}`,
      assistantMessageID: msg.id,
      turnIndex,
      status: groupStatus,
      items,
      summary,
      startedAt: turnStartedAt,
      completedAt: turnCompletedAt,
      isExpandedDefault,
    })
  }

  const activeGroup = groups.find((g) => g.status === "running")

  return {
    groups,
    activeGroup,
    totalActivities,
  }
}
