import { For, Show, createEffect, createSignal, onCleanup } from "solid-js"
import { TaskPanel } from "@openbots/session-ui/timeline/task-panel"
import type {
  InvestigationView,
  PlanHistory,
  PlanView,
  ReplaySnapshotView,
  VerificationReportView,
} from "@openbots/session-ui/timeline/task-panel-model"
import { useServerSDK } from "@/runtime/server/client"

/**
 * The task plans of one conversation.
 *
 * This surface is a read-only projection of persisted plan state: it never starts, pauses or
 * cancels work. Execution controls stay on the dedicated task surface that owns the scheduler,
 * queue and approvals, so this panel cannot present a second source of truth for the same work.
 */
export function SessionTaskPanel(props: { sessionID: string | undefined }) {
  const sdk = useServerSDK()
  const [plans, setPlans] = createSignal<readonly PlanView[]>([])
  const [collapsed, setCollapsed] = createSignal<readonly string[]>([])
  const [history, setHistory] = createSignal<PlanHistory>()
  const [verification, setVerification] = createSignal<VerificationReportView>()
  const [investigations, setInvestigations] = createSignal<readonly InvestigationView[]>()
  const [replay, setReplay] = createSignal<ReplaySnapshotView>()
  const [exporting, setExporting] = createSignal(false)

  const loadHistory = async (sessionID: string, planID: string) => {
    const result = await sdk.api.session.task.history({ sessionID, planID })
    // A response for a conversation the user already left must not replace the current panel.
    if (sessionID !== props.sessionID) return
    setHistory(result)
  }

  const loadVerification = async (sessionID: string, planID: string) => {
    const result = await sdk.api.session.task.verification({ sessionID, planID })
    if (sessionID !== props.sessionID) return
    setVerification(result)
  }

  const loadInvestigations = async (sessionID: string, planID: string) => {
    const result = await sdk.api.session.task.investigations({ sessionID, planID })
    if (sessionID !== props.sessionID) return
    setInvestigations(result.investigations)
  }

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

  const load = async (sessionID: string | undefined) => {
    if (!sessionID) {
      setPlans([])
      return
    }
    const result = await sdk.api.session.task.list({ sessionID })
    if (sessionID !== props.sessionID) return
    setPlans(result.plans)
    // Only the newest plan starts open: earlier plans stay available as history without pushing the
    // current one out of view. A plan the user opened or closed stays the way they left it.
    setCollapsed((current) =>
      current.length > 0 || result.plans.length < 2 ? current : result.plans.slice(1).map((plan) => plan.id),
    )
    const current = result.plans[0]
    if (current === undefined) {
      setHistory(undefined)
      setVerification(undefined)
      setInvestigations(undefined)
      setReplay(undefined)
    } else {
      void loadHistory(sessionID, current.id)
      void loadVerification(sessionID, current.id)
      void loadInvestigations(sessionID, current.id)
      void loadReplay(sessionID, current.id)
    }
  }

  createEffect(() => void load(props.sessionID))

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
      void load(props.sessionID)
    }),
  )
  onCleanup(() => stops.forEach((stop) => stop()))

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

  return (
    <Show when={plans().length > 0}>
      <div class="flex flex-col gap-1 w-full min-w-0 max-w-full">
        <For each={plans()}>
          {(plan) => (
            <TaskPanel
              plan={plan}
              expanded={!collapsed().includes(plan.id)}
              onToggle={() => toggle(plan.id)}
              history={plan.id === plans()[0]?.id ? history() : undefined}
              verification={plan.id === plans()[0]?.id ? verification() : undefined}
              investigations={plan.id === plans()[0]?.id ? investigations() : undefined}
              replay={plan.id === plans()[0]?.id ? replay() : undefined}
              onReplayCursor={(cursor, direction) => navigateReplay(plan, cursor, direction)}
              onReplayCompare={(left, right) => compareReplay(plan, left, right)}
              onHistory={() => {
                const sessionID = props.sessionID
                if (sessionID !== undefined) void loadHistory(sessionID, plan.id)
              }}
              onExport={(format) => void exportReport(plan, format)}
            />
          )}
        </For>
      </div>
    </Show>
  )
}
