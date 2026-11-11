import type { ProjectV2Info, SessionInfo } from "@openbots/client/promise"
import { useNavigate, useParams } from "@solidjs/router"
import { createEffect, createSignal, For, Show } from "solid-js"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { requireServerKey, tasksHref } from "@/shell/routes/session"
import { conversationTitle } from "./sidebar-state"
import { useLanguage } from "@/runtime/i18n/language"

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
