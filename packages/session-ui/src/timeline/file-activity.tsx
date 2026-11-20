import { For, Show, createMemo, createSignal } from "solid-js"
import { FileIcon } from "@openbots/ui/file-icon"
import { Icon } from "@openbots/ui/icon"
import {
  addedCode,
  fileActivityCounts,
  fileActivityEvidence,
  fileActivityTotals,
  parsePatch,
  type FileActivity,
  type FileActivityDiffHunk,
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

// Diffs are read on demand, and a single change never renders an unbounded number of hunks.
const hunkLimit = 12

/**
 * The files one assistant turn read and changed, below its checklist.
 *
 * It projects only what the turn's real tool calls recorded: a changed row opens the session's
 * existing review panel on that file's diff, and an analyzed row opens the existing file preview.
 * Nothing here infers a change from prose, and a file both read and changed is listed once in All.
 */
export function FileActivitySection(props: FileActivitySectionProps) {
  const counts = createMemo(() => fileActivityCounts(props.activity))
  const totals = createMemo(() => fileActivityTotals(props.activity))
  const [expanded, setExpanded] = createSignal<string>()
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
          <Show when={counts().changed > 0}>
            <span data-slot="file-activity-total-added">{` · +${totals().additions}`}</span>
            <span data-slot="file-activity-total-deleted">{` −${totals().deletions}`}</span>
          </Show>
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

        <Show when={files().length > 0} fallback={<p data-slot="file-activity-empty">{empty()}</p>}>
          <Show when={fileActivityEvidence(props.activity)}>
            {(evidence) => (
              <p data-slot="file-activity-evidence">
                <span data-slot="file-activity-evidence-source">Recorded activity</span>
                <span>{evidence()}</span>
              </p>
            )}
          </Show>
          <ul
            data-slot="file-activity-list"
            role="tabpanel"
            aria-label={tabs.find((tab) => tab.id === props.tab)?.label}
          >
            <For each={files()}>
              {(file) => {
                const patch = createMemo(() => (file.patch ? parsePatch(file.patch) : []))
                const open = () => expanded() === file.path

                return (
                  <li
                    data-slot="file-activity-item"
                    data-status={file.status}
                    data-failed={file.failed ? "true" : undefined}
                    data-expanded={open() ? "true" : undefined}
                  >
                    <div data-slot="file-activity-row">
                      <Show when={patch().length > 0}>
                        <button
                          type="button"
                          data-slot="file-activity-expand"
                          aria-expanded={open()}
                          aria-label={`${open() ? "Collapse" : "Expand"} the diff for ${file.path}`}
                          onClick={() => setExpanded(open() ? undefined : file.path)}
                        >
                          <span data-slot="file-activity-expand-chevron" aria-hidden="true">
                            <Icon name="chevron-down" size="small" />
                          </span>
                        </button>
                      </Show>
                      <button
                        type="button"
                        data-slot="file-activity-file"
                        aria-label={describe(file)}
                        onClick={() =>
                          file.status === "analyzed"
                            ? props.onOpenFile(file.path, file.ranges[0])
                            : props.onOpenDiff(file.path)
                        }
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
                      <div data-slot="file-activity-actions">
                        <button
                          type="button"
                          data-slot="file-activity-open-file"
                          aria-label={`Open ${file.path} in the file panel`}
                          onClick={() => props.onOpenFile(file.path, file.ranges[0])}
                        >
                          <Icon name="outline-square-arrow" size="small" />
                        </button>
                        <Show when={file.status !== "analyzed"}>
                          <button
                            type="button"
                            data-slot="file-activity-view-diff"
                            aria-label={`View the diff for ${file.path}`}
                            onClick={() => props.onOpenDiff(file.path)}
                          >
                            <Icon name="outline-eye" size="small" />
                          </button>
                        </Show>
                      </div>
                    </div>
                    <Show when={open()}>
                      <FileActivityDiff file={file} hunks={patch()} onOpenDiff={() => props.onOpenDiff(file.path)} />
                    </Show>
                    <Show when={file.status !== "analyzed" && patch().length === 0}>
                      <p data-slot="file-activity-no-diff">
                        {file.patch
                          ? "This change has no textual diff to expand (binary or unsupported content)."
                          : "No before-state diff was recorded for this change. Open the file or the review panel for its current state."}
                      </p>
                    </Show>
                  </li>
                )
              }}
            </For>
          </ul>
        </Show>
      </Show>
    </section>
  )
}

