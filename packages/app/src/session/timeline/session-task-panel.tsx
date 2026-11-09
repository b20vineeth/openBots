import { For, Show, createEffect, createSignal, on, onCleanup, onMount } from "solid-js"
import { TaskPanel } from "@openbots/session-ui/timeline/task-panel"
import { TodoChecklist } from "@openbots/session-ui/timeline/todo-checklist"
import type {
  InvestigationView,
  PlanHistory,
  PlanView,
  ReplaySnapshotView,
  VerificationReportView,
} from "@openbots/session-ui/timeline/task-panel-model"
import { useServerSDK } from "@/runtime/server/client"
import { createTaskStateReconciler } from "./task-state-reconciler"

/** Everything the panel renders, read from persisted state in one consistent pass. */
type TaskState = {
  readonly plans: readonly PlanView[]
  readonly history?: PlanHistory
  readonly verification?: VerificationReportView
  readonly investigations?: readonly InvestigationView[]
  readonly replay?: ReplaySnapshotView
}

/** A foreground return older than this re-reads state; quick focus blips reuse what is shown. */
const catchUpAgeMs = 1_000

/**
 * The task plans of one conversation.
 *
 * This surface is a read-only projection of persisted plan state: it never starts, pauses or
 * cancels work. Execution controls stay on the dedicated task surface that owns the scheduler,
 * queue and approvals, so this panel cannot present a second source of truth for the same work.
 *
 * State is re-read as one snapshot whenever a plan event arrives, the conversation changes, the
 * connection returns, or the window comes back to the foreground. A missed event therefore costs
 * at most one stale render instead of leaving the panel stale until the next event.
 */
