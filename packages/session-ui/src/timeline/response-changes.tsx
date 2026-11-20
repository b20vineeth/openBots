import { For, Match, Show, Switch, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { Icon } from "@openbots/ui/icon"
import { addedCode, parsePatch } from "./file-activity-model"
import { File } from "../components/file"
import { normalize } from "../components/session-diff"
import {
  changedFileLabel,
  diffAvailability,
  directoryOf,
  fileNameOf,
  type ResponseChanges,
  type ResponseChangesFile,
} from "./response-changes-model"
import "./response-changes.css"

export type { ResponseChanges, ResponseChangesFile } from "./response-changes-model"

export type ResponseChangesSummaryProps = {
  changes: ResponseChanges
  onOpen: () => void
}

/**
 * The one-line result of an assistant response: how many files it changed and by how much.
 *
 * It deliberately summarises only recorded changes. A response that only read files shows nothing,
 * and the row opens the docked panel rather than expanding a second file list inside the transcript.
 */
export function ResponseChangesSummary(props: ResponseChangesSummaryProps) {
  return (
    <Show when={props.changes.files.length > 0}>
      <button
        type="button"
        data-component="response-changes-summary"
        aria-label={`${changedFileLabel(props.changes.files.length)}, ${props.changes.additions} added, ${props.changes.deletions} removed. Open response changes.`}
        onClick={() => props.onOpen()}
      >
        <span data-slot="response-changes-summary-icon" aria-hidden="true">
          <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M5 2.5h6.5L16 7v10.5H5z" stroke-linejoin="round" />
            <path d="M11.5 2.5V7H16" stroke-linejoin="round" />
            <path d="M8 11.5h4M8 14h4" stroke-linecap="round" />
          </svg>
        </span>
        <span data-slot="response-changes-summary-count">{changedFileLabel(props.changes.files.length)}</span>
        <span data-slot="response-changes-summary-added">{`+${props.changes.additions}`}</span>
        <span data-slot="response-changes-summary-deleted">{`−${props.changes.deletions}`}</span>
        <span data-slot="response-changes-summary-chevron" aria-hidden="true">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6">
            <path d="m6 3.5 4.5 4.5L6 12.5" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </span>
      </button>
    </Show>
  )
}

export type ResponseChangesPanelProps = {
  changes: ResponseChanges
  onClose: () => void
  /** Opens the file in the workspace's configured editor through the host's existing file link. */
  onOpenFile: (path: string) => void
}

/**
 * The docked panel for one response's changes: the file list, then that file's recorded diff.
 *
 * Diffs come from the patch recorded when the response ran. A file whose change was not recorded, a
 * binary change, and a change whose textual diff is empty each get an explicit state instead of a diff
 * reconstructed from the file's current contents.
 */
export function ResponseChangesPanel(props: ResponseChangesPanelProps) {
  const [selected, setSelected] = createSignal<string>()
  const [style, setStyle] = createSignal<"unified" | "split">("unified")
  const file = createMemo(() => props.changes.files.find((item) => item.path === selected()))

  // Escape steps out of a file first and closes the panel from the list, wherever focus sits after the
  // row click, without the transcript's own key handling seeing it.
  onMount(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.stopPropagation()
      if (selected()) return setSelected(undefined)

      props.onClose()
    }

    document.addEventListener("keydown", close, { capture: true })
    onCleanup(() => document.removeEventListener("keydown", close, { capture: true }))
  })

  return (
    <section data-component="response-changes-panel" aria-label="Response changes">
      <Show when={file()} fallback={<ChangeList changes={props.changes} onSelect={setSelected} onClose={props.onClose} />}>
        {(current) => (
          <ChangeDetail
            file={current()}
            style={style()}
            onStyleChange={setStyle}
            onBack={() => setSelected(undefined)}
            onClose={props.onClose}
            onOpenFile={() => props.onOpenFile(current().path)}
          />
        )}
      </Show>
    </section>
  )
}

