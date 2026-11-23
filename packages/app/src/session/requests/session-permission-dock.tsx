import { Option, Schema } from "effect"
import type { PermissionRequest } from "@openbots/client/promise"
import { Button } from "@openbots/ui/button"
import { Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { InlinePermissionCardView } from "./inline-permission-card"
import { permissionCardModel } from "./permission-card-model"

export function SessionPermissionDock(props: {
  request: PermissionRequest
  /** The child agent that asked, when the request comes from a subagent of this conversation. */
  agent?: { readonly agent?: string; readonly title?: string }
  responding: boolean
  onDecide: (response: "once" | "always" | "reject") => void
  /** Ends the turn this request belongs to. A pending request replaces the composer, so without this
   * the panel is the only control and the request must be answered to leave it. */
  onStop?: () => void
}) {
  const language = useLanguage()
  const translate = (key: string) => language.t(key as Parameters<typeof language.t>[0])

  const toolDescription = () => {
    const key = `settings.permissions.tool.${props.request.action}.description`
    const value = translate(key)

    if (value === key) return ""

    return value
  }

  // Actions that carry their own explanation (a protected path, an uncommitted
  // file) ship the lines with the request instead of a per-action translation.
  const summary = () =>
    Schema.decodeUnknownOption(Schema.Array(Schema.String))(props.request.metadata?.summary).pipe(
      Option.getOrElse((): ReadonlyArray<string> => []),
    )

  const notes = () => {
    const agent = props.agent
    const requester =
      agent === undefined
        ? undefined
        : agent.title
          ? language.t("session.permission.requester", {
              agent: agent.agent ?? language.t("ui.tool.agent.default"),
              task: agent.title,
            })
          : language.t("session.permission.requesterOnly", {
              agent: agent.agent ?? language.t("ui.tool.agent.default"),
            })

    return [requester, toolDescription(), ...summary()].filter(
      (value): value is string => value !== undefined && value !== "",
    )
  }

  return (
    <div data-component="dock-prompt" data-kind="permission">
      <div data-slot="permission-body">
        <InlinePermissionCardView
          model={permissionCardModel(props.request, {}, { notes: notes() })}
          status="pending"
          deciding={props.responding}
          t={translate}
          onDecide={(decision) => {
            if (decision === "allow") props.onDecide("once")
            else if (decision === "always") props.onDecide("always")
            else props.onDecide("reject")
          }}
        />
      </div>
      <Show when={props.onStop !== undefined}>
        <div data-slot="permission-stop" class="mt-2 flex justify-end">
          <Button variant="outline" onClick={() => props.onStop?.()}>
            {translate("ui.promptInput.stop")}
          </Button>
        </div>
      </Show>
    </div>
  )
}
