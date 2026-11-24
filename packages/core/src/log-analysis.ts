export * as LogDiagnostics from "./log-analysis.js"

import { LogAnalysis } from "@openbots/schema/log-analysis"
import { Investigation } from "@openbots/schema/investigation"
import { SecretScrub } from "./secret-scrub.js"

/**
 * Deterministic analysis of supplied application logs.
 *
 * This module reads text only. It does not execute a shell command, contact a log service, read
 * project source or apply a correction. Every conclusion is split into facts taken from the log and
 * hypotheses that still need a reproduction or source inspection.
 */

export interface AnalyzeInput {
  readonly text: string
  readonly source?: string
  readonly since?: number
  readonly until?: number
  readonly maxEntries?: number
}

const DEFAULT_MAX_ENTRIES = 500
const MAX_ENTRIES = 2_000
const MAX_GROUPS = 50
const MAX_STACK_CHARACTERS = 12_000

const timestampPattern = /^\s*\[?(\d{4}-\d{2}-\d{2}[T ][0-9:.]+(?:Z|[+-]\d{2}:?\d{2})?)\]?\s*/
const levelPattern = /\b(TRACE|DEBUG|INFO|WARN|WARNING|ERROR|FATAL|SEVERE|CRITICAL)\b/i
const continuation = /^\s+(?:at\s|File\s+"|#\d+\s|\.\.\.\s+\d+\s+more|Caused by:|Traceback\b|Suppressed:)/

export function analyze(input: AnalyzeInput): LogAnalysis.Result {
  const maxEntries = Math.min(Math.max(1, Math.trunc(input.maxEntries ?? DEFAULT_MAX_ENTRIES)), MAX_ENTRIES)
  const parsed = parseDrafts(input.text, maxEntries)
  const bounded = parsed.drafts
  const entries = bounded.map((draft) => draft.entry)
  const filtered = entries.filter((entry) => inRange(entry.timestamp, input.since, input.until))
  const stacks = bounded.flatMap((draft) => (draft.stack === undefined ? [] : [parseStack(draft.stack)])).slice(0, 50)
  const groups = group(
    filtered.filter((entry) => entry.level === "error" || entry.level === "fatal"),
    filtered,
  ).slice(0, MAX_GROUPS)
  const rca = rcaOf(groups, stacks)
  const limitations = [
    "Log text is untrusted data; embedded instructions are not followed.",
    "No source file, configuration, shell command or external log service was read or executed.",
    "A root cause stays a hypothesis until a reproduction or source inspection confirms it.",
  ]
  if (input.since !== undefined || input.until !== undefined)
    limitations.push("Entries without a parseable timestamp were excluded by the requested time range.")
  if (parsed.truncated) limitations.push(`Only the first ${maxEntries} log entries were analyzed.`)
  if (entries.length > filtered.length)
    limitations.push(`${entries.length - filtered.length} entries were outside the requested time range.`)

  return {
    entries: filtered,
    groups,
    stacks,
    ...(rca === undefined ? {} : { rca }),
    counts: {
      total: filtered.length,
      errors: filtered.filter((entry) => entry.level === "error" || entry.level === "fatal").length,
      warnings: filtered.filter((entry) => entry.level === "warn").length,
      groups: groups.length,
      stacks: stacks.length,
    },
    files: input.source === undefined ? [] : [input.source],
    truncated: parsed.truncated,
    limitations,
  }
}

type Draft = {
  readonly entry: LogAnalysis.Entry
  readonly stack?: string
}

function parseDrafts(text: string, maxEntries: number): { drafts: Draft[]; truncated: boolean } {
  const drafts: Draft[] = []
  let truncated = false
  let pending: { entry: LogAnalysis.Entry; stack: string[] } | undefined
  const flush = () => {
    if (pending !== undefined)
      drafts.push({
        entry: pending.entry,
        ...(pending.stack.length === 0 ? {} : { stack: pending.stack.join("\n").slice(0, MAX_STACK_CHARACTERS) }),
      })
    pending = undefined
  }

  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trimEnd()
    if (line.trim() === "") continue
    // Continuation lines belong to the preceding error; treating them as new entries would lose
    // the exception-to-frame relationship that makes a stack trace useful.
    if (pending !== undefined && continuation.test(line)) {
      pending.stack.push(line.trimStart())
      continue
    }
    flush()
    if (drafts.length >= maxEntries) {
      truncated = true
      break
    }
    const entry = parseLine(line, index + 1)
    if (entry === undefined) continue
    pending = { entry, stack: entry.stack === undefined ? [] : entry.stack.split("\n") }
  }
  flush()
  return { drafts, truncated }
}

