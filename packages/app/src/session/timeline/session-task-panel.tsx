import { For, Show, createEffect, createSignal, onCleanup } from "solid-js"
import { TaskPanel } from "@openbots/session-ui/timeline/task-panel"
import type { Control, PlanView } from "@openbots/session-ui/timeline/task-panel-model"
import { useServerSDK } from "@/runtime/server/client"

/**
 * The task plans of one conversation.
 *
 * The panel reads persisted state and asks the server for each control; it never assumes a
 * control succeeded. Events only trigger a reload, so a dropped stream costs freshness, not
 * correctness, and reconnecting recovers from the same durable rows.
 */
export function SessionTaskPanel(props: { sessionID: string | undefined }) {
  const sdk = useServerSDK()
  const [plans, setPlans] = createSignal<readonly PlanView[]>([])
  const [pending, setPending] = createSignal(false)
  const [collapsed, setCollapsed] = createSignal<readonly string[]>([])

  const load = async (sessionID: string | undefined) => {
    if (!sessionID) {
      setPlans([])
      return
    }
    const result = await sdk.api.session.task.list({ sessionID })
    // A response for a conversation the user already left must not replace the current panel.
    if (sessionID !== props.sessionID) return
    setPlans(result.plans)
  }

  createEffect(() => void load(props.sessionID))

  onCleanup(() => {
    const stops = (["session.task.plan.created", "session.task.changed", "session.task.control"] as const).map(
      (name) =>
        sdk.event.on(name, (event) => {
          if (event.data.sessionID !== props.sessionID) return
          void load(props.sessionID)
        }),
    )
    onCleanup(() => stops.forEach((stop) => stop()))
  })

  const control = async (plan: PlanView, input: { action: Control; taskID?: string }) => {
    const sessionID = props.sessionID
    if (!sessionID || pending()) return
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
              pending={pending()}
              onToggle={() => toggle(plan.id)}
              onControl={(input) => void control(plan, input)}
            />
          )}
        </For>
      </div>
    </Show>
  )
}
