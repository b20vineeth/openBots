import { For, Show } from "solid-js"
import { Option, Schema } from "effect"
import type { PermissionRequest } from "@openbots/client/promise"
import { Button } from "@openbots/ui/button"
import { DockPrompt } from "@openbots/session-ui/dock-prompt"
import { Icon } from "@openbots/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"

export function SessionPermissionDock(props: {
  request: PermissionRequest
  /** The child agent that asked, when the request comes from a subagent of this conversation. */
  agent?: { readonly agent?: string; readonly title?: string }
  responding: boolean
  onDecide: (response: "once" | "always" | "reject") => void
}) {
  const language = useLanguage()

  const toolDescription = () => {
    const key = `settings.permissions.tool.${props.request.action}.description`
    const value = language.t(key as Parameters<typeof language.t>[0])

    if (value === key) return ""

    return value
  }

  // Actions that carry their own explanation (a protected path, an uncommitted
  // file) ship the lines with the request instead of a per-action translation.
  const summary = () =>
    Schema.decodeUnknownOption(Schema.Array(Schema.String))(props.request.metadata?.summary).pipe(
      Option.getOrElse((): ReadonlyArray<string> => []),
    )

  return (
    <DockPrompt
      kind="permission"
      header={
        <div data-slot="permission-row" data-variant="header">
          <span data-slot="permission-icon">
            <Icon name="warning" size="normal" />
          </span>
          <div data-slot="permission-header-title">{language.t("notification.permission.title")}</div>
        </div>
      }
      footer={
        <>
          <div />
          <div data-slot="permission-footer-actions">
            <Button variant="ghost" size="normal" onClick={() => props.onDecide("reject")} disabled={props.responding}>
              {language.t("ui.permission.deny")}
            </Button>
            <Button
              variant="neutral"
              size="normal"
              onClick={() => props.onDecide("always")}
              disabled={props.responding}
            >
              {language.t("ui.permission.allowAlways")}
            </Button>
            <Button variant="submit" size="normal" onClick={() => props.onDecide("once")} disabled={props.responding}>
              {language.t("ui.permission.allowOnce")}
            </Button>
          </div>
        </>
      }
    >
      <Show when={props.agent} keyed>
        {(agent) => {
          const name = agent.agent ?? language.t("ui.tool.agent.default")

          return (
            <div data-slot="permission-row">
              <span data-slot="permission-spacer" aria-hidden="true" />
              <div data-slot="permission-hint">
                {agent.title
                  ? language.t("session.permission.requester", { agent: name, task: agent.title })
                  : language.t("session.permission.requesterOnly", { agent: name })}
              </div>
            </div>
          )
        }}
      </Show>

      <Show when={toolDescription()}>
        <div data-slot="permission-row">
          <span data-slot="permission-spacer" aria-hidden="true" />
          <div data-slot="permission-hint">{toolDescription()}</div>
        </div>
      </Show>

      <Show when={summary().length > 0}>
        <div data-slot="permission-row">
          <span data-slot="permission-spacer" aria-hidden="true" />
          <div data-slot="permission-hint">
            <For each={summary()}>{(line) => <div>{line}</div>}</For>
          </div>
        </div>
      </Show>

      <Show when={props.request.resources.length > 0}>
        <div data-slot="permission-row">
          <span data-slot="permission-spacer" aria-hidden="true" />
          <div data-slot="permission-patterns">
            <For each={props.request.resources}>
              {(pattern) => <code class="text-12-regular text-text-base break-all">{pattern}</code>}
            </For>
          </div>
        </div>
      </Show>
    </DockPrompt>
  )
}
