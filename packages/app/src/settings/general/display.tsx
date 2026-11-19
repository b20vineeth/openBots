import { Show, type Component } from "solid-js"
import { Button } from "@openbots/ui/button"
import { Slider } from "@openbots/ui/primitives/Slider"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { APP_ZOOM, CHAT_FONT_SIZE, MENU_FONT_SIZE } from "@/settings/display"
import { SettingsList } from "@/settings/list"
import { useSettings } from "@/settings/model"
import { SettingsRow } from "@/settings/row"
import "./display.css"

/**
 * Appearance & Display: chat and menu typography are independent of application
 * zoom, and all three persist through the existing settings store.
 */
export const DisplaySettings: Component = () => {
  const language = useLanguage()
  const settings = useSettings()
  const platform = usePlatform()

  const zoomSupported = () => platform.platform === "desktop" && !!platform.setZoom

  return (
    <section class="settings-section settings-general-group" data-component="settings-display">
      <h3 class="settings-general-section-label">{language.t("settings.display.title")}</h3>
      <p class="settings-display-description">{language.t("settings.display.description")}</p>
      <SettingsList>
        <SettingsRow
          title={language.t("settings.display.chat.title")}
          description={language.t("settings.display.chat.description")}
        >
          <div class="settings-display-control" data-action="settings-chat-font-size">
            <Slider
              minValue={CHAT_FONT_SIZE.min}
              maxValue={CHAT_FONT_SIZE.max}
              step={CHAT_FONT_SIZE.step}
              value={[settings.appearance.chatFontSize()]}
              onChange={(value) => settings.appearance.setChatFontSize(value[0] ?? CHAT_FONT_SIZE.default)}
              getValueLabel={({ values }) => `${values[0] ?? CHAT_FONT_SIZE.default}px`}
              showValue
            />
          </div>
        </SettingsRow>

        <SettingsRow
          title={language.t("settings.display.menu.title")}
          description={language.t("settings.display.menu.description")}
        >
          <div class="settings-display-control" data-action="settings-menu-font-size">
            <Slider
              minValue={MENU_FONT_SIZE.min}
              maxValue={MENU_FONT_SIZE.max}
              step={MENU_FONT_SIZE.step}
              value={[settings.appearance.menuFontSize()]}
              onChange={(value) => settings.appearance.setMenuFontSize(value[0] ?? MENU_FONT_SIZE.default)}
              getValueLabel={({ values }) => `${values[0] ?? MENU_FONT_SIZE.default}px`}
              showValue
            />
          </div>
        </SettingsRow>

        <Show when={zoomSupported()}>
          <SettingsRow
            title={language.t("settings.display.zoom.title")}
            description={language.t("settings.display.zoom.description")}
          >
            <div class="settings-display-control" data-action="settings-app-zoom">
              <Slider
                minValue={APP_ZOOM.min}
                maxValue={APP_ZOOM.max}
                step={APP_ZOOM.step}
                value={[settings.appearance.zoom()]}
                onChange={(value) => settings.appearance.setZoom(value[0] ?? APP_ZOOM.default)}
                getValueLabel={({ values }) => `${values[0] ?? APP_ZOOM.default}%`}
                showValue
              />
            </div>
          </SettingsRow>
        </Show>
      </SettingsList>

      <div class="settings-display-preview" data-component="display-preview">
        <div class="settings-display-preview-header">
          <span>{language.t("settings.display.preview.label")}</span>
          <span class="settings-display-preview-meta">
            {language.t("settings.display.chat.title")} {settings.appearance.chatFontSize()}px ·{" "}
            {language.t("settings.display.menu.title")} {settings.appearance.menuFontSize()}px
          </span>
        </div>
        <div class="settings-display-preview-menu">{language.t("settings.display.preview.menu")}</div>
        <div class="settings-display-preview-thread">
          <div class="settings-display-preview-user">{language.t("settings.display.preview.user")}</div>
          <p class="settings-display-preview-assistant">{language.t("settings.display.preview.assistant")}</p>
        </div>
      </div>

      <div class="settings-display-actions">
        <Button
          variant="outline"
          size="small"
          data-action="settings-display-reset"
          onClick={() => settings.appearance.resetDisplay()}
        >
          {language.t("settings.display.reset")}
        </Button>
      </div>

    </section>
  )
}
