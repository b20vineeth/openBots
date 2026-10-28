import { For, Show, createSignal } from "solid-js"
import type { ActivityGroup, ActivityItem, ActivityStatus } from "./activity-event"
import "./agent-activity-timeline.css"

export function ActivityStatusIcon(props: { status: ActivityStatus }) {
  return (
    <span class={`agent-activity-status-indicator ${props.status}`} role="status" aria-label={props.status}>
      <Show when={props.status === "completed"}>✓</Show>
      <Show when={props.status === "failed"}>✕</Show>
      <Show when={props.status === "cancelled"}>⊘</Show>
    </span>
  )
}

export function ActivityRow(props: { item: ActivityItem }) {
  const [detailsOpen, setDetailsOpen] = createSignal(false)
  const hasDetails = () => Boolean(props.item.details || props.item.error)

  const toggleDetails = () => {
    if (hasDetails()) {
      setDetailsOpen(!detailsOpen())
    }
  }

  const details = () => props.item.details

  return (
    <div class="agent-activity-row">
      <div
        class="agent-activity-row-main"
        onClick={toggleDetails}
        style={{ cursor: hasDetails() ? "pointer" : "default" }}
      >
        <div class="agent-activity-row-left">
          <ActivityStatusIcon status={props.item.status} />
          <span class="agent-activity-row-title">{props.item.title}</span>
        </div>
        <Show when={props.item.durationMs !== undefined}>
          <span class="agent-activity-row-duration">{props.item.durationMs}ms</span>
        </Show>
      </div>

      <Show when={props.item.error}>
        <div class="agent-activity-row-error">
          {props.item.error?.code ? `[${props.item.error.code}] ` : ""}
          {props.item.error?.message}
        </div>
      </Show>

      <Show when={detailsOpen() && details()}>
        {(() => {
          const d = details()
          if (!d) return null
          return (
            <div class="agent-activity-details-panel">
              <Show when={d.type === "diff" && d}>
                {(diff) => (
                  <Show when={diff().patch} fallback={<div>File modified: {diff().file}</div>}>
                    <pre>{diff().patch}</pre>
                  </Show>
                )}
              </Show>
              <Show when={d.type === "command" && d}>
                {(cmd) => (
                  <>
                    <div>$ {cmd().command}</div>
                    <Show when={cmd().outputTail}>
                      <pre>{cmd().outputTail}</pre>
                    </Show>
                  </>
                )}
              </Show>
              <Show when={d.type === "generic" && d}>
                {(gen) => <pre>{JSON.stringify(gen().input, null, 2)}</pre>}
              </Show>
              <Show when={d.type === "read" && d}>
                {(read) => <div>Read: {read().files.join(", ")}</div>}
              </Show>
            </div>
          )
        })()}
      </Show>
    </div>
  )
}

export function AgentActivityTimeline(props: {
  group: ActivityGroup
  defaultExpanded?: boolean
  onToggle?: (expanded: boolean) => void
}) {
  const [expanded, setExpanded] = createSignal(props.defaultExpanded ?? props.group.isExpandedDefault)

  const handleHeaderClick = () => {
    const next = !expanded()
    setExpanded(next)
    props.onToggle?.(next)
  }

  return (
    <div class="agent-activity-timeline" data-component="agent-activity-timeline">
      <div class="agent-activity-header" onClick={handleHeaderClick}>
        <div class="agent-activity-header-left">
          <ActivityStatusIcon status={props.group.status} />
          <span class="agent-activity-title">
            <Show when={props.group.status === "running"} fallback={props.group.summary.text}>
              Working on tasks...
            </Show>
          </span>
        </div>
        <div class="agent-activity-header-right">
          <span class="agent-activity-summary-badge">
            {props.group.items.length} step{props.group.items.length > 1 ? "s" : ""}
          </span>
          <span class={`agent-activity-toggle-icon ${expanded() ? "expanded" : ""}`}>▼</span>
        </div>
      </div>

      <Show when={expanded()}>
        <div class="agent-activity-rail">
          <For each={props.group.items}>{(item) => <ActivityRow item={item} />}</For>
        </div>
        <div class="agent-activity-footer">
          <span>{props.group.summary.text}</span>
          <span>{props.group.summary.totalDurationMs}ms</span>
        </div>
      </Show>
    </div>
  )
}

