import { Show, type JSX } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { MultiAgentPanel } from "@/session/multi-agent/multi-agent-panel"
import { SessionElicitationDock } from "@/session/requests/session-elicitation-dock"
import { SessionPermissionDock } from "@/session/requests/session-permission-dock"
import { SessionQuestionDock } from "@/session/requests/session-question-dock"
import { SessionRequirementDock } from "@/session/requests/session-requirement-dock"
import { SessionWebSearchDock } from "@/session/requests/session-websearch-dock"
import type { SessionComposerRegionController } from "./session-composer-region-controller"

type SessionComposerRegionState = Pick<
  SessionComposerRegionController["state"],
  | "questionRequest"
  | "elicitationRequest"
  | "requirement"
  | "websearch"
  | "permissionRequest"
  | "permissionAgent"
  | "permissionResponding"
  | "decide"
  | "blocked"
  | "agents"
>

export type SessionComposerRegionViewController = Pick<
  SessionComposerRegionController,
  | "centered"
  | "onResponseSubmit"
  | "openParent"
  | "stop"
  | "setPromptRef"
  | "setDockRef"
  | "parentID"
  | "child"
  | "showComposer"
  | "openAgent"
> & { state: SessionComposerRegionState }

export function SessionComposerRegion(props: {
  controller: SessionComposerRegionViewController
  composer: JSX.Element
}) {
  const language = useLanguage()
  const controller = props.controller

  return (
    <div
      ref={controller.setDockRef}
      data-component="session-composer-dock"
      class="w-full shrink-0 flex flex-col justify-center items-center pb-3 pointer-events-none bg-v2-background-bg-base"
    >
      <div
        classList={{
          // The conversation column caps at `max-w-session` and insets its rows by 24px, so the dock tracks the
          // same column with the same gutters: its edges land on the card edges at every panel width.
          "w-full min-w-0 px-6 pointer-events-auto md:max-w-session": true,
          "md:mx-auto": controller.centered(),
        }}
      >
        <Show when={!controller.child()}>
          <MultiAgentPanel model={controller.state.agents} onOpenAgent={controller.openAgent} />
        </Show>

        <Show when={controller.state.requirement.pending()}>
          <SessionRequirementDock model={controller.state.requirement} onSubmit={controller.onResponseSubmit} />
        </Show>

        <Show when={controller.state.websearch.request()}>
          <SessionWebSearchDock model={controller.state.websearch} onSubmit={controller.onResponseSubmit} />
        </Show>
        <Show when={controller.state.questionRequest()} keyed>
          {(request) => (
            <div>
              <SessionQuestionDock request={request} onSubmit={controller.onResponseSubmit} />
            </div>
          )}
        </Show>

        <Show when={controller.state.elicitationRequest()} keyed>
          {(request) => (
            <div>
              <SessionElicitationDock request={request} onSubmit={controller.onResponseSubmit} />
            </div>
          )}
        </Show>

        <Show when={controller.state.permissionRequest()} keyed>
          {(request) => (
            <div>
              <SessionPermissionDock
                request={request}
                agent={controller.state.permissionAgent()}
                responding={controller.state.permissionResponding()}
                onDecide={(response) => {
                  controller.onResponseSubmit()
                  controller.state.decide(response)
                }}
                onStop={controller.stop}
              />
            </div>
          )}
        </Show>

        <Show when={controller.showComposer()}>
          <div
            classList={{
              "relative z-[70]": true,
            }}
          >
            <Show when={controller.child()} fallback={<Show when={!controller.state.blocked()}>{props.composer}</Show>}>
              <div
                ref={controller.setPromptRef}
                class="w-full rounded-[12px] border border-border-weak-base bg-background-base p-3 text-16-regular text-text-weak"
              >
                <span>{language.t("session.child.promptDisabled")} </span>
                <Show when={controller.parentID()}>
                  <button
                    type="button"
                    class="text-text-base transition-colors hover:text-text-strong"
                    onClick={controller.openParent}
                  >
                    {language.t("session.child.backToParent")}
                  </button>
                </Show>
              </div>
            </Show>
          </div>
        </Show>
      </div>
    </div>
  )
}
