import { For, Show, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { Icon } from "@openbots/ui/icon"
import {
  checkStatus,
  dependentsOf,
  duration,
  evidenceOf,
  formatTime,
  needsAttention,
  planStatus,
  progress,
  previousReplayEvent,
  replayEventGlyph,
  replayEventLabel,
  requirementCheck,
  selectedReplayEvent,
  statusGlyph,
  statusLabel,
  taskMeta,
  attemptsOf,
  verificationOf,
} from "./task-panel-model"
import type {
  InvestigationView,
  PlanHistory,
  PlanView,
  ReplaySnapshotView,
  VerificationReportView,
} from "./task-panel-model"
import "./task-panel.css"

export type TaskPanelProps = {
  plan: PlanView
  /** Expansion is host-owned so it survives navigation and restarts. */
  expanded: boolean
  onToggle: () => void
  /** The durable execution history of this plan, once the host has loaded it. */
  history?: PlanHistory
  /** The server-derived AI verification report for this plan. */
  verification?: VerificationReportView
  /** Read-only investigations for failures in this plan. */
  investigations?: readonly InvestigationView[]
  /** Checkpoints the server derived for this plan, with restart eligibility. */
  replay?: ReplaySnapshotView
  /** Moves the replay window one recorded boundary, or jumps to the first or last one. */
  onReplayCursor?: (cursor: string, direction: "first" | "next" | "previous" | "last" | "jump") => void
  /** Asks the host to compare the reconstructed state at two recorded events. */
  onReplayCompare?: (left: string, right: string) => void
  /** Asks the host for the plan's execution history; a client never invents one. */
  onHistory?: () => void
  /** Asks the host to download one exported report. */
  onExport?: (format: "markdown" | "json") => void
  now?: number
}

/**
 * The plan as it exists in the conversation: a collapsible, read-only list of tasks with the
 * execution history the server recorded.
 *
 * The panel intentionally offers no control over task execution. Starting, pausing, retrying or
 * cancelling work belongs to the dedicated task surface that owns the scheduler and approvals;
 * showing those controls here would present the same work twice, with two different sources of
 * truth. Everything rendered below is derived from persisted plan state.
 */
export function TaskPanel(props: TaskPanelProps) {
  const [detailID, setDetailID] = createSignal<string>()
  const [revisions, setRevisions] = createSignal(false)
  const [execution, setExecution] = createSignal(false)
  const [menu, setMenu] = createSignal(false)
  const [allLines, setAllLines] = createSignal(false)
  const counts = createMemo(() => progress(props.plan))
  const status = createMemo(() => planStatus(props.plan, props.verification))
  const now = () => props.now ?? Date.now()

  onMount(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !menu()) return
      event.stopPropagation()
      setMenu(false)
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!menu()) return
      const target = event.target
      if (target instanceof Element && target.closest("[data-slot='task-panel-menu']")) return
      setMenu(false)
    }
    document.addEventListener("keydown", onKeyDown)
    document.addEventListener("pointerdown", onPointerDown)
    onCleanup(() => {
      document.removeEventListener("keydown", onKeyDown)
      document.removeEventListener("pointerdown", onPointerDown)
    })
  })

  return (
    <section
      data-component="task-panel"
      data-open={props.expanded ? "true" : "false"}
      data-state={status().tone}
      aria-label={`${props.plan.request} task plan`}
    >
      <div data-slot="task-panel-header">
        <button
          type="button"
          data-slot="task-panel-toggle"
          aria-expanded={props.expanded}
          aria-label={props.expanded ? "Collapse plan" : "Expand plan"}
          onClick={() => props.onToggle()}
        >
          <span data-slot="task-panel-chevron" aria-hidden="true">
            <Icon name="chevron-down" size="small" />
          </span>
          <span data-slot="task-panel-title">Implementation Plan</span>
          <span data-slot="task-panel-count" aria-hidden="true">
            {counts().total === 0 ? "No tasks" : `${counts().completed} of ${counts().total} tasks`}
          </span>
          <span data-slot="task-panel-state" data-tone={status().tone}>
            {status().label}
          </span>
        </button>
      </div>

      <div
        data-slot="task-panel-bar"
        data-indeterminate={counts().total === 0 ? "true" : undefined}
        role="progressbar"
        aria-label="Implementation plan progress"
        aria-valuemin={0}
        aria-valuemax={Math.max(counts().total, 0)}
        aria-valuenow={counts().total === 0 ? undefined : counts().completed}
        aria-valuetext={
          counts().total === 0 ? "Progress unavailable" : `${counts().completed} of ${counts().total} tasks completed`
        }
      >
        <span data-slot="task-panel-bar-fill" style={{ width: `${Math.round(counts().ratio * 100)}%` }} />
      </div>

      <Show when={props.expanded}>
        <ol data-slot="task-panel-list">
          <For each={props.plan.tasks}>
            {(task) => {
              const open = createMemo(() => detailID() === task.id)
              const elapsed = createMemo(() => duration(task.startedAt, task.completedAt, now()))
              return (
                <li data-slot="task-panel-item" data-status={task.status} data-attention={needsAttention(task.status)}>
                  <button
                    type="button"
                    data-slot="task-panel-task"
                    aria-expanded={open()}
                    aria-label={`${task.description}, ${statusLabel(task.status)}`}
                    onClick={() => setDetailID(open() ? undefined : task.id)}
                  >
                    <span data-slot="task-panel-marker" aria-hidden="true">
                      {statusGlyph(task.status)}
                    </span>
                    <span data-slot="task-panel-task-text">
                      <span data-slot="task-panel-description">{task.description}</span>
                      <span data-slot="task-panel-meta">
                        {taskMeta(task)}
                        {elapsed() === undefined ? "" : ` · ${elapsed()}`}
                      </span>
                    </span>
                  </button>

                  <Show when={task.status === "waiting_for_approval"}>
                    <p data-slot="task-panel-attention" data-tone="warning">
                      Waiting for approval in the task surface
                    </p>
                  </Show>
                  <Show when={task.status === "failed" && task.error}>
                    {(error) => (
                      <p data-slot="task-panel-attention" data-tone="danger">
                        {error()}
                      </p>
                    )}
                  </Show>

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
          <Show when={props.plan.tasks.length === 0}>
            <li data-slot="task-panel-empty">No tasks recorded for this plan.</li>
          </Show>
        </ol>

        <div data-slot="task-panel-history">
          <button
            type="button"
            data-slot="task-panel-action"
            aria-expanded={revisions()}
            title="Edits recorded for this task plan"
            onClick={() => setRevisions(!revisions())}
          >
            Plan revisions ({props.plan.revisions.length})
          </button>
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
            <div data-slot="task-panel-menu">
              <button
                type="button"
                data-slot="task-panel-menu-trigger"
                aria-haspopup="menu"
                aria-expanded={menu()}
                aria-label="Plan actions"
                onClick={() => setMenu(!menu())}
              >
                <Icon name="outline-dots" size="small" />
              </button>
              <Show when={menu()}>
                <div data-slot="task-panel-menu-content" role="menu" aria-label="Plan actions">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenu(false)
                      props.onExport?.("markdown")
                    }}
                  >
                    Export Markdown
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenu(false)
                      props.onExport?.("json")
                    }}
                  >
                    Export JSON
                  </button>
                </div>
              </Show>
            </div>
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
                <li>No plan edits recorded.</li>
              </Show>
            </ol>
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
                        <li>{`Correction (${correction.status}): ${correction.action}`}</li>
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
                      {`The recorded timeline is inconsistent (${snapshot().integrity.issues.join("; ")}).`}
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
                        <Show when={event().duration !== undefined}>
                          <dt>Duration</dt>
                          <dd>{`${event().duration} ms`}</dd>
                        </Show>
                        <dt>Evidence</dt>
                        <dd>{event().evidence.length === 0 ? "none recorded" : event().evidence.join(", ")}</dd>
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
