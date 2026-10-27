import { Component } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useSettings } from "@/settings/model"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import {
  SettingsButton,
  SettingsIconButton,
  SettingsIcon,
  SettingsSelect,
  SettingsSwitch,
} from "@/settings/components"
import {
  createSoundSettingsController,
  soundOptions,
  type SoundSettingsController,
  type SoundSelectOption,
} from "@/settings/general/controllers"
import { playSoundById } from "@/shell/notifications/sound"
import { showToast } from "@/shell/notifications/toast"
import { usePlatform } from "@/runtime/platform/platform"
import "@/settings/settings.css"

const soundSettings = {
  agent: {
    action: "settings-sounds-agent",
    title: "settings.general.sounds.agent.title",
    description: "settings.general.sounds.agent.description",
  },
  permissions: {
    action: "settings-sounds-permissions",
    title: "settings.general.sounds.permissions.title",
    description: "settings.general.sounds.permissions.description",
  },
  errors: {
    action: "settings-sounds-errors",
    title: "settings.general.sounds.errors.title",
    description: "settings.general.sounds.errors.description",
  },
} as const

const SoundSetting: Component<{
  kind: "agent" | "permissions" | "errors"
  channel: SoundSettingsController["agent"]
}> = (props) => {
  const language = useLanguage()
  const config = () => soundSettings[props.kind]

  const handlePreview = () => {
    const current = props.channel.current()
    if (current && current.id !== "none") {
      void playSoundById(current.id)
    }
  }

  return (
    <SettingsRow title={language.t(config().title)} description={language.t(config().description)}>
      <div class="settings-sound-control-wrapper">
        <SettingsIconButton
          label="Preview Sound"
          variant="secondary"
          size="md"
          onClick={handlePreview}
          disabled={props.channel.current()?.id === "none"}
        >
          <SettingsIcon name="volume" size="small" />
        </SettingsIconButton>
        <div class="settings-sound-select-wrapper">
          <SettingsSelect<SoundSelectOption>
            data-action={config().action}
            options={soundOptions}
            current={props.channel.current()}
            value={(option) => option.id}
            label={(option) => language.t(option.label)}
            onHighlight={props.channel.highlight}
            onSelect={props.channel.select}
            placement="bottom-end"
            gutter={6}
          />
        </div>
      </div>
    </SettingsRow>
  )
}