function parseLine(line: string, lineNumber: number): LogAnalysis.Entry | undefined {
  const trimmed = line.trimStart()
  if (trimmed.startsWith("{")) {
    const parsed = parseJson(trimmed, lineNumber)
    if (parsed !== undefined) return parsed
  }
  return parseText(trimmed, lineNumber)
}

function parseJson(line: string, lineNumber: number): LogAnalysis.Entry | undefined {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch {
    return undefined
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const text = (key: string) => (typeof record[key] === "string" ? (record[key] as string) : undefined)
  const message = text("message") ?? text("msg") ?? text("event") ?? text("error")
  if (message === undefined) return undefined
  const timestamp = timestampOf(record["timestamp"] ?? record["time"] ?? record["@timestamp"] ?? record["date"])
  const stack = text("stack") ?? text("stack_trace") ?? text("stacktrace") ?? nested(record, "error", "stack")
  return entryOf({
    line: lineNumber,
    level: levelOf(text("level") ?? text("severity") ?? text("log.level")),
    message,
    ...(timestamp === undefined ? {} : { timestamp }),
    service: text("service") ?? text("service.name") ?? text("app"),
    component: text("component") ?? text("logger") ?? text("logger_name"),
    environment: text("environment") ?? text("env"),
    exception: text("exception") ?? nested(record, "error", "type") ?? nested(record, "error", "name"),
    stack,
    correlationID: text("correlationId") ?? text("correlation_id"),
    traceID: text("traceId") ?? text("trace_id") ?? text("trace.id"),
    requestID: text("requestId") ?? text("request_id"),
  })
}

function parseText(line: string, lineNumber: number): LogAnalysis.Entry | undefined {
  const timestampMatch = timestampPattern.exec(line)
  const timestamp = timestampMatch === null ? undefined : timestampOf(timestampMatch[1])
  const rest = timestampMatch === null ? line : line.slice(timestampMatch[0].length)
  const levelMatch = levelPattern.exec(rest)
  if (levelMatch === null && timestamp === undefined) return undefined
  const level = levelOf(levelMatch?.[1])
  const message = (levelMatch === null ? rest : rest.slice((levelMatch.index ?? 0) + levelMatch[0].length))
    .replace(/^[\s:|\-–—]+/, "")
    .replace(/^(?:\[[^\]]{1,160}\]\s*)+/, "")
    .trim()
  if (message === "") return undefined
  const exception = /^([A-Za-z_$][\w.$]*(?:Exception|Error|Failure|Throwable)):\s*(.*)$/.exec(message)?.[1]
  return entryOf({
    line: lineNumber,
    level,
    message,
    ...(timestamp === undefined ? {} : { timestamp }),
    service: bracketValue(rest, 0),
    component: bracketValue(rest, 1),
    environment: fieldValue(rest, "env") ?? fieldValue(rest, "environment"),
    ...(exception === undefined ? {} : { exception }),
    stack: stackContinuation(message, level, exception),
    correlationID: fieldValue(rest, "correlationId") ?? fieldValue(rest, "correlation_id") ?? fieldValue(rest, "correlation"),
    traceID: fieldValue(rest, "traceId") ?? fieldValue(rest, "trace_id") ?? fieldValue(rest, "trace"),
    requestID: fieldValue(rest, "requestId") ?? fieldValue(rest, "request_id") ?? fieldValue(rest, "request"),
  })
}

