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
  /** The recorded unified diff, when the turn's snapshot or the tool's metadata kept one. */
  patch?: string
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
  patch?: string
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

/**
 * Tools whose recorded files are changes, not just reads. `script_execute` reports the files its
 * execution changed, so a generated artifact appears beside the edits and writes that produced it.
 */
const changedTools = new Set(["edit", "write", "patch", "script_execute"])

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
    files.set(path, fileEntry(path, diffStatus(diff.status), diff.additions, diff.deletions, diff.patch))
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
      // is the only real evidence of how many lines it changed. A loaded diff that kept no patch still
      // lets the tool's recorded patch through, so a real change is never reported as unavailable.
      const recorded = changed ? tool.files?.find((file) => normalizePath(file.file) === path) : undefined
      const counted = changed && existing === undefined ? inputCounts(tool) : undefined

      if (changed) changedPaths.add(path)

      files.set(path, {
        ...entry,
        additions: entry.additions ?? (changed ? (recorded?.additions ?? counted?.additions) : undefined),
        deletions: entry.deletions ?? (changed ? (recorded?.deletions ?? counted?.deletions) : undefined),
        patch: entry.patch ?? recorded?.patch,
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

/** The added and deleted lines of the turn's changes; a read file never contributes. */
export function fileActivityTotals(activity: FileActivity) {
  return {
    additions: activity.changed.reduce((total, file) => total + (file.additions ?? 0), 0),
    deletions: activity.changed.reduce((total, file) => total + (file.deletions ?? 0), 0),
  }
}

/** One line of a recorded patch, numbered in the old file, the new file, or both. */
export type FileActivityDiffLine = {
  kind: "add" | "remove" | "context"
  text: string
  oldNumber?: number
  newNumber?: number
}

export type FileActivityDiffHunk = {
  header: string
  lines: FileActivityDiffLine[]
}

/**
 * Splits a recorded unified diff into hunks with real line numbers.
 *
 * Only `@@` hunks become rows: file headers and git metadata are not code. A patch that is binary or
 * unparseable yields no hunks, so the caller can say the change has no textual diff instead of
 * inventing one.
 */
export function parsePatch(patch: string): readonly FileActivityDiffHunk[] {
  if (/^(Binary files|GIT binary patch)/m.test(patch)) return []

  const hunks: FileActivityDiffHunk[] = []
  let oldNumber = 0
  let newNumber = 0

  for (const line of patch.split("\n")) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)

    if (header) {
      oldNumber = Number(header[1])
      newNumber = Number(header[2])
      hunks.push({ header: line, lines: [] })
      continue
    }

    const hunk = hunks.at(-1)

    if (!hunk || line.startsWith("\\")) continue

    if (line.startsWith("+")) {
      hunk.lines.push({ kind: "add", text: line.slice(1), newNumber })
      newNumber += 1
      continue
    }

    if (line.startsWith("-")) {
      hunk.lines.push({ kind: "remove", text: line.slice(1), oldNumber })
      oldNumber += 1
      continue
    }

    hunk.lines.push({ kind: "context", text: line.startsWith(" ") ? line.slice(1) : line, oldNumber, newNumber })
    oldNumber += 1
    newNumber += 1
  }

  return hunks
}

/** The added source a reader would copy out of a change, with a trailing newline when non-empty. */
export function addedCode(hunks: readonly FileActivityDiffHunk[]) {
  const lines = hunks.flatMap((hunk) => hunk.lines.filter((line) => line.kind === "add").map((line) => line.text))

  return lines.length === 0 ? "" : `${lines.join("\n")}\n`
}

/**
 * What the recorded tool activity says happened, in one sentence.
 *
 * This is evidence, not a model's explanation: it counts statuses and tools the turn actually ran. The
 * UI labels it as such so it is never mistaken for a verified narrative of intent.
 */
export function fileActivityEvidence(activity: FileActivity) {
  const created = activity.changed.filter((file) => file.status === "added").length
  const removed = activity.changed.filter((file) => file.status === "deleted").length
  const modified = activity.changed.length - created - removed
  const parts = [
    created > 0 ? `created ${created} ${created === 1 ? "file" : "files"}` : "",
    modified > 0 ? `modified ${modified} ${modified === 1 ? "file" : "files"}` : "",
    removed > 0 ? `deleted ${removed} ${removed === 1 ? "file" : "files"}` : "",
  ].filter(Boolean)
  const read = activity.analyzed.length

  if (parts.length === 0) return read > 0 ? `Read ${read} ${read === 1 ? "file" : "files"}.` : ""

  const changed = parts.join(", ")
  const inspected = read > 0 ? ` and read ${read} more` : ""

  return `${changed.charAt(0).toUpperCase()}${changed.slice(1)}${inspected}.`
}

function fileEntry(
  path: string,
  status: FileActivityStatus,
  additions?: number,
  deletions?: number,
  patch?: string,
): FileActivityFile {
  return {
    path,
    name: getFilename(path),
    directory: getDirectory(path),
    status,
    additions,
    deletions,
    patch,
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
