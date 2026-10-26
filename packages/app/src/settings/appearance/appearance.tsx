import { Component } from "solid-js"
import { TextInput } from "@openbots/ui/text-input"
import { useLanguage } from "@/runtime/i18n/language"
import { ExternalLink } from "@/runtime/platform/external-link"
import { SettingsIcon, SettingsSelect } from "@/settings/components"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import { SettingsSearch } from "@/settings/search"
import { createAppearanceSettingsController, type AppearanceSettingsController } from "@/settings/general/controllers"
import "@/settings/settings.css"

const schemeOptions: ("system" | "light" | "dark")[] = ["system", "light", "dark"]

const fontSettings = {
  ui: {
    action: "settings-ui-font",
    title: "settings.general.row.uiFont.title",
    description: "settings.general.row.uiFont.description",
    font: "ui",
    input: "setUI",
  },
  code: {
    action: "settings-code-font",
    title: "settings.general.row.font.title",
    description: "settings.general.row.font.description",
    font: "code",
    input: "setCode",
  },
  terminal: {
    action: "settings-terminal-font",
    title: "settings.general.row.terminalFont.title",
    description: "settings.general.row.terminalFont.description",
    font: "terminal",
    input: "setTerminal",
  },
} as const

const FontSetting: Component<{
  kind: "ui" | "code" | "terminal"
  fonts: AppearanceSettingsController["fonts"]
}> = (props) => {
  const language = useLanguage()
  const config = () => fontSettings[props.kind]
  return (
    <SettingsRow
      icon={props.kind === "ui" ? "monitor" : props.kind === "code" ? "code-slash" : "terminal"}
      title={language.t(config().title)}
      description={language.t(config().description)}
    >
      <div class="settings-appearance-font-control">
        <span
          class="settings-appearance-font-preview"
          style={{ "font-family": props.fonts[config().font]().family }}
          aria-hidden="true"
        >
          Aa
        </span>
        <TextInput
          data-action={config().action}
          type="text"
          appearance="base"
          value={props.fonts[config().font]().value}
          onInput={(event) => props.fonts[config().input](event.currentTarget.value)}
          placeholder={props.fonts[config().font]().placeholder}
          spellcheck={false}
          autocorrect="off"
          autocomplete="off"
          autocapitalize="off"
          aria-label={language.t(config().title)}
          style={{ "font-family": props.fonts[config().font]().family }}
        />
      </div>
    </SettingsRow>
  )
}

export const SettingsAppearance: Component = () => {
  const language = useLanguage()
  const appearance = createAppearanceSettingsController()

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-general-breadcrumb">
          <span>{language.t("settings.general.header.breadcrumb")}</span>
          <SettingsIcon name="chevron-right" size="small" />
          <strong>{language.t("settings.general.section.appearance")}</strong>
        </div>
        <div class="settings-tab-header-row">
          <div class="settings-general-heading">
            <div class="settings-general-title-row">
              <h2 class="settings-tab-title">{language.t("settings.general.section.appearance")}</h2>
              <span class="settings-tab-header-badge">Mercury UI</span>
            </div>
            <span class="settings-general-subtitle">{language.t("settings.appearance.description")}</span>
          </div>
          <div class="settings-general-search">
            <SettingsSearch />
          </div>
        </div>
      </div>

      <div class="settings-tab-body settings-tab-body--sectioned">
        <div class="settings-section settings-appearance-cards">
          <SettingsList layout="cards">
            <SettingsRow
              icon="monitor"
              title={language.t("settings.general.row.colorScheme.title")}
              description={language.t("settings.general.row.colorScheme.description")}
            >
              <div class="settings-scheme-options" data-action="settings-color-scheme">
                {schemeOptions.map((scheme) => (
                  <button
                    type="button"
                    data-scheme={scheme}
                    data-selected={appearance.scheme.current() === scheme ? "true" : undefined}
                    aria-pressed={appearance.scheme.current() === scheme}
                    onClick={() => appearance.scheme.select(scheme)}
                  >
                    <span class="settings-scheme-swatch" aria-hidden="true"><i /><i /></span>
                    <span>{scheme === "system" ? language.t("theme.scheme.system") : scheme === "light" ? language.t("theme.scheme.light") : language.t("theme.scheme.dark")}</span>
                  </button>
                ))}
              </div>
            </SettingsRow>

            <SettingsRow
              icon="settings-gear"
              title={language.t("settings.general.row.theme.title")}
              description={
                <>
                  {language.t("settings.general.row.theme.description")}{" "}
                  <ExternalLink class="settings-link" href="https://opencode.ai/v2/docs/themes">
                    {language.t("common.learnMore")}
                  </ExternalLink>
                </>
              }
            >
              <SettingsSelect
                data-action="settings-theme"
                options={appearance.theme.options()}
                current={appearance.theme.current()}
                placement="bottom-end"
                gutter={6}
                value={(theme) => theme.id}
                label={(theme) => theme.name}
                onSelect={appearance.theme.select}
              />
            </SettingsRow>

            <FontSetting kind="ui" fonts={appearance.fonts} />
            <FontSetting kind="code" fonts={appearance.fonts} />
            <FontSetting kind="terminal" fonts={appearance.fonts} />
          </SettingsList>
        </div>
      </div>
    </>
  )
}
