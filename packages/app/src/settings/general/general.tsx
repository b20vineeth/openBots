import { Component, Show, createMemo } from "solid-js"
import { createMediaQuery } from "@solid-primitives/media"
import {
  SettingsSelect,
  SettingsSwitch,
  SettingsSegmentedControl,
  SettingsIcon,
  type SettingsSelectOption,
} from "@/settings/components"
import { TimelineDetailControl } from "@/settings/timeline-detail"
import { useLanguage } from "@/runtime/i18n/language"
import { ExtensionSettingsSections } from "@/runtime/extension/settings-page-view"
import {
  type FollowUpBehavior,
  type TerminalPlacement,
  type WorkspaceDefaultDestination,
  useSettings,
} from "@/settings/model"
import { formatKeybind } from "@/shell/commands/command"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import { createShellOptions, type ShellSettingsController } from "./controllers"
import "@/settings/settings.css"

const AutoApprovePermissionsSetting: Component = () => {
  const language = useLanguage()
  const settings = useSettings()

  return (
    <SettingsRow
      icon="shield"
      span="full"
      variant="caution"
      title={language.t("command.permissions.autoaccept.enable")}
      description={language.t("settings.permissions.autoAccept.default.description")}
      badge={
        <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--settings-state-error-bg)] text-[var(--settings-state-error)]">
          <SettingsIcon name="warning" size="small" />
          Caution
        </span>
      }
    >
      <div data-action="settings-auto-accept-permissions">
        <SettingsSwitch
          checked={settings.permissions.autoApproveDefault()}
          onChange={(checked) => settings.permissions.setAutoApproveDefault(checked)}
        />
      </div>
    </SettingsRow>
  )
}

const WorkspaceDestinationSetting: Component = () => {
  const language = useLanguage()
  const settings = useSettings()

  const options = createMemo((): SettingsSelectOption<WorkspaceDefaultDestination>[] => [
    { value: "last-used", label: language.t("settings.workspaces.default.lastUsed") },
    { value: "local", label: language.t("settings.workspaces.default.local") },
    { value: "new", label: language.t("settings.workspaces.default.new") },
  ])

  return (
    <SettingsRow
      icon="console"
      title={language.t("settings.workspaces.default.title")}
      description={language.t("settings.workspaces.default.description")}
      badge={
        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[color-mix(in_oklab,var(--settings-accent-emerald)_15%,transparent)] text-[var(--settings-accent-emerald)]">
          Auto-detected
        </span>
      }
    >
      <SettingsSelect
        data-action="settings-workspace-destination"
        options={options()}
        current={settings.workspaces.defaultDestination()}
        placement="bottom-end"
        gutter={6}
        onSelect={(val) => settings.workspaces.setDefaultDestination(val)}
      />
    </SettingsRow>
  )
}

export const ShellSetting: Component<{ controller: ShellSettingsController }> = (props) => {
  const language = useLanguage()

  const options = createMemo(() =>
    createShellOptions({
      shells: props.controller.shells(),
      current: props.controller.current(),
    }),
  )

  const selectOptions = createMemo(() =>
    options().map((opt) => ({
      value: opt.value,
      label: opt.id === "auto"
        ? language.t("settings.general.row.shell.autoDefault")
        : !opt.terminalOnly
        ? opt.name
        : `${opt.name} (${language.t("settings.general.row.shell.terminalOnly")})`,
    })),
  )

  return (
    <SettingsRow
      icon="terminal"
      title={language.t("settings.general.row.shell.title")}
      description={language.t("settings.general.row.shell.description")}
    >
      <SettingsSelect
        data-action="settings-shell"
        options={selectOptions()}
        current={props.controller.current() || "auto"}
        placement="bottom-end"
        gutter={6}
        onSelect={(val) => props.controller.select(val)}
      />
    </SettingsRow>
  )
}

const TerminalPlacementSetting: Component = () => {
  const language = useLanguage()
  const settings = useSettings()

  const options = createMemo((): SettingsSelectOption<TerminalPlacement>[] => [
    { value: "side", label: language.t("settings.general.row.terminalPlacement.side") },
    { value: "bottom", label: language.t("settings.general.row.terminalPlacement.bottom") },
  ])

  return (
    <SettingsRow
      icon="layout-bottom"
      title={language.t("settings.general.row.terminalPlacement.title")}
      description={language.t("settings.general.row.terminalPlacement.description")}
    >
      <SettingsSelect
        data-action="settings-terminal-placement"
        options={options()}
        current={settings.general.terminalPlacement()}
        placement="bottom-end"
        gutter={6}
        onSelect={(val) => settings.general.setTerminalPlacement(val)}
      />
    </SettingsRow>
  )
}

const FollowUpBehaviorSetting: Component = () => {
  const language = useLanguage()
  const settings = useSettings()

  const options = createMemo((): SettingsSelectOption<FollowUpBehavior>[] => [
    { value: "queue", label: language.t("settings.general.row.followUpBehavior.queue") },
    { value: "steer", label: language.t("settings.general.row.followUpBehavior.steer") },
  ])

  return (
    <SettingsRow
      icon="speech-bubble"
      span="full"
      title={language.t("settings.general.row.followUpBehavior.title")}
      description={language.t("settings.general.row.followUpBehavior.description", {
        keybind: formatKeybind("mod+enter", language.t),
      })}
    >
      <div class="w-full sm:w-72">
        <SettingsSelect
          data-action="settings-follow-up-behavior"
          options={options()}
          current={settings.general.followUpBehavior()}
          placement="bottom-end"
          gutter={6}
          onSelect={(val) => settings.general.setFollowUpBehavior(val)}
        />
      </div>
    </SettingsRow>
  )
}

