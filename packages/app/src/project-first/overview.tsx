import type { ProjectV2Info, SessionInfo } from "@openbots/client/promise"
import { useNavigate, useParams } from "@solidjs/router"
import { createEffect, createSignal, For, Show } from "solid-js"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { requireServerKey, tasksHref } from "@/shell/routes/session"
import { conversationTitle, projectNameFromDirectory } from "./sidebar-state"
import { Icon } from "@openbots/ui/icon"
import { useDirectoryPicker } from "@/workspaces/selection/picker"
import { useLanguage } from "@/runtime/i18n/language"
import { LucideIcon } from "@/settings/icons"

export function ProjectOverview() {
  const params = useParams<{ serverKey: string; projectID: string }>()
  const global = useGlobal()
  const servers = useServers()
  const navigate = useNavigate()
  const [project, setProject] = createSignal<ProjectV2Info>()
  const [sessions, setSessions] = createSignal<SessionInfo[]>([])
  const context = () => {
    const connection = servers.visible.find((item) => ServerConnection.key(item) === requireServerKey(params.serverKey))
    return connection ? global.ensureServerCtx(connection) : undefined
  }

  createEffect(() => {
    const ctx = context()
    const projectID = params.projectID
    if (!ctx || !projectID) return
    void Promise.all([
      ctx.sdk.api.project.projectV2.get({ projectID }),
      ctx.sdk.api.session.list({ projectV2: projectID, archived: false, limit: 12 }),
    ]).then(([nextProject, nextSessions]) => {
      setProject(nextProject)
      setSessions(nextSessions.data)
    })
  })

  const createConversation = async () => {
    const ctx = context()
    const value = project()
    if (!ctx || !value) return
    const session = await ctx.sdk.api.session.create({
      projectV2ID: value.id,
      location: value.defaultRoot ? { directory: value.defaultRoot } : undefined,
    })
    navigate(`/server/${params.serverKey}/session/${session.id}`)
  }

  return (
    <div class="flex min-h-0 flex-1 overflow-y-auto bg-background-base px-10 py-12">
      <Show when={project()} fallback={<div class="text-sm text-text-weak">Loading project…</div>}>
        {(value) => (
          <div class="mx-auto w-full max-w-5xl">
            <div class="flex items-start justify-between gap-6">
              <div>
                <div class="text-xs font-medium uppercase tracking-wide text-text-weak">Project</div>
                <h1 class="mt-2 text-3xl font-semibold text-text-strong">{value().name}</h1>
                <Show when={value().description}><p class="mt-2 max-w-2xl text-sm text-text-weak">{value().description}</p></Show>
              </div>
              <div class="flex items-center gap-2">
                <button class="rounded-md border border-border-weak-base px-4 py-2 text-sm font-medium text-text-base hover:border-border-base" onClick={() => navigate(tasksHref(requireServerKey(params.serverKey)))}>Tasks</button>
                <button class="rounded-md bg-background-invert px-4 py-2 text-sm font-medium text-text-invert" onClick={() => void createConversation()}>New Chat</button>
              </div>
            </div>
            <section class="mt-10 rounded-xl border border-border-weak-base bg-background-strong p-5">
              <h2 class="text-sm font-semibold text-text-strong">Project instructions</h2>
              <p class="mt-3 whitespace-pre-wrap text-sm leading-6 text-text-weak">{value().instructions || "No shared project instructions yet."}</p>
            </section>
            <section class="mt-8">
              <h2 class="text-sm font-semibold text-text-strong">Recent chats</h2>
              <div class="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                <For each={sessions()} fallback={<div class="text-sm text-text-weak">No chats yet.</div>}>
                  {(session) => (
                    <button class="rounded-xl border border-border-weak-base bg-background-strong p-4 text-left hover:border-border-base" onClick={() => navigate(`/server/${params.serverKey}/session/${session.id}`)}>
                      <div class="truncate text-sm font-medium text-text-strong">{conversationTitle(session)}</div>
                      <div class="mt-2 text-xs text-text-weak">Updated {new Date(session.time.updated).toLocaleString()}</div>
                    </button>
                  )}
                </For>
              </div>
            </section>
          </div>
        )}
      </Show>
    </div>
  )
}

/**
 * The landing screen is the project-first entry point: it reports the one authoritative project list the
 * sidebar also renders, so an empty sidebar can never sit beside a chat that claims a project.
 */
export function ProjectLanding() {
  const global = useGlobal()
  const servers = useServers()
  const language = useLanguage()
  const pickDirectory = useDirectoryPicker()
  const [projects, setProjects] = createSignal<ProjectV2Info[]>([])
  const [loaded, setLoaded] = createSignal(false)

  const context = () => {
    const connection = servers.visible[0]

    return connection ? global.ensureServerCtx(connection) : undefined
  }

  createEffect(() => {
    const ctx = context()

    if (!ctx) return
    void ctx.sdk.api.project.projectV2.list().then(
      (list) => {
        setProjects(list)
        setLoaded(true)
      },
      () => setLoaded(true),
    )
  })

  const createFromFolder = () => {
    const connection = servers.visible[0]
    const ctx = context()

    if (!connection || !ctx) return
    pickDirectory({
      server: connection,
      title: language.t("sidebar.project.openFolder"),
      multiple: false,
      onSelect: (result) => {
        const directory = ((Array.isArray(result) ? result[0] : result) ?? "").trim()

        if (!directory) return
        void ctx.sdk.api.project.projectV2
          .create({ name: projectNameFromDirectory(directory), roots: [directory], defaultRoot: directory })
          .then(() => ctx.sdk.api.project.projectV2.list())
          .then(setProjects)
      },
    })
  }

  return (
    <div class="flex min-h-0 flex-1 items-center justify-center bg-background-base p-8">
      <div class="max-w-md text-center">
        <div class="text-xs font-medium uppercase tracking-wide text-text-weak">OpenBots</div>
        <Show when={loaded()} fallback={<h1 class="mt-3 text-2xl font-semibold text-text-strong">…</h1>}>
          <h1 class="mt-3 text-2xl font-semibold text-text-strong">
            {language.t(projects().length === 0 ? "project.landing.empty.title" : "project.landing.choose.title")}
          </h1>
          <p class="mt-2 text-sm leading-6 text-text-weak">
            {language.t(projects().length === 0 ? "project.landing.empty.body" : "project.landing.choose.body")}
          </p>
          <Show when={projects().length === 0}>
            <div class="mt-6 flex flex-col gap-2">
              <button
                type="button"
                onClick={createFromFolder}
                class="flex h-10 w-full items-center justify-center gap-2 rounded-[9px] bg-[var(--ob-primary)] px-3 text-[13px] font-semibold text-[var(--ob-primary-text)] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ob-border-focus)]"
              >
                <Icon name="plus" />
                {language.t("sidebar.project.newProject")}
              </button>
              <button
                type="button"
                onClick={createFromFolder}
                class="flex h-10 w-full items-center justify-center gap-2 rounded-[9px] border border-[var(--ob-nav-divider)] bg-transparent px-3 text-[13px] font-medium text-[var(--ob-nav-text)] transition-colors hover:bg-[var(--ob-nav-hover)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ob-border-focus)]"
              >
                <LucideIcon name="folder" size={16} />
                {language.t("sidebar.project.openFolder")}
              </button>
            </div>
          </Show>
        </Show>
      </div>
    </div>
  )
}
