import type { ProjectV2Info, SessionInfo } from "@openbots/client/promise"
import { useLocation, useNavigate } from "@solidjs/router"
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { base64Encode } from "@openbots/util/encode"
import { FileIcon } from "@openbots/ui/file-icon"
import { Icon } from "@openbots/ui/icon"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { sessionHref } from "@/shell/routes/session"
import {
  PROJECT_EXPANDED_KEY,
  PROJECT_SECTIONS_KEY,
  buildNewConversationInput,
  isProjectExpanded,
  isSectionOpen,
  matchesConversationFilter,
  readSidebarMap,
  sectionKey,
  toggleProjectExpanded,
  toggleSection,
  writeSidebarMap,
} from "./sidebar-state"

type ProjectEntry = { project: ProjectV2Info; sessions: SessionInfo[] }

export function ProjectFirstSidebar() {
  const global = useGlobal()
  const servers = useServers()
  const location = useLocation()
  const navigate = useNavigate()
  const [entries, setEntries] = createSignal<ProjectEntry[]>([])
  const [unassigned, setUnassigned] = createSignal<SessionInfo[]>([])
  const [expanded, setExpanded] = createSignal<Record<string, boolean>>(readSidebarMap(PROJECT_EXPANDED_KEY))
  const [sections, setSections] = createSignal<Record<string, boolean>>(readSidebarMap(PROJECT_SECTIONS_KEY))
  const [filterOpen, setFilterOpen] = createSignal(false)
  const [filter, setFilter] = createSignal("")
  const [creating, setCreating] = createSignal(false)
  const [name, setName] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<string>()
  const connection = createMemo(() => servers.visible[0])
  const context = () => {
    const current = connection()
    return current ? global.ensureServerCtx(current) : undefined
  }
  const serverKey = () => {
    const current = connection()
    return current ? ServerConnection.key(current) : undefined
  }

  const refresh = async () => {
    const ctx = context()
    if (!ctx || ctx.sdk.connection.status() !== "connected") return
    const projects = await ctx.sdk.api.project.projectV2.list()
    const conversations = await Promise.all(
      projects.map(async (project) => ({
        project,
        sessions: (await ctx.sdk.api.session.list({ projectV2: project.id, archived: false, limit: 100 })).data,
      })),
    )
    setEntries(conversations)
    setUnassigned((await ctx.sdk.api.session.list({ projectV2: null, archived: false, limit: 100 })).data)
  }

  createEffect(() => {
    context()?.sdk.connection.status()
    void refresh()
  })
  const interval = window.setInterval(() => void refresh(), 10_000)
  onCleanup(() => window.clearInterval(interval))

  const toggle = (projectID: string) => {
    const next = toggleProjectExpanded(expanded(), projectID)
    setExpanded(next)
    writeSidebarMap(PROJECT_EXPANDED_KEY, next)
  }

  const isExpanded = (projectID: string) => isProjectExpanded(expanded(), projectID)

  const toggleSectionKey = (key: string) => {
    const next = toggleSection(sections(), key)
    setSections(next)
    writeSidebarMap(PROJECT_SECTIONS_KEY, next)
  }

  const isSectionKeyOpen = (key: string) => isSectionOpen(sections(), key)

  const matchesFilter = (session: SessionInfo) => matchesConversationFilter(session, filter())

  const openProject = (project: ProjectV2Info) => {
    const key = serverKey()
    if (!key) return
    setExpanded((value) => ({ ...value, [project.id]: true }))
    navigate(`/server/${base64Encode(key)}/project/${project.id}`)
  }

  const openConversation = (session: SessionInfo) => {
    const key = serverKey()
    if (!key) return
    navigate(sessionHref(key, session.id))
  }

  const newConversation = async (project: ProjectV2Info) => {
    const ctx = context()
    if (!ctx) return
    setBusy(true)
    setError(undefined)
    try {
      const session = await ctx.sdk.api.session.create(buildNewConversationInput(project))
      await refresh()
      openConversation(session)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create conversation")
    } finally {
      setBusy(false)
    }
  }

  const createProject = async (event: SubmitEvent) => {
    event.preventDefault()
    const ctx = context()
    if (!ctx || !name().trim()) return
    setBusy(true)
    setError(undefined)
    try {
      const project = await ctx.sdk.api.project.projectV2.create({ name: name().trim(), roots: [], defaultRoot: null })
      setName("")
      setCreating(false)
      await refresh()
      openProject(project)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create project")
    } finally {
      setBusy(false)
    }
  }

  return (
    <aside class="flex h-full w-[260px] shrink-0 flex-col border-r border-border-weak-base bg-background-stronger px-2 pb-3 pt-2 text-text-base">
      <div class="flex h-10 items-center gap-1 px-1">
        <button
          type="button"
          class="flex h-7 min-w-0 flex-1 items-center gap-1 rounded-md px-2 text-left text-sm font-semibold text-text-strong hover:bg-background-base focus-visible:outline-2 focus-visible:outline-border-focus"
          aria-label="Projects"
          title="Projects"
          onClick={() => setFilterOpen((value) => !value)}
        >
          <span class="truncate">Projects</span>
          <Icon name="chevron-down" size="small" class="shrink-0 text-text-weak" />
        </button>
        <button
          type="button"
          class="flex size-7 shrink-0 items-center justify-center rounded-md text-text-weak hover:bg-background-base hover:text-text-base focus-visible:outline-2 focus-visible:outline-border-focus"
          aria-label={filterOpen() ? "Close search" : "Search conversations"}
          title="Search conversations"
          aria-expanded={filterOpen()}
          onClick={() => setFilterOpen((value) => !value)}
        >
          <Icon name="magnifying-glass" size="small" />
        </button>
        <button
          type="button"
          class="flex size-7 shrink-0 items-center justify-center rounded-md text-text-weak hover:bg-background-base hover:text-text-base focus-visible:outline-2 focus-visible:outline-border-focus"
          aria-label="New project"
          title="New project"
          onClick={() => setCreating(true)}
        >
          <Icon name="plus" size="small" />
        </button>
      </div>
      <Show when={filterOpen()}>
        <div class="px-1 pb-2">
          <input
            type="search"
            value={filter()}
            onInput={(event) => setFilter(event.currentTarget.value)}
            placeholder="Filter conversations"
            aria-label="Filter conversations"
            class="h-7 w-full rounded-md border border-border-base bg-background-base px-2 text-sm text-text-base outline-none placeholder:text-text-weaker focus:border-border-focus"
          />
        </div>
      </Show>
      <nav class="min-h-0 flex-1 overflow-y-auto" aria-label="Projects and conversations">
        <For each={entries()}>
          {(entry) => (
            <div class="mb-1">
              <div
                class={`group flex h-8 items-center gap-0.5 rounded-md pr-1 ${location.pathname.includes(entry.project.id) ? "bg-background-selected" : "hover:bg-background-base"}`}
              >
                <button
                  type="button"
                  class="flex size-7 shrink-0 items-center justify-center rounded-md text-text-weak hover:text-text-base focus-visible:outline-2 focus-visible:outline-border-focus"
                  aria-label={`${isExpanded(entry.project.id) ? "Collapse" : "Expand"} project ${entry.project.name}`}
                  aria-expanded={isExpanded(entry.project.id)}
                  title={isExpanded(entry.project.id) ? "Collapse" : "Expand"}
                  onClick={() => toggle(entry.project.id)}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowRight" && !isExpanded(entry.project.id)) toggle(entry.project.id)
                    if (event.key === "ArrowLeft" && isExpanded(entry.project.id)) toggle(entry.project.id)
                  }}
                >
                  <Icon
                    name="chevron-down"
                    size="small"
                    class={`transition-transform ${isExpanded(entry.project.id) ? "" : "-rotate-90"}`}
                  />
                </button>
                <button
                  type="button"
                  class="flex min-w-0 flex-1 items-center gap-1.5 rounded-md py-1 text-left focus-visible:outline-2 focus-visible:outline-border-focus"
                  title={entry.project.name}
                  aria-label={`Open project ${entry.project.name}`}
                  onClick={() => openProject(entry.project)}
                >
                  <FileIcon
                    node={{ path: entry.project.name, type: "directory" }}
                    expanded={isExpanded(entry.project.id)}
                    class="size-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span class="min-w-0 flex-1 truncate text-sm font-medium text-text-base">{entry.project.name}</span>
                </button>
                <span
                  role="button"
                  tabindex={0}
                  aria-disabled="true"
                  aria-label={`Project actions for ${entry.project.name} unavailable until the project menu arrives`}
                  title="Project menu arrives in a later update and performs no action yet"
                  class="flex size-7 shrink-0 cursor-not-allowed items-center justify-center rounded-md text-text-weak opacity-0 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-border-focus [@media(hover:none)]:opacity-100"
                  onKeyDown={(event) => event.preventDefault()}
                >
                  <Icon name="outline-dots" size="small" />
                </span>
                <button
                  type="button"
                  class="flex size-7 shrink-0 items-center justify-center rounded-md text-text-weak opacity-0 hover:bg-background-base hover:text-text-base group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-border-focus [@media(hover:none)]:opacity-100"
                  disabled={busy()}
                  aria-label={`New conversation in ${entry.project.name}`}
                  title={`New conversation in ${entry.project.name}`}
                  onClick={() => void newConversation(entry.project)}
                >
                  <Icon name="plus" size="small" />
                </button>
              </div>
              <Show when={isExpanded(entry.project.id)}>
                <div class="ms-4 border-s border-border-weak-base ps-1">
                  <button
                    type="button"
                    class="flex h-7 w-full items-center gap-1 rounded-md px-2 text-left text-xs font-medium uppercase tracking-wide text-text-weak hover:text-text-base focus-visible:outline-2 focus-visible:outline-border-focus"
                    aria-expanded={isSectionKeyOpen(sectionKey(entry.project.id, "conversations"))}
                    aria-controls={`conversations-${entry.project.id}`}
                    onClick={() => toggleSectionKey(sectionKey(entry.project.id, "conversations"))}
                  >
                    <Icon
                      name="chevron-down"
                      size="small"
                      class={`shrink-0 transition-transform ${isSectionKeyOpen(sectionKey(entry.project.id, "conversations")) ? "" : "-rotate-90"}`}
                    />
                    <span class="truncate">Conversations</span>
                  </button>
                  <Show when={isSectionKeyOpen(sectionKey(entry.project.id, "conversations"))}>
                    <div id={`conversations-${entry.project.id}`} role="group" aria-label={`Conversations in ${entry.project.name}`}>
                      <For each={entry.sessions.filter(matchesFilter)} fallback={<div class="px-2 py-1.5 text-xs text-text-weaker">No conversations</div>}>
                        {(session) => (
                          <button
                            type="button"
                            title={session.title || "Untitled conversation"}
                            class={`block h-7 w-full truncate rounded-md px-2 text-left text-sm ${location.pathname.endsWith(`/session/${session.id}`) ? "bg-background-selected text-text-strong" : "text-text-weak hover:bg-background-base hover:text-text-base"} focus-visible:outline-2 focus-visible:outline-border-focus`}
                            onClick={() => openConversation(session)}
                          >
                            {session.title || "Untitled conversation"}
                          </button>
                        )}
                      </For>
                      <button
                        type="button"
                        class="h-7 w-full rounded-md px-2 text-left text-xs text-text-weak hover:text-text-base focus-visible:outline-2 focus-visible:outline-border-focus"
                        disabled={busy()}
                        onClick={() => void newConversation(entry.project)}
                      >
                        + New Conversation
                      </button>
                    </div>
                  </Show>
                  <button
                    type="button"
                    class="flex h-7 w-full items-center gap-1 rounded-md px-2 text-left text-xs font-medium uppercase tracking-wide text-text-weak hover:text-text-base focus-visible:outline-2 focus-visible:outline-border-focus"
                    aria-expanded={isSectionKeyOpen(sectionKey(entry.project.id, "files"))}
                    aria-controls={`files-${entry.project.id}`}
                    onClick={() => toggleSectionKey(sectionKey(entry.project.id, "files"))}
                  >
                    <Icon
                      name="chevron-down"
                      size="small"
                      class={`shrink-0 transition-transform ${isSectionKeyOpen(sectionKey(entry.project.id, "files")) ? "" : "-rotate-90"}`}
                    />
                    <span class="truncate">Files</span>
                  </button>
                  <Show when={isSectionKeyOpen(sectionKey(entry.project.id, "files"))}>
                    <div
                      id={`files-${entry.project.id}`}
                      role="group"
                      aria-label={`Files in ${entry.project.name} (placeholder)`}
                      class="px-2 py-1.5"
                    >
                      <p class="rounded-md bg-background-base px-2 py-1.5 text-xs leading-5 text-text-weaker">
                        Folder explorer arrives in WP-SIDEBAR-03. Filesystem actions are not available yet.
                      </p>
                    </div>
                  </Show>
                </div>
              </Show>
            </div>
          )}
        </For>
        <Show when={unassigned().filter(matchesFilter).length > 0}>
          <div class="mt-4 px-2 text-xs font-medium uppercase tracking-wide text-text-weaker">Unassigned</div>
          <For each={unassigned().filter(matchesFilter)}>
            {(session) => (
              <button
                type="button"
                title={session.title || "Untitled conversation"}
                class="block h-7 w-full truncate rounded-md px-3 text-left text-sm text-text-weak hover:bg-background-base focus-visible:outline-2 focus-visible:outline-border-focus"
                onClick={() => openConversation(session)}
              >
                {session.title || "Untitled conversation"}
              </button>
            )}
          </For>
        </Show>
      </nav>
      <Show when={error()}>{(message) => <div class="mt-2 rounded bg-background-feedback-error px-2 py-1.5 text-xs text-text-feedback-error">{message()}</div>}</Show>
      <Show when={creating()}>
        <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/40" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setCreating(false)}>
          <form
            class="w-[420px] rounded-xl border border-border-base bg-background-strong p-5 shadow-xl"
            onSubmit={createProject}
            role="dialog"
            aria-modal="true"
            aria-label="Create project"
            onKeyDown={(event) => event.key === "Escape" && setCreating(false)}
          >
            <h2 class="text-base font-semibold text-text-strong">Create Project</h2>
            <p class="mt-1 text-sm text-text-weak">Start a project now. Workspace folders can be added later.</p>
            <label class="mt-4 block text-xs font-medium text-text-weak" for="project-name">Project name</label>
            <input id="project-name" autofocus value={name()} onInput={(event) => setName(event.currentTarget.value)} class="mt-1 w-full rounded-md border border-border-base bg-background-base px-3 py-2 text-sm outline-none focus:border-border-focus" />
            <div class="mt-5 flex justify-end gap-2">
              <button type="button" class="rounded-md px-3 py-2 text-sm hover:bg-background-base focus-visible:outline-2 focus-visible:outline-border-focus" onClick={() => setCreating(false)}>Cancel</button>
              <button type="submit" disabled={busy() || !name().trim()} class="rounded-md bg-background-invert px-3 py-2 text-sm text-text-invert disabled:opacity-50">Create Project</button>
            </div>
          </form>
        </div>
      </Show>
    </aside>
  )
}