export function SessionTaskPanel(props: { sessionID: string | undefined }) {
  const sdk = useServerSDK()
  const [plans, setPlans] = createSignal<readonly PlanView[]>([])
  const [collapsed, setCollapsed] = createSignal<readonly string[]>([])
  // The compact checklist is the plan in the conversation; the advanced panel is opened on request.
  const [advanced, setAdvanced] = createSignal<readonly string[]>([])
  const [history, setHistory] = createSignal<PlanHistory>()
  const [verification, setVerification] = createSignal<VerificationReportView>()
  const [investigations, setInvestigations] = createSignal<readonly InvestigationView[]>()
  const [replay, setReplay] = createSignal<ReplaySnapshotView>()
  const [exporting, setExporting] = createSignal(false)

  const load = async (sessionID: string): Promise<TaskState> => {
    const list = await sdk.api.session.task.list({ sessionID })
    const current = list.plans[0]
    if (current === undefined) return { plans: list.plans }

    // Read the plan's derived state in parallel, once: the badge, history and replay window then
    // describe the same persisted revision instead of a mix of responses from different moments.
    const [planHistory, report, found, snapshot] = await Promise.all([
      sdk.api.session.task.history({ sessionID, planID: current.id }),
      sdk.api.session.task.verification({ sessionID, planID: current.id }),
      sdk.api.session.task.investigations({ sessionID, planID: current.id }),
      sdk.api.session.task.replay({ sessionID, planID: current.id }),
    ])
    return {
      plans: list.plans,
      history: planHistory,
      verification: report,
      investigations: found.investigations,
      replay: snapshot,
    }
  }

  const apply = (state: TaskState) => {
    setPlans(state.plans)
    // Only the newest plan starts open: earlier plans stay available as history without pushing the
    // current one out of view. A plan the user opened or closed stays the way they left it.
    setCollapsed((current) =>
      current.length > 0 || state.plans.length < 2 ? current : state.plans.slice(1).map((plan) => plan.id),
    )
    setHistory(state.history)
    setVerification(state.verification)
    setInvestigations(state.investigations)
    setReplay(state.replay)
  }

  const reconciler = createTaskStateReconciler<TaskState>({
    load,
    apply: (snapshot) => {
      if (snapshot.sessionID !== props.sessionID) return
      apply(snapshot.value)
    },
    onError: (error) => console.warn("[task-panel] refresh failed", error),
    coalesceMs: 16,
  })

  const clear = () => {
    setPlans([])
    setHistory(undefined)
    setVerification(undefined)
    setInvestigations(undefined)
    setReplay(undefined)
  }

  createEffect(() => {
    const sessionID = props.sessionID
    if (sessionID === undefined) clear()
    reconciler.request(sessionID)
  })

  // A reconnected event stream may have missed plan events while it was down, so the first
  // connection after a drop re-reads the persisted state.
  createEffect(
    on(
      () => sdk.connection.status(),
      (status, previous) => {
        if (status === "connected" && previous !== "connected") reconciler.refreshIfStale(props.sessionID, catchUpAgeMs)
      },
      { defer: true },
    ),
  )

  // Suspension, backgrounding and network loss all look like "the page was away". Each return
  // re-reads once, and the age guard keeps a rapid series of focus events from re-fetching.
  onMount(() => {
    const catchUp = () => reconciler.refreshIfStale(props.sessionID, catchUpAgeMs)
    const onVisibility = () => {
      if (document.visibilityState === "visible") catchUp()
    }
    document.addEventListener("visibilitychange", onVisibility)
    window.addEventListener("focus", catchUp)
    window.addEventListener("online", catchUp)
    onCleanup(() => {
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("focus", catchUp)
      window.removeEventListener("online", catchUp)
    })
  })

  // Subscriptions live for the panel's lifetime; registering their cleanup inside onCleanup would
  // drop them, leaving a disposed panel reloading plans for a conversation nobody is showing.
  const stops = (
    [
      "session.task.plan.created",
      "session.task.changed",
      "session.task.control",
      "session.task.plan.revised",
    ] as const
  ).map((name) =>
    sdk.event.on(name, (event) => {
      if (event.data.sessionID !== props.sessionID) return
      reconciler.request(props.sessionID)
    }),
  )
  onCleanup(() => {
    stops.forEach((stop) => stop())
    reconciler.dispose()
  })

  const loadReplay = async (
    sessionID: string,
    planID: string,
    query: {
      readonly cursor?: string
      readonly direction?: "first" | "next" | "previous" | "last" | "jump"
      readonly left?: string
      readonly right?: string
    } = {},
  ) => {
    const result = await sdk.api.session.task.replay({
      sessionID,
      planID,
      ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
      ...(query.direction === undefined ? {} : { direction: query.direction }),
      ...(query.left === undefined ? {} : { left: query.left }),
      ...(query.right === undefined ? {} : { right: query.right }),
    })
    if (sessionID !== props.sessionID) return
    setReplay(result)
  }

  const navigateReplay = (
    plan: PlanView,
    cursor: string,
    direction: "first" | "next" | "previous" | "last" | "jump",
  ) => {
    const sessionID = props.sessionID
    if (sessionID === undefined || cursor.length === 0) return
    void loadReplay(sessionID, plan.id, { cursor, direction })
  }

  const compareReplay = (plan: PlanView, left: string, right: string) => {
    const sessionID = props.sessionID
    if (sessionID === undefined) return
    void loadReplay(sessionID, plan.id, { cursor: right, left, right })
  }

  const exportReport = async (plan: PlanView, format: "markdown" | "json") => {
    const sessionID = props.sessionID
    if (sessionID === undefined || exporting()) return
    setExporting(true)
    try {
      const file = await sdk.api.session.task.export({ sessionID, planID: plan.id, format })
      const blob = new Blob([file.content], {
        type: format === "json" ? "application/json" : "text/markdown",
      })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement("a")
      anchor.href = url
      anchor.download = file.filename
      anchor.click()
      URL.revokeObjectURL(url)
    } finally {
      setExporting(false)
    }
  }

  const toggle = (planID: string) =>
    setCollapsed((current) =>
      current.includes(planID) ? current.filter((id) => id !== planID) : [...current, planID],
    )

  const toggleAdvanced = (planID: string) =>
    setAdvanced((current) =>
      current.includes(planID) ? current.filter((id) => id !== planID) : [...current, planID],
    )

  return (
    <Show when={plans().length > 0}>
      <div class="flex flex-col gap-1 w-full min-w-0 max-w-full">
        <For each={plans()}>
          {(plan) => (
            <div data-slot="task-plan-surface" class="flex flex-col gap-1 w-full min-w-0 max-w-full">
              <TodoChecklist
                plan={plan}
                open={!collapsed().includes(plan.id)}
                onToggle={() => toggle(plan.id)}
                history={plan.id === plans()[0]?.id ? history() : undefined}
                verification={plan.id === plans()[0]?.id ? verification() : undefined}
              />
              <button
                type="button"
                data-slot="todo-checklist-advanced"
                class="self-start rounded-md px-1.5 py-0.5 text-[11px] font-[530] text-v2-text-text-muted hover:text-v2-text-text-base focus-visible:outline-2 focus-visible:outline-v2-border-border-focus"
                aria-expanded={advanced().includes(plan.id)}
                onClick={() => toggleAdvanced(plan.id)}
              >
                {advanced().includes(plan.id) ? "Hide advanced plan details" : "Advanced plan details"}
              </button>
              <Show when={advanced().includes(plan.id)}>
                <TaskPanel
                  plan={plan}
                  expanded={true}
                  onToggle={() => toggleAdvanced(plan.id)}
                  history={plan.id === plans()[0]?.id ? history() : undefined}
                  verification={plan.id === plans()[0]?.id ? verification() : undefined}
                  investigations={plan.id === plans()[0]?.id ? investigations() : undefined}
                  replay={plan.id === plans()[0]?.id ? replay() : undefined}
                  onReplayCursor={(cursor, direction) => navigateReplay(plan, cursor, direction)}
                  onReplayCompare={(left, right) => compareReplay(plan, left, right)}
                  onHistory={() => reconciler.request(props.sessionID)}
                  onExport={(format) => void exportReport(plan, format)}
                />
              </Show>
            </div>
          )}
        </For>
      </div>
    </Show>
  )
}
