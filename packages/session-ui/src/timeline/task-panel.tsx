import { For, Show, createMemo, createSignal } from "solid-js"
import {
  actionLabel,
  attemptsOf,
  checkStatus,
  dependentsOf,
  duration,
  editable,
  evidenceOf,
  formatTime,
  meta,
  needsAttention,
  pendingOrder,
  previousReplayEvent,
  progress,
  remediationAvailable,
  replayEventGlyph,
  replayEventLabel,
  requirementCheck,
  selectedReplayEvent,
  statusGlyph,
  statusLabel,
  verificationOf,
} from "./task-panel-model"
import type {
  Control,
  Operation,
  InvestigationView,
  PlanHistory,
  PlanView,
  ProposalView,
  ReplaySnapshotView,
  TaskDraft,
  TaskView,
  VerificationReportView,
} from "./task-panel-model"
import "./task-panel.css"

export type TaskPanelProps = {
  plan: PlanView
  /** Expansion is host-owned so it survives navigation and restarts. */
  expanded: boolean
  onToggle: () => void
  /** Disables every control while one request is in flight, so a click cannot be doubled. */
  pending?: boolean
  onControl?: (input: { readonly action: Control; readonly taskID?: string }) => void
  /** Asks for a preview (`apply: false`) or applies an edit the server already previewed. */
  onRevise?: (input: { readonly operations: readonly Operation[]; readonly apply: boolean }) => void
  /** The last server-computed proposal, shown until it is applied or dismissed. */
  proposal?: ProposalView
  /** The edit that would restore the plan before the last applied revision. */
  onUndo?: () => void
  canUndo?: boolean
  /** The durable execution history of this plan, once the host has loaded it. */
  history?: PlanHistory
  /** The server-derived AI verification report for this plan. */
  verification?: VerificationReportView
  /** Read-only investigations for failures in this plan. */
  investigations?: readonly InvestigationView[]
  /** Approves the one correction an investigation proposed, through the server. */
  onRemediate?: (investigationID: string) => void
  /** Checkpoints the server derived for this plan, with restart eligibility. */
  replay?: ReplaySnapshotView
  /** Asks the host to restart one checkpoint; approval is only sent when the preview requires it. */
  onRestart?: (checkpointID: string, approve: boolean) => void
  /** Moves the replay window one recorded boundary, or jumps to the first or last one. */
  onReplayCursor?: (cursor: string, direction: "first" | "next" | "previous" | "last" | "jump") => void
  /** Asks the host to compare the reconstructed state at two recorded events. */
  onReplayCompare?: (left: string, right: string) => void
  /** Asks the host to execute the one correction the verification report allows. */
  onCorrect?: (taskID?: string) => void
  /** Asks the host for the plan's execution history; a client never invents one. */
  onHistory?: () => void
  /** Asks the host to download one exported report. */
  onExport?: (format: "markdown" | "json") => void
  now?: number
}

type Editor = {
  readonly mode: "add" | "edit"
  readonly taskID?: string
  readonly description: string
  readonly objective: string
  readonly acceptance: string
  readonly agent: string
  readonly priority: string
  readonly dependencies: string
}

const draftOf = (task: TaskView): Editor => ({
  mode: "edit",
  taskID: task.id,
  description: task.description,
  objective: task.objective,
  acceptance: task.acceptance ?? "",
  agent: task.agent,
  priority: String(task.priority),
  dependencies: task.dependencies.join(", "),
})

/**
 * The plan as it exists in the conversation: a collapsible list of tasks with the controls their
 * current status accepts, plus an editor and a revision history.
 *
 * Nothing here decides state or validates a graph. An edit only asks the server; the panel
 * renders the proposal the server computed and re-renders from the persisted plan, so a change
 * appears once it was recorded, never because a button was pressed.
 */