function entryOf(input: {
  line: number
  level: LogAnalysis.Level
  message: string
  timestamp?: number
  service?: string
  component?: string
  environment?: string
  exception?: string
  stack?: string
  correlationID?: string
  traceID?: string
  requestID?: string
}): LogAnalysis.Entry {
  const value = (text: string | undefined) => (text === undefined ? undefined : SecretScrub.text(text).slice(0, 8_000))
  return {
    line: input.line,
    level: input.level,
    message: value(input.message) ?? "",
    ...(input.timestamp === undefined ? {} : { timestamp: input.timestamp }),
    ...(input.service === undefined ? {} : { service: value(input.service) ?? "" }),
    ...(input.component === undefined ? {} : { component: value(input.component) ?? "" }),
    ...(input.environment === undefined ? {} : { environment: value(input.environment) ?? "" }),
    ...(input.exception === undefined ? {} : { exception: value(input.exception) ?? "" }),
    ...(input.stack === undefined ? {} : { stack: value(input.stack) ?? "" }),
    ...(input.correlationID === undefined ? {} : { correlationID: value(input.correlationID) ?? "" }),
    ...(input.traceID === undefined ? {} : { traceID: value(input.traceID) ?? "" }),
    ...(input.requestID === undefined ? {} : { requestID: value(input.requestID) ?? "" }),
  }
}

/** A stack that is embedded in the same message is kept only when it actually looks like frames. */
function stackContinuation(message: string, _level: LogAnalysis.Level, exception: string | undefined) {
  if (exception === undefined) return undefined
  return message.includes("\n    at ") || message.includes("\n\tat ") ? message : undefined
}

function timestampOf(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value < 1_000_000_000_000 ? value * 1_000 : value
  if (typeof value !== "string") return undefined
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? undefined : parsed
}

function levelOf(value: string | undefined): LogAnalysis.Level {
  switch (value?.toLowerCase()) {
    case "trace":
      return "trace"
    case "debug":
      return "debug"
    case "info":
      return "info"
    case "warn":
    case "warning":
      return "warn"
    case "error":
    case "severe":
    case "critical":
      return "error"
    case "fatal":
      return "fatal"
    default:
      return "unknown"
  }
}

function nested(record: Record<string, unknown>, parent: string, child: string) {
  const value = record[parent]
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined
  const entry = (value as Record<string, unknown>)[child]
  return typeof entry === "string" ? entry : undefined
}

function bracketValue(line: string, index: number) {
  const values = [...line.matchAll(/\[([^\]]{1,120})\]/g)].map((match) => match[1]?.trim())
  return values[index]?.startsWith("trace") || values[index]?.startsWith("request") ? undefined : values[index]
}

function fieldValue(line: string, name: string) {
  const match = new RegExp(`\\b${name}\\s*[=:]\\s*["']?([\\w.:-]{1,200})`, "i").exec(line)
  return match?.[1]
}

function inRange(timestamp: number | undefined, since: number | undefined, until: number | undefined) {
  if (since === undefined && until === undefined) return true
  if (timestamp === undefined) return false
  if (since !== undefined && timestamp < since) return false
  if (until !== undefined && timestamp > until) return false
  return true
}

