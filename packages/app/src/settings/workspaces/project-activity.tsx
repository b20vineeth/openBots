import { Button } from "@openbots/ui/button"
import type { PermissionAuditInfo, PermissionAuditDecision, PermissionAuditExecutionStatus, PermissionAuditReasonCode, PermissionCriticalCategory } from "@openbots/client/promise"
import { For, Show, createMemo, onMount, type Component } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import type { ServerConnection } from "@/runtime/server/registry"
import { useServerCtx } from "@/runtime/server/runtime"
import type { LocalProject } from "@/shell/state/layout"
import { categoryTitleKey } from "./project-permissions"
import "./project.css"

/** One recorded decision, already reduced to what the list renders. */
export type ProjectActivityRow = {
  id: string
  time: string
  category: PermissionCriticalCategory | undefined
  action: string
  decision: PermissionAuditDecision
  execution: PermissionAuditExecutionStatus
  reason: PermissionAuditReasonCode
}

export type ProjectActivityLabels = {
  title: string
  description: string
  empty: string
  loading: string
  failed: string
  loadMore: string
  loadingMore: string
  decision: (decision: PermissionAuditDecision) => string
  execution: (execution: PermissionAuditExecutionStatus) => string
  reason: (reason: PermissionAuditReasonCode) => string
  category: (category: PermissionCriticalCategory | undefined, action: string) => string
}

/**
 * The list reads newest first and never holds more than this many pages, so opening the panel on a
 * project with years of history does not load all of it.
 */
export const pageSize = 25

export function activityRows(
  items: ReadonlyArray<PermissionAuditInfo>,
  formatTime: (milliseconds: number) => string,
): ProjectActivityRow[] {
  return items.map((item) => ({
    id: item.id,
    time: formatTime(item.time.created),
    category: item.category ?? undefined,
    action: item.action,
    decision: item.decision,
    execution: item.execution,
    reason: item.reason,
  }))
}

/** Where the next page starts: the last row shown, by time and then by ID. */
export function nextCursor(items: ReadonlyArray<PermissionAuditInfo>) {
  const last = items[items.length - 1]
  if (!last) return undefined
  return { before: last.time.created, beforeID: last.id }
}

export const SettingsProjectActivity: Component<{ project: LocalProject; server: ServerConnection.Any }> = (props) => {
  const language = useLanguage()
  const serverCtx = useServerCtx(() => props.server)
  const [state, setState] = createStore({
    items: [] as PermissionAuditInfo[],
    loading: true,
    loadingMore: false,
    error: undefined as string | undefined,
  })

  const formatTime = (milliseconds: number) =>
    new Date(milliseconds).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })

  const rows = createMemo(() => activityRows(state.items, formatTime))
  const labels: ProjectActivityLabels = {
    title: language.t("project.settings.activity.title"),
    description: language.t("project.settings.activity.description"),
    empty: language.t("project.settings.activity.empty"),
    loading: language.t("project.settings.activity.loading"),
    failed: language.t("project.settings.activity.loadFailed"),
    loadMore: language.t("project.settings.activity.loadMore"),
    loadingMore: language.t("project.settings.activity.loadingMore"),
    decision: (decision) => language.t(`project.settings.activity.decision.${decision}`),
    execution: (execution) => language.t(`project.settings.activity.execution.${execution}`),
    reason: (reason) => language.t(`project.settings.activity.reason.${reason}`),
    category: (category, action) =>
      category === undefined
        ? language.t("project.settings.activity.category.other", { action })
        : language.t(categoryTitleKey(category)),
  }

  const load = async (cursor?: { before: number; beforeID: string }) => {
    const context = serverCtx()
    const projectID = props.project.id
    if (!context || !projectID) return
    if (cursor) setState("loadingMore", true)
    const page = await context.sdk.api.project.audit
      .list({ projectID, limit: pageSize, ...(cursor ?? {}) })
      .catch(() => undefined)
    if (!page) {
      setState({ loading: false, loadingMore: false, error: labels.failed })
      return
    }
    setState({
      items: cursor ? [...state.items, ...page] : page,
      loading: false,
      loadingMore: false,
      error: undefined,
    })
  }

  onMount(() => void load())

  return (
    <ProjectActivityView
      labels={labels}
      rows={rows()}
      loading={state.loading}
      loadingMore={state.loadingMore}
      error={state.error}
      hasMore={state.items.length >= pageSize}
      onLoadMore={() => void load(nextCursor(state.items))}
    />
  )
}

/** The list itself, so the rendering can be exercised without a server. */
export const ProjectActivityView: Component<{
  labels: ProjectActivityLabels
  rows: ReadonlyArray<ProjectActivityRow>
  loading: boolean
  loadingMore?: boolean
  error?: string
  hasMore?: boolean
  onLoadMore?: () => void
}> = (props) => (
  <>
    <div class="settings-tab-header">
      <div class="flex min-w-0 flex-col gap-1">
        <h2 class="settings-tab-title">{props.labels.title}</h2>
        <p class="project-permissions-description">{props.labels.description}</p>
      </div>
    </div>

    <div class="settings-tab-body project-activity" aria-busy={props.loading} data-component="project-activity">
      <Show when={props.error}>{(error) => <p class="project-permissions-error" role="alert">{error()}</p>}</Show>

      <Show when={!props.loading && props.rows.length === 0}>
        <p class="project-activity-empty">{props.labels.empty}</p>
      </Show>

      <Show when={props.loading}>
        <p class="project-activity-empty">{props.labels.loading}</p>
      </Show>

      <ul class="project-activity-list">
        <For each={props.rows}>
          {(row) => (
            <li class="project-activity-row" data-decision={row.decision} data-execution={row.execution}>
              <span class="project-activity-time">{row.time}</span>
              <div class="project-activity-body">
                <span class="project-activity-category">{props.labels.category(row.category, row.action)}</span>
                <span class="project-activity-reason">{props.labels.reason(row.reason)}</span>
              </div>
              <div class="project-activity-status">
                <span class="project-activity-decision">{props.labels.decision(row.decision)}</span>
                <span class="project-activity-execution">{props.labels.execution(row.execution)}</span>
              </div>
            </li>
          )}
        </For>
      </ul>

      <Show when={props.hasMore && props.rows.length > 0}>
        <div class="project-activity-actions">
          <Button
            data-action="project-activity-load-more"
            variant="ghost"
            disabled={props.loadingMore}
            onClick={() => props.onLoadMore?.()}
          >
            {props.loadingMore ? props.labels.loadingMore : props.labels.loadMore}
          </Button>
        </div>
      </Show>
    </div>
  </>
)
