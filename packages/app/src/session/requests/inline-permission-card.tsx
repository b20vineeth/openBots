import type { IconProps } from "@openbots/ui/icon"
import type { ToolCardInput } from "@openbots/session-ui/context"
import { createMemo, For, Show } from "solid-js"
import { displayName } from "@openbots/ui/project-avatar"
import { Button } from "@openbots/ui/button"
import { Icon } from "@openbots/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
import type { SessionModel } from "@/session/model"
import {
  permissionCardModel,
  type PermissionCardModel,
  type PermissionCardTone,
} from "./permission-card-model"
import {
  permissionStatus,
  type InlinePermissionDecision,
  type InlinePermissionStatus,
} from "./inline-permission-details"
import type { SessionRequestModel } from "./model"

type StatusTone = "warning" | "success" | "danger" | "info" | "neutral"

const status: Record<
  InlinePermissionStatus,
  { labelKey: string; icon: IconProps["name"]; tone: StatusTone }
> = {
  pending: { labelKey: "session.permission.card.status.pending", icon: "clock", tone: "warning" },
  approved: { labelKey: "session.permission.card.status.approved", icon: "circle-check", tone: "success" },
  denied: { labelKey: "session.permission.card.status.rejected", icon: "circle-x", tone: "danger" },
  cancelled: { labelKey: "session.permission.card.status.cancelled", icon: "circle-x", tone: "neutral" },
  expired: { labelKey: "session.permission.card.status.expired", icon: "clock", tone: "neutral" },
  executing: { labelKey: "session.permission.card.status.processing", icon: "clock", tone: "info" },
  completed: { labelKey: "session.permission.card.status.approved", icon: "circle-check", tone: "success" },
  failed: { labelKey: "session.permission.card.status.failed", icon: "circle-x", tone: "danger" },
}

const iconTone: Record<PermissionCardTone, { box: string; icon: string }> = {
  danger: { box: "bg-v2-state-bg-danger", icon: "text-v2-state-fg-danger" },
  warning: { box: "bg-v2-state-bg-warning", icon: "text-v2-state-fg-warning" },
  info: { box: "bg-v2-state-bg-info", icon: "text-v2-state-fg-info" },
  neutral: { box: "bg-v2-background-bg-button-neutral", icon: "text-v2-text-text-muted" },
}

/**
 * The approval a critical action waits on, shown in the conversation under the tool call that
 * asked for it. A decision here only asks the backend, which keeps the authority to run or refuse.
 */
export function InlinePermissionCard(props: {
  card: ToolCardInput
  session: SessionModel
  requests: SessionRequestModel
}) {
  const language = useLanguage()
  const entry = createMemo(() => props.requests.inline(props.card.callID))
  const project = createMemo(() => {
    const current = props.session.project()

    if (!current) return language.t("sidebar.project.unassigned")

    return displayName({ worktree: props.session.workspace.directory() })
  })
  const translate = (key: string) => language.t(key as Parameters<typeof language.t>[0])

  return (
    <Show when={entry()}>
      {(current) => {
        const model = createMemo(() =>
          permissionCardModel(current().request, props.card.input ?? {}, { project: project() }),
        )

        return (
          <div style={{ "margin-top": "var(--openbots-chat-gap-related, 12px)" }}>
            <InlinePermissionCardView
              model={model()}
              status={permissionStatus(current(), props.card)}
              deciding={props.requests.deciding(current().request.id)}
              t={translate}
              onDecide={(decision) => props.requests.decideInline(current(), decision)}
              onStop={() => props.requests.stop(current().request.sessionID)}
            />
          </div>
        )
      }}
    </Show>
  )
}

/**
 * One presentation for every permission request. The model names the operation and supplies only
 * details the request actually carries; this component owns the shared structure, status and actions.
 */
