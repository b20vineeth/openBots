import { getDirectory, getFilename } from "@openbots/util/path"
import { fileActivityTotals, parsePatch, type FileActivity, type FileActivityFile } from "./file-activity-model"

/** One changed file of an assistant response, as the panel lists and opens it. */
export type ResponseChangesFile = {
  path: string
  name: string
  directory: string
  status: FileActivityFile["status"]
  additions?: number
  deletions?: number
  /** The change recorded for this response, never the file's current state. */
  patch?: string
}

/** Everything one response changed, captured when its summary row opens the panel. */
export type ResponseChanges = {
  files: readonly ResponseChangesFile[]
  additions: number
  deletions: number
}

/**
 * The panel's data for one response.
 *
 * It reads only the response's recorded changes: a file that was merely read is not a change, and an
 * entry keeps the patch recorded when the response ran, so later edits never rewrite history.
 */
export function responseChanges(activity: FileActivity): ResponseChanges {
  const files = activity.changed.map((file) => ({
    path: file.path,
    name: file.name,
    directory: file.directory,
    status: file.status,
    additions: file.additions,
    deletions: file.deletions,
    patch: file.patch,
  }))

  return { files, ...fileActivityTotals(activity) }
}

/** Why a file's changes cannot be drawn, so the panel states it instead of inventing a diff. */
export type DiffAvailability = "recorded" | "binary" | "unavailable"

export function diffAvailability(file: ResponseChangesFile): DiffAvailability {
  if (file.patch === undefined) return "unavailable"
  if (parsePatch(file.patch).length === 0) return /^(Binary files|GIT binary patch)/m.test(file.patch) ? "binary" : "unavailable"

  return "recorded"
}

/** "3 files changed" with the right singular form, matching the summary row and panel header. */
export function changedFileLabel(count: number) {
  return `${count} ${count === 1 ? "file" : "files"} changed`
}

/** The file's project-relative directory, preferring the normalized path over the stored split. */
export function directoryOf(file: ResponseChangesFile) {
  const directory = getDirectory(file.path)

  return directory === "." ? file.directory : directory
}

export function fileNameOf(file: ResponseChangesFile) {
  return getFilename(file.path)
}