/** The recorded unified diff for one expanded file, with line numbers and a copy action. */
function FileActivityDiff(props: {
  file: FileActivityFile
  hunks: readonly FileActivityDiffHunk[]
  onOpenDiff: () => void
}) {
  const [expandedHunks, setExpandedHunks] = createSignal(false)
  const [fullscreen, setFullscreen] = createSignal(false)
  const [copied, setCopied] = createSignal(false)
  const shown = createMemo(() => (expandedHunks() ? props.hunks : props.hunks.slice(0, hunkLimit)))
  const overflow = () => props.hunks.length > hunkLimit
  let scroller: HTMLDivElement | undefined

  const copy = async () => {
    const text = addedCode(props.hunks)

    if (!text) return
    await navigator.clipboard.writeText(text)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  // Hunk navigation moves the diff body only, never the transcript behind it.
  const jump = (direction: -1 | 1) => {
    if (!scroller) return
    const hunks = [...scroller.querySelectorAll<HTMLElement>("[data-slot=\"file-activity-hunk\"]")]

    if (hunks.length === 0) return
    const top = scroller.getBoundingClientRect().top
    const current = hunks.findIndex((hunk) => hunk.getBoundingClientRect().top >= top - 2)
    const next = direction === 1 ? (current === -1 ? 0 : Math.min(current + 1, hunks.length - 1)) : Math.max(current - 1, 0)

    hunks[next]?.scrollIntoView({ block: "nearest" })
  }

  const body = () => (
    <div data-slot="file-activity-diff-body">
      <div data-slot="file-activity-diff-toolbar">
        <span data-slot="file-activity-diff-label">Recorded change</span>
        <div data-slot="file-activity-diff-actions">
          <button type="button" aria-label="Previous change" onClick={() => jump(-1)}>
            <Icon name="outline-arrow-left" size="small" />
          </button>
          <button type="button" aria-label="Next change" onClick={() => jump(1)}>
            <Icon name="outline-arrow-right" size="small" />
          </button>
          <button type="button" aria-label="Copy changed code" onClick={() => void copy()}>
            <Icon name="outline-copy" size="small" />
            <Show when={copied()}>
              <span data-slot="file-activity-copied">Copied</span>
            </Show>
          </button>
          <button type="button" aria-label="Open the full diff" onClick={() => props.onOpenDiff()}>
            <Icon name="outline-square-arrow" size="small" />
          </button>
          <button
            type="button"
            aria-label={fullscreen() ? "Exit full-screen diff" : "View the diff full screen"}
            onClick={() => setFullscreen(!fullscreen())}
          >
            <Icon name={fullscreen() ? "xmark-small" : "outline-square-arrow"} size="small" />
          </button>
        </div>
      </div>
      <div ref={(value) => (scroller = value)} data-slot="file-activity-diff-scroll">
        <For each={shown()}>
          {(hunk) => (
            <div data-slot="file-activity-hunk">
              <div data-slot="file-activity-hunk-header">{hunk.header}</div>
              <For each={hunk.lines}>
                {(line) => (
                  <div data-slot="file-activity-diff-line" data-kind={line.kind}>
                    <span data-slot="file-activity-old-line">{line.oldNumber ?? ""}</span>
                    <span data-slot="file-activity-new-line">{line.newNumber ?? ""}</span>
                    <span data-slot="file-activity-line-marker" aria-hidden="true">
                      {line.kind === "add" ? "+" : line.kind === "remove" ? "−" : " "}
                    </span>
                    <span data-slot="file-activity-line-code">{line.text}</span>
                  </div>
                )}
              </For>
            </div>
          )}
        </For>
      </div>
      <Show when={overflow()}>
        <button
          type="button"
          data-slot="file-activity-diff-more"
          onClick={() => setExpandedHunks(!expandedHunks())}
        >
          {expandedHunks() ? "Show fewer hunks" : `Show all ${props.hunks.length} hunks`}
        </button>
      </Show>
      <p data-slot="file-activity-diff-note">
        From the change recorded for this turn. Later edits to the file do not rewrite this diff.
      </p>
    </div>
  )

  return (
    <>
      <div data-slot="file-activity-diff" aria-label={`Diff for ${props.file.path}`}>
        {body()}
      </div>
      <Show when={fullscreen()}>
        <div
          data-slot="file-activity-fullscreen"
          role="dialog"
          aria-modal="true"
          aria-label={`Diff for ${props.file.path}`}
          onKeyDown={(event) => event.key === "Escape" && setFullscreen(false)}
        >
          <div data-slot="file-activity-fullscreen-header">
            <span data-slot="file-activity-fullscreen-path">{props.file.path}</span>
            <button
              type="button"
              aria-label="Close the full-screen diff"
              onClick={() => setFullscreen(false)}
            >
              <Icon name="xmark-small" size="small" />
            </button>
          </div>
          {body()}
        </div>
      </Show>
    </>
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
