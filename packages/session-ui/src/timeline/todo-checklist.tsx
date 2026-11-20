import { For, Show, createMemo, createSignal } from "solid-js"
import { Icon } from "@openbots/ui/icon"
import {
  checklistGlyph,
  checklistLabel,
  checklistState,
  checklistSummary,
  checklistTone,
  currentActivity,
  taskActivity,
  taskFacts,
  taskTiming,
} from "./todo-checklist-model"
import type { PlanHistory, PlanView, VerificationReportView } from "./task-panel-model"
import "./todo-checklist.css"

export type TodoChecklistProps = {
  plan: PlanView
  /** Expansion is host-owned, so it survives status updates and conversation switches. */
  open: boolean
  onToggle: () => void
  /** The durable execution history of this plan, once the host has loaded it. */
  history?: PlanHistory
  /** The server-derived verification report, which decides the overall badge. */
  verification?: VerificationReportView
}

/**
 * The compact, read-only checklist of a plan's tasks.
 *
 * It presents the same persisted task graph as the advanced plan panel and adds nothing of its own:
 * no task is created, started, paused, retried or cancelled here, and every row, timestamp and
 * activity line comes from what the server recorded. A task detail opens on demand, so the list
 * stays short and the conversation keeps its place.
 */
export function TodoChecklist(props: TodoChecklistProps) {
  const [detailID, setDetailID] = createSignal<string>()
  const summary = createMemo(() => checklistSummary(props.plan, props.verification))

  return (
    <section
      data-component="todo-checklist"
      data-open={props.open ? "true" : "false"}
      data-state={summary().overall.tone}
      // Every task finished: the bar reads as success even while a verification report is pending,
      // because the badge above already carries the evidence-based verdict.
      data-complete={summary().total > 0 && summary().completed === summary().total ? "true" : undefined}
      aria-label="To-Do Checklist"
    >
      <div data-slot="todo-checklist-header">
        <span data-slot="todo-checklist-icon" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6">
            <rect x="4" y="3" width="12" height="15" rx="2.5" />
            <path d="M7.5 2.5h5v2.5h-5z" fill="currentColor" stroke="none" />
            <path d="M7.2 11.2l1.7 1.7 3.6-3.7" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </span>
        <span data-slot="todo-checklist-title">To-Do Checklist</span>
        <span data-slot="todo-checklist-count">{summary().countLabel}</span>
        <div
          data-slot="todo-checklist-progress"
          data-indeterminate={summary().total === 0 ? "true" : undefined}
          role="progressbar"
          aria-label="To-do checklist progress"
          aria-valuemin={0}
          aria-valuemax={Math.max(summary().total, 0)}
          aria-valuenow={summary().total === 0 ? undefined : summary().completed}
          aria-valuetext={summary().total === 0 ? "Progress unavailable" : summary().countLabel}
        >
          <span data-slot="todo-checklist-bar">
            <span data-slot="todo-checklist-bar-fill" style={{ width: `${summary().percent}%` }} />
          </span>
        </div>
        <span data-slot="todo-checklist-percent">{`${summary().percent}%`}</span>
        <Show when={!props.open}>
          <span data-slot="todo-checklist-overall" data-tone={summary().overall.tone}>
            {summary().overall.label}
          </span>
        </Show>
        <button
          type="button"
          data-slot="todo-checklist-toggle"
          aria-expanded={props.open}
          aria-label={props.open ? "Collapse to-do checklist" : "Expand to-do checklist"}
          onClick={() => props.onToggle()}
        >
          <span data-slot="todo-checklist-chevron" aria-hidden="true">
            <Icon name="chevron-down" size="small" />
          </span>
        </button>
      </div>

      <Show when={props.open}>
        <ol data-slot="todo-checklist-list">
          <For each={props.plan.tasks}>
            {(task) => {
              const expanded = createMemo(() => detailID() === task.id)
              const timing = createMemo(() => taskTiming(task))
              const activity = createMemo(() => taskActivity(props.history, task.id))
              const current = createMemo(() => currentActivity(props.history, task.id))
              const facts = createMemo(() => taskFacts(task, props.plan, props.history))
              const label = createMemo(() => checklistLabel(task.status))

              return (
                <li
                  data-slot="todo-checklist-item"
                  data-status={task.status}
                  data-state={checklistState(task.status)}
                  data-tone={checklistTone(task.status)}
                >
                  <button
                    type="button"
                    data-slot="todo-checklist-task"
                    aria-expanded={expanded()}
                    aria-label={`${task.description}, ${label()}${timing() === undefined ? "" : `, ${timing()}`}`}
                    title={task.description}
                    onClick={() => setDetailID(expanded() ? undefined : task.id)}
                  >
                    <span data-slot="todo-checklist-marker" aria-hidden="true">
                      <Show when={task.status === "running"} fallback={checklistGlyph(task.status)}>
                        <span data-slot="todo-checklist-spinner" />
                      </Show>
                    </span>
                    <span data-slot="todo-checklist-text">
                      <span data-slot="todo-checklist-description">{task.description}</span>
                      <Show when={task.status === "running" && current() !== undefined}>
                        <span data-slot="todo-checklist-activity">{current()}</span>
                      </Show>
                      <Show when={task.status === "failed" && task.error !== undefined}>
                        <span data-slot="todo-checklist-reason">{task.error}</span>
                      </Show>
                    </span>
                    <span data-slot="todo-checklist-badge" data-tone={checklistTone(task.status)}>
                      {label()}
                    </span>
                    <Show when={timing()}>
                      {(value) => <span data-slot="todo-checklist-time">{value()}</span>}
                    </Show>
                  </button>

                  <Show when={expanded()}>
                    <div data-slot="todo-checklist-detail">
                      <p data-slot="todo-checklist-objective">{task.objective}</p>
                      <Show when={facts().length > 0}>
                        <dl data-slot="todo-checklist-facts">
                          <For each={facts()}>
                            {(fact) => (
                              <>
                                <dt>{fact.label}</dt>
                                <dd data-slot="todo-checklist-fact">{fact.value}</dd>
                              </>
                            )}
                          </For>
                        </dl>
                      </Show>
                      <Show when={activity().length > 0}>
                        <ol
                          data-slot="todo-checklist-activity-list"
                          aria-label={`Recorded activity for ${task.description}`}
                        >
                          <For each={activity()}>
                            {(line) => (
                              <li>
                                <span data-slot="todo-checklist-activity-time">{line.at}</span>
                                {` · ${line.text}`}
                              </li>
                            )}
                          </For>
                        </ol>
                      </Show>
                    </div>
                  </Show>
                </li>
              )
            }}
          </For>
          <Show when={props.plan.tasks.length === 0}>
            <li data-slot="todo-checklist-empty">No tasks recorded for this plan.</li>
          </Show>
        </ol>

        <p data-slot="todo-checklist-footer">
          <span data-slot="todo-checklist-footer-icon" aria-hidden="true">
            i
          </span>
          This checklist tracks the current work and updates automatically as tasks complete.
        </p>
      </Show>
    </section>
  )
}
