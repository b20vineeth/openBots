import { For, Show, createMemo } from "solid-js"
import { FileIcon } from "@openbots/ui/file-icon"
import { Icon } from "@openbots/ui/icon"
import {
  fileActivityCounts,
  type FileActivity,
  type FileActivityFile,
  type FileActivityRange,
  type FileActivityTab,
} from "./file-activity-model"
import "./file-activity.css"

export type FileActivitySectionProps = {
  activity: FileActivity
  tab: FileActivityTab
  onTabChange: (tab: FileActivityTab) => void
  /** Expansion is host-owned, so it survives status updates and conversation switches. */
  open: boolean
  onToggle: () => void
  onOpenDiff: (path: string) => void
  onOpenFile: (path: string, range?: FileActivityRange) => void
}

const tabs: readonly { id: FileActivityTab; label: string }[] = [
  { id: "changed", label: "Changed" },
  { id: "analyzed", label: "Analyzed" },
  { id: "all", label: "All" },
]

/**
 * The files one assistant turn read and changed, below its checklist.
 *
 * It projects only what the turn's real tool calls recorded: a changed row opens the session's
 * existing review panel on that file's diff, and an analyzed row opens the existing file preview.
 * Nothing here infers a change from prose, and a file both read and changed is listed once in All.
 */
export function FileActivitySection(props: FileActivitySectionProps) {
  const counts = createMemo(() => fileActivityCounts(props.activity))
  const files = createMemo(() => {
    if (props.tab === "changed") return props.activity.changed
    if (props.tab === "analyzed") return props.activity.analyzed

    return props.activity.all
  })

  const empty = () => (props.tab === "changed" ? "No files changed in this turn." : "No files inspected in this turn.")

  return (
    <section
      data-component="file-activity"
      data-open={props.open ? "true" : "false"}
      data-tab={props.tab}
      aria-label="File Activity"
    >
      <div data-slot="file-activity-header">
        <span data-slot="file-activity-icon" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6">
            <path d="M5 2.5h6.5L16 7v10.5H5z" stroke-linejoin="round" />
            <path d="M11.5 2.5V7H16" stroke-linejoin="round" />
            <path d="M8 11.5h4M8 14h4" stroke-linecap="round" />
          </svg>
        </span>
        <span data-slot="file-activity-title">File Activity</span>
        <span data-slot="file-activity-summary">
          {counts().changed} changed · {counts().analyzed} analyzed
        </span>
        <button
          type="button"
          data-slot="file-activity-toggle"
          aria-expanded={props.open}
          aria-label={props.open ? "Collapse file activity" : "Expand file activity"}
          onClick={() => props.onToggle()}
        >
          <span data-slot="file-activity-chevron" aria-hidden="true">
            <Icon name="chevron-down" size="small" />
          </span>
        </button>
      </div>

      <Show when={props.open}>
        <div data-slot="file-activity-tabs" role="tablist" aria-label="File activity filters">
          <For each={tabs}>
            {(tab) => (
              <button
                type="button"
                role="tab"
                data-slot="file-activity-tab"
                data-active={props.tab === tab.id ? "true" : undefined}
                aria-selected={props.tab === tab.id}
                onClick={() => props.onTabChange(tab.id)}
              >
                {tab.label}
                <span data-slot="file-activity-tab-count">{counts()[tab.id]}</span>
              </button>
            )}
          </For>
        </div>

        <Show
          when={files().length > 0}
          fallback={<p data-slot="file-activity-empty">{empty()}</p>}
        >
          <ul data-slot="file-activity-list" role="tabpanel" aria-label={tabs.find((tab) => tab.id === props.tab)?.label}>
            <For each={files()}>
              {(file) => (
                <li data-slot="file-activity-item" data-status={file.status} data-failed={file.failed ? "true" : undefined}>
                  <button
                    type="button"
                    data-slot="file-activity-file"
                    aria-label={describe(file)}
                    onClick={() => (file.status === "analyzed" ? props.onOpenFile(file.path, file.ranges[0]) : props.onOpenDiff(file.path))}
                  >
                    <span data-slot="file-activity-file-icon" aria-hidden="true">
                      <FileIcon node={{ path: file.path, type: "file" }} />
                    </span>
                    <span data-slot="file-activity-file-name">{file.name}</span>
                    <span data-slot="file-activity-file-path">{file.directory}</span>
                    <span data-slot="file-activity-file-meta">
                      <Show when={file.status === "analyzed"}>
                        <span data-slot="file-activity-ranges">{rangeLabel(file.ranges)}</span>
                      </Show>
                      <span data-slot="file-activity-tools">{toolLabel(file)}</span>
                      <Show when={file.status !== "analyzed"}>
                        <span data-slot="file-activity-status" data-type={file.status}>
                          {statusLetter(file.status)}
                        </span>
                        <Show when={file.additions !== undefined || file.deletions !== undefined}>
                          <span data-slot="file-activity-added">{`+${file.additions ?? 0}`}</span>
                          <span data-slot="file-activity-deleted">{`−${file.deletions ?? 0}`}</span>
                        </Show>
                      </Show>
                      <Show when={file.failed}>
                        <span data-slot="file-activity-failed">Failed</span>
                      </Show>
                    </span>
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Show>
    </section>
  )
}

function statusLetter(status: FileActivityFile["status"]) {
  if (status === "added") return "A"
  if (status === "deleted") return "D"

  return "M"
}

function rangeLabel(ranges: readonly FileActivityRange[]) {
  const range = ranges[0]

  if (!range) return "Read"
  const start = `L${range.start}`

  return range.end === undefined || range.end === range.start ? start : `${start}–${range.end}`
}

function toolLabel(file: FileActivityFile) {
  if (file.tools.length === 0) return ""

  return file.operations > 1 ? `${file.tools.join(", ")} ×${file.operations}` : file.tools.join(", ")
}

function describe(file: FileActivityFile) {
  if (file.status === "analyzed") return `Open ${file.path}, ${toolLabel(file) || "inspected"}`

  return `Open the diff for ${file.path}, ${file.status}, ${file.additions ?? 0} added and ${file.deletions ?? 0} deleted`
}