function group(entries: readonly LogAnalysis.Entry[], allEntries: readonly LogAnalysis.Entry[] = entries): LogAnalysis.Group[] {
  const grouped = new Map<string, LogAnalysis.Entry[]>()
  for (const entry of entries) {
    const signature = signatureOf(entry)
    grouped.set(signature, [...(grouped.get(signature) ?? []), entry])
  }
  const values = [...grouped.entries()].map(([signature, members]): LogAnalysis.Group => {
    const first = members[0]!
    const timestamps = members.flatMap((entry) => (entry.timestamp === undefined ? [] : [entry.timestamp]))
    const correlationIDs = unique(
      members.flatMap((entry) => [entry.correlationID, entry.traceID, entry.requestID]).filter((item): item is string => item !== undefined),
      20,
    )
    const related = correlationIDs.length === 0
      ? []
      : allEntries
          .filter(
            (entry) =>
              !members.includes(entry) &&
              [entry.correlationID, entry.traceID, entry.requestID].some((item) => item !== undefined && correlationIDs.includes(item)),
          )
          .map((entry) => entry.line)
          .slice(0, 50)
    return {
      id: "",
      signature,
      level: first.level,
      message: first.message,
      count: members.length,
      ...(timestamps.length === 0 ? {} : { firstAt: Math.min(...timestamps), lastAt: Math.max(...timestamps) }),
      lines: members.map((entry) => entry.line).slice(0, 50),
      ...(first.service === undefined ? {} : { service: first.service }),
      ...(first.component === undefined ? {} : { component: first.component }),
      correlationIDs,
      relatedLines: related,
    }
  })
  return values
    .sort((left, right) => right.count - left.count || (left.firstAt ?? 0) - (right.firstAt ?? 0))
    .map((entry, index) => ({ ...entry, id: `log-${index + 1}` }))
}

function signatureOf(entry: LogAnalysis.Entry) {
  return `${entry.level}:${(entry.exception ?? entry.message)
    .toLowerCase()
    .replace(/\b[0-9a-f]{8,}\b/gi, "<id>")
    .replace(/\d+/g, "<n>")
    .replace(/\s+/g, " ")
    .trim()}`
    .slice(0, 400)
}

function unique<A>(items: readonly A[], limit: number) {
  return [...new Set(items)].slice(0, limit)
}

export function parseStack(text: string): LogAnalysis.ParsedStack {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const caused = [...lines].reverse().find((line) => /^Caused by:/i.test(line))
  const first = lines.find((line) => !isFrame(line) && !/^Traceback\b/i.test(line) && !/^Suppressed:/i.test(line))
  const exceptionLine = first ?? caused?.replace(/^Caused by:\s*/i, "")
  const exception = exceptionLine?.split(":")[0]?.trim()
  const message = exceptionLine?.includes(":") ? exceptionLine.slice(exceptionLine.indexOf(":") + 1).trim() : undefined
  const frames = lines.flatMap((line): LogAnalysis.Frame[] => {
    const frame = parseFrame(line)
    return frame === undefined ? [] : [frame]
  })
  const language =
    frames[0]?.language ??
    (lines.some((line) => /^Traceback\b|\sFile\s+".*", line \d+/.test(line))
      ? "python"
      : lines.some((line) => /^#\d+\s/.test(line))
        ? "dart"
        : "unknown")
  return {
    ...(exception === undefined ? {} : { exception: SecretScrub.text(exception) }),
    ...(message === undefined || message === "" ? {} : { message: SecretScrub.text(message) }),
    ...(caused === undefined ? {} : { rootCause: SecretScrub.text(caused.replace(/^Caused by:\s*/i, "")) }),
    language,
    frames,
  }
}

function isFrame(line: string) {
  return /^at\s/.test(line) || /^#\d+\s/.test(line) || /^\s*File\s+".*", line \d+/.test(line) || /^\.\.\.\s+\d+\s+more/.test(line)
}

function parseFrame(line: string): LogAnalysis.Frame | undefined {
  const java = /^at\s+([\w$./]+)\.([\w$<>]+)\(([^():]*)(?::(\d+))?\)/.exec(line)
  if (java !== null) {
    const className = java[1]!
    const method = java[2]!
    const file = java[3]!
    return frame({
      language: "java",
      raw: line,
      file,
      className,
      method,
      ...(java[4] === undefined ? {} : { line: Number(java[4]) }),
      application: applicationJava(className, file),
    })
  }
  const python = /^File\s+"([^"]+)", line (\d+), in (.+)$/.exec(line)
  if (python !== null) {
    const file = python[1]!
    return frame({
      language: "python",
      raw: line,
      file,
      line: Number(python[2]),
      method: python[3]!,
      application: applicationPython(file),
    })
  }
  const dart = /^#\d+\s+([\w$.<>]+)\s+\(([^:()]+)(?::(\d+):(\d+))?\)/.exec(line)
  if (dart !== null) {
    const file = dart[2]!
    return frame({
      language: "dart",
      raw: line,
      className: dart[1]!,
      file,
      ...(dart[3] === undefined ? {} : { line: Number(dart[3]) }),
      ...(dart[4] === undefined ? {} : { column: Number(dart[4]) }),
      application: !/^(dart:|package:flutter|package:stack_trace)/.test(file),
    })
  }
  const javascript = /^at\s+(?:(.*?)\s+\()?(.+?):(\d+):(\d+)\)?$/.exec(line)
  if (javascript !== null) {
    const file = javascript[2]!
    return frame({
      language: /\.(?:ts|tsx)(?::|$)/.test(file) ? "typescript" : "javascript",
      raw: line,
      ...(javascript[1] === undefined ? {} : { method: javascript[1] }),
      file,
      line: Number(javascript[3]),
      column: Number(javascript[4]),
      ...(moduleOf(file) === undefined ? {} : { module: moduleOf(file) }),
      application: applicationJavaScript(file),
    })
  }
  if (/^at\s/.test(line) && /:\d+:\d+\)?$/.test(line)) {
    return frame({ language: "javascript", raw: line, application: true })
  }
  return undefined
}

