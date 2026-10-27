import type { ProjectV2Info, SessionInfo } from "@openbots/client/promise"
import { A, useLocation, useNavigate } from "@solidjs/router"
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { base64Encode } from "@openbots/util/encode"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { sessionHref } from "@/shell/routes/session"

type ProjectEntry = { project: ProjectV2Info; sessions: SessionInfo[] }

export function ProjectFirstSidebar() {
  const global = useGlobal()
  const servers = useServers()
  const location = useLocation()
  const navigate = useNavigate()
  const [entries, setEntries] = createSignal<ProjectEntry[]>([])
  const [unassigned, setUnassigned] = createSignal<SessionInfo[]>([])
  const [expanded, setExpanded] = createSignal<Record<string, boolean>>(readExpanded())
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
    const next = { ...expanded(), [projectID]: expanded()[projectID] === false }
    setExpanded(next)
    window.localStorage.setItem("project-first.expanded", JSON.stringify(next))
  }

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
      const session = await ctx.sdk.api.session.create({
        projectV2ID: project.id,
        location: project.defaultRoot ? { directory: project.defaultRoot } : undefined,
      })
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
      <div class="flex h-10 items-center justify-between px-2">
        <A href="/" class="text-sm font-semibold text-text-strong">OpenBots</A>
        <button class="rounded-md px-2 py-1 text-lg text-text-weak hover:bg-background-base" aria-label="Create project" onClick={() => setCreating(true)}>+</button>
      </div>
      <div class="mb-2 mt-1 flex items-center justify-between px-2">
        <span class="text-xs font-medium uppercase tracking-wide text-text-weak">Projects</span>
        <button class="text-xs text-text-weak hover:text-text-base" onClick={() => setCreating(true)}>Create Project</button>
      </div>
      <nav class="min-h-0 flex-1 overflow-y-auto" aria-label="Projects and conversations">
        <For each={entries()}>
          {(entry) => (
            <div class="mb-1">
              <div class={`group flex items-center rounded-md ${location.pathname.includes(entry.project.id) ? "bg-background-selected" : "hover:bg-background-base"}`}>
                <button class="w-7 py-2 text-xs text-text-weak" aria-label="Toggle project" onClick={() => toggle(entry.project.id)}>{expanded()[entry.project.id] === false ? "▸" : "▾"}</button>
                <button class="min-w-0 flex-1 truncate py-2 text-left text-sm font-medium" onClick={() => openProject(entry.project)}>{entry.project.name}</button>
                <button class="invisible px-2 py-2 text-text-weak group-hover:visible" disabled={busy()} aria-label={`New conversation in ${entry.project.name}`} onClick={() => void newConversation(entry.project)}>+</button>
              </div>
              <Show when={expanded()[entry.project.id] !== false}>
                <div class="ms-7 border-s border-border-weak-base ps-2">
                  <For each={entry.sessions} fallback={<div class="px-2 py-1.5 text-xs text-text-weaker">No conversations</div>}>
                    {(session) => (
                      <button class={`block w-full truncate rounded px-2 py-1.5 text-left text-sm ${location.pathname.endsWith(`/session/${session.id}`) ? "bg-background-selected text-text-strong" : "text-text-weak hover:bg-background-base hover:text-text-base"}`} onClick={() => openConversation(session)}>{session.title || "Untitled conversation"}</button>
                    )}
                  </For>
                  <button class="w-full px-2 py-1.5 text-left text-xs text-text-weak hover:text-text-base" disabled={busy()} onClick={() => void newConversation(entry.project)}>+ New Conversation</button>
                </div>
              </Show>
            </div>
          )}
        </For>
        <Show when={unassigned().length > 0}>
          <div class="mt-4 px-2 text-xs font-medium uppercase tracking-wide text-text-weaker">Unassigned</div>
          <For each={unassigned()}>
            {(session) => <button class="block w-full truncate rounded px-3 py-1.5 text-left text-sm text-text-weak hover:bg-background-base" onClick={() => openConversation(session)}>{session.title || "Untitled conversation"}</button>}
          </For>
        </Show>
      </nav>
      <Show when={error()}>{(message) => <div class="mt-2 rounded bg-background-feedback-error px-2 py-1.5 text-xs text-text-feedback-error">{message()}</div>}</Show>
      <Show when={creating()}>
        <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/40" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setCreating(false)}>
          <form class="w-[420px] rounded-xl border border-border-base bg-background-strong p-5 shadow-xl" onSubmit={createProject}>
            <h2 class="text-base font-semibold text-text-strong">Create Project</h2>
            <p class="mt-1 text-sm text-text-weak">Start a project now. Workspace folders can be added later.</p>
            <label class="mt-4 block text-xs font-medium text-text-weak" for="project-name">Project name</label>
            <input id="project-name" autofocus value={name()} onInput={(event) => setName(event.currentTarget.value)} class="mt-1 w-full rounded-md border border-border-base bg-background-base px-3 py-2 text-sm outline-none focus:border-border-focus" />
            <div class="mt-5 flex justify-end gap-2">
              <button type="button" class="rounded-md px-3 py-2 text-sm hover:bg-background-base" onClick={() => setCreating(false)}>Cancel</button>
              <button type="submit" disabled={busy() || !name().trim()} class="rounded-md bg-background-invert px-3 py-2 text-sm text-text-invert disabled:opacity-50">Create Project</button>
            </div>
          </form>
        </div>
      </Show>
    </aside>
  )
}

function readExpanded() {
  try {
    return JSON.parse(window.localStorage.getItem("project-first.expanded") ?? "{}") as Record<string, boolean>
  } catch {
    return {}
  }
}
