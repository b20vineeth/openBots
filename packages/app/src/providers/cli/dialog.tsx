import { Button } from "@openbots/ui/button"
import { useDialog } from "@openbots/ui/context/dialog"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@openbots/ui/dialog"
import { Icon } from "@openbots/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
import { ExternalLink } from "@/runtime/platform/external-link"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import { ProviderBrandIcon } from "@/settings/providers/brand-icon"
import { type Component, createSignal, onCleanup, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { statusIconName, statusLabelKey, statusTone, type CliInfo } from "./presentation"
import type { CliProviders } from "./state"
import "./cli.css"

type LoginState = {
  attemptID?: string
  phase: "idle" | "starting" | "waiting" | "complete" | "failed"
  instructions?: string
  url?: string
  message?: string
  error?: string
}

/**
 * Connection dialog for one detected CLI. Detection, version, and authentication come from the
 * server; this component only reflects them and never reads CLI credential files.
 */
export const DialogCliProvider: Component<{
  cli: CliProviders
  info: () => CliInfo | undefined
}> = (props) => {
  const language = useLanguage()
  const dialog = useDialog()
  const sdk = useServerSDK()
  const [state, setState] = createStore<LoginState>({ phase: "idle" })
  const [confirmingRemove, setConfirmingRemove] = createSignal(false)

  let generation = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  const info = () => props.info()
  const status = () => (state.phase === "starting" || state.phase === "waiting" ? "connecting" : info()?.status)

  const stopPolling = () => {
    generation++
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }

  const cancel = async () => {
    const attemptID = state.attemptID
    const cliID = info()?.id
    stopPolling()
    setState({ phase: "idle", attemptID: undefined, instructions: undefined, url: undefined, message: undefined })
    if (!attemptID || !cliID) return
    await sdk.api.cli.login.cancel({ cliID, attemptID }).catch(() => undefined)
  }

  onCleanup(() => {
    const attemptID = state.attemptID
    const cliID = info()?.id
    stopPolling()
    if (!attemptID || !cliID || state.phase === "complete") return
    void sdk.api.cli.login.cancel({ cliID, attemptID }).catch(() => undefined)
  })

  const fail = (error: unknown) => {
    stopPolling()
    setState({
      phase: "failed",
      error: formatServerError(error, language.t, language.t("cli.dialog.failed")),
    })
  }

  const poll = async (attemptID: string, cliID: CliInfo["id"], current: number) => {
    const result = await sdk.api.cli.login
      .status({ cliID, attemptID })
      .then((status) => ({ ok: true as const, status }))
      .catch((error) => ({ ok: false as const, error }))

    if (current !== generation) return

    if (!result.ok) return fail(result.error)

    if (result.status.status === "pending") {
      setState({
        phase: "waiting",
        message: result.status.message ?? state.message,
        url: matchUrl(result.status.message) ?? state.url,
      })
      timer = setTimeout(() => void poll(attemptID, cliID, current), 1_200)
      return
    }

    if (result.status.status === "complete") {
      stopPolling()
      setState({ phase: "complete", message: result.status.message, error: undefined })
      await props.cli.refresh()
      const verified = props.cli.find(info()?.id ?? "codex")?.status === "connected"
      showToast({
        variant: verified ? "success" : "default",
        icon: "circle-check",
        title: language.t(verified ? "cli.dialog.complete" : "cli.dialog.complete.unverified"),
        description: language.t(
          verified ? "cli.dialog.complete.description" : "cli.dialog.complete.unverified.description",
        ),
      })
      return
    }

    stopPolling()
    setState({
      phase: "failed",
      error:
        result.status.status === "expired"
          ? language.t("cli.dialog.expired")
          : (result.status.message ?? language.t("cli.dialog.failed")),
    })
  }

  const start = async () => {
    const cliID = info()?.id
    if (!cliID) return
    const current = ++generation
    setState({ phase: "starting", error: undefined, message: undefined })
    const result = await sdk.api.cli.login
      .start({ cliID })
      .then((attempt) => ({ ok: true as const, attempt }))
      .catch((error) => ({ ok: false as const, error }))

    if (current !== generation) return
    if (!result.ok) return fail(result.error)

    setState({
      phase: "waiting",
      attemptID: result.attempt.attemptID,
      instructions: result.attempt.instructions,
      url: result.attempt.url,
      message: undefined,
    })
    void poll(result.attempt.attemptID, cliID, current)
  }

  const recheck = async () => {
    setState({ error: undefined })
    await props.cli.refresh()
  }

  const remove = async () => {
    const current = info()
    if (!current) return
    setConfirmingRemove(false)
    await props.cli
      .remove(current.id)
      .then(() => {
        showToast({
          variant: "success",
          icon: "circle-check",
          title: language.t("cli.custom.removed", { provider: current.name }),
        })
        dialog.close()
      })
      .catch((error: unknown) =>
        setState("error", formatServerError(error, language.t, language.t("cli.custom.remove.failed"))),
      )
  }

  const approve = async () => {
    const current = info()
    if (!current) return
    setState("error", undefined)
    await props.cli.configure(current.id, { approve: true }).catch((error: unknown) =>
      setState("error", formatServerError(error, language.t, language.t("cli.dialog.approve.failed"))),
    )
  }

  const viewModels = () => {
    const current = info()
    if (!current) return
    void import("./models").then((module) => {
      dialog.show(() => <module.DialogCliModels cliID={current.id} info={info} />)
    })
  }

  return (
    <Dialog size="normal" variant="settings" class="cli-dialog">
      <DialogHeader closeLabel={language.t("common.close")}>
        <div class="cli-dialog-heading">
          <ProviderBrandIcon
            provider={{ id: info()?.providerID ?? "openai", name: info()?.name ?? "" }}
            class="cli-dialog-brand"
          />
          <DialogTitleGroup
            title={language.t("cli.dialog.title", { cli: info()?.name ?? "" })}
            description={language.t("cli.dialog.description")}
          />
        </div>
      </DialogHeader>
      <DialogBody class="cli-dialog-body">
        <Show when={info()} fallback={<p class="cli-dialog-muted">{language.t("common.loading")}</p>}>
          {(current) => (
            <>
              <div
                class="cli-status"
                data-tone={status() ? statusTone(status()!) : "muted"}
                aria-live="polite"
                data-component="cli-connection-status"
              >
                <Icon name={status() ? statusIconName(status()!) : "plug"} size="small" />
                <span>{status() ? language.t(statusLabelKey(status()!)) : ""}</span>
                <Show when={current().version}>
                  <span class="cli-status-version">{current().version}</span>
                </Show>
              </div>

              <dl class="cli-details">
                <div class="cli-detail">
                  <dt>{language.t("cli.dialog.installation")}</dt>
                  <dd>
                    {current().installed
                      ? language.t("cli.dialog.installed")
                      : language.t("cli.status.notInstalled")}
                  </dd>
                </div>
                <div class="cli-detail">
                  <dt>{language.t("cli.dialog.version")}</dt>
                  <dd>{current().version ?? language.t("cli.dialog.version.unknown")}</dd>
                </div>
                <div class="cli-detail">
                  <dt>{language.t("cli.dialog.authentication")}</dt>
                  <dd>
                    {language.t(authLabelKey(current()))}
                    <Show when={current().auth.method}>
                      {(method) => <span class="cli-detail-method">{method()}</span>}
                    </Show>
                  </dd>
                </div>
                <Show when={current().auth.detail}>
                  {(detail) => (
                    <div class="cli-detail">
                      <dt>{language.t("cli.dialog.authentication.detail")}</dt>
                      <dd>{detail()}</dd>
                    </div>
                  )}
                </Show>
                <div class="cli-detail">
                  <dt>{language.t("cli.dialog.chatIntegration")}</dt>
                  {/* Signing in does not make a CLI a chat transport; say so instead of implying it works. */}
                  <dd>{language.t("cli.dialog.chatIntegration.none")}</dd>
                </div>
              </dl>

              <CliExecutableEditor
                info={current()}
                onSave={async (executable) => {
                  setState("error", undefined)
                  await props.cli.configure(current().id, { executable }).catch((error: unknown) => {
                    setState("error", formatServerError(error, language.t, language.t("cli.executable.failed")))
                  })
                }}
              />

              <Show when={current().message ?? state.error}>
                {(message) => (
                  <p class="cli-alert" role="alert" data-component="cli-connection-error">
                    <Icon name="alert-circle" size="small" />
                    <span>{message()}</span>
                  </p>
                )}
              </Show>

              <Show when={!current().installed}>
                <div class="cli-instructions">
                  <p>{language.t("cli.dialog.installGuidance", { cli: current().name })}</p>
                  <ExternalLink href={current().documentation} class="cli-link">
                    {language.t("cli.dialog.documentation")}
                    <Icon name="arrow-up-right" size="small" />
                  </ExternalLink>
                </div>
              </Show>

              <Show when={current().installed && current().login.needsTerminal}>
                <div class="cli-instructions">
                  <p>
                    {language.t("cli.dialog.terminalGuidance", {
                      cli: current().name,
                      command: current().login.command ?? current().executable,
                    })}
                  </p>
                  <code class="cli-command">{current().login.command ?? current().executable}</code>
                </div>
              </Show>

              <Show when={state.phase === "complete"}>
                <p class="cli-success" role="status">
                  <Icon name="check-circle-2" size="small" />
                  <span>
                    {language.t(
                      current().status === "connected"
                        ? "cli.dialog.complete"
                        : "cli.dialog.complete.unverified",
                    )}
                  </span>
                </p>
              </Show>

              <Show when={state.phase === "waiting" || state.phase === "starting"}>
                <div class="cli-instructions" aria-live="polite">
                  <p>{language.t("cli.dialog.waiting")}</p>
                  <Show when={state.instructions}>
                    {(instructions) => <p class="cli-dialog-muted">{instructions()}</p>}
                  </Show>
                  <Show when={state.url}>
                    {(url) => (
                      <ExternalLink href={url()} class="cli-link">
                        {language.t("cli.dialog.openSignIn")}
                        <Icon name="arrow-up-right" size="small" />
                      </ExternalLink>
                    )}
                  </Show>
                  <Show when={!state.url && state.message}>
                    {(message) => <p class="cli-dialog-muted">{message()}</p>}
                  </Show>
                </div>
              </Show>

              <p class="cli-security">
                <Icon name="key-round" size="small" />
                <span>{language.t("cli.dialog.security")}</span>
              </p>

              <Show when={current().custom && !current().approved}>
                <div class="cli-actions" data-component="cli-custom-approval">
                  <span class="cli-dialog-muted">{language.t("cli.dialog.approval.required")}</span>
                  <Button variant="contrast" onClick={() => void approve()}>
                    {language.t("cli.dialog.approve")}
                  </Button>
                </div>
              </Show>

              <Show when={current().custom}>
                <div class="cli-actions" data-component="cli-custom-actions">
                  <Show
                    when={confirmingRemove()}
                    fallback={
                      <Button variant="danger" onClick={() => setConfirmingRemove(true)}>
                        {language.t("cli.custom.remove")}
                      </Button>
                    }
                  >
                    <span class="cli-dialog-muted">{language.t("cli.custom.remove.confirm")}</span>
                    <Button variant="ghost-muted" onClick={() => setConfirmingRemove(false)}>
                      {language.t("common.cancel")}
                    </Button>
                    <Button variant="danger" onClick={() => void remove()}>
                      {language.t("cli.custom.remove.action")}
                    </Button>
                  </Show>
                </div>
              </Show>

              <div class="cli-actions">
                <Button
                  variant="ghost-muted"
                  icon="refresh-cw"
                  disabled={props.cli.loading() || state.phase === "waiting" || state.phase === "starting"}
                  onClick={() => void recheck()}
                >
                  {language.t("cli.dialog.recheck")}
                </Button>
                <Show when={state.phase === "waiting" || state.phase === "starting"}>
                  <Button variant="outline" onClick={() => void cancel()}>
                    {language.t("cli.dialog.cancel")}
                  </Button>
                </Show>
                <Show
                  when={
                    current().installed &&
                    current().approved &&
                    current().login.supported &&
                    current().status !== "connected" &&
                    state.phase !== "waiting" &&
                    state.phase !== "starting"
                  }
                >
                  <Button variant="contrast" icon="terminal" onClick={() => void start()}>
                    {language.t("cli.dialog.login")}
                  </Button>
                </Show>
                <Show when={current().status === "connected"}>
                  <Button variant="contrast" icon="layers" onClick={viewModels}>
                    {language.t("settings.providers.actions.viewModels")}
                  </Button>
                </Show>
              </div>
            </>
          )}
        </Show>
      </DialogBody>
    </Dialog>
  )
}

/**
 * Editable executable path for one provider. Saving validates on the server, so a wrong path
 * reports why there instead of silently falling back to a detected installation.
 */
const CliExecutableEditor: Component<{ info: CliInfo; onSave: (executable: string) => Promise<void> }> = (
  props,
) => {
  const language = useLanguage()
  const platform = usePlatform()
  const [saving, setSaving] = createSignal(false)
  let field: HTMLInputElement | undefined

  const save = async (executable: string) => {
    if (saving()) return
    setSaving(true)
    await props.onSave(executable)
    setSaving(false)
  }

  return (
    <div class="cli-executable" data-component="cli-executable-editor">
      <label class="cli-field-label" for="cli-executable-path">
        {language.t("cli.executable.label")}
      </label>
      <div class="cli-executable-row">
        <input
          ref={(element) => (field = element)}
          id="cli-executable-path"
          class="cli-input"
          value={props.info.pathSource === "manual" ? (props.info.executablePath ?? props.info.executable) : ""}
          placeholder={props.info.executablePath ?? props.info.executable}
          spellcheck={false}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return
            event.preventDefault()
            void save(event.currentTarget.value)
          }}
        />
        <Show when={platform.pickExecutable}>
          <Button
            variant="outline"
            icon="folder-open"
            disabled={saving()}
            onClick={() => {
              const picker = platform.pickExecutable
              if (!picker) return
              // The picker only returns a path; saving still validates it on the server.
              void picker({ title: language.t("cli.executable.browse") }).then((path) => {
                if (!path) return
                if (field) field.value = path
                void save(path)
              })
            }}
          >
            {language.t("cli.executable.browse")}
          </Button>
        </Show>
        <Button variant="outline" disabled={saving()} onClick={() => void save(field?.value ?? "")}>
          {language.t("cli.executable.save")}
        </Button>
        <Show when={props.info.pathSource === "manual"}>
          <Button variant="ghost-muted" disabled={saving()} onClick={() => void save("")}>
            {language.t("cli.executable.reset")}
          </Button>
        </Show>
      </div>
      <span class="cli-field-hint">
        {props.info.pathSource === "manual"
          ? language.t("cli.executable.manual", { path: props.info.executable })
          : language.t("cli.executable.detected", { path: props.info.executable })}
      </span>
    </div>
  )
}

function authLabelKey(info: CliInfo) {
  if (info.auth.status === "authenticated") return "cli.dialog.authentication.authenticated" as const
  if (info.auth.status === "unauthenticated") return "cli.dialog.authentication.unauthenticated" as const
  return "cli.dialog.authentication.unknown" as const
}

function matchUrl(message: string | undefined) {
  if (!message) return
  const match = /https?:\/\/[^\s<>"']+/.exec(message)
  return match?.[0]
}
