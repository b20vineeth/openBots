import { useDialog } from "@openbots/ui/context/dialog"
import { Tooltip } from "@openbots/ui/tooltip"
import { Icon } from "@openbots/ui/icon"
import { Show, createMemo, createSignal } from "solid-js"
import { Schema } from "effect"
import createPresence from "solid-presence"
import { Composer } from "@/composer/composer"
import { ComposerDropzone } from "@/composer/dropzone"
import type { ComposerModel } from "@/composer/model"
import { PromptGitStatus, PromptWorkspaceSelector } from "@/new-session/workspace/selector"
import {
  PromptProjectAddButton,
  PromptProjectSelector,
  type PromptProjectController,
} from "@/new-session/project/selector"
import { useLanguage } from "@/runtime/i18n/language"
import { useWorkspaceLocation } from "@/workspaces/location"
import { useProviders } from "@/providers/catalog/providers"
import { NEW_SESSION_CONTENT_WIDTH } from "@/new-session/layout"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { Persistence } from "@/runtime/persistence/schema"
import type { NewSessionWorkspaceController } from "./workspace/controller"

const providerTipDismissalDuration = 30 * 24 * 60 * 60 * 1000

export const WorkspaceOnboardingSchema = Persistence.struct({
  used: Schema.Boolean,
})

export const ProviderTipSchema = Persistence.struct({
  dismissedAt: Schema.Finite,
})

export const WorkspaceTipSchema = ProviderTipSchema

