import type { TaskRow } from "@openbots/client/promise"
import type { IconProps } from "@openbots/ui/icon"
import { SessionProgressIndicatorV2 } from "@openbots/session-ui/v2/session-progress-indicator-v2"
import { Icon } from "@openbots/ui/icon"
import { IconButton } from "@openbots/ui/icon-button"
import { For, Show, createMemo } from "solid-js"
import { createStore } from "solid-js/store"
import { elapsed } from "@/task-center/model"
import type { Agents } from "./agents"

const neutral = "light-dark(var(--v2-text-text-base), #ffffff)"

/** One agent, with the context the card can only get from the conversation itself. */
export type AgentEntry = {
  readonly row: TaskRow
  /** The agent assigned to the task, when its child session names one. */
  readonly agent?: string
  /** The approval that is holding this agent, when one is pending. */
  readonly approval?: { readonly action: string; readonly target?: string }
}

export type MultiAgentLabels = {
  readonly title: (count: number) => string
  readonly state: (state: TaskRow["state"]) => string
  readonly task: string
  readonly status: string
  readonly activity: string
  readonly error: string
  readonly approval: string
  readonly expand: string
  readonly collapse: string
  readonly open: string
  readonly stop: (agent: string) => string
  readonly stopAll: string
  readonly unknownAgent: string
  readonly elapsed: (value: string) => string
}

const glyph: Record<TaskRow["state"], { readonly icon: IconProps["name"]; readonly tone: string }> = {
  running: { icon: "status-active", tone: "text-v2-state-fg-info" },
  queued: { icon: "clock", tone: "text-v2-state-fg-warning" },
  completed: { icon: "circle-check", tone: "text-v2-state-fg-success" },
  failed: { icon: "circle-x", tone: "text-v2-state-fg-danger" },
  cancelled: { icon: "circle-ban-sign", tone: "text-v2-icon-icon-muted" },
  unknown: { icon: "circle-ban-sign", tone: "text-v2-icon-icon-muted" },
}

/** The count pills are 11px, where a drawn dot still reads and an icon does not. */
const countGlyph: Record<TaskRow["state"], string> = {
  running: "●",
  queued: "◔",
  completed: "✓",
  failed: "!",
  cancelled: "⊘",
  unknown: "⊘",
}

function StateMark(props: { state: TaskRow["state"]; agent?: string }) {
  return (
    <Show
      when={props.state === "running"}
      fallback={
        <span class={`shrink-0 ${glyph[props.state].tone}`} aria-hidden="true">
          <Icon name={glyph[props.state].icon} size="small" />
        </span>
      }
    >
      {/* The same working indicator the header uses, tinted with the agent's own colour when known. */}
      <span
        class="flex shrink-0 text-v2-state-fg-info"
        style={props.agent ? { color: `var(--v2-agent-${props.agent.toLowerCase()}-solid, ${neutral})` } : undefined}
      >
        <SessionProgressIndicatorV2 />
      </span>
    </Show>
  )
}

function durationOf(entry: AgentEntry, now: number) {
  const start = entry.row.startedAt
  if (start === undefined) return undefined
  return Math.max(0, (entry.row.completedAt ?? now) - start)
}

/**
 * The conversation's agents as one compact card: what they are doing, what is queued, what
 * finished, and the two operations the task projection permits. Expanding the card shows each
 * agent's task, activity, approval and error; the agent's own timeline stays in its session.
 */
