import { createEffect, createMemo } from "solid-js"
import { createStore } from "solid-js/store"
import type { FormInfo, PermissionRequest } from "@openbots/client/promise"
import { useParams } from "@solidjs/router"
import { showToast } from "@/shell/notifications/toast"
import { useServerSDK } from "@/runtime/server/client"
import { useLanguage } from "@/runtime/i18n/language"
import { projectSettingsKey, useSettings } from "@/settings/model"
import { useWorkspaceLocation } from "@/workspaces/location"
import { sessionPermissionRequest, sessionFormRequest, sessionTreeIDs } from "@/session/requests/session-request-tree"
import { createMultiAgentModel } from "@/session/multi-agent/model"
import { createWebSearchRequest } from "./websearch"
import { createRequirementRequest } from "./requirement"
import { createSessionBackground } from "@/session/requests/background"
import { permissionReply, type InlinePermissionDecision, type InlinePermissionEntry } from "./inline-permission-details"
import { useData } from "@/runtime/server/current"

export type {
  InlinePermissionDecision,
  InlinePermissionEntry,
} from "./inline-permission-details"

export function createSessionRequestModel() {
  const params = useParams()
  const sdk = useWorkspaceLocation()
  const serverSDK = useServerSDK()
  const data = useData()
  const language = useLanguage()
  const settings = useSettings()
  createEffect(() => {
    const id = params.id

    if (!id || serverSDK.connection.status() !== "connected") return
    void Promise.all([data.shell.sync({ directory: sdk().directory }), data.session.permission.sync(id)]).catch(
      () => undefined,
    )
  })
  createEffect(() => {
    const id = params.id

    if (!id || serverSDK.connection.status() !== "connected") return
    void Promise.all(
      sessionTreeIDs(data.session.list(), id).map((sessionID) => data.session.form.sync(sessionID)),
    ).catch(() => undefined)
  })

  const formRequest = createMemo((): FormInfo | undefined => {
    return sessionFormRequest(data.session.list(), data.session.form.list, params.id)
  })

  // MCP elicitations are owned by the Location rather than a Session, so they are listed per Location.
  const location = createMemo(() => {
    const id = params.id

    return id ? data.session.get(id)?.location : undefined
  })

  createEffect(() => {
    const ref = location()

    if (!ref || serverSDK.connection.status() !== "connected") return
    void data.session.form.sync("global", ref).catch(() => undefined)
  })

  const websearch = createWebSearchRequest({
    owner: () => params.id,
    connected: () => serverSDK.connection.status() === "connected",
    request: () => {
      const form = formRequest()

      return form?.metadata?.kind === "websearch.provider" ? form : undefined
    },
    providers: async (sessionID) => {
      const session = data.session.get(sessionID) ?? (await serverSDK.api.session.get({ sessionID }))

      const result = await serverSDK.api.websearch.providers({
        location: { directory: session.location.directory },
      })

      return result.data.map((provider) => ({ value: provider.id, label: provider.name }))
    },
    reply: (input) => data.session.form.reply(input),
    events: serverSDK.event,
  })

  const questionRequest = createMemo(() => {
    if (websearch.request()) return
    const form = formRequest()

    return form?.metadata?.kind === "question" ? form : undefined
  })

  const elicitationRequest = createMemo(() => {
    if (websearch.request() || questionRequest()) return
    const form = formRequest()

    if (form?.metadata?.kind === "mcp-elicitation") return form

    const ref = location()

    if (!ref) return

    return data.session.form.list("global", ref)?.find((item) => item.metadata?.kind === "mcp-elicitation")
  })

  // A request the readiness gate withheld, so the panel can collect the decisions it needs.
  const requirement = createRequirementRequest({
    sessionID: () => params.id,
    connected: () => serverSDK.connection.status() === "connected",
  })

  // The server owns the requirement document, so the panel cannot be derived from the transcript.
  // Re-read it when the newest message changes: an analysed request records a reminder, and a
  // resumed turn advances the version, so that is when the panel may have something new to show.
  createEffect(() => {
    const id = params.id

    if (!id || serverSDK.connection.status() !== "connected") return

    data.session.message.list(id).at(-1)?.id

    void requirement.load()
  })

  // Every assistant tool call in this session, with the provider that asked for it. A critical
  // action request names its call, so the prompt can render under that call and name its provider.
  const toolCalls = createMemo(() => {
    const id = params.id
    const calls = new Map<string, string>()

    if (!id) return calls

    for (const message of data.session.message.list(id) ?? []) {
      if (message.type !== "assistant") continue

      for (const part of message.content)
        if (part.type === "tool") calls.set(part.id, message.model.providerID)
    }

    return calls
  })

  const inlineRequests = createMemo(() => {
    const id = params.id
    const calls = toolCalls()
    const requests = new Map<string, PermissionRequest>()

    if (!id) return requests

    for (const request of data.session.permission.list(id) ?? []) {
      const source = request.source

      if (source?.type !== "tool" || !calls.has(source.id)) continue
      requests.set(source.id, request)
    }

    return requests
  })

  const permissionRequest = createMemo((): PermissionRequest | undefined => {
    const id = params.id

    const project = projectSettingsKey(serverSDK.scope, id ? data.session.get(id)?.projectID : undefined)

    if (settings.permissions.autoApproves(project)) return

    // A request that names a visible tool call renders under that call, so the dock only shows
    // the ones the transcript cannot answer.
    const inline = inlineRequests()

    return sessionPermissionRequest(data.session.list(), data.session.permission.list, id, (item) => {
      const source = item.source

      return !(source?.type === "tool" && inline.has(source.id))
    })
  })

  // A subagent's approval names the agent that asked for it, so a conversation is never asked to
  // approve an anonymous critical action while several agents are running.
  const permissionAgent = createMemo(() => {
    const request = permissionRequest()
    const id = params.id

    if (!request || !id) return undefined
    const child = data.session.get(request.sessionID)

    if (!child?.parentID || child.parentID !== id) return undefined

    return { agent: child.agent, title: child.title }
  })

  const blocked = createMemo(() => {
    const id = params.id

    if (!id) return false

    return (
      inlineRequests().size > 0 ||
      !!permissionRequest() ||
      !!questionRequest() ||
      !!elicitationRequest() ||
      !!websearch.request()
    )
  })

  const primary = () => {
    const id = params.id

    return !!id && !data.session.get(id)?.parentID
  }

  // Inside a subagent, running work is the parent's, so the header lists its siblings.
  const owner = createMemo(() => {
    const id = params.id

    if (!id) return

    return data.session.get(id)?.parentID ?? id
  })

  // The conversation's own agents stay with it: a card opened inside a subagent would list its
  // siblings twice, once here and once in the header.
  const agents = createMultiAgentModel({
    sessionID: () => (primary() ? params.id : undefined),
    active: () => serverSDK.connection.status() === "connected",
  })

  const running = createSessionBackground({
    sessionID: owner,
    messages: data.session.message.list,
    sessions: data.session.list,
    status: data.session.status,
    shells: () => data.shell.list({ directory: sdk().directory }),
  })

  // Moving to the background and the extensions' background list stay with the primary session's own work.
  const blocking = createMemo(() => (primary() ? running.blocking() : []))
  const tasks = createMemo(() => (primary() ? running.tasks() : []))

  const moveToBackground = async () => {
    if (!primary()) return
    const sessionID = params.id

    if (!sessionID) return
    await serverSDK.api.session.background({ sessionID }).catch((error) => {
      showToast({
        title: language.t("common.requestFailed"),
        description: error instanceof Error ? error.message : String(error),
      })
    })
  }

  const [store, setStore] = createStore<{
    responding: string | undefined
    inline: Record<string, { request: PermissionRequest; decision?: InlinePermissionDecision }>
  }>({ responding: undefined, inline: {} })

  // A request that leaves the pending list is remembered, so its card can report what happened
  // instead of vanishing while its tool call stays in the transcript. The record is scoped to the
  // conversation: a provider may reuse a tool-call id, by restarting its counter or replaying a
  // response, and a decision must never travel from one conversation's call to another's.
  const inlineKey = (sessionID: string, callID: string) => `${sessionID}:${callID}`

  createEffect(() => {
    for (const [callID, request] of inlineRequests()) {
      const key = inlineKey(request.sessionID, callID)

      if (store.inline[key]?.request.id !== request.id) setStore("inline", key, { request })
    }
  })

  const inline = (callID: string): InlinePermissionEntry | undefined => {
    const pending = inlineRequests().get(callID)
    const request = pending ?? (params.id ? store.inline[inlineKey(params.id, callID)]?.request : undefined)
    const record = request === undefined ? undefined : store.inline[inlineKey(request.sessionID, callID)]

    if (!request) return undefined

    return {
      request,
      pending: pending !== undefined,
      decision: record?.decision,
      providerID: toolCalls().get(callID),
    }
  }

  const inlinePending = createMemo(() => inlineRequests().size > 0)

  const deciding = (requestID: string) => store.responding === requestID

  const permissionResponding = createMemo(() => {
    const perm = permissionRequest()

    if (!perm) return false

    return store.responding === perm.id
  })

  /** Asks for a critical action inline. Cancelling refuses it, so no path here grants permission. */
  const decideInline = (entry: InlinePermissionEntry, decision: InlinePermissionDecision) => {
    const request = entry.request
    const source = request.source

    if (store.responding === request.id) return
    const key = inlineKey(request.sessionID, source?.type === "tool" ? source.id : request.id)

    setStore("responding", request.id)
    setStore("inline", key, { request, decision })
    // A request the backend already ended - answered elsewhere, or cancelled with the execution that
    // asked - is not an error: the answer clears the card it was showing instead of leaving a prompt
    // that can never be answered.
    data.session.permission
      .reply({ sessionID: request.sessionID, requestID: request.id, decision: permissionReply(decision) })
      .catch((error) => {
        // A refused reply leaves the request pending, so the card returns to waiting for an answer.
        setStore("inline", key, { request })
        showToast({
          title: language.t("common.requestFailed"),
          description: error instanceof Error ? error.message : String(error),
        })
      })
      .finally(() => {
        setStore("responding", (id) => (id === request.id ? undefined : id))
      })
  }

  const decide = (response: "once" | "always" | "reject") => {
    const perm = permissionRequest()

    if (!perm) return

    if (store.responding === perm.id) return

    setStore("responding", perm.id)
    data.session.permission
      .reply({ sessionID: perm.sessionID, requestID: perm.id, decision: response })
      .catch((error) => {
        showToast({
          title: language.t("common.requestFailed"),
          description: error instanceof Error ? error.message : String(error),
        })
      })
      .finally(() => {
        setStore("responding", (id) => (id === perm.id ? undefined : id))
      })
  }

  /**
   * Ends the turn a pending request belongs to.
   *
   * A pending approval replaces the composer, so the card it renders is the only control on screen;
   * without this the request has to be answered before the turn can end.
   */
  const stop = (sessionID: string) => {
    void serverSDK.api.session.interrupt({ sessionID }).catch((error) =>
      showToast({
        title: language.t("common.requestFailed"),
        description: error instanceof Error ? error.message : String(error),
      }),
    )
  }

  return {
    agents,
    blocked,
    questionRequest,
    elicitationRequest,
    requirement,
    websearch,
    permissionRequest,
    permissionAgent,
    permissionResponding,
    inline,
    inlinePending,
    deciding,
    decideInline,
    stop,
    background: {
      blocking,
      tasks,
      running: { sessionID: owner, blocking: running.blocking, tasks: running.tasks },
      move: moveToBackground,
    },
    decide,
  }
}

export type SessionRequestModel = ReturnType<typeof createSessionRequestModel>
