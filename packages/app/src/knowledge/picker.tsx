import type { KnowledgeEntry, KnowledgeFile, KnowledgeSearchHit, ProjectV2Info } from "@openbots/client/promise"
import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js"
import { Button } from "@openbots/ui/button"
import { useDialog } from "@openbots/ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@openbots/ui/dialog"
import { Icon } from "@openbots/ui/icon"
import { TextInput } from "@openbots/ui/text-input"
import type { KnowledgeContextItem } from "@/composer/state"
import { useServerSDK } from "@/runtime/server/client"
import { useWorkspaceLocation } from "@/workspaces/location"
import { knowledgeSnippet } from "./context"
import { base64, MAX_UPLOAD_BYTES, noteFields, uploadKind, type NoteDraft } from "./model"

type Candidate = {
  key: string
  item: KnowledgeContextItem
  /** Where the passage came from, shown under its title. */
  meta: string
  /** A document without an index has no passage to attach, so it stays listed but unselectable. */
  unavailable?: boolean
}

const field = "w-full rounded border border-border-weak-base bg-background-base px-2 py-1 text-sm text-text-strong"

const rowClass = (active: boolean, selected: boolean) =>
  [
    "flex w-full items-start gap-2 rounded-md px-3 py-2 text-left",
    active ? "bg-v2-overlay-simple-overlay-hover" : "",
    selected ? "bg-v2-overlay-simple-overlay-selected" : "",
  ]
    .filter(Boolean)
    .join(" ")

/**
 * The `/knowledge` picker.
 *
 * It searches and lists the caller's knowledge through the server's existing endpoints, so project
 * visibility stays the server's decision. Attaching keeps the retrieved passage plus its citation;
 * the picker never holds a whole document in the prompt.
 */
