import { For, Show, createMemo, createSignal } from "solid-js"
import { actionLabel, duration, meta, needsAttention, progress, statusGlyph, statusLabel } from "./task-panel-model"
import type { Control, PlanView } from "./task-panel-model"
import "./task-panel.css"

export type TaskPanelProps = {
  plan: PlanView
  /** Expansion is host-owned so it survives navigation and restarts. */
  expanded: boolean
  onToggle: () => void
  /** Disables every control while one request is in flight, so a click cannot be doubled. */
  pending?: boolean
  onControl?: (input: { readonly action: Control; readonly taskID?: string }) => void
  now?: number
}

/**
 * The plan as it exists in the conversation: a collapsible list of tasks with the controls their
 * current status actually accepts.
 *
 * Nothing here decides state. A click only asks the server; the panel re-renders from the
 * persisted snapshot, so a pause is shown as paused once the scheduler confirmed it, never
 * because a button was pressed.
 */
export function TaskPanel(props: TaskPanelProps) {
  const [detailID, setDetailID] = createSignal<string>()
  const counts = createMemo(() => progress(props.plan))
  const now = () => props.now ?? Date.now()

  const control = (action: Control, taskID?: string) => {
    if (props.pending) return
    props.onControl?.({ action, ...(taskID === undefined ? {} : { taskID }) })
  }

  return (
    <section
      data-component="task-panel"
      data-open={props.expanded ? "true" : "false"}
      aria-label={`${props.plan.request} task plan`}
    >
      <div data-slot="task-panel-header">
        <button
          type="button"
          data-slot="task-panel-toggle"
          aria-expanded={props.expanded}
          aria-label={props.expanded ? "Collapse task plan" : "Expand task plan"}
          onClick={() => props.onToggle()}
        >
          <span data-slot="task-panel-chevron" aria-hidden="true">
            {props.expanded ? "▾" : "▸"}
          </span>
          <span data-slot="task-panel-title">Implementation Plan</span>
          <span data-slot="task-panel-progress">
            {counts().label} completed
            <Show when={props.plan.paused}>
              <span data-slot="task-panel-paused"> · paused</span>
            </Show>
          </span>
        </button>
        <div data-slot="task-panel-actions">
          <Show when={!props.plan.paused}>
            <button
              type="button"
              data-slot="task-panel-action"
              disabled={props.pending}
              onClick={() => control("pause")}
            >
              Pause
            </button>
          </Show>
          <Show when={props.plan.paused}>
            <button
              type="button"
              data-slot="task-panel-action"
              disabled={props.pending}
              onClick={() => control("resume")}
            >
              Resume
            </button>
          </Show>
          <button
            type="button"
            data-slot="task-panel-action"
            data-tone="danger"
            disabled={props.pending}
            onClick={() => control("cancel")}
          >
            Cancel
          </button>
        </div>
      </div>

      <div data-slot="task-panel-bar" aria-hidden="true">
        <span data-slot="task-panel-bar-fill" style={{ width: `${Math.round(counts().ratio * 100)}%` }} />
      </div>
      <p role="status" data-slot="task-panel-status">
        {counts().completed} of {counts().total} tasks completed
        {props.plan.paused ? ", plan paused" : ""}
      </p>

      <Show when={props.expanded}>
        <ol data-slot="task-panel-list">
          <For each={props.plan.tasks}>
            {(task) => {
              const open = createMemo(() => detailID() === task.id)
              const elapsed = createMemo(() => duration(task.startedAt, task.completedAt, now()))
              return (
                <li data-slot="task-panel-item" data-status={task.status} data-attention={needsAttention(task.status)}>
                  <div data-slot="task-panel-row">
                    <span data-slot="task-panel-marker" aria-hidden="true">
                      {statusGlyph(task.status)}
                    </span>
                    <button
                      type="button"
                      data-slot="task-panel-task"
                      aria-expanded={open()}
                      aria-label={`${task.description}, ${statusLabel(task.status)}`}
                      onClick={() => setDetailID(open() ? undefined : task.id)}
                    >
                      <span data-slot="task-panel-description">{task.description}</span>
                      <span data-slot="task-panel-meta">
                        {statusLabel(task.status)}
                        {elapsed() === undefined ? "" : ` · ${elapsed()}`}
                        {` · ${meta(task)}`}
                      </span>
                    </button>
                    <span data-slot="task-panel-controls">
                      <For each={task.controls}>
                        {(action) => (
                          <button
                            type="button"
                            data-slot="task-panel-control"
                            data-action={action}
                            disabled={props.pending}
                            aria-label={`${actionLabel(action)} ${task.description}`}
                            onClick={() => control(action, task.id)}
                          >
                            {actionLabel(action)}
                          </button>
                        )}
                      </For>
                    </span>
                  </div>

                  <Show when={open()}>
                    <div data-slot="task-panel-detail">
                      <p data-slot="task-panel-objective">{task.objective}</p>
                      <Show when={task.acceptance}>
                        <p data-slot="task-panel-acceptance">Acceptance: {task.acceptance}</p>
                      </Show>
                      <dl data-slot="task-panel-facts">
                        <dt>Agent</dt>
                        <dd>{task.agent}</dd>
                        <dt>Dependencies</dt>
                        <dd>{task.dependencies.length === 0 ? "none" : task.dependencies.join(", ")}</dd>
                        <dt>Attempt</dt>
                        <dd>{task.attempts === 0 ? "not started" : task.attempts}</dd>
                        <Show when={task.reason}>
                          <dt>Reason</dt>
                          <dd data-slot="task-panel-reason">{task.reason}</dd>
                        </Show>
                        <Show when={task.error}>
                          <dt>Error</dt>
                          <dd data-slot="task-panel-error">{task.error}</dd>
                        </Show>
                        <Show when={task.summary}>
                          <dt>Result</dt>
                          <dd data-slot="task-panel-result">{task.summary}</dd>
                        </Show>
                        <Show when={task.evidence !== undefined && task.evidence.length > 0}>
                          <dt>Evidence</dt>
                          <dd data-slot="task-panel-evidence">
                            {task.evidence!.map((item) => `${item.kind}: ${item.reference}`).join(", ")}
                          </dd>
                        </Show>
                      </dl>
                    </div>
                  </Show>
                </li>
              )
            }}
          </For>
        </ol>
      </Show>
    </section>
  )
}
