import type { IconProps } from "@openbots/ui/icon"
import type { ToolCardInput } from "@openbots/session-ui/context"
import { createMemo, Show, type JSX } from "solid-js"
import { displayName } from "@openbots/ui/project-avatar"
import { Button } from "@openbots/ui/button"
import { Icon } from "@openbots/ui/icon"
import { useProviders } from "@/providers/catalog/providers"
import { useLanguage } from "@/runtime/i18n/language"
import type { SessionModel } from "@/session/model"
import {
  describeOperation,
  operationPermanent,
  operationTitle,
  operationWarning,
  permissionStatus,
  type InlinePermissionStatus,
} from "./inline-permission-details"
import type { SessionRequestModel } from "./model"

export type InlinePermissionLabels = {
  heading: string
  awaiting: string
  request: (input: { provider: string; project: string }) => string
  target: string
  command: string
  allowOnce: string
  deny: string
  cancel: string
  status: (status: Exclude<InlinePermissionStatus, "pending">) => string
}

const marker: Record<InlinePermissionStatus, { icon: IconProps["name"]; tone: string }> = {
  pending: { icon: "shield", tone: "text-v2-state-fg-warning" },
  approved: { icon: "shield", tone: "text-v2-state-fg-warning" },
  denied: { icon: "circle-x", tone: "text-v2-state-fg-danger" },
  cancelled: { icon: "circle-x", tone: "text-v2-icon-icon-muted" },
  expired: { icon: "circle-x", tone: "text-v2-text-text-muted" },
  executing: { icon: "shield", tone: "text-v2-state-fg-info" },
  completed: { icon: "circle-check", tone: "text-v2-state-fg-success" },
  failed: { icon: "circle-x", tone: "text-v2-state-fg-danger" },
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
  const providers = useProviders(() => props.session.workspace.directory())
  const entry = createMemo(() => props.requests.inline(props.card.callID))

  const provider = createMemo(() => {
    const id = entry()?.providerID

    if (!id) return language.t("session.permission.inline.provider.unknown")

    return providers.all().get(id)?.name ?? id
  })

  const project = createMemo(() => {
    const current = props.session.project()

    if (!current) return language.t("sidebar.project.unassigned")

    return displayName(current)
  })

  const labels: InlinePermissionLabels = {
    get heading() {
      return language.t("session.permission.inline.heading")
    },
    get awaiting() {
      return language.t("session.permission.inline.awaiting")
    },
    request: (input) => language.t("session.permission.inline.request", input),
    get target() {
      return language.t("session.permission.inline.target")
    },
    get command() {
      return language.t("session.permission.inline.command")
    },
    get allowOnce() {
      return language.t("session.permission.inline.allowOnce")
    },
    get deny() {
      return language.t("session.permission.inline.deny")
    },
    get cancel() {
      return language.t("session.permission.inline.cancel")
    },
    status: (status) => language.t(`session.permission.inline.status.${status}`),
  }

  return (
    <Show when={entry()}>
      {(current) => {
        const operation = createMemo(() => describeOperation(current().request, props.card.input))

        return (
          <Show when={operation()}>
            {(value) => (
              <InlinePermissionCardView
                status={permissionStatus(current(), props.card)}
                labels={labels}
                provider={provider()}
                project={project()}
                details={{
                  title: language.t(operationTitle(value().category)),
                  target: value().target,
                  command: value().command,
                  warning: language.t(operationWarning(value().category)),
                  permanent: operationPermanent(value().category),
                }}
                deciding={props.requests.deciding(current().request.id)}
                onDecide={(decision) => props.requests.decideInline(current(), decision)}
              />
            )}
          </Show>
        )
      }}
    </Show>
  )
}