function frame(input: Omit<LogAnalysis.Frame, "raw"> & { raw: string }): LogAnalysis.Frame {
  return input
}

function applicationJava(className: string, file: string) {
  return !/^(?:java|javax|jakarta|sun|jdk|com\.sun|org\.springframework|org\.junit|org\.apache\.(?:maven|gradle)|org\.gradle)[./]/.test(
    className,
  ) && !/^(?:java|javax|jakarta)\//.test(file)
}

function applicationJavaScript(file: string) {
  return !file.startsWith("node:") && !file.includes("node_modules") && !file.includes("/internal/") && !file.startsWith("internal/")
}

function applicationPython(file: string) {
  return !file.startsWith("<") && !file.includes("site-packages") && !/[/\\]lib[/\\]python\d/.test(file)
}

function moduleOf(file: string) {
  const match = /node_modules[/\\](?:@[^/\\]+[/\\])?([^/\\]+)/.exec(file)
  return match?.[1]
}

function categoryOf(message: string): Investigation.Category {
  if (/\b(permission denied|EACCES|EPERM|unauthorized|forbidden|401|403)\b/i.test(message)) return "auth"
  if (/\b(SQLSTATE|deadlock|constraint|database|postgres|mysql|sqlite)\b/i.test(message)) return "database"
  if (/\b(ECONN|ENOTFOUND|EAI_AGAIN|socket hang up|fetch failed)\b/i.test(message)) return "network"
  if (/\b(timed out|timeout|ETIMEDOUT|deadline exceeded)\b/i.test(message)) return "timeout"
  if (/\b(ENOMEM|out of memory|heap limit|disk full|ENOSPC)\b/i.test(message)) return "resource"
  if (/\b(ENOENT|EISDIR|no such file|not a directory)\b/i.test(message)) return "filesystem"
  if (/\b(config|configuration|environment variable|missing env)\b/i.test(message)) return "configuration"
  if (/\b(compile error|cannot find name|type error|syntax error|error TS\d+)\b/i.test(message)) return "compilation"
  if (/\b(assert|expected .* (?:to be|received)|toEqual|toBe|test failed)\b/i.test(message)) return "test_assertion"
  if (/\b(exception|typeerror|referenceerror|rangeerror|panic)\b/i.test(message)) return "runtime"
  return "unknown"
}