export function InlinePermissionCardView(props: {
  model: PermissionCardModel
  status: InlinePermissionStatus
  /** Blocks a second decision while the backend processes the first one. */
  deciding?: boolean
  onDecide?: (decision: InlinePermissionDecision) => void
  /** Ends the turn instead of answering it; a pending request is what hides the composer's Stop. */
  onStop?: () => void
  t: (key: string) => string
}) {
  const settled = () => props.status !== "pending"
  const current = () => status[props.status]

  const decide = (decision: InlinePermissionDecision) => {
    if (props.deciding) return
    props.onDecide?.(decision)
  }

  return (
    <section
      data-component="inline-permission-card"
      data-category={props.model.category}
      data-state={props.status}
      data-settled={settled() ? "true" : undefined}
      aria-label={`${props.t(props.model.titleKey)} — ${props.t(current().labelKey)}`}
      aria-busy={props.status === "pending" || props.status === "executing"}
      class="@container rounded-xl border bg-v2-background-bg-layer-01 p-3.5 shadow-sm"
      classList={{
        "border-v2-state-border-warning": props.status === "pending",
        "border-v2-state-border-success": props.status === "approved" || props.status === "completed",
        "border-v2-state-border-danger": props.status === "denied" || props.status === "failed",
        "border-v2-state-border-info": props.status === "executing",
        "border-v2-border-border-muted":
          props.status === "cancelled" || props.status === "expired",
      }}
    >
      <div class="flex min-w-0 items-start gap-3">
        <span
          class="flex size-10 shrink-0 items-center justify-center rounded-[10px]"
          classList={{
            [iconTone[props.model.tone].box]: true,
            [iconTone[props.model.tone].icon]: true,
          }}
        >
          <Icon name={props.model.icon} size="large" />
        </span>

        <div class="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div class="min-w-0 flex-1 basis-52">
            <h3 class="text-[14px] font-semibold leading-5 text-v2-text-text-base">
              {props.t(props.model.titleKey)}
            </h3>
            <p class="mt-0.5 text-[12px] leading-4 text-v2-text-text-muted">
              {props.t(props.model.descriptionKey)}
            </p>
          </div>

          <span
            role="status"
            aria-live="polite"
            class="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-1 text-[11px] font-medium leading-3"
            classList={{
              "bg-v2-state-bg-warning text-v2-state-fg-warning border-v2-state-border-warning":
                current().tone === "warning",
              "bg-v2-state-bg-success text-v2-state-fg-success border-v2-state-border-success":
                current().tone === "success",
              "bg-v2-state-bg-danger text-v2-state-fg-danger border-v2-state-border-danger":
                current().tone === "danger",
              "bg-v2-state-bg-info text-v2-state-fg-info border-v2-state-border-info":
                current().tone === "info",
              "bg-v2-background-bg-button-neutral text-v2-text-text-muted border-v2-border-border-muted":
                current().tone === "neutral",
            }}
          >
            <Show
              when={props.status === "executing"}
              fallback={<Icon name={current().icon} size="small" />}
            >
              <span
                aria-hidden="true"
                class="size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent"
              />
            </Show>
            {props.t(current().labelKey)}
          </span>
        </div>
      </div>

      <Show
        when={settled()}
        fallback={
          <>
            <Show when={props.model.details.length > 0}>
              <dl class="mt-3 grid grid-cols-1 gap-x-4 gap-y-3 rounded-lg border border-v2-border-border-muted bg-v2-background-bg-base p-3 @2xl:grid-cols-2">
                <For each={props.model.details}>
                  {(detail) => {
                    const value = () =>
                      detail.valueKey === undefined ? (detail.value ?? "") : props.t(detail.valueKey)

                    return (
                      <div class="min-w-0">
                        <dt class="text-[11px] font-medium leading-4 text-v2-text-text-muted">
                          {props.t(detail.labelKey)}
                        </dt>
                        <dd class="mt-0.5 min-w-0 text-[12px] leading-4 text-v2-text-text-base">
                          <Show
                            when={detail.code === true}
                            fallback={<span class="break-all">{value()}</span>}
                          >
                            <code
                              class="text-12-mono block max-h-32 overflow-y-auto break-all whitespace-pre-wrap"
                              dir="ltr"
                              title={value()}
                            >
                              {value()}
                            </code>
                          </Show>
                        </dd>
                      </div>
                    )
                  }}
                </For>
              </dl>
            </Show>

            <Show when={props.model.notes.length > 0}>
              <div class="mt-2 space-y-1">
                <For each={props.model.notes}>
                  {(note) => (
                    <p class="text-[11px] leading-4 text-v2-text-text-muted">{note}</p>
                  )}
                </For>
              </div>
            </Show>

            <div class="mt-2.5 flex items-start gap-1.5 text-[11px] leading-4 text-v2-text-text-muted">
              <span class="mt-px shrink-0">
                <Icon name="info" size="small" />
              </span>
              <span>{props.t(props.model.hintKey)}</span>
            </div>

            <Show when={props.model.warningKey}>
              {(warningKey) => (
                <div class="mt-2 flex items-start gap-2 rounded-lg border border-v2-state-border-danger bg-v2-state-bg-danger p-2.5">
                  <span class="mt-px shrink-0 text-v2-state-fg-danger">
                    <Icon name="warning" size="small" />
                  </span>
                  <p class="text-[12px] leading-4 text-v2-state-fg-danger">{props.t(warningKey())}</p>
                </div>
              )}
            </Show>
          </>
        }
      >
        <div class="mt-2.5 grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2 gap-y-1 border-t border-v2-border-border-muted pt-2.5">
          <For each={props.model.details.slice(0, 3)}>
            {(detail) => {
              const value = () =>
                detail.valueKey === undefined ? (detail.value ?? "") : props.t(detail.valueKey)

              return (
                <>
                  <span class="shrink-0 text-[11px] leading-4 text-v2-text-text-muted">
                    {props.t(detail.labelKey)}
                  </span>
                  <span
                    class="min-w-0 truncate text-[12px] leading-4 text-v2-text-text-base"
                    classList={{ "text-12-mono": detail.code === true }}
                    title={value()}
                  >
                    {value()}
                  </span>
                </>
              )
            }}
          </For>
        </div>

        <Show when={props.model.warningKey}>
          {(warningKey) => (
            <p class="mt-1.5 flex min-w-0 items-center gap-1.5 text-[11px] leading-4 text-v2-state-fg-danger">
              <span class="shrink-0">
                <Icon name="warning" size="small" />
              </span>
              <span class="truncate">{props.t(warningKey())}</span>
            </p>
          )}
        </Show>
      </Show>

      <Show when={!settled()}>
        <div
          data-slot="permission-footer-actions"
          class="mt-3 flex flex-wrap items-center justify-end gap-2"
          aria-busy={props.deciding ? "true" : undefined}
        >
          <Show when={props.onStop !== undefined}>
            <div data-slot="permission-stop">
              <Button variant="outline" onClick={() => props.onStop?.()}>
                {props.t("ui.promptInput.stop")}
              </Button>
            </div>
          </Show>
          <Button
            variant="outline"
            disabled={props.deciding}
            onClick={() => decide("deny")}
          >
            {props.t("session.permission.card.reject")}
          </Button>
          <Show when={props.model.allowAlways}>
            <Button
              variant="outline"
              disabled={props.deciding}
              onClick={() => decide("always")}
            >
              {props.t("session.permission.card.allowAlways")}
            </Button>
          </Show>
          <Button
            variant="danger"
            disabled={props.deciding}
            onClick={() => decide("allow")}
          >
            {props.t("session.permission.card.allowOnce")}
          </Button>
        </div>
      </Show>
    </section>
  )
}
