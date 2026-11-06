import { Button } from "@openbots/ui/button"
import { BrandLockup } from "@openbots/ui/brand"
import { GlobalDialog } from "@openbots/ui/global-dialog"
import { SettingsTextInput, useLanguage } from "@openbots/app/desktop"
import { preferredNameSchema } from "@openbots/app/settings/preferred-name"
import { Result, Schema } from "effect"
import { createMemo, createSignal, Show } from "solid-js"
import type { WelcomeSubmissionResult } from "./welcome"

const nameID = "onboarding-welcome-name"

const errorID = "onboarding-welcome-name-error"

const privacyID = "onboarding-welcome-privacy"

/**
 * Mandatory first-launch welcome. It cannot be dismissed: the only way past it is a saved name, which the parent
 * submits before completing first launch. GlobalDialog supplies the modal, focus trap and aria wiring.
 *
 * After a workspace failure the profile and completion flag already succeeded, so the dialog switches to a retry of
 * workspace initialization and locks the field instead of submitting the name a second time.
 */
export function OnboardingWelcomeDialog(props: {
  open: boolean
  initialName?: string
  submit(name: string): Promise<WelcomeSubmissionResult>
  retry?(): Promise<boolean>
}) {
  const language = useLanguage()
  const [draft, setDraft] = createSignal(props.initialName ?? "")
  const [error, setError] = createSignal<string>()
  const [submitting, setSubmitting] = createSignal(false)
  const [retrying, setRetrying] = createSignal(false)

  const valid = createMemo(() => Result.isSuccess(Schema.decodeUnknownResult(preferredNameSchema)(draft())))

  const canSubmit = () => valid() && !submitting()

  async function submit() {
    if (!canSubmit()) return

    setSubmitting(true)

    setError(undefined)

    try {
      if (retrying()) {
        if (await props.retry?.()) return

        return setError(language.t("onboarding.welcome.workspaceFailed"))
      }

      const result = await props.submit(draft())

      if (result.type === "invalid") return setError(result.message)

      if (result.type === "save-failed") return setError(language.t("onboarding.welcome.saveFailed"))

      if (result.type === "finish-failed") return setError(language.t("onboarding.welcome.finishFailed"))

      if (result.type === "workspace-failed") {
        setRetrying(true)

        return setError(language.t("onboarding.welcome.workspaceFailed"))
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <GlobalDialog
      open={props.open}
      variant="form"
      size="small"
      dismissible={false}
      icon={<BrandLockup variant="icon" imageClass="size-10" label="" />}
      title={language.t("onboarding.welcome.title")}
      description={language.t("onboarding.welcome.description")}
      footer={
        <Button
          variant="contrast"
          data-action="onboarding-welcome-continue"
          disabled={!canSubmit()}
          loading={submitting()}
          onClick={() => void submit()}
        >
          {language.t(retrying() ? "onboarding.welcome.retry" : "onboarding.welcome.continue")}
        </Button>
      }
    >
      <div class="flex w-full flex-col gap-2">
        <Show when={submitting()}>
          <span role="status" class="sr-only">
            {language.t("onboarding.welcome.saving")}
          </span>
        </Show>
        <label for={nameID} class="text-[13px] font-[530] leading-5 text-v2-text-text-base">
          {language.t("onboarding.welcome.name.label")}
        </label>
        <SettingsTextInput
          id={nameID}
          data-action="onboarding-welcome-name"
          autofocus
          type="text"
          value={draft()}
          disabled={retrying()}
          placeholder={language.t("onboarding.welcome.name.placeholder")}
          autocomplete="name"
          autocapitalize="off"
          autocorrect="off"
          spellcheck={false}
          error={!!error()}
          aria-invalid={error() ? true : undefined}
          aria-describedby={error() ? `${privacyID} ${errorID}` : privacyID}
          onInput={(event) => {
            setDraft(event.currentTarget.value)

            if (error()) setError(undefined)
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return
            event.preventDefault()
            void submit()
          }}
        />
        <Show when={error()}>
          {(message) => (
            <p id={errorID} role="alert" class="text-[12px] leading-4 break-words text-v2-state-fg-danger">
              {message()}
            </p>
          )}
        </Show>
      </div>
      <p id={privacyID} class="mt-4 text-[12px] leading-4 text-v2-text-text-muted">
        {language.t("onboarding.welcome.privacy")}
      </p>
    </GlobalDialog>
  )
}