export function NewSessionView(props: {
  composer: ComposerModel
  project: PromptProjectController
  workspace: NewSessionWorkspaceController
}) {
  const [onboarding, setOnboarding, , onboardingReady] = persisted(
    Persist.global("workspace-onboarding"),
    WorkspaceOnboardingSchema,
    { used: false },
  )

  const select = (value: string) => {
    props.workspace.selection.set(value)

    if (value !== "main") setOnboarding("used", true)
  }

  const setPromptText = (text: string) => {
    props.composer.onInput(text, [{ type: "text", content: text, start: 0, end: text.length }])
    props.composer.restoreFocus()
  }

  return (
    <div class="@container relative flex flex-col min-h-0 h-full flex-1">
      <div
        data-component="new-session"
        class="relative flex-1 min-h-0 overflow-y-auto rounded-[10px] bg-v2-background-bg-base shadow-[var(--v2-elevation-raised)]"
      >
        {/* Ambient Top Radial Glow from OpenBots Design System */}
        <div class="ob-ambient-glow" />

        <ComposerDropzone
          active={props.composer.state.drag === "active"}
          input={props.composer.model.selection.current()?.capabilities.input}
        />
        <div class="relative z-10 flex min-h-full flex-col items-center justify-center px-6 py-10 pb-14">
          <div class={`${NEW_SESSION_CONTENT_WIDTH} flex flex-col gap-6`}>
            {/* Centered Welcome Experience Banner */}
            <div class="text-center select-none">
              <div class="inline-flex p-2.5 rounded-xl bg-ob-surface-card border border-ob-border-subtle shadow-xs mb-3">
                <Icon name="prompt" class="w-8 h-8 text-ob-primary" />
              </div>
              <h1 class="text-[26px] leading-[32px] font-semibold tracking-tight text-ob-text-primary mb-1">
                Welcome to OpenBots Editor
              </h1>
              <p class="text-[13px] leading-5 text-ob-text-secondary">
                Build, investigate, and automate with AI.
              </p>
            </div>

            {/* Quick Action Bento Grid */}
            <div class="ob-bento-grid">
              <button
                type="button"
                data-action="quick-new-session"
                onClick={() => props.composer.restoreFocus()}
                class="ob-bento-card group"
              >
                <div class="flex items-center justify-between w-full mb-2">
                  <div class="ob-bento-icon">
                    <Icon name="plus" class="w-4 h-4" />
                  </div>
                  <span class="ob-bento-shortcut">⌘N</span>
                </div>
                <div>
                  <div class="ob-bento-title">New Session</div>
                  <div class="ob-bento-desc">Start a chat.</div>
                </div>
              </button>

              <button
                type="button"
                data-action="quick-deep-research"
                onClick={() => setPromptText("Conduct a deep research on: ")}
                class="ob-bento-card group"
              >
                <div class="flex items-center justify-between w-full mb-2">
                  <div class="ob-bento-icon">
                    <Icon name="magnifying-glass" class="w-4 h-4" />
                  </div>
                  <span class="ob-bento-shortcut">⌘R</span>
                </div>
                <div>
                  <div class="ob-bento-title">Deep Research</div>
                  <div class="ob-bento-desc">Multi-agent investigation.</div>
                </div>
              </button>

              <button
                type="button"
                data-action="quick-browser-agent"
                onClick={() => setPromptText("Automate browser task: ")}
                class="ob-bento-card group"
              >
                <div class="flex items-center justify-between w-full mb-2">
                  <div class="ob-bento-icon">
                    <Icon name="globe" class="w-4 h-4" />
                  </div>
                  <span class="ob-bento-shortcut">⌘B</span>
                </div>
                <div>
                  <div class="ob-bento-title">Browser Agent</div>
                  <div class="ob-bento-desc">Automate web tasks.</div>
                </div>
              </button>

              <button
                type="button"
                data-action="quick-analyze-files"
                onClick={() => setPromptText("Analyze files: ")}
                class="ob-bento-card group"
              >
                <div class="flex items-center justify-between w-full mb-2">
                  <div class="ob-bento-icon">
                    <Icon name="code" class="w-4 h-4" />
                  </div>
                  <span class="ob-bento-shortcut">⌘F</span>
                </div>
                <div>
                  <div class="ob-bento-title">Analyze Files</div>
                  <div class="ob-bento-desc">Logs, code, documents.</div>
                </div>
              </button>
            </div>

            <div class="flex flex-col gap-4" data-slot="welcome-lower">
              <div class="ob-composer-container">
                <Composer model={props.composer} />
              </div>

              {/* Quick Suggestion Chips */}
              <div data-slot="suggested-prompts" class="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  data-suggested-prompt="explain-code"
                  onClick={() => setPromptText("Explain this code in detail and suggest improvements:")}
                  class="ob-chip"
                >
                  Explain this code
                </button>
                <button
                  type="button"
                  data-suggested-prompt="analyze-logs"
                  onClick={() => setPromptText("Analyze these application logs and find the root cause:")}
                  class="ob-chip"
                >
                  Analyze these logs
                </button>
                <button
                  type="button"
                  data-suggested-prompt="summarize-file"
                  onClick={() => setPromptText("Summarize the structure and key exports of this file:")}
                  class="ob-chip"
                >
                  Summarize this file
                </button>
                <button
                  type="button"
                  data-suggested-prompt="find-issues"
                  onClick={() => setPromptText("Find potential bugs, edge cases, and performance issues:")}
                  class="ob-chip"
                >
                  Find and fix issues
                </button>
              </div>

              <Show when={props.project.empty()}>
                <PromptProjectAddButton controller={props.project} />
              </Show>
              <Show when={props.project.selected()}>
                <div class="flex min-h-7 min-w-0 flex-row flex-wrap items-center justify-center gap-0 text-v2-text-text-faint">
                  <PromptProjectSelector controller={props.project} placement="bottom" />
                  <Show
                    when={props.workspace.bar.visible()}
                    fallback={
                      <PromptGitStatus
                        branch={props.workspace.bar.branch()}
                        noGit={!props.workspace.project.git()}
                        class="ms-1"
                      />
                    }
                  >
                    <PromptWorkspaceSelector
                      value={props.workspace.selection.value()}
                      projectRoot={props.workspace.project.root()}
                      workspaces={props.workspace.project.workspaces()}
                      branches={props.workspace.project.branches()}
                      branch={props.workspace.bar.branch()}
                      onboarding={onboardingReady() && !onboarding.used}
                      onChange={select}
                      onCreate={props.workspace.selection.create}
                      onSearch={props.workspace.project.searchBranches}
                      onDone={props.composer.restoreFocus}
                    />
                  </Show>
                </div>
              </Show>
            </div>
          </div>
        </div>
        <NewSessionTips
          selection={props.composer.model.selection}
          onDone={props.composer.restoreFocus}
          workspaceEligible={
            !!props.project.selected() &&
            props.workspace.bar.visible() &&
            props.workspace.selection.value() !== "create" &&
            props.workspace.project.managed() === 0
          }
          onWorkspace={() => select("create")}
        />
      </div>
    </div>
  )
}

