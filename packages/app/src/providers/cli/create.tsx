import { Button } from "@openbots/ui/button"
import { useDialog } from "@openbots/ui/context/dialog"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@openbots/ui/dialog"
import { Icon } from "@openbots/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import { type Component, Show } from "solid-js"
import { createStore } from "solid-js/store"
import type { CliProviders } from "./state"
import "./cli.css"

const ID_PATTERN = /^[a-z][a-z0-9-]{1,40}$/

/** Splits a command-line field into an argument array; OpenBots never runs the raw string. */
const args = (value: string) => value.trim().split(/\s+/).filter(Boolean)

/**
 * Registers a provider OpenBots has no adapter for. The executable, login command, and status
 * command are stored as data and spawned without a shell, so the same form works for any CLI.
 */
export const DialogCliCreate: Component<{ cli: CliProviders }> = (props) => {
  const language = useLanguage()
  const platform = usePlatform()
  const dialog = useDialog()
  const [state, setState] = createStore({
    name: "",
    id: "",
    executable: "",
    loginArgs: "",
    statusArgs: "",
    approved: false,
    error: undefined as string | undefined,
    saving: false,
  })

  const save = async () => {
    if (state.saving) return
    const id = state.id.trim()
    if (!state.name.trim()) return setState("error", language.t("cli.custom.error.name"))
    if (!ID_PATTERN.test(id)) return setState("error", language.t("cli.custom.error.id"))
    if (props.cli.items().some((item) => item.id === id)) return setState("error", language.t("cli.custom.error.exists"))
    // Approval is the only thing that lets the server run a custom provider, so a form submitted
    // without it would create an inert provider.
    if (!state.approved) return setState("error", language.t("cli.custom.approve.required"))

    setState({ saving: true, error: undefined })
    const result = await props.cli
      .configure(id, {
        name: state.name.trim(),
        executable: state.executable.trim(),
        loginArgs: args(state.loginArgs),
        statusArgs: args(state.statusArgs),
        approve: true,
      })
      .then((info) => ({ ok: true as const, info }))
      .catch((error: unknown) => ({ ok: false as const, error }))

    setState("saving", false)
    if (!result.ok) return setState("error", formatServerError(result.error, language.t, language.t("cli.custom.error.save")))

    showToast({
      variant: "success",
      icon: "circle-check",
      title: language.t("cli.custom.saved", { provider: result.info.name }),
    })
    dialog.close()
  }

  const label = (text: string) => <span class="cli-field-label">{text}</span>

  return (
    <Dialog size="normal" variant="settings" class="cli-dialog">
      <DialogHeader closeLabel={language.t("common.close")}>
        <DialogTitleGroup title={language.t("cli.custom.title")} description={language.t("cli.custom.description")} />
      </DialogHeader>
      <DialogBody class="cli-dialog-body">
        <p class="cli-security">
          <Icon name="shield-alert" size="small" />
          <span>{language.t("cli.custom.warning")}</span>
        </p>

        <div class="cli-fields">
          <label class="cli-field">
            {label(language.t("cli.custom.name"))}
            <input
              class="cli-input"
              value={state.name}
              placeholder={language.t("cli.custom.name.placeholder")}
              onInput={(event) => setState("name", event.currentTarget.value)}
            />
          </label>
          <label class="cli-field">
            {label(language.t("cli.custom.id"))}
            <input
              class="cli-input"
              value={state.id}
              placeholder="my-agent"
              onInput={(event) => setState("id", event.currentTarget.value)}
            />
            <span class="cli-field-hint">{language.t("cli.custom.id.hint")}</span>
          </label>
          <label class="cli-field">
            {label(language.t("cli.custom.executable"))}
            <div class="cli-executable-row">
              <input
                class="cli-input"
                value={state.executable}
                placeholder={language.t("cli.executable.placeholder")}
                onInput={(event) => setState("executable", event.currentTarget.value)}
              />
              <Show when={platform.pickExecutable}>
                <Button
                  variant="outline"
                  icon="folder-open"
                  onClick={() => {
                    const picker = platform.pickExecutable
                    if (!picker) return
                    void picker({ title: language.t("cli.executable.browse") }).then((path) => {
                      if (path) setState("executable", path)
                    })
                  }}
                >
                  {language.t("cli.executable.browse")}
                </Button>
              </Show>
            </div>
            <span class="cli-field-hint">{language.t("cli.executable.help")}</span>
          </label>
          <label class="cli-field">
            {label(language.t("cli.custom.loginArgs"))}
            <input
              class="cli-input"
              value={state.loginArgs}
              placeholder="auth login"
              onInput={(event) => setState("loginArgs", event.currentTarget.value)}
            />
          </label>
          <label class="cli-field">
            {label(language.t("cli.custom.statusArgs"))}
            <input
              class="cli-input"
              value={state.statusArgs}
              placeholder="auth status"
              onInput={(event) => setState("statusArgs", event.currentTarget.value)}
            />
            <span class="cli-field-hint">{language.t("cli.custom.statusArgs.hint")}</span>
          </label>
        </div>

        <label class="cli-approval" data-component="cli-custom-approval">
          <input
            type="checkbox"
            checked={state.approved}
            onChange={(event) => setState("approved", event.currentTarget.checked)}
          />
          <span class="cli-field-label">{language.t("cli.custom.approve")}</span>
        </label>
        <span class="cli-field-hint">{language.t("cli.custom.approve.hint")}</span>

        <Show when={state.error}>
          {(error) => (
            <p class="cli-alert" role="alert">
              <Icon name="alert-circle" size="small" />
              <span>{error()}</span>
            </p>
          )}
        </Show>

        <div class="cli-actions">
          <Button variant="ghost-muted" onClick={() => dialog.close()}>
            {language.t("common.cancel")}
          </Button>
          <Button
            variant="contrast"
            disabled={state.saving || !state.approved}
            onClick={() => void save()}
          >
            {language.t("cli.custom.create")}
          </Button>
        </div>
      </DialogBody>
    </Dialog>
  )
}