function ChangeList(props: { changes: ResponseChanges; onSelect: (path: string) => void; onClose: () => void }) {
  return (
    <>
      <div data-slot="response-changes-header">
        <h2 data-slot="response-changes-title">Response changes</h2>
        <span data-slot="response-changes-totals">
          <span data-slot="response-changes-total-count">{changedFileLabel(props.changes.files.length)}</span>
          <span data-slot="response-changes-total-added">{`+${props.changes.additions}`}</span>
          <span data-slot="response-changes-total-deleted">{`−${props.changes.deletions}`}</span>
        </span>
        <button
          type="button"
          data-slot="response-changes-close"
          aria-label="Close response changes"
          onClick={() => props.onClose()}
        >
          <Icon name="xmark-small" size="small" />
        </button>
      </div>
      <ul data-slot="response-changes-list">
        <For each={props.changes.files}>
          {(item) => (
            <li>
              <button
                type="button"
                data-slot="response-changes-file"
                aria-label={`View the diff for ${item.path}`}
                onClick={() => props.onSelect(item.path)}
              >
                <span data-slot="response-changes-file-status" data-status={item.status} aria-hidden="true">
                  {statusLetter(item)}
                </span>
                <span data-slot="response-changes-file-text">
                  <span data-slot="response-changes-file-name">{fileNameOf(item)}</span>
                  <span data-slot="response-changes-file-directory">{directoryOf(item)}</span>
                </span>
                <span data-slot="response-changes-file-stats">
                  <span data-slot="response-changes-file-added">{`+${item.additions ?? 0}`}</span>
                  <span data-slot="response-changes-file-deleted">{`−${item.deletions ?? 0}`}</span>
                </span>
              </button>
            </li>
          )}
        </For>
      </ul>
    </>
  )
}

function ChangeDetail(props: {
  file: ResponseChangesFile
  style: "unified" | "split"
  onStyleChange: (style: "unified" | "split") => void
  onBack: () => void
  onClose: () => void
  onOpenFile: () => void
}) {
  const [copied, setCopied] = createSignal(false)
  const availability = createMemo(() => diffAvailability(props.file))
  const view = createMemo(() => {
    if (availability() !== "recorded" || props.file.patch === undefined) return undefined

    return normalize({
      file: props.file.path,
      patch: props.file.patch,
      additions: props.file.additions ?? 0,
      deletions: props.file.deletions ?? 0,
    })
  })

  const copy = async () => {
    if (props.file.patch === undefined) return
    const text = addedCode(parsePatch(props.file.patch))

    if (!text) return
    await navigator.clipboard.writeText(text)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div data-slot="response-changes-detail">
      <div data-slot="response-changes-detail-bar">
        <button type="button" data-slot="response-changes-back" aria-label="Back to changed files" onClick={() => props.onBack()}>
          <Icon name="outline-arrow-left" size="small" />
          <span>Files</span>
        </button>
        <span data-slot="response-changes-detail-path" title={props.file.path}>
          {props.file.path}
        </span>
        <div data-slot="response-changes-style" role="group" aria-label="Diff layout">
          <button type="button" data-active={props.style === "unified"} onClick={() => props.onStyleChange("unified")}>
            Unified
          </button>
          <button type="button" data-active={props.style === "split"} onClick={() => props.onStyleChange("split")}>
            Split
          </button>
        </div>
        <button
          type="button"
          data-slot="response-changes-close"
          aria-label="Close response changes"
          onClick={() => props.onClose()}
        >
          <Icon name="xmark-small" size="small" />
        </button>
      </div>

      <div data-slot="response-changes-detail-bar">
        <span data-slot="response-changes-file-stats">
          <span data-slot="response-changes-file-added">{`+${props.file.additions ?? 0}`}</span>
          <span data-slot="response-changes-file-deleted">{`−${props.file.deletions ?? 0}`}</span>
        </span>
        <span data-slot="response-changes-detail-path" />
        <button
          type="button"
          data-slot="response-changes-action"
          aria-label="Copy the added code"
          onClick={() => void copy()}
        >
          <Show when={copied()} fallback={<Icon name="outline-copy" size="small" />}>
            <span data-slot="response-changes-copied">Copied</span>
          </Show>
        </button>
        <button
          type="button"
          data-slot="response-changes-action"
          aria-label={`Open ${props.file.path} in the editor`}
          onClick={() => props.onOpenFile()}
        >
          <Icon name="outline-square-arrow" size="small" />
        </button>
      </div>

      <Switch>
        <Match when={availability() === "recorded" && view()}>
          {(current) => (
            <div data-slot="response-changes-diff">
              <File
                mode="diff"
                fileDiff={current().fileDiff}
                diffStyle={props.style}
                expandUnchanged={false}
                disableFileHeader
                virtualize={false}
              />
            </div>
          )}
        </Match>
        <Match when={availability() === "binary"}>
          <p data-slot="response-changes-note">
            This file changed as binary data. It has no textual diff, so nothing is reconstructed here.
          </p>
        </Match>
        <Match when={props.file.status === "deleted"}>
          <p data-slot="response-changes-note">
            This file was deleted in this response. The recorded change is shown only when the turn kept a textual diff;
            the file itself no longer exists on disk.
          </p>
        </Match>
        <Match when={true}>
          <p data-slot="response-changes-note">
            The change this response made to this file was not recorded, so no diff is available. Later edits are never
            used to reconstruct one.
          </p>
        </Match>
      </Switch>
    </div>
  )
}

function statusLetter(file: ResponseChangesFile) {
  if (file.status === "added") return "A"
  if (file.status === "deleted") return "D"

  return "M"
}