export function MultiAgentCardView(props: {
  summary: Agents
  entries: readonly AgentEntry[]
  now: number
  labels: MultiAgentLabels
  stopping?: string
  stoppingAll?: boolean
  defaultExpanded?: boolean
  onOpen?: (sessionID: string) => void
  onStop?: (row: TaskRow) => void
  onStopAll?: () => void
}) {
  const [ui, setUi] = createStore<{ open: boolean; rows: Record<string, boolean> }>({
    open: props.defaultExpanded ?? false,
    rows: {},
  })

  const stoppable = createMemo(() => props.entries.filter((entry) => entry.row.actions.cancel))
  const busy = () => props.stoppingAll === true || props.stopping !== undefined

  const stats = createMemo(() =>
    (
      [
        ["running", props.summary.running],
        ["queued", props.summary.queued],
        ["completed", props.summary.completed],
        ["failed", props.summary.failed],
        ["cancelled", props.summary.cancelled],
      ] as const
    ).flatMap(([key, count]) => (count > 0 ? [{ key, count }] : [])),
  )

  const nameOf = (entry: AgentEntry) => entry.agent ?? props.labels.unknownAgent
  const displayName = (entry: AgentEntry) => nameOf(entry).charAt(0).toUpperCase() + nameOf(entry).slice(1)

  const toggle = () => setUi("open", (open) => !open)
  const toggleRow = (key: string) => setUi("rows", key, (open) => !open)
  const rowOpen = (key: string) => ui.rows[key] === true

  return (
    <section
      data-component="multi-agent-card"
      data-state={props.summary.state}
      aria-label={props.labels.title(props.summary.total)}
      class="mt-1.5 overflow-hidden rounded-xl border border-v2-border-border-muted bg-v2-background-bg-layer-01"
    >
      <div class="flex items-center gap-2 px-3 py-2">
        <button
          type="button"
          data-slot="multi-agent-header"
          aria-expanded={ui.open}
          aria-label={ui.open ? props.labels.collapse : props.labels.expand}
          title={props.labels.state(props.summary.state)}
          class="flex min-w-0 flex-1 items-center gap-2 rounded-[6px] text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-v2-border-border-focus"
          onClick={toggle}
        >
          <StateMark state={props.summary.state} />
          <span class="min-w-0 truncate text-[13px] font-[530] leading-text-compact tracking-[-0.04px] text-v2-text-text-base">
            {props.labels.title(props.summary.total)}
          </span>
          <span class="flex shrink-0 flex-wrap items-center gap-1.5" aria-hidden="true">
            <For each={stats()}>
              {(stat) => (
                <span
                  data-slot="multi-agent-count"
                  class="flex items-center gap-1 rounded-full bg-v2-overlay-simple-overlay-hover px-1.5 py-px text-[11px] font-medium leading-text-compact tabular-nums text-v2-text-text-muted"
                  title={props.labels.state(stat.key)}
                >
                  <span class={glyph[stat.key].tone} aria-hidden="true">
                    {countGlyph[stat.key]}
                  </span>
                  {stat.count}
                </span>
              )}
            </For>
          </span>
          <span
            class="shrink-0 ps-0.5 text-v2-icon-icon-muted transition-transform"
            classList={{ "rotate-180": ui.open }}
            aria-hidden="true"
          >
            <Icon name="chevron-down" size="small" />
          </span>
        </button>
      </div>

      <Show when={ui.open}>
        <ul class="border-t border-v2-border-border-muted" aria-label={props.labels.title(props.summary.total)}>
          <For each={props.entries}>
            {(entry) => (
              <AgentRow
                entry={entry}
                labels={props.labels}
                now={props.now}
                name={displayName(entry)}
                open={rowOpen(entry.row.id)}
                stopping={props.stopping === entry.row.id || props.stoppingAll === true}
                onToggle={() => toggleRow(entry.row.id)}
                onStop={() => props.onStop?.(entry.row)}
                onOpen={() => props.onOpen?.(entry.row.target.kind === "session" ? String(entry.row.target.sessionID) : "")}
              />
            )}
          </For>
        </ul>
        <Show when={stoppable().length > 1}>
          <div class="flex items-center justify-end border-t border-v2-border-border-muted px-2 py-1">
            <button
              type="button"
              class="flex items-center gap-1 rounded-[6px] px-2 py-1 text-[12px] leading-text-compact text-v2-text-text-muted outline-none enabled:hover:bg-v2-overlay-simple-overlay-hover enabled:hover:text-v2-text-text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-v2-border-border-focus disabled:opacity-50"
              disabled={busy()}
              onClick={() => props.onStopAll?.()}
            >
              <Icon name="outline-xmark" size="small" />
              {props.labels.stopAll}
            </button>
          </div>
        </Show>
      </Show>
    </section>
  )
}

