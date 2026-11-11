import type { EnvironmentEntry } from "@openbots/client/promise"
import { createEffect, createSignal, on, onCleanup, onMount, Show, type Component } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { SettingsButton, SettingsIconButton } from "../components/SettingsButton"
import { SettingsIcon } from "../components/SettingsIcon"
import { mask, typeLabelKeys } from "./environment-format"
import "./environments.css"

/**
 * One environment variable, addressed by the settings route rather than by local state, so a
 * refresh or a shared link restores the same screen. Values stay masked: revealing a secret is a
 * separate, confirmed server action that the list owns.
 */
export const EnvironmentDetails: Component<{
  variableID: string
  /** Bumped by the editor so a saved change reloads this screen. */
  revision: number
  /** The list row, shown until the fresh read arrives. */
  initial?: EnvironmentEntry
  /** The revealed secret, only while the list's timed reveal is active for this variable. */
  revealed?: string
  /** Resolves a project scope to its display name. */
  projectName?: (projectID: string | undefined) => string | undefined
  onReveal: (entry: EnvironmentEntry) => void
  onHide: () => void
  onBack: () => void
  onEdit: (entry: EnvironmentEntry) => void
  onDelete: (entry: EnvironmentEntry) => void
}> = (props) => {
  const language = useLanguage()
  const sdk = useServerSDK()
  const [entry, setEntry] = createSignal<EnvironmentEntry>()
  const [error, setError] = createSignal<string>()
  const [missing, setMissing] = createSignal(false)

  const load = async () => {
    setError(undefined)
    setMissing(false)
    await sdk.api.environment
      .get({ variableID: props.variableID })
      .then((value) => setEntry(value))
      .catch((cause: unknown) => {
        const message = formatServerError(cause, language.t, language.t("settings.environments.details.loadFailed"))
        const text = `${message} ${cause instanceof Error ? cause.message : ""}`

        if (/not found|404|variable not found|variableID/i.test(text)) {
          setEntry(undefined)
          setMissing(true)

          return
        }

        setError(message)
      })
  }

  // The route id is the only input, so a changed id reloads even when the editor leaves this screen mounted.
  createEffect(on(() => [props.variableID, props.revision] as const, () => void load()))

  // Opening the screen replaces the row that had focus, so Escape must still reach it from the detached document.
  onMount(() => {
    const leave = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return
      event.preventDefault()
      props.onBack()
    }

    window.addEventListener("keydown", leave)
    onCleanup(() => window.removeEventListener("keydown", leave))
  })

  const value = () => {
    const current = entry()

    if (!current) return language.t("settings.environments.noValue")
    if (!current.isSecret) return current.value || language.t("settings.environments.noValue")

    return props.revealed ?? mask
  }

  const updated = (time: number) => {
    const formatter = new Intl.RelativeTimeFormat(language.intl(), { numeric: "auto" })
    const seconds = Math.round((time - Date.now()) / 1000)

    if (Math.abs(seconds) < 60) return formatter.format(seconds, "second")
    const minutes = Math.round(seconds / 60)

    if (Math.abs(minutes) < 60) return formatter.format(minutes, "minute")
    const hours = Math.round(minutes / 60)

    if (Math.abs(hours) < 24) return formatter.format(hours, "hour")
    const days = Math.round(hours / 24)

    if (Math.abs(days) < 30) return formatter.format(days, "day")

    return new Intl.DateTimeFormat(language.intl(), { dateStyle: "medium" }).format(new Date(time))
  }

  return (
    <>
      <div class="settings-tab-header settings-environments-header">
        <div class="settings-tab-header-row">
          <div class="settings-environments-heading">
            <SettingsIcon name="lock" size="large" class="settings-environments-heading-icon" />
            <div class="settings-environments-heading-copy">
              <SettingsButton
                type="button"
                variant="ghost"
                size="sm"
                class="settings-environments-back"
                onClick={props.onBack}
              >
                <SettingsIcon name="outline-arrow-left" size="small" />
                {language.t("settings.environments.details.back")}
              </SettingsButton>
              <h2 class="settings-tab-title">{entry()?.key ?? language.t("settings.environments.details.title")}</h2>
              <span class="settings-tab-subtitle">
                {entry()?.description || language.t("settings.environments.noDescription")}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div class="settings-tab-body settings-environments">
        <Show when={error()}>
          {(message) => (
            <div class="settings-environments-state settings-environments-state--error">
              <SettingsIcon name="circle-exclamation" />
              <div>
                <strong>{language.t("settings.environments.details.loadFailed")}</strong>
                <p>{message()}</p>
              </div>
              <SettingsButton type="button" variant="secondary" onClick={() => void load()}>
                {language.t("settings.environments.retry")}
              </SettingsButton>
            </div>
          )}
        </Show>

        <Show when={missing()}>
          <div class="settings-environments-state settings-environments-state--error">
            <SettingsIcon name="circle-exclamation" />
            <div>
              <strong>{language.t("settings.environments.details.notFound.title")}</strong>
              <p>{language.t("settings.environments.details.notFound.description")}</p>
            </div>
            <SettingsButton type="button" variant="secondary" onClick={props.onBack}>
              {language.t("settings.environments.details.back")}
            </SettingsButton>
          </div>
        </Show>

        <Show when={!missing() && !error()}>
          <Show
            when={entry()}
            fallback={
              <div class="settings-environments-state">
                <SettingsIcon name="outline-rotate-clockwise" class="settings-environments-spin" />
                <span>{language.t("settings.environments.loading")}</span>
              </div>
            }
          >
            {(current) => (
              <>
                <div class="settings-environments-details-card">
                  <dl class="settings-environments-details">
                    <div class="settings-environments-detail">
                      <dt>{language.t("settings.environments.editor.key")}</dt>
                      <dd class="settings-environments-detail-mono">{current().key}</dd>
                    </div>
                    <div class="settings-environments-detail">
                      <dt>{language.t("settings.environments.editor.description")}</dt>
                      <dd>{current().description || language.t("settings.environments.noDescription")}</dd>
                    </div>
                    <div class="settings-environments-detail">
                      <dt>{language.t("settings.environments.editor.type")}</dt>
                      <dd>
                        <span class={`settings-environments-type settings-environments-type--${current().type}`}>
                          {language.t(typeLabelKeys[current().type])}
                        </span>
                      </dd>
                    </div>
                    <div class="settings-environments-detail">
                      <dt>{language.t("settings.environments.editor.scope")}</dt>
                      <dd>
                        {language.t(
                          current().scope === "project"
                            ? "settings.environments.scope.project"
                            : "settings.environments.scope.global",
                        )}
                        <Show when={current().scope === "project"}>
                          <span class="settings-environments-detail-note">
                            {props.projectName?.(current().projectID) ?? current().projectID}
                          </span>
                        </Show>
                      </dd>
                    </div>
                    <div class="settings-environments-detail">
                      <dt>{language.t("settings.environments.editor.profile")}</dt>
                      <dd class="settings-environments-detail-mono">{current().profile}</dd>
                    </div>
                    <div class="settings-environments-detail">
                      <dt>{language.t("settings.environments.editor.integration")}</dt>
                      <dd class="settings-environments-detail-mono">
                        {current().integration || language.t("settings.environments.details.noIntegration")}
                      </dd>
                    </div>
                    <div class="settings-environments-detail">
                      <dt>{language.t("settings.environments.table.value")}</dt>
                      <dd class="settings-environments-detail-value">
                        <span class="settings-environments-value-text">{value()}</span>
                        <Show when={current().isSecret}>
                          <SettingsIconButton
                            label={language.t(
                              props.revealed
                                ? "settings.environments.action.hide"
                                : "settings.environments.action.reveal",
                              { key: current().key },
                            )}
                            variant="ghost"
                            size="sm"
                            onClick={() => (props.revealed ? props.onHide() : props.onReveal(current()))}
                          >
                            <SettingsIcon name={props.revealed ? "close" : "eye"} size="small" />
                          </SettingsIconButton>
                        </Show>
                      </dd>
                    </div>
                    <div class="settings-environments-detail">
                      <dt>{language.t("settings.environments.details.created")}</dt>
                      <dd>{updated(current().time.created)}</dd>
                    </div>
                    <div class="settings-environments-detail">
                      <dt>{language.t("settings.environments.table.updated")}</dt>
                      <dd>{updated(current().time.updated)}</dd>
                    </div>
                  </dl>
                </div>

                <p class="settings-environments-details-security">
                  <SettingsIcon name="shield" size="small" />
                  <span>{language.t("settings.environments.details.security")}</span>
                </p>

                <div class="settings-environments-details-actions">
                  <SettingsButton type="button" variant="secondary" onClick={props.onBack}>
                    {language.t("settings.environments.details.backToList")}
                  </SettingsButton>
                  <SettingsButton type="button" variant="secondary" onClick={() => props.onEdit(current())}>
                    <SettingsIcon name="edit" size="small" />
                    {language.t("settings.environments.action.edit", { key: current().key })}
                  </SettingsButton>
                  <SettingsButton type="button" variant="danger" onClick={() => props.onDelete(current())}>
                    <SettingsIcon name="trash" size="small" />
                    {language.t("settings.environments.action.delete", { key: current().key })}
                  </SettingsButton>
                </div>
              </>
            )}
          </Show>
        </Show>
      </div>
    </>
  )
}
