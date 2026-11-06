import { Component, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { SettingsButton, SettingsTextInput } from "@/settings/components"
import { RowIconBadge } from "@/settings/icons"
import { SettingsList } from "@/settings/list"
import { useSettings } from "@/settings/model"
import { SettingsRow } from "@/settings/row"
import { createProfileDraft } from "./controller"
import "@/settings/settings.css"

const ids = {
  input: "settings-profile-name",
  description: "settings-profile-name-description",
  error: "settings-profile-name-error",
}

export const SettingsProfile: Component = () => {
  const language = useLanguage()
  const settings = useSettings()

  const form = createProfileDraft({
    name: settings.profile.name,
    setName: settings.profile.setName,
    persist: () => settings.flush(),
  })

  // The draft's own validation message wins, so a rejected save keeps explaining itself after the text changes.
  const message = () => form.failure() ?? form.error()

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="settings-general-heading">
            <div class="settings-general-title-row">
              <h2 class="settings-tab-title">{language.t("settings.tab.profile")}</h2>
            </div>
            <span class="settings-general-subtitle">{language.t("settings.profile.description")}</span>
          </div>
        </div>
      </div>

      <div class="settings-tab-body settings-tab-body--sectioned">
        <section class="settings-section">
          <SettingsList>
            <SettingsRow
              icon={<RowIconBadge name="user" tint="purple" />}
              title={<label for={ids.input}>{language.t("settings.profile.name.title")}</label>}
              description={<span id={ids.description}>{language.t("settings.profile.name.description")}</span>}
            >
              <div class="settings-profile-name-control">
                <SettingsTextInput
                  id={ids.input}
                  data-action="settings-profile-name"
                  type="text"
                  value={form.value()}
                  placeholder={language.t("settings.profile.name.placeholder")}
                  autocomplete="name"
                  autocapitalize="off"
                  autocorrect="off"
                  spellcheck={false}
                  error={!!message()}
                  aria-invalid={message() ? true : undefined}
                  aria-describedby={message() ? `${ids.description} ${ids.error}` : ids.description}
                  onInput={(event) => form.edit(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return
                    event.preventDefault()
                    void form.save()
                  }}
                />
                <span
                  class="settings-profile-count"
                  data-over-limit={form.count() > form.maxLength ? "" : undefined}
                  aria-hidden="true"
                >
                  {form.count()}/{form.maxLength}
                </span>
              </div>
            </SettingsRow>
          </SettingsList>

          <div class="settings-profile-footer">
            {/* role="alert" and role="status" own the announcements; a second live region would repeat them. */}
            <div class="settings-profile-feedback">
              <Show when={message()}>
                {(text) => (
                  <p id={ids.error} role="alert" class="text-11-regular text-settings-state-error break-words">
                    {text()}
                  </p>
                )}
              </Show>
              <Show when={!message() && form.status() === "saved"}>
                <p role="status" class="settings-profile-saved">
                  {language.t("settings.profile.saved")}
                </p>
              </Show>
            </div>
            <div class="settings-profile-actions">
              <SettingsButton
                type="button"
                variant="secondary"
                data-action="settings-profile-cancel"
                onClick={form.cancel}
              >
                {language.t("settings.profile.cancel")}
              </SettingsButton>
              <SettingsButton
                type="button"
                variant="primary"
                data-action="settings-profile-save"
                loading={form.status() === "saving"}
                disabled={!form.canSave()}
                onClick={() => void form.save()}
              >
                {language.t("settings.profile.save")}
              </SettingsButton>
            </div>
          </div>
        </section>
      </div>
    </>
  )
}
