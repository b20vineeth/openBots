import type { FileDiffInfo } from "@openbots/client/promise"
import { getDirectory, getFilename } from "@openbots/util/path"

/** Which list of the section is showing. */
export type FileActivityTab = "changed" | "analyzed" | "all"

/** A changed file keeps the diff's own status; an analyzed one was only inspected. */
export type FileActivityStatus = "added" | "modified" | "deleted" | "analyzed"

/** The lines a read tool inspected, 1-based and inclusive. */
export type FileActivityRange = { start: number; end?: number }

export type FileActivityFile = {
  path: string
  name: string
  directory: string
  status: FileActivityStatus
  additions?: number
  deletions?: number
  /** At least one operation on this file failed. */
  failed: boolean
  /** The distinct tools that touched it, in first-seen order. */
  tools: readonly string[]
  operations: number
  ranges: readonly FileActivityRange[]
}

export type FileActivityChangedFile = {
  file: string
  additions?: number
  deletions?: number
  status?: string
}

/** One real tool call, reduced to what file tracking needs. */
export type FileActivityTool = {
  name: string
  input: Record<string, unknown>
  status: "running" | "completed" | "error"
  /** The files a patch/write recorded in its metadata. */
  files?: readonly FileActivityChangedFile[]
}

export type FileActivity = {
  changed: readonly FileActivityFile[]
  analyzed: readonly FileActivityFile[]
  /** Every file once: a changed file is never repeated as analyzed. */
  all: readonly FileActivityFile[]
  /** File tool calls, so the section can hide when a turn touched no files. */
  operations: number
}

const changedTools = new Set(["edit", "write", "patch"])

export function projectFileActivity(
  tools: readonly FileActivityTool[],
  diffs: readonly FileDiffInfo[] | undefined,
): FileActivity {
  const files = new Map<string, FileActivityFile>()
  const changedPaths = new Set<string>()
  // Diff entries own their status and counts; a tool must never downgrade them.
  const authoritative = new Set<string>()
  let operations = 0

  // A finished turn's snapshots are authoritative: they include changes made by shell commands and
  // carry the real added/deleted counts, so a tool never overwrites them.
  for (const diff of diffs ?? []) {
    const path = normalizePath(diff.file)

    if (!path) continue
    files.set(path, fileEntry(path, diffStatus(diff.status), diff.additions, diff.deletions))
    changedPaths.add(path)
    authoritative.add(path)
  }

  for (const tool of tools) {
    const paths = toolPaths(tool)

    if (paths.length === 0) continue
    operations++

    for (const path of paths) {
      const existing = files.get(path)
      const failed = tool.status === "error"
      // An edit that failed without recording a diff did not change the file, so it is evidence only.
      const changed = changedTools.has(tool.name) && !(failed && tool.files === undefined && !changedPaths.has(path))
      const entry = existing ?? fileEntry(path, changed ? toolFileStatus(tool, path) : "analyzed")
      const ranges = tool.name === "read" ? readRange(tool.input) : []
      // Without a loaded turn diff (a running turn, or a workspace without git) the tool's own metadata
      // is the only real evidence of how many lines it changed.
      const recorded = changed && existing === undefined ? tool.files?.find((file) => normalizePath(file.file) === path) : undefined
      const counted = changed && existing === undefined ? inputCounts(tool) : undefined

      if (changed) changedPaths.add(path)

      files.set(path, {
        ...entry,
        additions: entry.additions ?? (changed ? (recorded?.additions ?? counted?.additions) : undefined),
        deletions: entry.deletions ?? (changed ? (recorded?.deletions ?? counted?.deletions) : undefined),
        status: authoritative.has(path)
          ? entry.status
          : changed
            ? toolFileStatus(tool, path)
            : changedPaths.has(path)
              ? entry.status
              : "analyzed",
        failed: entry.failed || failed,
        tools: entry.tools.includes(tool.name) ? entry.tools : [...entry.tools, tool.name],
        operations: entry.operations + 1,
        ranges: mergeRanges(entry.ranges, ranges),
      })
    }
  }

  const all = [...files.values()].sort(byPath)
  const changed = all.filter((file) => changedPaths.has(file.path))
  const analyzed = all.filter((file) => !changedPaths.has(file.path))

  return { changed, analyzed, all, operations }
}

