import { For, Show, createEffect, createSignal, onCleanup } from "solid-js"
import { TaskPanel } from "@openbots/session-ui/timeline/task-panel"
import { inverse } from "@openbots/session-ui/timeline/task-panel-model"
import type {
  Control,
  InvestigationView,
  Operation,
  PlanHistory,
  PlanView,
  ProposalView,
  ReplaySnapshotView,
  VerificationReportView,
} from "@openbots/session-ui/timeline/task-panel-model"
import type { TaskPlanRevision } from "@openbots/schema/task-plan-revision"
import { useServerSDK } from "@/runtime/server/client"

/**
 * The task plans of one conversation.
 *
 * The panel reads persisted state, asks the server for every edit, and re-reads after each
 * answer. An edit is previewed before it applies, so the change a user confirms is the change
 * the server validated, and a stale edit is refused instead of applied to a plan it never saw.
 */
export function SessionTaskPanel(props: { sessionID: string | undefined }) {
  const sdk = useServerSDK()
  const [plans, setPlans] = createSignal<readonly PlanView[]>([])
  const [pending, setPending] = createSignal(false)
  const [collapsed, setCollapsed] = createSignal<readonly string[]>([])
  const [proposal, setProposal] = createSignal<ProposalView>()
  const [staged, setStaged] = createSignal<readonly Operation[]>([])
  const [undo, setUndo] = createSignal<readonly Operation[]>()
  const [notice, setNotice] = createSignal<string>()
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
    // A response for a conversation the user already left must not replace the current panel.
    if (sessionID !== props.sessionID) return
    setVerification(result)
  }

  const loadInvestigations = async (sessionID: string, planID: string) => {
    const result = await sdk.api.session.task.investigations({ sessionID, planID })
    // A response for a conversation the user already left must not replace the current panel.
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
    // A response for a conversation the user already left must not replace the current panel.
    if (sessionID !== props.sessionID) return
    setPlans(result.plans)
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

  const control = async (plan: PlanView, input: { readonly action: Control; readonly taskID?: string }) => {
    const sessionID = props.sessionID
    if (sessionID === undefined || pending()) return
    setPending(true)
    try {
      await sdk.api.session.task.control({
        sessionID,
        planID: plan.id,
        action: input.action,
        ...(input.taskID === undefined ? {} : { taskID: input.taskID }),
      })
    } finally {
      setPending(false)
      void load(sessionID)
    }
  }

  const restart = async (plan: PlanView, checkpointID: string, approve: boolean) => {
    const sessionID = props.sessionID
    if (sessionID === undefined || pending()) return
    setPending(true)
    setNotice(undefined)
    try {
      const response = await sdk.api.session.task.restart({ sessionID, planID: plan.id, checkpointID, approve })
      setNotice(response.accepted ? `Restarting: ${response.reason}` : `Restart not applied: ${response.reason}`)
    } finally {
      setPending(false)
      if (sessionID === props.sessionID) void load(sessionID)
    }
  }

  const remediate = async (plan: PlanView, investigationID: string) => {
    const sessionID = props.sessionID
    if (sessionID === undefined || pending()) return
    setPending(true)
    setNotice(undefined)
    try {
      const response = await sdk.api.session.task.remediate({ sessionID, planID: plan.id, investigationID })
      setNotice(response.accepted ? response.reason : `Fix not applied: ${response.reason}`)
    } finally {
      setPending(false)
      if (sessionID === props.sessionID) void load(sessionID)
    }
  }

  const correct = async (plan: PlanView, taskID?: string) => {
    const sessionID = props.sessionID
    if (sessionID === undefined || pending()) return
    setPending(true)
    setNotice(undefined)
    try {
      const response = await sdk.api.session.task.correct({
        sessionID,
        planID: plan.id,
        ...(taskID === undefined ? {} : { taskID }),
      })
      setNotice(response.reason)
    } finally {
      setPending(false)
      if (sessionID === props.sessionID) void load(sessionID)
    }
  }

  const revise = async (operations: readonly Operation[], apply: boolean) => {
    const plan = plans()[0]
    const sessionID = props.sessionID
    if (plan === undefined || sessionID === undefined || pending()) return
    // Applying uses the edit the preview was computed from; the buttons pass no operations.
    // Cancelling a proposal is a local dismissal: nothing was sent to the server yet.
    if (!apply && operations.length === 0) {
      setProposal(undefined)
      setStaged([])
      return
    }
    const next = apply ? staged() : operations
    if (next.length === 0) return
    setPending(true)
    setNotice(undefined)
    try {
      const response = await sdk.api.session.task.revise({
        sessionID,
        planID: plan.id,
        baseRevision: plan.revision,
        // SAFETY: every operation was built from the plan this revision names, so the IDs are
        // the server's own; the client never invents a branded identity.
        operations: next as readonly TaskPlanRevision.Operation[],
        apply,
      })
      setProposal({ ...response.preview, applied: response.applied })
      setNotice(response.message)
      if (response.applied) {
        setUndo(inverse(plan.tasks, next))
        setStaged([])
      } else if (!apply) setStaged(next)
      void load(sessionID)
    } finally {
      setPending(false)
    }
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

  return (
    <Show when={plans().length > 0}>
      <div class="flex flex-col gap-1 w-full min-w-0 max-w-full">
        <Show when={notice()}>
          <p data-slot="task-panel-notice">{notice()}</p>
        </Show>
        <For each={plans()}>
          {(plan) => (
            <TaskPanel
              plan={plan}
              expanded={!collapsed().includes(plan.id)}
              pending={pending()}
              onToggle={() => toggle(plan.id)}
              proposal={proposal()}
              onRevise={(input) => void revise(input.operations, input.apply)}
              canUndo={undo() !== undefined}
              onUndo={() => {
                const operations = undo()
                if (operations === undefined) return
                setUndo(undefined)
                void revise(operations, false)
              }}
              onControl={(input) => void control(plan, input)}
              history={plan.id === plans()[0]?.id ? history() : undefined}
              verification={plan.id === plans()[0]?.id ? verification() : undefined}
              investigations={plan.id === plans()[0]?.id ? investigations() : undefined}
              replay={plan.id === plans()[0]?.id ? replay() : undefined}
              onRestart={(checkpointID, approve) => void restart(plan, checkpointID, approve)}
              onReplayCursor={(cursor, direction) => navigateReplay(plan, cursor, direction)}
              onReplayCompare={(left, right) => compareReplay(plan, left, right)}
              onCorrect={(taskID) => void correct(plan, taskID)}
              onRemediate={(investigationID) => void remediate(plan, investigationID)}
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
