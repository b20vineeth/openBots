import { RadioGroup, RadioItem } from "@openbots/ui/radio"
import { useLanguage } from "@/runtime/i18n/language"
import { useSettings, type BrowserMode } from "@/settings/model"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import { RowIconBadge } from "@/settings/icons"
import "@/settings/settings.css"

export function SettingsBrowser() {
  const language = useLanguage()
  const settings = useSettings()

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="settings-general-heading">
            <div class="settings-general-title-row">
              <h2 class="settings-tab-title">{language.t("settings.browser.title")}</h2>
            </div>
            <span class="settings-general-subtitle">{language.t("settings.browser.description")}</span>
          </div>
        </div>
      </div>
      <div class="settings-tab-body settings-tab-body--sectioned">
        <div class="settings-general-sections">
          <section class="settings-section settings-general-group">
            <h3 class="settings-general-section-label">{language.t("settings.browser.mode.title")}</h3>
            <SettingsList>
              <SettingsRow
                icon={<RowIconBadge name="panels-top-left" tint="blue" />}
                title={language.t("settings.browser.mode.title")}
                description={language.t("settings.browser.mode.description")}
              >
                <div class="w-full" data-action="settings-browser-mode">
                  <RadioGroup
                    aria-label={language.t("settings.browser.mode.title")}
                    value={settings.browser.mode()}
                    onChange={(value) => settings.browser.setMode(value as BrowserMode)}
                  >
                    <RadioItem
                      value="built-in"
                      label={language.t("settings.browser.mode.builtin.title")}
                      description={language.t("settings.browser.mode.builtin.description")}
                    />
                    <RadioItem
                      value="external"
                      label={language.t("settings.browser.mode.external.title")}
                      description={language.t("settings.browser.mode.external.description")}
                    />
                  </RadioGroup>
                </div>
              </SettingsRow>
            </SettingsList>
          </section>
        </div>
      </div>
    </>
  )
}
