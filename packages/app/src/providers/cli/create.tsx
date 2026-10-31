import { Button } from "@openbots/ui/button"
import { useDialog } from "@openbots/ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@openbots/ui/dialog"
import { Icon } from "@openbots/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import { type Component, createMemo, createSignal, Show } from "solid-js"
import { createStore } from "solid-js/store"
import type { CliProviders } from "./state"
import "./cli.css"

const ID_PATTERN = /^[a-z][a-z0-9-]{1,40}$/

/** Splits a command-line field into an argument array; OpenBots never runs the raw string. */
const args = (value: string) => value.trim().split(/\s+/).filter(Boolean)

/** Environment configuration is names only, so a comma-separated list is enough. */
const names = (value: string) =>
  value
    .split(/[\s,]+/)
    .map((name) => name.trim())
    .filter(Boolean)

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
    args: "",
    loginArgs: "",
    statusArgs: "",
    environment: "",
    documentation: "",
    approved: false,
    advanced: false,
    saving: false,
    submitted: false,
    touched: { name: false, id: false, executable: false },
    error: undefined as string | undefined,
  })
  const [idEdited, setIdEdited] = createSignal(false)

  const id = () => state.id.trim()

  const errors = createMemo(() => ({
    name: state.name.trim() ? undefined : language.t("cli.custom.error.name"),
    id: !ID_PATTERN.test(id())
      ? language.t("cli.custom.error.id")
      : props.cli.items().some((item) => item.id === id())
        ? language.t("cli.custom.error.exists")
        : undefined,
    executable: executableError(state.executable, language.t),
  }))

  // A field that already holds content reports a mistake immediately; an empty required field
  // waits for blur or submit, so opening the dialog and pressing Tab does not paint it red.
  const visible = (field: keyof ReturnType<typeof errors>) => {
    if (state.submitted || state.touched[field]) return true
    return (state[field] ?? "").trim() !== ""
  }

  const valid = () => Object.values(errors()).every((error) => !error) && state.approved

  /** Shows a failure where the user can see it, even when the form is scrolled away from the alert. */
  const fail = (message: string) => {
    setState("error", message)
    requestAnimationFrame(() => document.querySelector(".cli-create .cli-alert")?.scrollIntoView({ block: "nearest" }))
  }

  const save = async () => {
    if (state.saving) return
    setState({ submitted: true, error: undefined })
    const current = errors()
    // Approval is the only thing that lets the server run a custom provider, so a form submitted
    // without it would create an inert provider.
    if (current.name) return fail(current.name)
    if (current.id || current.executable) return
    if (!state.approved) return fail(language.t("cli.custom.approve.required"))

    setState("saving", true)
    const result = await props.cli
      .configure(id(), {
        name: state.name.trim(),
        executable: state.executable.trim(),
        chatArgs: args(state.args),
        loginArgs: args(state.loginArgs),
        statusArgs: args(state.statusArgs),
        environment: names(state.environment),
        documentation: state.documentation.trim() || undefined,
        approve: true,
      })
      .then((info) => ({ ok: true as const, info }))
      .catch((error: unknown) => ({ ok: false as const, error }))

    setState("saving", false)
    if (!result.ok) return fail(formatServerError(result.error, language.t, language.t("cli.custom.error.save")))

    showToast({
      variant: "success",
      icon: "circle-check",
      title: language.t("cli.custom.saved", { provider: result.info.name }),
    })
    dialog.close()
  }

  const describedBy = (key: "name" | "id" | "executable") =>
    `cli-create-${key}-hint ${visible(key) && errors()[key] ? `cli-create-${key}-error` : ""}`.trim()

  return (
    <Dialog
      size="large"
      variant="settings"
      containerClass="cli-create"
      class="cli-create-content"
      preventBackdropDismiss={state.saving}
    >
      <DialogHeader closeLabel={language.t("common.close")}>
        <div class="cli-create-heading">
          <span class="cli-create-icon" aria-hidden="true">
            <Icon name="terminal" size="large" />
          </span>
          <DialogTitleGroup title={language.t("cli.custom.title")} description={language.t("cli.custom.description")} />
        </div>
      </DialogHeader>
      <DialogBody class="cli-create-body">
        <form
          id="cli-create-form"
          class="cli-create-form"
          aria-busy={state.saving}
          // While the provider is being registered, Escape must not discard the in-flight request.
          data-owns-escape={state.saving ? "" : undefined}
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <div class="cli-create-field">
            <label class="cli-create-label" for="cli-create-name-input">
              {language.t("cli.custom.name")}
            </label>
            <input
              autofocus
              id="cli-create-name-input"
              class="cli-create-input"
              value={state.name}
              placeholder={language.t("cli.custom.name.placeholder")}
              aria-describedby={describedBy("name")}
              aria-invalid={visible("name") && errors().name ? "true" : undefined}
              onInput={(event) => {
                setState("name", event.currentTarget.value)
                if (!idEdited()) setState("id", suggestID(event.currentTarget.value))
              }}
              onBlur={() => setState("touched", "name", true)}
            />
            <span id="cli-create-name-hint" class="cli-create-hint">
              {language.t("cli.custom.name.hint")}
            </span>
            <Show when={visible("name") && errors().name}>
              {(error) => (
                <span id="cli-create-name-error" class="cli-create-error" role="alert">
                  {error()}
                </span>
              )}
            </Show>
          </div>

          <div class="cli-create-field">
            <label class="cli-create-label" for="cli-create-id-input">
              {language.t("cli.custom.id")}
            </label>
            <input
              id="cli-create-id-input"
              class="cli-create-input cli-create-mono"
              value={state.id}
              placeholder={language.t("cli.custom.id.placeholder")}
              spellcheck={false}
              aria-describedby={describedBy("id")}
              aria-invalid={visible("id") && errors().id ? "true" : undefined}
              onInput={(event) => {
                setIdEdited(true)
                setState("id", event.currentTarget.value)
              }}
              onBlur={() => setState("touched", "id", true)}
            />
            <span id="cli-create-id-hint" class="cli-create-hint">
              {language.t("cli.custom.id.hint")}
            </span>
            <Show when={visible("id") && errors().id}>
              {(error) => (
                <span id="cli-create-id-error" class="cli-create-error" role="alert">
                  {error()}
                </span>
              )}
            </Show>
          </div>

          <div class="cli-create-field">
            <label class="cli-create-label" for="cli-create-executable-input">
              {language.t("cli.custom.executable")}
            </label>
            <div class="cli-create-row">
              <input
                id="cli-create-executable-input"
                class="cli-create-input cli-create-mono"
                value={state.executable}
                placeholder={language.t("cli.executable.placeholder")}
                spellcheck={false}
                aria-describedby={describedBy("executable")}
                aria-invalid={visible("executable") && errors().executable ? "true" : undefined}
                onInput={(event) => setState("executable", event.currentTarget.value)}
                onBlur={() => setState("touched", "executable", true)}
              />
              <Show when={platform.pickExecutable}>
                <Button
                  type="button"
                  variant="outline"
                  icon="folder"
                  disabled={state.saving}
                  onClick={() => {
                    const picker = platform.pickExecutable
                    if (!picker) return
                    void picker({ title: language.t("cli.executable.browse") }).then((path) => {
                      if (!path) return
                      setState({ executable: path, touched: { ...state.touched, executable: true } })
                    })
                  }}
                >
                  {language.t("cli.executable.browse")}
                </Button>
              </Show>
            </div>
            <span id="cli-create-executable-hint" class="cli-create-hint">
              {language.t("cli.custom.executable.hint")} {language.t("cli.custom.executable.example")}
            </span>
            <Show when={visible("executable") && errors().executable}>
              {(error) => (
                <span id="cli-create-executable-error" class="cli-create-error" role="alert">
                  {error()}
                </span>
              )}
            </Show>
          </div>

          <div class="cli-create-field">
            <label class="cli-create-label" for="cli-create-args-input">
              {language.t("cli.custom.args")}
            </label>
            <textarea
              id="cli-create-args-input"
              class="cli-create-input cli-create-mono cli-create-textarea"
              rows={2}
              value={state.args}
              placeholder={language.t("cli.custom.args.placeholder")}
              spellcheck={false}
              aria-describedby="cli-create-args-hint"
              onInput={(event) => setState("args", event.currentTarget.value)}
            />
            <span id="cli-create-args-hint" class="cli-create-hint">
              {language.t("cli.custom.args.hint")}
            </span>
          </div>

          <div class="cli-create-advanced-section">
            <button
              type="button"
              class="cli-create-advanced-toggle"
              aria-expanded={state.advanced}
              aria-controls="cli-create-advanced"
              onClick={() => setState("advanced", !state.advanced)}
            >
              <Icon
                name="chevron-down"
                size="small"
                class="cli-create-chevron"
                data-expanded={state.advanced ? "true" : "false"}
              />
              <span>{language.t("cli.custom.advanced")}</span>
            </button>
            <span class="cli-create-hint">{language.t("cli.custom.advanced.hint")}</span>
            <Show when={state.advanced}>
              <div id="cli-create-advanced" class="cli-create-advanced">
                <div class="cli-create-field">
                  <label class="cli-create-label" for="cli-create-login-input">
                    {language.t("cli.custom.loginArgs")}
                  </label>
                  <input
                    id="cli-create-login-input"
                    class="cli-create-input cli-create-mono"
                    value={state.loginArgs}
                    placeholder="auth login"
                    spellcheck={false}
                    aria-describedby="cli-create-login-hint"
                    onInput={(event) => setState("loginArgs", event.currentTarget.value)}
                  />
                  <span id="cli-create-login-hint" class="cli-create-hint">
                    {language.t("cli.custom.loginArgs.hint")}
                  </span>
                </div>
                <div class="cli-create-field">
                  <label class="cli-create-label" for="cli-create-status-input">
                    {language.t("cli.custom.statusArgs")}
                  </label>
                  <input
                    id="cli-create-status-input"
                    class="cli-create-input cli-create-mono"
                    value={state.statusArgs}
                    placeholder="auth status"
                    spellcheck={false}
                    aria-describedby="cli-create-status-hint"
                    onInput={(event) => setState("statusArgs", event.currentTarget.value)}
                  />
                  <span id="cli-create-status-hint" class="cli-create-hint">
                    {language.t("cli.custom.statusArgs.hint")}
                  </span>
                </div>
                <div class="cli-create-field">
                  <label class="cli-create-label" for="cli-create-environment-input">
                    {language.t("cli.custom.environment")}
                  </label>
                  <input
                    id="cli-create-environment-input"
                    class="cli-create-input cli-create-mono"
                    value={state.environment}
                    placeholder={language.t("cli.custom.environment.placeholder")}
                    spellcheck={false}
                    aria-describedby="cli-create-environment-hint"
                    onInput={(event) => setState("environment", event.currentTarget.value)}
                  />
                  <span id="cli-create-environment-hint" class="cli-create-hint">
                    {language.t("cli.custom.environment.hint")}
                  </span>
                </div>
                <div class="cli-create-field">
                  <label class="cli-create-label" for="cli-create-documentation-input">
                    {language.t("cli.custom.documentation")}
                  </label>
                  <input
                    id="cli-create-documentation-input"
                    class="cli-create-input cli-create-mono"
                    value={state.documentation}
                    placeholder={language.t("cli.custom.documentation.placeholder")}
                    spellcheck={false}
                    aria-describedby="cli-create-documentation-hint"
                    onInput={(event) => setState("documentation", event.currentTarget.value)}
                  />
                  <span id="cli-create-documentation-hint" class="cli-create-hint">
                    {language.t("cli.custom.documentation.hint")}
                  </span>
                </div>
                <p class="cli-create-note">
                  <Icon name="shield" size="small" />
                  <span>{language.t("cli.custom.runtime")}</span>
                </p>
              </div>
            </Show>
          </div>

          <div class="cli-create-trust">
            <label class="cli-create-approval">
              <input
                type="checkbox"
                checked={state.approved}
                onChange={(event) => setState("approved", event.currentTarget.checked)}
              />
              <span>{language.t("cli.custom.approve")}</span>
            </label>
            <span class="cli-create-hint">{language.t("cli.custom.approve.hint")}</span>
          </div>

          <Show when={state.error}>
            {(error) => (
              <p class="cli-alert" role="alert">
                <Icon name="alert-circle" size="small" />
                <span>{error()}</span>
              </p>
            )}
          </Show>
        </form>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={state.saving} onClick={() => dialog.close()}>
          {language.t("common.cancel")}
        </Button>
        <Button type="submit" form="cli-create-form" variant="contrast" disabled={!valid() || state.saving}>
          {state.saving ? language.t("cli.custom.adding") : language.t("cli.custom.create")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

/** Suggests a provider id from the display name until the id field is edited by hand. */
export function suggestID(name: string) {
  const slug = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+/, "")

  if (!slug) return ""
  // The API requires an id that starts with a letter, so a leading digit is prefixed rather than cut.
  return (/^[a-z]/.test(slug) ? slug : `cli-${slug}`).slice(0, 41).replace(/-+$/, "")
}

/**
 * Local shape check for the executable field. It never runs the program: the server performs the
 * authoritative check (absolute path, existing file, or PATH lookup) and reports its own message.
 */
function executableError(value: string, t: (key: "cli.custom.error.executable" | "cli.custom.error.executableFormat") => string) {
  const command = value.trim()
  if (!command) return t("cli.custom.error.executable")
  // Quotes would only matter to a shell, and OpenBots never passes this through one.
  if (/^["']|["']$/.test(command)) return t("cli.custom.error.executableFormat")
  if (/[;&|<>`\r\n]/.test(command)) return t("cli.custom.error.executableFormat")
  return undefined
}