export const SettingsNotifications: Component = () => {
  const language = useLanguage()
  const settings = useSettings()
  const sounds = createSoundSettingsController()
  const platform = usePlatform()

  const handleTestAlert = () => {
    const title = language.t("settings.notifications.testAlertDispatched")
    const description = language.t("settings.notifications.testAlertDescription")

    showToast({
      title,
      description,
    })

    const agentSound = settings.sounds.agent()
    if (settings.sounds.agentEnabled() && agentSound && agentSound !== "none") {
      void playSoundById(agentSound)
    }

    void platform.notify(title, description)
  }

  const handleResetDefaults = () => {
    settings.notifications.setAgent(true)
    settings.notifications.setPermissions(true)
    settings.notifications.setErrors(false)

    settings.sounds.setAgentEnabled(true)
    settings.sounds.setAgent("staplebops-01")
    settings.sounds.setPermissionsEnabled(true)
    settings.sounds.setPermissions("staplebops-02")
    settings.sounds.setErrorsEnabled(true)
    settings.sounds.setErrors("nope-03")

    showToast({
      title: language.t("settings.notifications.resetDefaults"),
      description: language.t("settings.notifications.footerInfo"),
    })
  }

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="settings-general-heading">
            <div class="settings-general-title-row">
              <h2 class="settings-tab-title">{language.t("settings.tab.notifications")}</h2>
              <div class="settings-appearance-header-status">
                <span class="settings-appearance-status-dot" aria-hidden="true" />
                <span>Saved locally</span>
              </div>
            </div>
            <span class="settings-general-subtitle">
              {language.t("settings.notifications.description")}
            </span>
          </div>
          <div class="flex items-center gap-2">
            <SettingsButton
              variant="secondary"
              size="sm"
              onClick={handleTestAlert}
            >
              <SettingsIcon name="bell" size="small" />
              <span>{language.t("settings.notifications.testNotification")}</span>
            </SettingsButton>
          </div>
        </div>
      </div>

      <div class="settings-tab-body settings-tab-body--sectioned">
        <div class="settings-notifications-sections">
          {/* Section 1: Desktop Notifications */}
          <section class="settings-section settings-notifications-group">
            <div class="settings-notifications-section-header">
              <h3 class="settings-notifications-section-label">
                {language.t("settings.general.section.notifications")}
              </h3>
              <span class="settings-notifications-section-meta">notifications.desktop</span>
            </div>
            <SettingsList>
              {/* Row 1: Agent */}
              <SettingsRow
                title={language.t("settings.general.notifications.agent.title")}
                description={language.t("settings.general.notifications.agent.description")}
                badge={<span class="settings-badge settings-badge--telemetry">telemetry</span>}
              >
                <div data-action="settings-notifications-agent">
                  <SettingsSwitch
                    checked={settings.notifications.agent()}
                    onChange={(checked) => settings.notifications.setAgent(checked)}
                  />
                </div>
              </SettingsRow>

              {/* Row 2: Permissions */}
              <SettingsRow
                title={language.t("settings.general.notifications.permissions.title")}
                description={language.t("settings.general.notifications.permissions.description")}
                badge={<span class="settings-badge settings-badge--prompt">prompt-wait</span>}
              >
                <div data-action="settings-notifications-permissions">
                  <SettingsSwitch
                    checked={settings.notifications.permissions()}
                    onChange={(checked) => settings.notifications.setPermissions(checked)}
                  />
                </div>
              </SettingsRow>

              {/* Row 3: Errors */}
              <SettingsRow
                title={language.t("settings.general.notifications.errors.title")}
                description={language.t("settings.general.notifications.errors.description")}
                badge={<span class="settings-badge settings-badge--diagnostic">diagnostic</span>}
              >
                <div data-action="settings-notifications-errors">
                  <SettingsSwitch
                    checked={settings.notifications.errors()}
                    onChange={(checked) => settings.notifications.setErrors(checked)}
                  />
                </div>
              </SettingsRow>
            </SettingsList>
          </section>

          {/* Section 2: Sound Effects */}
          <section class="settings-section settings-notifications-group">
            <div class="settings-notifications-section-header">
              <h3 class="settings-notifications-section-label">
                {language.t("settings.general.section.sounds")}
              </h3>
              <span class="settings-notifications-section-meta">audio.telemetry</span>
            </div>
            <SettingsList>
              <SoundSetting kind="agent" channel={sounds.agent} />
              <SoundSetting kind="permissions" channel={sounds.permissions} />
              <SoundSetting kind="errors" channel={sounds.errors} />
            </SettingsList>
          </section>

          {/* Acoustic Signal Processing Telemetry Card */}
          <div class="settings-acoustic-signal-card" aria-hidden="true" tabIndex={-1}>
            <div class="flex items-center gap-3 min-w-0">
              <div class="settings-acoustic-icon">
                <SettingsIcon name="sliders" size="normal" />
              </div>
              <div class="flex flex-col min-w-0">
                <span class="text-xs font-semibold text-settings-text-primary">
                  Acoustic Signal Processing
                </span>
                <span class="text-[11px] font-mono text-settings-text-muted truncate">
                  Output channel active • 48.0 kHz 24-bit stereo
                </span>
              </div>
            </div>
            <div class="settings-acoustic-sparkline">
              <div class="settings-spark-bar h-2.5" style={{ "animation-delay": "0ms" }} />
              <div class="settings-spark-bar h-4" style={{ "animation-delay": "120ms" }} />
              <div class="settings-spark-bar h-1.5" style={{ "animation-delay": "240ms" }} />
              <div class="settings-spark-bar h-5" style={{ "animation-delay": "80ms" }} />
              <div class="settings-spark-bar h-3.5" style={{ "animation-delay": "180ms" }} />
              <div class="settings-spark-bar h-2" style={{ "animation-delay": "300ms" }} />
              <div class="settings-spark-bar h-4.5" style={{ "animation-delay": "150ms" }} />
            </div>
          </div>

          {/* Footer Bar */}
          <div class="settings-notifications-footer">
            <div class="settings-notifications-footer-info">
              <SettingsIcon name="info" size="small" />
              <span>{language.t("settings.notifications.footerInfo")}</span>
            </div>
            <div class="settings-notifications-footer-actions">
              <SettingsButton
                variant="secondary"
                size="sm"
                onClick={handleResetDefaults}
              >
                <span>{language.t("settings.notifications.resetDefaults")}</span>
              </SettingsButton>
              <SettingsButton
                variant="primary"
                size="sm"
                onClick={handleTestAlert}
              >
                <span>{language.t("settings.notifications.testNotification")}</span>
              </SettingsButton>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