export function DialogKnowledgePicker(props: {
  mode?: "browse" | "search" | "add" | "list"
  query?: string
  onAttach: (item: KnowledgeContextItem) => void
}) {
  const sdk = useServerSDK()
  const location = useWorkspaceLocation()
  const dialog = useDialog()

  const [query, setQuery] = createSignal(props.query ?? "")
  const [projectID, setProjectID] = createSignal("")
  const [projects, setProjects] = createSignal<ReadonlyArray<ProjectV2Info>>([])
  const [notes, setNotes] = createSignal<ReadonlyArray<KnowledgeEntry>>([])
  const [documents, setDocuments] = createSignal<ReadonlyArray<KnowledgeFile>>([])
  const [hits, setHits] = createSignal<ReadonlyArray<KnowledgeSearchHit>>([])
  const [selected, setSelected] = createSignal<KnowledgeContextItem[]>([])
  const [cursor, setCursor] = createSignal(0)
  const [title, setTitle] = createSignal("")
  const [content, setContent] = createSignal("")
  const [error, setError] = createSignal<string>()
  const [loading, setLoading] = createSignal(true)
  const [busy, setBusy] = createSignal(false)

  let fileInput: HTMLInputElement | undefined

  const mode = () => props.mode ?? (query().trim() ? "search" : "browse")
  const describe = (cause: unknown) => (cause instanceof Error ? cause.message : "The server refused the request")
  const path = (value: string) => value.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()

  const projectName = (id: string | undefined) => projects().find((project) => project.id === id)?.name
  const scopeLabel = (id: string | undefined) => (id ? (projectName(id) ?? "Project") : "Global")

  const noteItem = (entry: KnowledgeEntry): KnowledgeContextItem => {
    const item: KnowledgeContextItem = {
      type: "knowledge",
      id: entry.id,
      title: entry.title,
      source: "note",
      reference: `note:${entry.id}`,
      snippet: knowledgeSnippet(entry.content),
    }

    return entry.projectID ? { ...item, projectID: entry.projectID } : item
  }

  const documentItem = (file: KnowledgeFile): KnowledgeContextItem => {
    const item: KnowledgeContextItem = {
      type: "knowledge",
      id: file.id,
      title: file.name,
      source: "document",
      reference: `document:${file.name}`,
      snippet: knowledgeSnippet(file.text),
    }

    return file.projectID ? { ...item, projectID: file.projectID } : item
  }

  const load = async () => {
    const current = projectID()
    setLoading(true)

    try {
      const [noteList, fileList] = await Promise.all([
        sdk.api.knowledge.list(current ? { projectID: current } : {}),
        sdk.api.knowledge.files(current ? { projectID: current } : {}),
      ])

      if (projectID() !== current) return
      setNotes(noteList)
      setDocuments(fileList)
      setError(undefined)
    } catch (cause) {
      if (projectID() === current) setError(describe(cause))
    } finally {
      if (projectID() === current) setLoading(false)
    }
  }

  const search = async (text: string, current: string) => {
    try {
      const payload = { q: text, limit: "20" }
      const result = await sdk.api.knowledge.search(current ? { ...payload, projectID: current } : payload)

      if (query().trim() !== text || projectID() !== current) return
      setHits(result)
      setError(undefined)
    } catch (cause) {
      if (query().trim() === text) setError(describe(cause))
    }
  }

  onMount(() => {
    void sdk.api.project.projectV2
      .list()
      .then((list) => {
        setProjects(list)
        const directory = path(location().directory)
        const current = list.find((project) => project.roots.some((root) => path(root) === directory))

        if (current) setProjectID(current.id)
      })
      .catch(() => setProjects([]))
  })

  createEffect(() => {
    void projectID()
    void load()
  })

  createEffect(() => {
    const text = query().trim()
    const current = projectID()
    setCursor(0)

    if (!text) {
      setHits([])

      return
    }

    const timer = setTimeout(() => void search(text, current), 200)
    onCleanup(() => clearTimeout(timer))
  })

  const candidates = createMemo<Candidate[]>(() => {
    const text = query().trim()

    if (text)
      return hits().map((hit) => {
        const item: KnowledgeContextItem = {
          type: "knowledge",
          id: hit.id,
          title: hit.title,
          source: hit.source === "document" ? "document" : "note",
          reference: hit.reference,
          snippet: knowledgeSnippet(hit.snippet),
        }

        return {
          key: `${hit.source}:${hit.id}`,
          item: hit.projectID ? { ...item, projectID: hit.projectID } : item,
          meta: hit.reference,
        }
      })

    return [
      ...notes().map((entry) => ({
        key: `note:${entry.id}`,
        item: noteItem(entry),
        meta: `Note · ${scopeLabel(entry.projectID)}`,
      })),
      ...documents().map((file) => ({
        key: `document:${file.id}`,
        item: documentItem(file),
        meta: `Document · ${scopeLabel(file.projectID)} · ${file.index === "failed" ? "not indexed" : file.index}`,
        unavailable: file.index !== "indexed",
      })),
    ]
  })

  const isSelected = (candidate: Candidate) => selected().some((item) => item.id === candidate.item.id)

  const toggle = (candidate: Candidate) => {
    if (candidate.unavailable) return

    setSelected((current) =>
      current.some((item) => item.id === candidate.item.id)
        ? current.filter((item) => item.id !== candidate.item.id)
        : [...current, candidate.item],
    )
  }

  const attachOne = (item: KnowledgeContextItem) => {
    props.onAttach(item)
    dialog.close()
  }

  const attach = () => {
    selected().forEach((item) => props.onAttach(item))
    dialog.close()
  }

  const move = (offset: number) => {
    const list = candidates()

    if (!list.length) return
    setCursor((current) => (current + offset + list.length) % list.length)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (mode() === "add" || event.altKey || event.metaKey || event.ctrlKey) return

    if (event.key === "ArrowDown") {
      event.preventDefault()
      move(1)

      return
    }

    if (event.key === "ArrowUp") {
      event.preventDefault()
      move(-1)

      return
    }

    if (event.key !== "Enter" || event.isComposing) return
    event.preventDefault()
    const active = candidates()[cursor()]

    if (!active || active.unavailable) return

    if (selected().length === 0) return attachOne(active.item)
    attach()
  }

  const create = async () => {
    setError(undefined)

    const draft: NoteDraft = {
      title: title(),
      content: content(),
      contentType: "text",
      scope: projectID() ? "project" : "global",
      projectID: projectID(),
      category: "",
      tags: "",
    }

    const fields = noteFields(draft)

    if (!fields.ok) return setError(fields.message)
    setBusy(true)

    try {
      attachOne(noteItem(await sdk.api.knowledge.create(fields.value)))
    } catch (cause) {
      setError(describe(cause))
    } finally {
      setBusy(false)
    }
  }

  const upload = async (file: File) => {
    setError(undefined)

    if (!uploadKind(file.name)) return setError("Choose a PDF, DOCX, Excel, CSV, TXT, or Markdown file.")

    if (file.size > MAX_UPLOAD_BYTES) return setError("This file is larger than 8 MB.")

    if (file.size === 0) return setError("This document is empty.")
    setBusy(true)

    try {
      const payload = { name: file.name, data: base64(new Uint8Array(await file.arrayBuffer())) }

      const created = await sdk.api.knowledge.upload(
        projectID() ? { ...payload, scope: "project" as const, projectID: projectID() } : payload,
      )

      if (created.index === "failed") {
        setError(`${created.name} could not be indexed: ${created.indexError ?? "indexing failed unexpectedly."}`)

        return
      }

      attachOne(documentItem(created))
    } catch (cause) {
      setError(describe(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog size="large">
      <DialogHeader closeLabel="Close">
        <DialogTitleGroup
          title={mode() === "add" ? "Add knowledge" : "Knowledge"}
          description="Attach a note or document passage to this prompt. Project knowledge stays within the projects you can access."
        />
      </DialogHeader>

      <DialogBody class="min-h-0 flex-1">
        <div class="flex min-h-0 flex-1 flex-col gap-3" onKeyDown={onKeyDown}>
          <div class="flex flex-wrap items-center gap-2">
            <TextInput
              type="search"
              appearance="base"
              class="!w-full flex-1"
              placeholder="Search knowledge…"
              value={query()}
              autofocus={mode() !== "add"}
              spellcheck={false}
              autocomplete="off"
              disabled={mode() === "add"}
              onInput={(event) => setQuery(event.currentTarget.value)}
            />
            <select
              class={`${field} !w-auto`}
              value={projectID()}
              onChange={(event) => setProjectID(event.currentTarget.value)}
            >
              <option value="">Global only</option>
              <For each={projects()}>{(project) => <option value={project.id}>{project.name}</option>}</For>
            </select>
          </div>

          <Show when={error()}>
            <p class="text-xs text-[var(--v2-state-fg-danger)]">{error()}</p>
          </Show>

          <Show
            when={mode() === "add"}
            fallback={
              <div class="min-h-0 flex-1 overflow-y-auto rounded-md border border-border-weak-base">
                <Show
                  when={candidates().length > 0}
                  fallback={
                    <p class="px-3 py-6 text-center text-xs text-text-weak">
                      {loading() ? "Loading knowledge…" : "No knowledge matched. Try another search or add a note."}
                    </p>
                  }
                >
                  <For each={candidates()}>
                    {(candidate, index) => (
                      <button
                        type="button"
                        class={rowClass(index() === cursor(), isSelected(candidate))}
                        classList={{ "opacity-50": candidate.unavailable }}
                        aria-pressed={isSelected(candidate)}
                        aria-disabled={candidate.unavailable}
                        onMouseEnter={() => setCursor(index())}
                        onClick={() => toggle(candidate)}
                        onDblClick={() => !candidate.unavailable && attachOne(candidate.item)}
                      >
                        <Icon name="book-open" size="small" class="mt-0.5 shrink-0 text-icon-info-active" />
                        <span class="min-w-0 flex-1">
                          <span class="flex items-center gap-2">
                            <span class="truncate text-[13px] font-[530] text-text-strong">{candidate.item.title}</span>
                            <Show when={isSelected(candidate)}>
                              <Icon name="check" size="small" class="shrink-0 text-icon-info-active" />
                            </Show>
                          </span>
                          <span class="block truncate text-[11px] text-text-weak">{candidate.meta}</span>
                          <span class="mt-0.5 block truncate text-[11px] font-[440] text-v2-text-text-faint">
                            {candidate.unavailable
                              ? "No passage to attach yet. Reindex it in Knowledge Base."
                              : candidate.item.snippet}
                          </span>
                        </span>
                      </button>
                    )}
                  </For>
                </Show>
              </div>
            }
          >
            <div class="flex flex-col gap-2">
              <label class="text-xs font-medium text-text-weak" for="knowledge-note-title">
                Title
              </label>
              <input
                id="knowledge-note-title"
                class={field}
                value={title()}
                autofocus
                onInput={(event) => setTitle(event.currentTarget.value)}
                placeholder="Release checklist"
              />
              <label class="text-xs font-medium text-text-weak" for="knowledge-note-content">
                Content
              </label>
              <textarea
                id="knowledge-note-content"
                class={`${field} min-h-[120px]`}
                value={content()}
                onInput={(event) => setContent(event.currentTarget.value)}
                placeholder="What should the agent know?"
              />
              <p class="text-[11px] text-text-faint">
                Saved to {projectID() ? (projectName(projectID()) ?? "this project") : "global knowledge"}, then
                attached.
              </p>
              <input
                ref={fileInput}
                type="file"
                accept=".pdf,.docx,.xlsx,.csv,.txt,.md,.markdown"
                class="hidden"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0]
                  event.currentTarget.value = ""

                  if (file) void upload(file)
                }}
              />
              <Button variant="secondary" onClick={() => fileInput?.click()} disabled={busy()}>
                Upload document
              </Button>
            </div>
          </Show>
        </div>
      </DialogBody>

      <DialogFooter>
        <Button variant="ghost" onClick={() => dialog.close()}>
          Cancel
        </Button>
        <Show
          when={mode() === "add"}
          fallback={
            <Button onClick={attach} disabled={selected().length === 0}>
              {selected().length ? `Attach ${selected().length}` : "Attach"}
            </Button>
          }
        >
          <Button onClick={create} disabled={busy()}>
            Create and attach
          </Button>
        </Show>
      </DialogFooter>
    </Dialog>
  )
}
