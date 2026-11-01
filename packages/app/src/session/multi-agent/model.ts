import type { PermissionRequest, TaskRow } from "@openbots/client/promise"
import { createEffect, createMemo, onCleanup } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { errorMessage } from "@/shell/layout/helpers"
import { showToast } from "@/shell/notifications/toast"
import { createRefreshQueue, subscribeTasks } from "@/task-center/subscription"
import { projectAgents, sessionOf } from "./agents"

/**
 * The conversation's agent panel: the child agents the server is running for this session, their
 * live state, and the two operations the projection permits — stopping one agent, or every agent
 * of the conversation. Nothing here starts work or decides a permission.
 */
export function createMultiAgentModel(input: {
  sessionID: () => string | undefined
  /** Only the conversation the user is reading fetches and polls; background tabs stay quiet. */
  active: () => boolean
}) {
  const data = useData()
  const server = useServerSDK()
  const language = useLanguage()
  const [state, setState] = createStore<{
    rows: readonly TaskRow[]
    now: number
    stopping: string | undefined
    stoppingAll: boolean
  }>({ rows: [], now: Date.now(), stopping: undefined, stoppingAll: false })

  const refresh = async () => {
    const id = input.sessionID()
    if (!id) return
    const response = await server.api.task.list()
    // A fetch that finishes after the user left this conversation belongs to that one only.
    if (input.sessionID() !== id) return
    setState({ rows: response.data.rows })
  }

  const queue = createRefreshQueue(refresh)

  createEffect(() => {
    const id = input.sessionID()
    if (!id || !input.active() || server.connection.status() !== "connected") return
    const unsubscribe = subscribeTasks(
      (type, handler) => server.event.on(type, handler),
      () => {
        setState({ now: Date.now() })
        queue.request()
      },
    )
    onCleanup(unsubscribe)
    void refresh().catch(() => undefined)
  })

  onCleanup(() => queue.dispose())

  // The current turn's boundary: a card left over from an earlier prompt belongs to that prompt.
  const since = createMemo(() => {
    const id = input.sessionID()
    if (!id) return undefined
    const message = data.session.message.list(id).findLast((item) => item.type === "user")
    return message?.time.created
  })

  const agents = createMemo(() => {
    const id = input.sessionID()
    return projectAgents({ rows: state.rows, parentSessionID: id ?? "", since: since() })
  })

  const approvals = createMemo(() => {
    const requests = new Map<string, PermissionRequest>()
    for (const row of agents().rows) {
      const sessionID = sessionOf(row)
      if (!sessionID) continue
      const request = data.session.permission.list(sessionID)?.[0]
      if (request) requests.set(sessionID, request)
    }
    return requests
  })

  const approvalOf = (row: TaskRow) => {
    const sessionID = sessionOf(row)
    return sessionID === undefined ? undefined : approvals().get(sessionID)
  }

  /** The agent a row was assigned, which only its child session records. */
  const agentOf = (row: TaskRow) => {
    const sessionID = sessionOf(row)
    return sessionID === undefined ? undefined : data.session.get(sessionID)?.agent
  }

  // Elapsed time is the only thing that moves without a server event, and only while an agent runs.
  createEffect(() => {
    if (!input.active() || agents().running === 0) return
    const timer = setInterval(() => setState({ now: Date.now() }), 1_000)
    onCleanup(() => clearInterval(timer))
  })

  const interrupted = (sessionID: string) => server.api.session.interrupt({ sessionID }).then(
    () => true,
    (error) => {
      showToast({
        title: language.t("common.requestFailed"),
        description: errorMessage(error, language.t("common.requestFailed")),
      })
      return false
    },
  )

  const stop = async (row: TaskRow) => {
    const sessionID = sessionOf(row)
    if (!sessionID || !row.actions.cancel || state.stopping !== undefined || state.stoppingAll) return
    setState("stopping", sessionID)
    await interrupted(sessionID)
    setState("stopping", undefined)
  }

  const stopAll = async () => {
    if (state.stopping !== undefined || state.stoppingAll) return
    const targets = agents()
      .rows.flatMap((row) => (row.actions.cancel ? [sessionOf(row)] : []))
      .filter((sessionID): sessionID is string => sessionID !== undefined)
    if (targets.length === 0) return
    setState("stoppingAll", true)
    // One at a time: each interrupt is a request of its own and a burst is not worth the churn.
    for (const sessionID of targets) await interrupted(sessionID)
    setState("stoppingAll", false)
  }

  return {
    agents,
    agentOf,
    approvalOf,
    now: () => state.now,
    stopping: () => state.stopping,
    stoppingAll: () => state.stoppingAll,
    stop,
    stopAll,
  }
}

export type MultiAgentModel = ReturnType<typeof createMultiAgentModel>