export function InlinePermissionCardView(props: {
  details: {
    title: string
    target?: string
    command?: string
    warning?: string
    /** The operation destroys what it names, so its prompt says the loss is final. */
    permanent?: boolean
  }
  status: InlinePermissionStatus
  labels: InlinePermissionLabels
  provider: string
  project: string
  /** Blocks a second decision while the backend processes the first one. */
  deciding?: boolean
  onDecide?: (decision: "allow" | "deny" | "cancel") => void
}) {
  const settled = () => props.status !== "pending"
  const current = () => marker[props.status]

  return (
    <section
      data-component="inline-permission-card"
      data-state={props.status}
      aria-label={`${props.labels.heading} — ${settled() ? props.labels.status(props.status as never) : props.labels.awaiting}`}
      aria-busy={props.status === "pending" || props.status === "executing"}
      class="mt-1.5 rounded-xl border bg-v2-background-bg-layer-01 p-3.5"
      classList={{
        "border-v2-state-border-warning": props.status === "pending" || props.status === "approved",
        "border-v2-state-border-danger": props.status === "denied" || props.status === "failed",
        "border-v2-border-border-muted": props.status === "cancelled" || props.status === "expired",
        "border-v2-state-border-success": props.status === "completed",
        "border-v2-state-border-info": props.status === "executing",
      }}
    >
      <div class="flex items-start gap-2">
        <span class={`mt-px shrink-0 ${current().tone}`}>
          <Icon name={current().icon} size="normal" />
        </span>
        <div class="min-w-0 flex-1">
          <h3 class="text-14-medium">
            <span class={current().tone}>{props.labels.heading}</span>
            <span class="text-v2-text-text-faint"> — </span>
            <span class="text-v2-text-text-base">
              {settled()
                ? props.labels.status(props.status as Exclude<InlinePermissionStatus, "pending">)
                : props.labels.awaiting}
            </span>
          </h3>
          <p class="mt-0.5 text-12-regular text-v2-text-text-muted">
            {props.labels.request({ provider: props.provider, project: props.project })}
          </p>
        </div>
      </div>

      <div class="mt-2.5 flex flex-wrap items-start gap-2">
        <div class="min-w-[230px] flex-1 rounded-lg border border-v2-border-border-muted bg-v2-background-bg-base p-2.5">
          <div class="flex items-start gap-2">
            <span
              class="mt-0.5 shrink-0"
              classList={{
                "text-v2-state-fg-danger": props.details.permanent === true,
                "text-v2-state-fg-warning": props.details.permanent !== true,
              }}
            >
              <Icon name={props.details.permanent ? "trash" : "warning"} size="normal" />
            </span>
            <div class="min-w-0 flex-1">
              <div class="text-12-medium text-v2-text-text-base">{props.details.title}</div>
              <Show when={props.details.target}>
                {(target) => (
                  <DetailRow label={props.labels.target}>
                    <span class="text-12-regular break-all text-v2-text-text-base" title={target()}>
                      {target()}
                    </span>
                  </DetailRow>
                )}
              </Show>
              <Show when={props.details.command}>
                {(command) => (
                  <DetailRow label={props.labels.command}>
                    <code
                      class="text-12-mono block max-h-32 overflow-y-auto break-all whitespace-pre-wrap text-v2-text-text-base"
                      dir="ltr"
                      title={command()}
                    >
                      {command()}
                    </code>
                  </DetailRow>
                )}
              </Show>
            </div>
          </div>
        </div>

        <Show when={props.details.warning}>
          {(warning) => (
            <div class="min-w-[220px] flex-1 rounded-lg border border-v2-state-border-danger bg-v2-state-bg-danger p-2.5">
              <div class="flex items-start gap-2">
                <span class="mt-0.5 shrink-0 text-v2-state-fg-danger">
                  <Icon name="warning" size="normal" />
                </span>
                <p class="text-12-regular text-v2-state-fg-danger">{warning()}</p>
              </div>
            </div>
          )}
        </Show>
      </div>

      <div class="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <Show
          when={props.status === "pending"}
          fallback={
            <span class="flex items-center gap-1.5 text-12-regular text-v2-text-text-muted" role="status">
              <span class={current().tone}>
                <Icon name={current().icon} size="small" />
              </span>
              {props.labels.status(props.status as Exclude<InlinePermissionStatus, "pending">)}
            </span>
          }
        >
          <div class="flex flex-wrap items-center gap-1.5">
            <Button
              variant="submit"
              class="bg-v2-background-bg-accent! bg-none! text-[var(--ob-primary-text)]! enabled:hover:bg-[var(--ob-primary-hover)]!"
              icon="check"
              disabled={props.deciding}
              onClick={(event: MouseEvent) => decide(props, event, "allow")}
            >
              {props.labels.allowOnce}
            </Button>
            <Button
              variant="neutral"
              icon="close-small"
              disabled={props.deciding}
              onClick={(event: MouseEvent) => decide(props, event, "deny")}
            >
              {props.labels.deny}
            </Button>
            <Button variant="neutral" disabled={props.deciding} onClick={(event: MouseEvent) => decide(props, event, "cancel")}>
              {props.labels.cancel}
            </Button>
          </div>
          {/* The clock carries the urgency; the sentence stays in body text so it keeps its contrast
              in the light theme, where the warning tone is too pale for small type. */}
          <span class="flex items-center gap-1.5 text-12-regular text-v2-text-text-muted" role="status">
            <span class="inline-flex animate-pulse">
              <Icon name="clock" size="small" />
            </span>
            {props.labels.awaiting}
          </span>
        </Show>
      </div>
    </section>
  )
}

function decide(
  props: Parameters<typeof InlinePermissionCardView>[0],
  _event: MouseEvent,
  decision: "allow" | "deny" | "cancel",
) {
  if (props.deciding) return
  props.onDecide?.(decision)
}

function DetailRow(props: { label: string; children: JSX.Element }) {
  return (
    <div class="mt-1 flex min-w-0 gap-2">
      <span class="shrink-0 text-12-regular text-v2-text-text-muted">{props.label}:</span>
      <div class="min-w-0 flex-1">{props.children}</div>
    </div>
  )
}