export function fileActivityCounts(activity: FileActivity) {
  return {
    changed: activity.changed.length,
    analyzed: activity.analyzed.length,
    all: activity.all.length,
  }
}

function fileEntry(
  path: string,
  status: FileActivityStatus,
  additions?: number,
  deletions?: number,
): FileActivityFile {
  return {
    path,
    name: getFilename(path),
    directory: getDirectory(path),
    status,
    additions,
    deletions,
    failed: false,
    tools: [],
    operations: 0,
    ranges: [],
  }
}

function mergeRanges(current: readonly FileActivityRange[], next: readonly FileActivityRange[]) {
  if (next.length === 0) return current

  const merged = [...current]

  for (const range of next) {
    if (!merged.some((item) => item.start === range.start && item.end === range.end)) merged.push(range)
  }

  return merged
}

function toolPaths(tool: FileActivityTool) {
  const listed = tool.files?.flatMap((file) => {
    const path = normalizePath(file.file)

    return path ? [path] : []
  })

  if (listed && listed.length > 0) return [...new Set(listed)]

  // A glob's path is a directory pattern, not a file the turn touched.
  if (tool.name === "glob") return []

  const path = pathOf(tool.input)

  return path ? [path] : []
}

function toolFileStatus(tool: FileActivityTool, path: string): FileActivityStatus {
  const listed = tool.files?.find((file) => normalizePath(file.file) === path)?.status

  if (listed === "added" || listed === "deleted") return listed
  if (tool.name === "write" && tool.files === undefined) return "added"

  return "modified"
}

function diffStatus(status: FileDiffInfo["status"]): FileActivityStatus {
  if (status === "added" || status === "deleted") return status

  return "modified"
}

function pathOf(input: Record<string, unknown>) {
  for (const key of ["path", "file", "filePath"]) {
    const value = input[key]

    if (typeof value === "string") {
      const path = normalizePath(value)

      if (path) return path
    }
  }

  return undefined
}

/** The lines a write/edit/patch input itself adds and removes, when no diff was recorded. */
function inputCounts(tool: FileActivityTool): { additions?: number; deletions?: number } | undefined {
  const content = tool.input.content
  const before = tool.input.oldString
  const after = tool.input.newString
  const patch = tool.input.patchText ?? tool.input.patch

  if (tool.name === "write" && typeof content === "string") return { additions: lineCount(content), deletions: 0 }
  if (tool.name === "edit" && typeof before === "string" && typeof after === "string")
    return { additions: lineCount(after), deletions: lineCount(before) }

  if (tool.name === "patch" && typeof patch === "string") {
    const lines = patch.split("\n")

    return {
      additions: lines.filter((line) => line.startsWith("+") && !line.startsWith("+++")).length,
      deletions: lines.filter((line) => line.startsWith("-") && !line.startsWith("---")).length,
    }
  }

  return undefined
}

function lineCount(text: string) {
  if (text.length === 0) return 0

  return text.replace(/\n$/, "").split("\n").length
}

function readRange(input: Record<string, unknown>): readonly FileActivityRange[] {
  const offset = typeof input.offset === "number" && input.offset > 0 ? input.offset : 1
  const limit = typeof input.limit === "number" && input.limit > 0 ? input.limit : undefined

  if (limit === undefined && offset === 1) return []

  return [{ start: offset, end: limit === undefined ? undefined : offset + limit - 1 }]
}

function normalizePath(path: string) {
  const value = path.trim().replaceAll("\\", "/").replace(/^\.\//, "")

  return value.length === 0 ? undefined : value
}

function byPath(a: FileActivityFile, b: FileActivityFile) {
  return a.path.localeCompare(b.path)
}
