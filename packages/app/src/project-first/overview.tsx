import type { ProjectV2Info, SessionInfo } from "@openbots/client/promise"
import { useNavigate, useParams } from "@solidjs/router"
import { createEffect, createResource, createSignal, For, Show } from "solid-js"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { Navigate } from "@solidjs/router"
import { projectHref, requireServerKey, sessionHref, tasksHref } from "@/shell/routes/session"
import { useTabs } from "@/shell/tabs/tabs"
import { buildNewConversationInput, conversationTitle } from "./sidebar-state"
import { topLevelSessionQuery } from "./top-level-sessions"
import { useLanguage } from "@/runtime/i18n/language"
import { useSettingsSurface } from "@/settings/surface"
import type { ServerCtx } from "@/runtime/server/runtime"
import { ProjectFolderRequiredDialog, useProjectFolderConfiguration } from "./workspace-dialog"

export function ProjectOverview() {
  const params = useParams<{ serverKey: string; projectID: string }>()
  const global = useGlobal()
  const servers = useServers()
  const navigate = useNavigate()
  const language = useLanguage()
  const settingsSurface = useSettingsSurface()
  const [project, setProject] = createSignal<ProjectV2Info>()
  const [sessions, setSessions] = createSignal<SessionInfo[]>([])
  const [error, setError] = createSignal<string>()
  const connection = () =>
    servers.visible.find((item) => ServerConnection.key(item) === requireServerKey(params.serverKey))
  const context = () => {
    const current = connection()
    return current ? global.ensureServerCtx(current) : undefined
  }

  createEffect(() => {
    const ctx = context()
    const projectID = params.projectID
    if (!ctx || !projectID) return
    void Promise.all([
      ctx.sdk.api.project.projectV2.get({ projectID }),
      ctx.sdk.api.session.list(topLevelSessionQuery({ projectV2: projectID, archived: false, limit: 12 })),
    ]).then(([nextProject, nextSessions]) => {
      setProject(nextProject)
      setSessions(nextSessions.data)
    })
  })

  const [folderRequired, setFolderRequired] = createSignal<ProjectV2Info>()
  const [creating, setCreating] = createSignal(false)

  /** Creates the one chat the request asked for; a second click while it is in flight does nothing. */
  const send = async (ctx: ServerCtx, input: { projectV2ID: string; location: { directory: string } }) => {
    if (creating()) return
    setCreating(true)
    setError(undefined)
    try {
      const session = await ctx.sdk.api.session.create(input)
      navigate(`/server/${params.serverKey}/session/${session.id}`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : language.t("common.requestFailed"))
    } finally {
      setCreating(false)
    }
  }

  const createConversation = async () => {
    const ctx = context()
    const value = project()
    if (!ctx || !value || creating()) return
    const input = buildNewConversationInput(value)
    // A project that cannot name a folder cannot host a chat, and the server refuses the same way.
    // Asking for the folder first is the only path that ends in a created chat.
    if (input === undefined) {
      setError(undefined)
      setFolderRequired(value)
      return
    }
    await send(ctx, input)
  }

  /** Re-reads the project after its folder is saved so the chat uses the resolver's own answer. */
  const resumeConversation = async (projectID: string) => {
    const ctx = context()
    setFolderRequired(undefined)
    if (!ctx) return
    try {
      const updated = await ctx.sdk.api.project.projectV2.get({ projectID })
      setProject(updated)
      const input = buildNewConversationInput(updated)
      if (input === undefined) {
        setError(language.t("project.workspaceRequired.stillMissing"))
        return
      }
      await send(ctx, input)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : language.t("common.requestFailed"))
    }
  }

  const folderConfiguration = useProjectFolderConfiguration({
    project,
    server: connection,
    save: async (update) => {
      const ctx = context()
      if (!ctx) throw new Error(language.t("common.requestFailed"))
      await ctx.sdk.api.project.projectV2.update(update)
    },
    onConfigured: (projectID) => void resumeConversation(projectID),
  })

  const openFolders = () => {
    const value = project()
    const connection = servers.visible.find(
      (item) => ServerConnection.key(item) === requireServerKey(params.serverKey),
    )
    if (!value || !connection) return
    settingsSurface.openProject({
      server: ServerConnection.key(connection),
      project: value.defaultRoot ?? value.roots[0] ?? "",
      projectID: value.id,
      tab: "general",
    })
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
            <Show when={error()}>
              {(message) => (
                <div role="alert" class="mt-4 flex items-center justify-between gap-3 rounded-lg bg-background-feedback-error px-3 py-2 text-xs text-text-feedback-error">
                  <span>{message()}</span>
                  <button class="shrink-0 font-medium underline" onClick={openFolders}>{language.t("project.folders.add")}</button>
                </div>
              )}
            </Show>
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
      <Show when={folderRequired()}>
        <ProjectFolderRequiredDialog
          onCancel={() => setFolderRequired(undefined)}
          onConfigure={folderConfiguration.configure}
          saving={folderConfiguration.saving()}
          error={folderConfiguration.error()}
        />
      </Show>
    </div>
  )
}

/**
 * The workspace entry point. A profile that already owns projects opens the one it used last instead of asking
 * the user to pick again: its newest conversation when it has one, otherwise the project screen. The empty
 * state stays for a profile with no projects, and a project list that failed to load proves nothing, so it
 * falls back to that same state rather than inventing a target.
 */
export function ProjectEntry() {
  const global = useGlobal()
  const servers = useServers()
  const tabs = useTabs()
  const [entry] = createResource(async () => {
    const connection = servers.visible[0]
    if (!connection) return undefined

    const ctx = global.ensureServerCtx(connection)
    const projects = await ctx.sdk.api.project.projectV2.list()
    if (projects.length === 0) return undefined

    const project =
      projects.find((item) => item.isPinned) ??
      projects.reduce((latest, item) => (item.time.active > latest.time.active ? item : latest))
    const sessions = await ctx.sdk.api.session.list(
      topLevelSessionQuery({ projectV2: project.id, archived: false, limit: 1 }),
    )
    const key = ServerConnection.key(connection)
    const session = sessions.data[0]
    // Closing the last tab lands here, and its newest conversation is the one just closed. That close
    // must stay closed: the project screen is the empty state it leads to, not a recreated tab.
    const closed = !session || tabs.closed.some((item) => item.tab.server === key && item.tab.sessionId === session.id)

    return session && !closed ? sessionHref(key, session.id) : projectHref(key, project.id)
  })

  return (
    <Show when={!entry.loading} fallback={<div class="flex min-h-0 flex-1 bg-background-base" />}>
      <Show when={entry()} fallback={<ProjectLanding />}>{(href) => <Navigate href={href()} />}</Show>
    </Show>
  )
}

/**
 * The landing screen is the project-first entry point. Creating and opening projects live in the sidebar, so
 * without a selected project the Chat workspace states what is missing instead of repeating those actions,
 * and no composer, model selector or tab appears beside it.
 */
export function ProjectLanding() {
  const language = useLanguage()

  return (
    <div class="flex min-h-0 flex-1 items-center justify-center bg-background-base p-8">
      <div class="max-w-sm text-center">
        <div class="text-[11px] font-medium uppercase tracking-[0.14em] text-text-weak">OpenBots</div>
        <h1 class="mt-2 text-[15px] font-semibold text-text-strong">
          {language.t("project.landing.none.title")}
        </h1>
        <p class="mt-1 text-[13px] leading-5 text-text-weak">{language.t("project.landing.none.body")}</p>
      </div>
    </div>
  )
}