export function TaskPanel(props: TaskPanelProps) {
  const [detailID, setDetailID] = createSignal<string>()
  const [editor, setEditor] = createSignal<Editor>()
  const [revisions, setRevisions] = createSignal(false)
  const [execution, setExecution] = createSignal(false)
  const [allLines, setAllLines] = createSignal(false)
  const counts = createMemo(() => progress(props.plan))
  const now = () => props.now ?? Date.now()

  const control = (action: Control, taskID?: string) => {
    if (props.pending) return
    props.onControl?.({ action, ...(taskID === undefined ? {} : { taskID }) })
  }

  const revise = (operations: readonly Operation[], apply: boolean) => {
    if (props.pending) return
    props.onRevise?.({ operations, apply })
  }

  const startAdd = () =>
    setEditor({
      mode: "add",
      description: "",
      objective: "",
      acceptance: "",
      agent: props.plan.tasks[0]?.agent ?? "build",
      priority: "0",
      dependencies: "",
    })

  const submit = () => {
    const value = editor()
    if (value === undefined) return
    if (value.description.trim().length === 0) return
    const dependencies = value.dependencies
      .split(",")
      .map((dependency) => dependency.trim())
      .filter((dependency) => dependency.length > 0)
    if (value.mode === "add") {
      const task: TaskDraft = {
        id: `task-${Date.now()}`,
        description: value.description.trim(),
        objective: value.objective.trim().length === 0 ? value.description.trim() : value.objective.trim(),
        agent: value.agent.trim(),
        ...(value.acceptance.trim().length === 0 ? {} : { acceptance: value.acceptance.trim() }),
        priority: Number(value.priority) || 0,
        dependencies,
      }
      revise([{ type: "add", task }], false)
      setEditor(undefined)
      return
    }
    revise(
      [
        {
          type: "update",
          taskID: value.taskID!,
          description: value.description.trim(),
          objective: value.objective.trim(),
          ...(value.acceptance.trim().length === 0 ? {} : { acceptance: value.acceptance.trim() }),
          agent: value.agent.trim(),
        },
        ...(Number(value.priority) === (props.plan.tasks.find((task) => task.id === value.taskID)?.priority ?? 0)
          ? []
          : [
              {
                type: "priority" as const,
                taskID: value.taskID!,
                priority: Number(value.priority) || 0,
              },
            ]),
        ...(dependencies.join("\u0000") ===
        (props.plan.tasks.find((task) => task.id === value.taskID)?.dependencies ?? []).join("\u0000")
          ? []
          : [{ type: "dependencies" as const, taskID: value.taskID!, dependencies }]),
      ],
      false,
    )
    setEditor(undefined)
  }

  const move = (task: TaskView, direction: -1 | 1) => {
    const order = [...pendingOrder(props.plan)]
    const index = order.indexOf(task.id)
    const target = index + direction
    if (index < 0 || target < 0 || target >= order.length) return
    ;[order[index], order[target]] = [order[target]!, order[index]!]
    revise([{ type: "reorder", order }], false)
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
            <Show when={props.plan.revision > 0}>
              <span data-slot="task-panel-revision"> · rev {props.plan.revision}</span>
            </Show>
          </span>
        </button>
        <div data-slot="task-panel-actions">
          <Show when={props.onRevise !== undefined}>
            <button type="button" data-slot="task-panel-action" disabled={props.pending} onClick={startAdd}>
              + Add
            </button>
          </Show>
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

      <Show when={props.proposal}>
        {(proposal) => (
          <div data-slot="task-panel-proposal" role="group" aria-label="Proposed plan changes">
            <p data-slot="task-panel-proposal-summary">{proposal().summary}</p>
            <ul data-slot="task-panel-proposal-list">
              <For each={proposal().changes}>
                {(change) => (
                  <li data-kind={change.kind}>
                    <span data-slot="task-panel-proposal-kind">{change.kind}</span> {change.detail}
                  </li>
                )}
              </For>
            </ul>
            <Show when={proposal().issues.length > 0}>
              <ul data-slot="task-panel-proposal-issues">
                <For each={proposal().issues}>{(issue) => <li>{issue.message}</li>}</For>
              </ul>
            </Show>
            <Show when={proposal().affectedRunning.length > 0}>
              <p data-slot="task-panel-proposal-warning">
                Pause these running tasks first: {proposal().affectedRunning.join(", ")}
              </p>
            </Show>
            <Show when={proposal().unaffected.length > 0}>
              <p data-slot="task-panel-proposal-note">
                {proposal().unaffected.join(", ")} keeps running unaffected.
              </p>
            </Show>
            <div data-slot="task-panel-proposal-actions">
              <button
                type="button"
                data-slot="task-panel-action"
                disabled={props.pending || !proposal().valid || proposal().applied}
                onClick={() => props.onRevise?.({ operations: [], apply: true })}
              >
                Apply changes
              </button>
              <button
                type="button"
                data-slot="task-panel-action"
                disabled={props.pending}
                onClick={() => props.onRevise?.({ operations: [], apply: false })}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </Show>

      <Show when={editor()}>
        {(value) => (
          <form
            data-slot="task-panel-editor"
            onSubmit={(event) => {
              event.preventDefault()
              submit()
            }}
          >
            <label>
              Title
              <input
                value={value().description}
                aria-label="Task title"
                onInput={(event) => setEditor({ ...value(), description: event.currentTarget.value })}
              />
            </label>
            <label>
              Instructions
              <input
                value={value().objective}
                aria-label="Task instructions"
                onInput={(event) => setEditor({ ...value(), objective: event.currentTarget.value })}
              />
            </label>
            <label>
              Acceptance
              <input
                value={value().acceptance}
                aria-label="Acceptance criterion"
                onInput={(event) => setEditor({ ...value(), acceptance: event.currentTarget.value })}
              />
            </label>
            <label>
              Agent
              <input
                value={value().agent}
                aria-label="Task agent"
                onInput={(event) => setEditor({ ...value(), agent: event.currentTarget.value })}
              />
            </label>
            <label>
              Priority
              <input
                type="number"
                min="0"
                value={value().priority}
                aria-label="Task priority, lower runs first"
                onInput={(event) => setEditor({ ...value(), priority: event.currentTarget.value })}
              />
            </label>
            <label>
              Depends on
              <input
                value={value().dependencies}
                aria-label="Dependencies, comma separated task IDs"
                onInput={(event) => setEditor({ ...value(), dependencies: event.currentTarget.value })}
              />
            </label>
            <div data-slot="task-panel-proposal-actions">
              <button type="submit" data-slot="task-panel-action" disabled={props.pending}>
                Preview
              </button>
              <button
                type="button"
                data-slot="task-panel-action"
                onClick={() => setEditor(undefined)}
              >
                Close
              </button>
            </div>
          </form>
        )}
      </Show>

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
                      <Show when={props.onRevise !== undefined && editable(task.status)}>
                        <button
                          type="button"
                          data-slot="task-panel-control"
                          aria-label={`Edit ${task.description}`}
                          disabled={props.pending}
                          onClick={() => setEditor(draftOf(task))}
                        >
                          Edit
                        </button>
                      </Show>
                      <Show when={task.status === "pending"}>
                        <button
                          type="button"
                          data-slot="task-panel-control"
                          aria-label={`Move ${task.description} earlier`}
                          disabled={props.pending}
                          onClick={() => move(task, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          data-slot="task-panel-control"
                          aria-label={`Move ${task.description} later`}
                          disabled={props.pending}
                          onClick={() => move(task, 1)}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          data-slot="task-panel-control"
                          data-action="cancel"
                          aria-label={`Delete ${task.description}`}
                          disabled={props.pending}
                          onClick={() => revise([{ type: "remove", taskID: task.id }], false)}
                        >
                          Delete
                        </button>
                      </Show>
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
                        <Show when={dependentsOf(props.plan, task.id).length > 0}>
                          <dt>Required by</dt>
                          <dd data-slot="task-panel-dependents">{dependentsOf(props.plan, task.id).join(", ")}</dd>
                        </Show>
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
                        <Show when={verificationOf(props.history, task.id)}>
                          {(verification) => (
                            <>
                              <dt>Verification</dt>
                              <dd data-slot="task-panel-verification" data-state={verification().status}>
                                {verification().status}
                                {verification().detail === undefined ? "" : `: ${verification().detail}`}
                              </dd>
                            </>
                          )}
                        </Show>
                      </dl>
                      <Show when={attemptsOf(props.history, task.id).length > 0}>
                        <ol data-slot="task-panel-attempts" aria-label={`Attempts of ${task.description}`}>
                          <For each={attemptsOf(props.history, task.id)}>
                            {(attempt) => (
                              <li data-status={attempt.status}>
                                <span data-slot="task-panel-attempt-number">Attempt {attempt.attempt}</span>
                                {` · ${attempt.status} · verification ${attempt.verification}`}
                                {attempt.startedAt === undefined ? "" : ` · ${formatTime(attempt.startedAt)}`}
                                {attempt.completedAt === undefined ? "" : ` → ${formatTime(attempt.completedAt)}`}
                                <Show when={attempt.error}>
                                  <span data-slot="task-panel-error">{` · ${attempt.error}`}</span>
                                </Show>
                              </li>
                            )}
                          </For>
                        </ol>
                      </Show>
                      <Show when={evidenceOf(props.history, task.id).length > 0}>
                        <ul data-slot="task-panel-evidence-list" aria-label={`Evidence for ${task.description}`}>
                          <For each={evidenceOf(props.history, task.id)}>
                            {(item) => (
                              <li data-state={item.status}>{`${item.type} (${item.status}): ${item.reference}`}</li>
                            )}
                          </For>
                        </ul>
                      </Show>
                    </div>
                  </Show>
                </li>
              )
            }}
          </For>
        </ol>

        <div data-slot="task-panel-history">
          <button
            type="button"
            data-slot="task-panel-action"
            aria-expanded={revisions()}
            onClick={() => setRevisions(!revisions())}
          >
            Revision history ({props.plan.revisions.length})
          </button>
          <Show when={props.canUndo}>
            <button type="button" data-slot="task-panel-action" disabled={props.pending} onClick={() => props.onUndo?.()}>
              Undo last edit
            </button>
          </Show>
          <Show when={revisions()}>
            <ol data-slot="task-panel-revisions">
              <For each={props.plan.revisions}>
                {(revision) => (
                  <li>
                    <span data-slot="task-panel-revision-number">rev {revision.revision}</span>
                    {` · ${revision.actor}`}
                    {revision.reason === undefined ? "" : ` · ${revision.reason}`}
                  </li>
                )}
              </For>
              <Show when={props.plan.revisions.length === 0}>
                <li>No edits yet.</li>
              </Show>
            </ol>
          </Show>
          <Show when={props.onHistory !== undefined}>
            <button
              type="button"
              data-slot="task-panel-action"
              aria-expanded={execution()}
              onClick={() => {
                const next = !execution()
                setExecution(next)
                if (next) props.onHistory?.()
              }}
            >
              Execution history
            </button>
          </Show>
          <Show when={props.history !== undefined && props.onExport !== undefined}>
            <button
              type="button"
              data-slot="task-panel-action"
              disabled={props.pending}
              onClick={() => props.onExport?.("markdown")}
            >
              Export Markdown
            </button>
            <button
              type="button"
              data-slot="task-panel-action"
              disabled={props.pending}
              onClick={() => props.onExport?.("json")}
            >
              Export JSON
            </button>
          </Show>
          <Show when={execution() ? props.history : undefined}>
            {(value) => (
              <div data-slot="task-panel-execution">
                <p data-slot="task-panel-decision" data-decision={value().completion.decision}>
                  {value().completion.decision}
                </p>
                <Show when={value().completion.reasons.length > 0}>
                  <ul data-slot="task-panel-reasons">
                    <For each={value().completion.reasons}>{(reason) => <li>{reason}</li>}</For>
                  </ul>
                </Show>
                <p data-slot="task-panel-counts">
                  {`${value().completion.tasks.completed} of ${value().completion.tasks.total} completed · `}
                  {`verification ${value().completion.verification.passed} passed, ${value().completion.verification.failed} failed, ${value().completion.verification.not_run} not run`}
                  {value().completion.changes.modified + value().completion.changes.created === 0
                    ? ""
                    : ` · ${value().completion.changes.modified} modified, ${value().completion.changes.created} created`}
                </p>
                <Show when={value().completion.git.length > 0}>
                  <ul data-slot="task-panel-git">
                    <For each={value().completion.git}>
                      {(step) => (
                        <li data-state={step.state}>
                          {step.name}: {step.state}
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
                <ol data-slot="task-panel-events">
                  <For each={allLines() ? value().timeline : value().timeline.slice(-20)}>
                    {(line) => (
                      <li>
                        <span data-slot="task-panel-event-time">{formatTime(line.at)}</span>
                        {` · ${line.kind}`}
                        {line.taskID === undefined ? "" : ` · ${line.taskID}`}
                        {line.detail === undefined ? "" : ` · ${line.detail}`}
                        {line.initiator === "scheduler" ? "" : ` · by ${line.initiator}`}
                      </li>
                    )}
                  </For>
                  <Show when={value().timeline.length === 0}>
                    <li>No execution recorded yet.</li>
                  </Show>
                </ol>
                <Show when={value().timeline.length > 20}>
                  <button
                    type="button"
                    data-slot="task-panel-action"
                    aria-expanded={allLines()}
                    onClick={() => setAllLines(!allLines())}
                  >
                    {allLines() ? "Show recent" : `Show all ${value().timeline.length}`}
                  </button>
                </Show>
              </div>
            )}
          </Show>
          <Show when={execution() ? props.verification : undefined}>
            {(report) => (
              <section data-slot="task-panel-verification" aria-label="AI verification report">
                <p data-slot="task-panel-verification-title">AI Verification Report</p>
                <p data-slot="task-panel-verification-coverage">
                  {`Requirements: ${report().coverage.verified}/${report().coverage.total} verified · `}
                  {`Build: ${checkStatus(report(), "build")} · Tests: ${checkStatus(report(), "tests")} · Security: ${checkStatus(report(), "security")}`}
                </p>
                <ul data-slot="task-panel-verification-requirements">
                  <For each={report().requirements}>
                    {(requirement) => (
                      <li data-status={requirementCheck(report(), requirement.id)?.status ?? "not_run"}>
                        {`${requirementCheck(report(), requirement.id)?.status === "passed" ? "✓" : requirementCheck(report(), requirement.id)?.status === "failed" ? "✗" : "○"} ${requirement.text}`}
                      </li>
                    )}
                  </For>
                </ul>
                <ul data-slot="task-panel-verification-checks">
                  <For each={report().checks.filter((check) => check.requirementID === undefined)}>
                    {(check) => (
                      <li data-status={check.status}>
                        {`${check.method}: ${check.status}${check.actual === undefined ? "" : ` — ${check.actual}`}`}
                      </li>
                    )}
                  </For>
                </ul>
                <p data-slot="task-panel-verification-decision" data-decision={report().decision}>
                  {`Overall: ${report().decision === "verified" ? "VERIFIED" : "NOT VERIFIED"} (${report().decision})`}
                </p>
                <Show when={report().findings.length > 0}>
                  <ul data-slot="task-panel-verification-findings">
                    <For each={report().findings}>
                      {(finding) => <li data-severity={finding.severity}>{finding.message}</li>}
                    </For>
                  </ul>
                </Show>
                <Show when={report().corrections.length > 0}>
                  <ul data-slot="task-panel-verification-corrections">
                    <For each={report().corrections}>
                      {(correction) => (
                        <li>
                          {`Correction (${correction.status}): ${correction.action}`}
                          <Show when={props.onCorrect !== undefined && correction.taskID !== undefined}>
                            <button
                              type="button"
                              data-slot="task-panel-action"
                              disabled={props.pending}
                              onClick={() => props.onCorrect?.(correction.taskID)}
                            >
                              Run correction
                            </button>
                          </Show>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
              </section>
            )}
          </Show>
          <Show when={execution() && (props.investigations?.length ?? 0) > 0}>
            <section data-slot="task-panel-investigations" aria-label="Error investigations">
              <p data-slot="task-panel-investigations-title">Error investigations</p>
              <For each={props.investigations}>
                {(item) => (
                  <details data-slot="task-panel-investigation" data-status={item.status}>
                    <summary data-slot="task-panel-investigation-title">
                      {`${item.title} · ${item.category} · ${item.status}`}
                    </summary>
                    <p data-slot="task-panel-investigation-error">{item.snapshot.error}</p>
                    <Show when={item.snapshot.command}>
                      {(command) => <p data-slot="task-panel-investigation-error">{`Command: ${command()}`}</p>}
                    </Show>
                    <Show when={item.snapshot.stack}>
                      {(stack) => <pre data-slot="task-panel-investigation-stack">{stack()}</pre>}
                    </Show>
                    <Show when={item.hypotheses.length > 0}>
                      <ul data-slot="task-panel-investigation-hypotheses">
                        <For each={item.hypotheses}>
                          {(hypothesis) => (
                            <li data-confidence={hypothesis.confidence}>
                              <span>{`[${hypothesis.confidence}] ${hypothesis.cause}`}</span>
                              <Show when={hypothesis.supporting.length > 0}>
                                <span data-slot="task-panel-investigation-evidence">
                                  {` Supporting: ${hypothesis.supporting.join("; ")}`}
                                </span>
                              </Show>
                              <Show when={hypothesis.contradictory.length > 0}>
                                <span data-slot="task-panel-investigation-evidence">
                                  {` Contradicting: ${hypothesis.contradictory.join("; ")}`}
                                </span>
                              </Show>
                            </li>
                          )}
                        </For>
                      </ul>
                    </Show>
                    <p data-slot="task-panel-investigation-reproduction">
                      {`Reproduction: ${item.reproduction.status}${item.reproduction.reason === undefined ? "" : ` — ${item.reproduction.reason}`}`}
                    </p>
                    <Show when={item.proposal}>
                      {(proposal) => (
                        <div data-slot="task-panel-investigation-proposal">
                          <p>{`Proposed fix: ${proposal().change}${proposal().files.length === 0 ? "" : ` (${proposal().files.join(", ")})`}`}</p>
                          <p>{`Expected: ${proposal().expected}`}</p>
                          <p>{`Verification: ${proposal().verification.join("; ")}`}</p>
                          <Show
                            when={
                              props.onRemediate !== undefined &&
                              remediationAvailable(item) &&
                              props.plan.tasks.some((task) => task.id === item.taskID && task.status === "failed")
                            }
                          >
                            <button
                              type="button"
                              data-slot="task-panel-action"
                              disabled={props.pending}
                              onClick={() => props.onRemediate?.(item.id)}
                            >
                              Approve fix
                            </button>
                          </Show>
                        </div>
                      )}
                    </Show>
                    <Show when={item.corrections.length > 0}>
                      <p data-slot="task-panel-investigation-correction">
                        {`Correction (${item.corrections[0]?.status}): ${item.corrections[0]?.action}`}
                      </p>
                    </Show>
                  </details>
                )}
              </For>
            </section>
          </Show>
          <Show when={execution() ? props.replay : undefined}>
            {(snapshot) => {
              const selected = () => selectedReplayEvent(snapshot())
              const earlier = () => previousReplayEvent(snapshot())
              return (
                <section data-slot="task-panel-replay" aria-label="Execution replay">
                  <p data-slot="task-panel-replay-title">Execution Replay</p>
                  <p data-slot="task-panel-replay-progress">
                    {`Execution ${snapshot().executionID} · step ${(selected()?.sequence ?? 0) + 1} of ${snapshot().window.total} · schema v${snapshot().schemaVersion}`}
                  </p>
                  <Show when={snapshot().integrity.corrupt}>
                    <p data-slot="task-panel-replay-integrity" data-state="corrupt">
                      {`The recorded timeline is inconsistent (${snapshot().integrity.issues.join("; ")}); restart is blocked.`}
                    </p>
                  </Show>
                  <ol data-slot="task-panel-replay-steps">
                    <For each={snapshot().events}>
                      {(event) => (
                        <li
                          data-status={event.status}
                          data-selected={event.id === selected()?.id ? "true" : undefined}
                          data-recorded={event.recorded ? "true" : "false"}
                        >
                          <button
                            type="button"
                            data-slot="task-panel-replay-step"
                            onClick={() => props.onReplayCursor?.(event.id, "jump")}
                          >
                            {`${replayEventGlyph(event.status)} Step ${event.sequence + 1}  ${replayEventLabel(event.type)}`}
                          </button>
                          <span data-slot="task-panel-replay-step-status">
                            {`${event.status}${event.recorded ? "" : " · reconstructed"}${event.checkpointID === undefined ? "" : " · checkpoint"}`}
                          </span>
                          <Show when={event.error}>{(error) => <span data-slot="task-panel-error">{error()}</span>}</Show>
                        </li>
                      )}
                    </For>
                    <Show when={snapshot().events.length === 0}>
                      <li>No execution events recorded yet.</li>
                    </Show>
                  </ol>
                  <Show when={selected()}>
                    {(event) => (
                      <dl data-slot="task-panel-replay-detail">
                        <dt>Task</dt>
                        <dd>{event().taskID ?? "plan"}</dd>
                        <Show when={event().parentTaskID}>
                          {(parent) => (
                            <>
                              <dt>Parent task</dt>
                              <dd>{parent()}</dd>
                            </>
                          )}
                        </Show>
                        <Show when={event().agentID}>
                          {(agent) => (
                            <>
                              <dt>Agent</dt>
                              <dd>{agent()}</dd>
                            </>
                          )}
                        </Show>
                        <Show when={event().tool}>
                          {(tool) => (
                            <>
                              <dt>Tool</dt>
                              <dd>{tool()}</dd>
                            </>
                          )}
                        </Show>
                        <Show when={event().outputRef}>
                          {(result) => (
                            <>
                              <dt>Result</dt>
                              <dd>{result()}</dd>
                            </>
                          )}
                        </Show>
                        <Show when={event().duration !== undefined}>
                          <dt>Duration</dt>
                          <dd>{`${event().duration} ms`}</dd>
                        </Show>
                        <dt>Evidence</dt>
                        <dd>{event().evidence.length === 0 ? "none recorded" : event().evidence.join(", ")}</dd>
                        <dt>Chat message</dt>
                        <dd>{event().messageID ?? "not recorded for this event"}</dd>
                      </dl>
                    )}
                  </Show>
                  <div data-slot="task-panel-replay-controls">
                    <button
                      type="button"
                      data-slot="task-panel-action"
                      disabled={!snapshot().window.hasPrevious}
                      onClick={() => props.onReplayCursor?.(selected()?.id ?? "", "previous")}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      data-slot="task-panel-action"
                      disabled={!snapshot().window.hasNext}
                      onClick={() => props.onReplayCursor?.(selected()?.id ?? "", "next")}
                    >
                      Next
                    </button>
                    <button
                      type="button"
                      data-slot="task-panel-action"
                      onClick={() => props.onReplayCursor?.(selected()?.id ?? "", "first")}
                    >
                      First
                    </button>
                    <button
                      type="button"
                      data-slot="task-panel-action"
                      onClick={() => props.onReplayCursor?.(selected()?.id ?? "", "last")}
                    >
                      Last
                    </button>
                    <Show when={earlier() && selected()}>
                      <button
                        type="button"
                        data-slot="task-panel-action"
                        onClick={() => props.onReplayCompare?.(earlier()!.id, selected()!.id)}
                      >
                        Compare states
                      </button>
                    </Show>
                  </div>
                  <Show when={snapshot().comparison}>
                    {(comparison) => (
                      <table data-slot="task-panel-replay-comparison">
                        <thead>
                          <tr>
                            <th>Metric</th>
                            <th>Before</th>
                            <th>After</th>
                          </tr>
                        </thead>
                        <tbody>
                          <For each={comparison().rows}>
                            {(row) => (
                              <tr>
                                <th>{row.metric}</th>
                                <td>{row.left}</td>
                                <td>{row.right}</td>
                              </tr>
                            )}
                          </For>
                        </tbody>
                      </table>
                    )}
                  </Show>
                  <p data-slot="task-panel-replay-title">Recovery checkpoints</p>
                  <ul data-slot="task-panel-replay-list">
                    <For each={snapshot().checkpoints}>
                      {(checkpoint) => {
                        const preview = () => snapshot().previews.find((entry) => entry.checkpointID === checkpoint.id)
                        const restartable = () =>
                          !snapshot().integrity.corrupt &&
                          (preview()?.eligibility === "restart_eligible" || preview()?.eligibility === "requires_approval")
                        return (
                          <li data-status={preview()?.eligibility}>
                            <span data-slot="task-panel-replay-checkpoint">
                              {`${checkpoint.kind} · ${checkpoint.status}${checkpoint.taskID === undefined ? "" : ` · ${checkpoint.taskID}`}`}
                            </span>
                            <Show when={preview()}>
                              {(value) => (
                                <span data-slot="task-panel-replay-reason">{` — ${value().eligibility}: ${value().reason}`}</span>
                              )}
                            </Show>
                            <Show when={props.onRestart !== undefined && restartable()}>
                              <button
                                type="button"
                                data-slot="task-panel-action"
                                disabled={props.pending}
                                onClick={() => props.onRestart?.(checkpoint.id, preview()?.eligibility === "requires_approval")}
                              >
                                Restart
                              </button>
                            </Show>
                          </li>
                        )
                      }}
                    </For>
                    <Show when={snapshot().checkpoints.length === 0}>
                      <li>No execution checkpoints recorded yet.</li>
                    </Show>
                  </ul>
                </section>
              )
            }}
          </Show>
        </div>
      </Show>
    </section>
  )
}
