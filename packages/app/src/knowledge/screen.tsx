import type {
  KnowledgeEntry,
  KnowledgeFile,
  KnowledgeSearchHit,
  KnowledgeStats,
  ProjectV2Info,
} from "@openbots/client/promise"
import { useParams, useSearchParams } from "@solidjs/router"
import { createEffect, createMemo, createSignal, For, Show } from "solid-js"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { requireServerKey } from "@/shell/routes/session"
import {
  base64,
  CONTENT_TYPES,
  contentTypeLabel,
  contentTypeOf,
  documentSummary,
  emptyNote,
  formatBytes,
  indexTone,
  MAX_UPLOAD_BYTES,
  noteDraft,
  noteFields,
  plural,
  scopeOf,
  uploadKind,
  viewState,
  type NoteDraft,
} from "./model"

const fieldLabel = "text-xs font-medium text-text-weak"

const field = "mt-1 w-full rounded border border-border-weak-base bg-background-base px-2 py-1 text-sm text-text-strong"

const action = "rounded border border-border-weak-base px-2 py-1 text-xs text-text-weak hover:text-text-strong disabled:opacity-50"

/**
 * Knowledge Base.
 *
 * Notes and documents are stored by the server, scoped to the caller's project. Uploads are read in the
 * browser and sent base64 so the same screen works against a local or remote server; extraction and
 * indexing happen server-side, and a document that cannot be read stays listed with its error.
 */