const LanguageSetting = () => {
  const language = useLanguage()

  const options = createMemo((): SettingsSelectOption<string>[] =>
    language.locales.map((locale) => ({
      value: locale,
      label: language.label(locale),
    })),
  )

  return (
    <SettingsRow
      icon="globe"
      title={language.t("settings.general.row.language.title")}
      description={language.t("settings.general.row.language.description")}
    >
      <SettingsSelect
        data-action="settings-language"
        options={options()}
        placement="bottom-end"
        gutter={6}
        current={language.locale()}
        onSelect={(val) => language.setLocale(val as any)}
      />
    </SettingsRow>
  )
}

const TabLayoutSetting = () => {
  const language = useLanguage()
  const settings = useSettings()

  const items = createMemo(() => [
    { value: "horizontal" as const, label: language.t("settings.appearance.row.tabs.horizontal") },
    { value: "vertical" as const, label: language.t("settings.appearance.row.tabs.vertical") },
  ])

  return (
    <SettingsRow
      icon="window-cursor"
      title={language.t("settings.appearance.row.tabs.title")}
      description={language.t("settings.appearance.row.tabs.description")}
    >
      <div data-action="settings-tab-layout" class="w-full">
        <SettingsSegmentedControl
          class="w-full justify-center"
          items={items()}
          value={settings.appearance.tabLayout()}
          onChange={(val) => {
            if (val === "horizontal" || val === "vertical") {
              settings.appearance.setTabLayout(val)
            }
          }}
        />
      </div>
    </SettingsRow>
  )
}

export const SettingsGeneral: Component = () => {
  const language = useLanguage()
  const settings = useSettings()
  const mobile = createMediaQuery("(max-width: 767px)")

  const GeneralSection = () => (
    <div class="settings-section">
      <div class="flex items-center justify-between mb-3">
        <div class="flex items-center gap-2">
          <SettingsIcon name="terminal" size="small" class="text-[var(--settings-accent-primary)]" />
          <h3 class="settings-section-title m-0">{language.t("settings.general.section.general")}</h3>
        </div>
        <span class="text-[10px] font-mono tracking-wider font-semibold text-[var(--settings-text-muted)] uppercase">
          WORKSPACE DEFAULTS
        </span>
      </div>
      <SettingsList layout="cards">
        <LanguageSetting />
        <TabLayoutSetting />

        <WorkspaceDestinationSetting />
        <TerminalPlacementSetting />

        <AutoApprovePermissionsSetting />

        <SettingsRow
          icon="subagent"
          title={language.t("settings.general.row.showCustomAgents.title")}
          description={language.t("settings.general.row.showCustomAgents.description")}
        >
          <div data-action="settings-show-custom-agents">
            <SettingsSwitch
              checked={settings.general.showCustomAgents()}
              onChange={(checked) => settings.general.setShowCustomAgents(checked)}
            />
          </div>
        </SettingsRow>

        <SettingsRow
          icon="edit"
          title={language.t("settings.timeline.row.turnDiffs.title")}
          description={language.t("settings.timeline.row.turnDiffs.description")}
        >
          <div data-action="settings-show-turn-diffs">
            <SettingsSwitch
              checked={settings.general.showTurnDiffs()}
              onChange={(checked) => settings.general.setShowTurnDiffs(checked)}
            />
          </div>
        </SettingsRow>

        <FollowUpBehaviorSetting />

        <ExtensionSettingsSections page="general" section="general" />

        <Show when={mobile()}>
          <SettingsRow
            title={language.t("settings.general.row.mobileTitlebarBottom.title")}
            description={language.t("settings.general.row.mobileTitlebarBottom.description")}
          >
            <div data-action="settings-mobile-titlebar-bottom">
              <SettingsSwitch
                checked={settings.general.mobileTitlebarPosition() === "bottom"}
                onChange={(checked) => settings.general.setMobileTitlebarPosition(checked ? "bottom" : "top")}
              />
            </div>
          </SettingsRow>
        </Show>
      </SettingsList>
    </div>
  )

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-glow" aria-hidden="true" />
        <div class="settings-tab-header-row">
          <div class="flex flex-col gap-1.5 max-w-2xl">
            <div class="flex items-center gap-2">
              <span class="settings-tab-header-badge">
                Engine Configuration
              </span>
              <span class="settings-tab-header-status">
                <span class="settings-tab-header-status-dot" />
                Live Sync Active
              </span>
            </div>
            <h2 class="settings-tab-title">{language.t("settings.tab.preferences")}</h2>
            <span class="text-13-regular text-v2-text-text-muted">
              {language.t("settings.preferences.description")}
            </span>
          </div>
        </div>
      </div>
      <div class="settings-tab-body settings-tab-body--sectioned">
        <GeneralSection />

        <section class="settings-section mt-8" aria-label={language.t("settings.timeline.title")}>
          <div class="flex items-center justify-between mb-3">
            <div class="flex items-center gap-2">
              <SettingsIcon name="clock" size="small" class="text-[var(--settings-accent-primary)]" />
              <h3 class="settings-section-title m-0">Agent Timeline & Checkpoints</h3>
            </div>
            <span class="text-[10px] font-mono tracking-wider font-semibold text-[var(--settings-text-muted)] uppercase">
              DIFF ENGINE CONFIG
            </span>
          </div>
          <div class="bg-[var(--settings-surface-card)] p-4 rounded-xl border border-[var(--settings-border-subtle)] shadow-[var(--settings-shadow-card)]">
            <TimelineDetailControl
              value={settings.general.timelineDetail()}
              onChange={settings.general.setTimelineDetail}
            />
          </div>
        </section>

        <ExtensionSettingsSections page="general" />
      </div>
    </>
  )
}