function NewSessionTips(props: {
  selection: ComposerModel["model"]["selection"]
  onDone: () => void
  workspaceEligible: boolean
  onWorkspace: () => void
}) {
  const language = useLanguage()
  const dialog = useDialog()
  const sdk = useWorkspaceLocation()
  const providers = useProviders(() => sdk().directory)

  const [providerState, setProviderState, , providerReady] = persisted(
    Persist.global("new-session.provider-tip"),
    ProviderTipSchema,
    { dismissedAt: 0 },
  )

  const [workspaceState, setWorkspaceState, , workspaceReady] = persisted(
    Persist.global("new-session.workspace-tip"),
    WorkspaceTipSchema,
    { dismissedAt: 0 },
  )

  const workspaceVisible = createMemo(
    () =>
      props.workspaceEligible &&
      workspaceReady() &&
      Date.now() - workspaceState.dismissedAt >= providerTipDismissalDuration,
  )

  const providerVisible = createMemo(
    () =>
      providerReady() &&
      providers.anyConnection() === false &&
      Date.now() - providerState.dismissedAt >= providerTipDismissalDuration,
  )

  const tip = createMemo<"workspace" | "provider" | undefined>(() => {
    if (providerVisible()) return "provider"

    if (workspaceVisible()) return "workspace"
  })

  const displayed = createMemo<"workspace" | "provider" | undefined>((previous) => tip() ?? previous)
  const [ref, setRef] = createSignal<HTMLDivElement>()

  const presence = createPresence({
    show: () => tip() !== undefined,
    element: () => ref() ?? null,
  })

  const open = () => {
    const current = tip()

    if (!current) return

    if (current === "workspace") {
      setWorkspaceState("dismissedAt", Date.now())
      props.onWorkspace()

      return
    }

    void import("@/providers/connect/dialog").then(({ DialogConnectProvider }) => {
      void dialog.show(() => (
        <DialogConnectProvider directory={sdk().directory} selection={props.selection} onDone={props.onDone} />
      ))
    })
  }

  const dismiss = () => {
    const current = tip()

    if (!current) return

    if (current === "workspace") {
      setWorkspaceState("dismissedAt", Date.now())

      return
    }

    setProviderState("dismissedAt", Date.now())
  }

  return (
    <Show when={presence.present()}>
      <div class="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-10">
        <div
          ref={setRef}
          data-component="new-session-tip"
          data-visible={tip() !== undefined}
          class="group/new-session-tip pointer-events-auto relative flex h-6 max-w-full items-center transition-[opacity,transform] duration-[250ms] ease-[cubic-bezier(0.215,0.61,0.355,1)] motion-reduce:transition-none"
          classList={{ "data-[visible=false]:animate-out fade-out slide-out-to-bottom-4": true }}
        >
          <button
            type="button"
            class="flex h-6 min-w-0 items-center rounded-[4px] pl-1.5 text-[13px] leading-text-compact tracking-[-0.04px] text-v2-text-text-faint transition-[background-color,color] duration-150 ease-in-out hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-text-text-muted focus-visible:bg-v2-overlay-simple-overlay-hover focus-visible:text-v2-text-text-muted focus-visible:outline-none"
            onClick={open}
          >
            <span class="truncate">
              {language.t(displayed() === "workspace" ? "home.workspaceTip" : "home.providerTip")}
            </span>
            <span class="flex size-6 shrink-0 items-center justify-center" aria-hidden="true">
              <Icon name="chevron-down" size="small" class="-rotate-90" />
            </span>
          </button>
          <Tooltip
            class="hover-reveal absolute left-full top-0 flex h-6 w-7 items-center justify-end delay-0 duration-0 group-hover/new-session-tip:delay-[250ms] group-hover/new-session-tip:duration-150 group-hover/new-session-tip:opacity-100 focus-within:delay-0 focus-within:duration-0 focus-within:opacity-100"
            placement="top"
            openDelay={1000}
            value={language.t("common.dismiss")}
          >
            <button
              type="button"
              class="flex size-6 items-center justify-center rounded-[4px] text-v2-icon-icon-muted transition-[background-color,color] duration-150 ease-in-out hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-icon-icon-base focus-visible:bg-v2-overlay-simple-overlay-hover focus-visible:text-v2-icon-icon-base focus-visible:outline-none"
              aria-label={language.t("common.dismiss")}
              onClick={dismiss}
            >
              <Icon name="xmark-small" />
            </button>
          </Tooltip>
        </div>
      </div>
    </Show>
  )
}