export function KnowledgeScreen() {
  const params = useParams<{ serverKey: string }>()
  // The section navigation narrows the same screen to notes, documents, or indexing failures.
  const [routeSearch] = useSearchParams<{ view?: string }>()
  const global = useGlobal()
  const servers = useServers()
  const [notes, setNotes] = createSignal<ReadonlyArray<KnowledgeEntry>>([])
  const [documents, setDocuments] = createSignal<ReadonlyArray<KnowledgeFile>>([])
  const [projects, setProjects] = createSignal<ReadonlyArray<ProjectV2Info>>([])
  const [stats, setStats] = createSignal<KnowledgeStats>()
  const [hits, setHits] = createSignal<ReadonlyArray<KnowledgeSearchHit>>()
  const [query, setQuery] = createSignal("")
  const [projectID, setProjectID] = createSignal("")
  const [draft, setDraft] = createSignal<NoteDraft>()
  const [formError, setFormError] = createSignal<string>()
  const [error, setError] = createSignal<string>()
  const [notice, setNotice] = createSignal<string>()
  const [actionError, setActionError] = createSignal<string>()
  const [loading, setLoading] = createSignal(true)
  const [busy, setBusy] = createSignal<string>()

  let fileInput: HTMLInputElement | undefined

  const connection = () => {
    const connection = servers.visible.find((item) => ServerConnection.key(item) === requireServerKey(params.serverKey))

    return connection ? global.ensureServerCtx(connection) : undefined
  }

  const sdk = () => connection()?.sdk
  const scope = () => (projectID() ? { projectID: projectID() } : {})

  const describe = (cause: unknown) => (cause instanceof Error ? cause.message : "The server refused the request")

  const load = async () => {
    const server = sdk()

    if (!server) return
    setLoading(true)

    try {
      const [noteList, fileList, totals] = await Promise.all([
        server.api.knowledge.list(scope()),
        server.api.knowledge.files(scope()),
        server.api.knowledge.stats(scope()),
      ])

      setNotes(noteList)
      setDocuments(fileList)
      setStats(totals)
      setError(undefined)
    } catch (cause) {
      setError(describe(cause))
    } finally {
      setLoading(false)
    }
  }

  createEffect(() => {
    const server = sdk()

    if (!server) return
    void server.api.project.projectV2.list().then(setProjects).catch(() => setProjects([]))
    void load()
  })

  // The project scope is part of every list request, so switching projects reloads and clears stale results.
  createEffect(() => {
    projectID()
    setHits(undefined)
    setNotice(undefined)
  })

  const perform = async (key: string, work: () => Promise<void>, message?: string) => {
    setBusy(key)
    setError(undefined)
    setNotice(undefined)
    setActionError(undefined)

    try {
      await work()
      await load()

      if (message) setNotice(message)
    } catch (cause) {
      setError(describe(cause))
    } finally {
      setBusy(undefined)
    }
  }

  const save = async () => {
    const server = sdk()
    const value = draft()

    if (!server || !value) return
    const fields = noteFields(value)

    if (!fields.ok) return setFormError(fields.message)
    setFormError(undefined)
    setBusy("save")

    try {
      if (value.id) {
        const payload = {
          entryID: value.id,
          id: value.id,
          title: fields.value.title,
          content: fields.value.content,
          contentType: fields.value.contentType,
          tags: fields.value.tags,
          category: fields.value.category ?? null,
        }

        await server.api.knowledge.update(
          fields.value.projectID ? { ...payload, projectID: fields.value.projectID } : payload,
        )
      } else {
        await server.api.knowledge.create(fields.value)
      }

      setDraft(undefined)
      await load()
    } catch (cause) {
      setFormError(describe(cause))
    } finally {
      setBusy(undefined)
    }
  }

  const search = async () => {
    const server = sdk()
    const text = query().trim()

    if (!server || !text) return setHits(undefined)
    setBusy("search")
    setError(undefined)

    try {
      setHits(await server.api.knowledge.search({ q: text, ...scope(), limit: "20" }))
    } catch (cause) {
      setError(describe(cause))
    } finally {
      setBusy(undefined)
    }
  }

  const upload = async (file: File) => {
    const server = sdk()

    if (!server) return
    const kind = uploadKind(file.name)

    if (!kind) return setError("Choose a PDF, DOCX, Excel, CSV, TXT, or Markdown file.")

    if (file.size > MAX_UPLOAD_BYTES) return setError(`This file is larger than ${formatBytes(MAX_UPLOAD_BYTES)}.`)

    if (file.size === 0) return setError("This document is empty.")
    setBusy("upload")
    setError(undefined)
    setNotice(undefined)
    setActionError(undefined)

    try {
      const payload = { name: file.name, data: base64(new Uint8Array(await file.arrayBuffer())) }

      const created = await server.api.knowledge.upload(
        projectID() ? { ...payload, scope: "project" as const, projectID: projectID() } : payload,
      )

      await load()

      if (created.index === "failed")
        setActionError(`${created.name} could not be indexed: ${created.indexError ?? "indexing failed unexpectedly."}`)
      else setNotice(`${created.name} indexed with ${plural(created.chunks.length, "passage")}.`)
    } catch (cause) {
      setError(describe(cause))
    } finally {
      setBusy(undefined)
    }
  }

  const reindex = async (file: KnowledgeFile) => {
    const server = sdk()

    if (!server) return
    setBusy(`reindex:${file.id}`)
    setError(undefined)
    setNotice(undefined)
    setActionError(undefined)

    try {
      const payload = { fileID: file.id }

      const next = await server.api.knowledge.reindex(
        file.projectID ? { ...payload, projectID: file.projectID } : payload,
      )

      await load()

      if (next.index === "failed")
        setActionError(`${next.name} could not be reindexed: ${next.indexError ?? "indexing failed unexpectedly."}`)
      else setNotice(`${next.name} reindexed with ${plural(next.chunks.length, "passage")}.`)
    } catch (cause) {
      setError(describe(cause))
    } finally {
      setBusy(undefined)
    }
  }

  const state = createMemo(() =>
    viewState({ loading: loading(), error: error(), notes: notes(), documents: documents() }),
  )

  const knowledgeView = () => routeSearch.view ?? "all"
  const showNotes = () => knowledgeView() === "all" || knowledgeView() === "notes"
  const showDocuments = () => knowledgeView() === "all" || knowledgeView() === "documents" || knowledgeView() === "failed"

  const visibleDocuments = createMemo(() =>
    knowledgeView() === "failed" ? documents().filter((file) => file.index === "failed") : documents(),
  )

  return (
    <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border-weak-base px-4 py-3">
        <span class="text-sm font-medium text-text-strong">Knowledge Base</span>
        <span class="text-xs text-text-weak">
          {plural(stats()?.notes ?? notes().length, "note")} ·{" "}
          {plural(stats()?.documents ?? documents().length, "document")} ·{" "}
          {plural(stats()?.chunks ?? 0, "passage")}
          <Show when={stats()?.failed}>{(failed) => ` · ${plural(failed(), "failure", "failures")}`}</Show>
        </span>
        <div class="ml-auto flex flex-wrap items-center gap-2">
          <Show when={busy()}>
            <span class="text-xs text-text-weaker">Working…</span>
          </Show>
          <select
            class="rounded border border-border-weak-base bg-background-base px-2 py-1 text-xs text-text-weak"
            onChange={(event) => setProjectID(event.currentTarget.value)}
            aria-label="Project scope"
          >
            <option value="" selected={projectID() === ""}>
              Global only
            </option>
            <For each={projects()}>
              {(project) => (
                <option value={project.id} selected={project.id === projectID()}>
                  {project.name}
                </option>
              )}
            </For>
          </select>
          <button type="button" class={action} disabled={busy() !== undefined} onClick={() => void load()}>
            Refresh
          </button>
          <button
            type="button"
            class={action}
            disabled={busy() !== undefined}
            onClick={() => {
              setFormError(undefined)
              setDraft(emptyNote(projectID()))
            }}
          >
            New note
          </button>
          <button
            type="button"
            class="rounded border border-border-weak-base px-2 py-1 text-xs text-text-strong hover:bg-background-strong disabled:opacity-50"
            disabled={busy() !== undefined}
            onClick={() => fileInput?.click()}
          >
            Upload document
          </button>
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
        </div>
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto">
        <div class="flex flex-wrap items-center gap-2 border-b border-border-weak-base px-4 py-2">
          <input
            class="min-w-48 flex-1 rounded border border-border-weak-base bg-background-base px-2 py-1 text-sm text-text-strong"
            placeholder="Search notes and documents"
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void search()
            }}
          />
          <button type="button" class={action} disabled={busy() !== undefined || !query().trim()} onClick={() => void search()}>
            Search
          </button>
          <Show when={hits() !== undefined}>
            <button type="button" class={action} onClick={() => setHits(undefined)}>
              Clear results
            </button>
          </Show>
        </div>

        <Show when={error()}>
          {(message) => (
            <div class="m-4 rounded border border-border-weak-base p-3">
              <div class="text-sm text-[var(--v2-state-fg-danger)]">Could not complete that request</div>
              <div class="mt-1 text-xs text-text-weak">{message()}</div>
              <button type="button" class="mt-2 text-xs text-text-strong" onClick={() => void load()}>
                Retry
              </button>
            </div>
          )}
        </Show>

        <Show when={actionError()}>
          {(message) => <div class="mx-4 mt-3 text-xs text-[var(--v2-state-fg-danger)]">{message()}</div>}
        </Show>

        <Show when={notice()}>
          {(message) => <div class="mx-4 mt-3 text-xs text-[var(--v2-state-fg-success)]">{message()}</div>}
        </Show>

        <Show when={hits()}>
          {(results) => (
            <section class="mx-4 mt-3 rounded border border-border-weak-base">
              <h2 class="border-b border-border-weak-base px-3 py-2 text-xs font-medium text-text-weak">
                Search results · {results().length}
              </h2>
              <Show
                when={results().length > 0}
                fallback={
                  <div class="p-3 text-xs text-text-weaker">
                    Nothing matched. Indexed documents and notes are searched; try fewer words.
                  </div>
                }
              >
                <ul>
                  <For each={results()}>
                    {(hit) => (
                      <li class="border-b border-border-weak-base px-3 py-2 last:border-b-0">
                        <div class="flex items-baseline gap-2">
                          <span class="truncate text-sm text-text-strong">{hit.title}</span>
                          <span class="ml-auto shrink-0 text-xs text-text-weaker">{hit.source}</span>
                        </div>
                        <div class="mt-0.5 text-xs text-text-weak">{hit.snippet}</div>
                        <div class="mt-0.5 text-xs text-text-weaker">Source: {hit.reference}</div>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </section>
          )}
        </Show>

        <Show when={draft()}>
          {(value) => (
            <section class="m-4 rounded border border-border-weak-base p-3">
              <div class="flex items-center gap-2">
                <span class="text-sm font-medium text-text-strong">{value().id ? "Edit note" : "New note"}</span>
                <button
                  type="button"
                  class="ml-auto text-xs text-text-weak hover:text-text-strong"
                  onClick={() => setDraft(undefined)}
                >
                  Cancel
                </button>
              </div>
              <div class="mt-3 grid gap-3 md:grid-cols-2">
                <label class="block">
                  <span class={fieldLabel}>Title</span>
                  <input
                    class={field}
                    value={value().title}
                    placeholder="Release checklist"
                    onInput={(event) => setDraft({ ...value(), title: event.currentTarget.value })}
                  />
                </label>
                <label class="block">
                  <span class={fieldLabel}>Type</span>
                  <select
                    class={field}
                    value={value().contentType}
                    onChange={(event) =>
                      setDraft({ ...value(), contentType: contentTypeOf(event.currentTarget.value) })
                    }
                  >
                    <For each={CONTENT_TYPES}>
                      {(type) => <option value={type}>{contentTypeLabel(type)}</option>}
                    </For>
                  </select>
                </label>
                <label class="block">
                  <span class={fieldLabel}>Scope</span>
                  <select
                    class={field}
                    value={value().scope}
                    onChange={(event) => setDraft({ ...value(), scope: scopeOf(event.currentTarget.value) })}
                  >
                    <option value="global">Global</option>
                    <option value="project">Project</option>
                  </select>
                </label>
                <Show when={value().scope === "project"}>
                  <label class="block">
                    <span class={fieldLabel}>Project</span>
                    <select
                      class={field}
                      value={value().projectID}
                      onChange={(event) => setDraft({ ...value(), projectID: event.currentTarget.value })}
                    >
                      <option value="">Choose a project</option>
                      <For each={projects()}>{(project) => <option value={project.id}>{project.name}</option>}</For>
                    </select>
                  </label>
                </Show>
                <label class="block">
                  <span class={fieldLabel}>Category</span>
                  <input
                    class={field}
                    value={value().category}
                    placeholder="Optional"
                    onInput={(event) => setDraft({ ...value(), category: event.currentTarget.value })}
                  />
                </label>
                <label class="block">
                  <span class={fieldLabel}>Tags</span>
                  <input
                    class={field}
                    value={value().tags}
                    placeholder="release, checklist"
                    onInput={(event) => setDraft({ ...value(), tags: event.currentTarget.value })}
                  />
                </label>
                <label class="block md:col-span-2">
                  <span class={fieldLabel}>Content</span>
                  <textarea
                    class={`${field} min-h-32`}
                    value={value().content}
                    placeholder="What should an agent know that is not in the code?"
                    onInput={(event) => setDraft({ ...value(), content: event.currentTarget.value })}
                  />
                </label>
              </div>
              <Show when={formError()}>
                {(message) => <div class="mt-3 text-xs text-[var(--v2-state-fg-danger)]">{message()}</div>}
              </Show>
              <div class="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  class="whitespace-nowrap rounded border border-border-weak-base px-3 py-1 text-xs text-text-strong hover:bg-background-strong disabled:opacity-50"
                  disabled={busy() !== undefined}
                  onClick={() => void save()}
                >
                  {value().id ? "Save changes" : "Create note"}
                </button>
                <span class="text-xs text-text-weaker">
                  Never store a secret here. Put the value in Environments (OB-ENV) and reference its name.
                </span>
              </div>
            </section>
          )}
        </Show>

        <Show when={state() === "loading"}>
          <div class="p-4 text-xs text-text-weaker">Loading knowledge…</div>
        </Show>

        <Show when={state() === "empty"}>
          <div class="p-4 text-xs text-text-weaker">
            Nothing saved yet. Add a note, or upload a PDF, DOCX, Excel, CSV, TXT, or Markdown document to make it retrievable.
          </div>
        </Show>

        <Show when={state() === "ready"}>
          <Show when={showNotes()}>
          <section>
            <h2 class="sticky top-0 z-10 bg-background-base px-4 py-2 text-xs font-medium tracking-wide text-text-weak">
              Notes <span class="ml-2 text-text-weaker">{notes().length}</span>
            </h2>
            <Show when={notes().length === 0}>
              <div class="px-4 pb-2 text-xs text-text-weaker">
                No notes in this scope. A global note is available in every project.
              </div>
            </Show>
            <ul>
              <For each={notes()}>
                {(entry) => (
                  <li class="border-b border-border-weak-base px-4 py-2">
                    <div class="flex flex-wrap items-baseline gap-2">
                      <span class="truncate text-sm text-text-strong">{entry.title}</span>
                      <span class="text-xs text-text-weaker">
                        {entry.scope === "global" ? "Global" : "Project"} · {contentTypeLabel(entry.contentType)}
                      </span>
                      <Show when={entry.tags.length > 0}>
                        <span class="text-xs text-text-weaker">· {entry.tags.join(", ")}</span>
                      </Show>
                      <div class="ml-auto flex items-center gap-1">
                        <button type="button" class={action} onClick={() => setDraft(noteDraft(entry))}>
                          Edit
                        </button>
                        <button
                          type="button"
                          class={action}
                          disabled={busy() !== undefined}
                          onClick={() =>
                            void perform(
                              `note:${entry.id}`,
                              async () => {
                                const payload = { entryID: entry.id }
                                await sdk()!.api.knowledge.remove(
                                  entry.projectID ? { ...payload, projectID: entry.projectID } : payload,
                                )
                              },
                              "Note deleted",
                            )
                          }
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                    <div class="mt-0.5 line-clamp-2 whitespace-pre-wrap text-xs text-text-weak">{entry.content}</div>
                  </li>
                )}
              </For>
            </ul>
          </section>
          </Show>

          <Show when={showDocuments()}>
          <section class="mt-2">
            <h2 class="sticky top-0 z-10 bg-background-base px-4 py-2 text-xs font-medium tracking-wide text-text-weak">
              {knowledgeView() === "failed" ? "Failed indexing" : "Documents"}{" "}
              <span class="ml-2 text-text-weaker">{visibleDocuments().length}</span>
            </h2>
            <Show when={visibleDocuments().length === 0}>
              <div class="px-4 pb-2 text-xs text-text-weaker">
                {knowledgeView() === "failed"
                  ? "Nothing failed to index in this scope."
                  : "No documents uploaded in this scope."}
              </div>
            </Show>
            <ul>
              <For each={visibleDocuments()}>
                {(file) => (
                  <li class="border-b border-border-weak-base px-4 py-2">
                    <div class="flex flex-wrap items-baseline gap-2">
                      <span class="truncate text-sm text-text-strong">{file.name}</span>
                      <span class={`text-xs ${indexTone(file.index)}`}>{file.index}</span>
                      <span class="text-xs text-text-weaker">{documentSummary(file)}</span>
                      <div class="ml-auto flex items-center gap-1">
                        <button
                          type="button"
                          class={action}
                          disabled={busy() !== undefined}
                          onClick={() => void reindex(file)}
                        >
                          Reindex
                        </button>
                        <button
                          type="button"
                          class={action}
                          disabled={busy() !== undefined}
                          onClick={() =>
                            void perform(
                              `file:${file.id}`,
                              async () => {
                                const payload = { fileID: file.id }
                                await sdk()!.api.knowledge.removeFile(
                                  file.projectID ? { ...payload, projectID: file.projectID } : payload,
                                )
                              },
                              `${file.name} removed`,
                            )
                          }
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                    <Show when={file.indexError}>
                      {(message) => <div class="mt-0.5 text-xs text-[var(--v2-state-fg-danger)]">{message()}</div>}
                    </Show>
                  </li>
                )}
              </For>
            </ul>
          </section>
          </Show>
        </Show>
      </div>
    </div>
  )
}