function AgentRow(props: {
  entry: AgentEntry
  labels: MultiAgentLabels
  now: number
  name: string
  open: boolean
  stopping: boolean
  onToggle: () => void
  onStop: () => void
  onOpen: () => void
}) {
  const duration = createMemo(() => {
    const value = durationOf(props.entry, props.now)
    return value === undefined ? undefined : elapsed(value)
  })

  const details = createMemo(() => {
    const entry = props.entry
    const lines: { label: string; value: string; tone?: string }[] = [
      { label: props.labels.task, value: entry.row.title },
      { label: props.labels.status, value: props.labels.state(entry.row.state) },
    ]
    if (entry.row.progress?.label) lines.push({ label: props.labels.activity, value: entry.row.progress.label })
    if (entry.approval)
      lines.push({
        label: props.labels.approval,
        value: entry.approval.target ? `${entry.approval.action} — ${entry.approval.target}` : entry.approval.action,
        tone: "text-v2-state-fg-warning",
      })
    if (entry.row.error?.message)
      lines.push({ label: props.labels.error, value: entry.row.error.message, tone: "text-v2-state-fg-danger" })
    return lines
  })

  return (
    <li data-slot="multi-agent-row" data-state={props.entry.row.state}>
      <div class="flex items-center gap-1 pe-2">
        <button
          type="button"
          class="flex min-w-0 flex-1 items-center gap-2 rounded-[6px] px-3 py-1.5 text-left outline-none hover:bg-v2-overlay-simple-overlay-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-v2-border-border-focus"
          aria-expanded={props.open}
          onClick={props.onToggle}
        >
          <StateMark state={props.entry.row.state} agent={props.entry.agent} />
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="flex min-w-0 items-baseline gap-2">
              <span class="shrink-0 text-[13px] font-[530] leading-text-compact text-v2-text-text-base">
                {props.name}
              </span>
              {/* The assigned task stays readable while the agent's activity changes under it. */}
              <span class="min-w-0 flex-1 truncate text-[12px] leading-text-compact text-v2-text-text-muted">
                {props.entry.row.title}
              </span>
            </span>
            <Show when={props.entry.row.progress?.label}>
              {(activity) => (
                <span class="min-w-0 truncate text-[12px] leading-text-compact text-v2-text-text-muted">
                  {activity()}
                </span>
              )}
            </Show>
          </span>
          <span class="sr-only">{props.labels.state(props.entry.row.state)}</span>
          <Show when={props.entry.approval}>
            <span class="shrink-0 text-v2-state-fg-warning" title={props.labels.approval}>
              <Icon name="warning" size="small" />
            </span>
          </Show>
          <Show when={duration()}>
            {(value) => (
              <span
                class="shrink-0 tabular-nums text-[12px] leading-text-compact text-v2-text-text-muted"
                title={props.labels.elapsed(value())}
              >
                {value()}
              </span>
            )}
          </Show>
        </button>
        <Show when={props.entry.row.actions.cancel}>
          <IconButton
            type="button"
            size="small"
            variant="ghost-muted"
            icon={<Icon name="outline-xmark" />}
            aria-label={props.labels.stop(props.name)}
            disabled={props.stopping}
            onClick={props.onStop}
          />
        </Show>
      </div>

      <Show when={props.open}>
        <div data-slot="multi-agent-details" class="px-3 pb-2 ps-[38px]">
          <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[12px] leading-text-compact">
            <For each={details()}>
              {(line) => (
                <>
                  <dt class="text-v2-text-text-muted">{line.label}</dt>
                  <dd class={line.tone ?? "text-v2-text-text-base"} classList={{ "break-all": true }}>
                    {line.value}
                  </dd>
                </>
              )}
            </For>
          </dl>
          <Show when={props.entry.row.actions.open && props.entry.row.target.kind === "session"}>
            <button
              type="button"
              class="mt-1 inline-flex items-center gap-1 rounded-[6px] text-[12px] leading-text-compact text-v2-text-text-muted outline-none hover:text-v2-text-text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-v2-border-border-focus"
              onClick={props.onOpen}
            >
              {props.labels.open}
              <Icon name="chevron-right" size="small" />
            </button>
          </Show>
        </div>
      </Show>
    </li>
  )
}