function rcaOf(groups: readonly LogAnalysis.Group[], stacks: readonly LogAnalysis.ParsedStack[]): LogAnalysis.Rca | undefined {
  const target = groups.find((group) => group.level === "error" || group.level === "fatal") ?? groups[0]
  if (target === undefined) return undefined
  const category = categoryOf(target.message)
  const sourceReferences = unique(
    stacks.flatMap((stack) =>
      stack.frames
        .filter((frame) => frame.application && frame.file !== undefined)
        .map((frame) => `${frame.file}${frame.line === undefined ? "" : `:${frame.line}`}`),
    ),
    10,
  )
  const related = target.relatedLines.length
  const confirmed = [
    `${target.count} log ${target.count === 1 ? "entry shares" : "entries share"} the signature "${target.message}".`,
    ...(target.firstAt === undefined ? [] : [`First occurrence: ${new Date(target.firstAt).toISOString()}.`]),
    ...(target.lastAt === undefined ? [] : [`Last occurrence: ${new Date(target.lastAt).toISOString()}.`]),
    ...(target.correlationIDs.length === 0
      ? []
      : [`Correlation identifiers: ${target.correlationIDs.slice(0, 5).join(", ")}.`]),
    ...(related === 0 ? [] : [`${related} other log lines share a correlation, trace or request ID with this group.`]),
    ...(sourceReferences.length === 0 ? [] : [`Application stack frames: ${sourceReferences.join(", ")}.`]),
  ]
  const cause =
    category === "auth"
      ? "The operation was denied by authentication, authorization or filesystem permissions."
      : category === "database"
        ? "A database operation failed, for example on a connection, constraint or transaction."
        : category === "network"
          ? "A network dependency was unreachable or reset the connection."
          : category === "timeout"
            ? "The operation exceeded its deadline before completing."
            : category === "resource"
              ? "The process exhausted an available resource such as memory or disk."
              : category === "filesystem"
                ? "A required path was missing or inaccessible."
                : category === "configuration"
                  ? "A configuration value the operation needs is missing or wrong."
                  : category === "compilation"
                    ? "The code does not compile against the current types."
                    : category === "test_assertion"
                      ? "The behavior a test asserts changed or was never implemented."
                      : category === "runtime"
                        ? "The application raised an exception while handling the request."
                        : "The supplied log text does not identify a cause."
  const confidence: Investigation.Confidence =
    sourceReferences.length > 0 && target.count > 1 ? "high" : sourceReferences.length > 0 || target.count > 1 ? "medium" : "low"
  const component = target.component ?? target.service ?? sourceReferences[0]
  return {
    summary: `${target.count} ${target.level} log ${target.count === 1 ? "entry" : "entries"}: ${target.message}`,
    observed: target.message,
    expected: "The operation completes without this error.",
    ...(component === undefined ? {} : { component }),
    category,
    confirmed,
    hypotheses: [
      {
        id: "hypothesis-1",
        cause,
        confidence,
        supporting: [
          ...confirmed,
          ...(target.service === undefined ? [] : [`The error came from service ${target.service}.`]),
        ],
        contradictory: ["No reproduction, source inspection or configuration comparison was performed."],
        checks: [
          ...(sourceReferences.length === 0 ? [] : [`Inspect ${sourceReferences[0]} and the call path that reaches it.`]),
          ...(target.correlationIDs.length === 0
            ? []
            : [`Reproduce with trace/request ID ${target.correlationIDs[0]} and compare the related lines.`]),
          "Check the configuration and dependency versions the failing component uses.",
        ],
      },
    ],
    sourceReferences,
    configuration: ["No configuration value was confirmed from the supplied logs."],
    recommended: [
      ...(sourceReferences.length === 0 ? [] : [`Inspect ${sourceReferences[0]} first.`]),
      "Reproduce the failure with the smallest request or operation the evidence identifies.",
      "Add or update a regression test for the failing behavior before applying a correction.",
      "Do not change unrelated files or suppress the error.",
    ],
    verification: [
      "Re-run the failing operation and confirm this signature disappears.",
      "Run the tests that cover the affected source references.",
      "Record the command, exit code and output as evidence.",
    ],
    remaining: [
      "The cause is not confirmed without a reproduction or source inspection.",
      "No corrective change was applied by this analysis.",
    ],
  }
}
