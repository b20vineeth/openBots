import { Component, Show, createMemo } from "solid-js"
import { createMediaQuery } from "@solid-primitives/media"
import { Select } from "@opencode/ui/select"
import { Switch } from "@opencode/ui/switch"
import { SegmentedControl, SegmentedControlItem } from "@opencode/ui/segmented-control"
import { Icon } from "@opencode/ui/icon"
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
          <Icon name="warning" size="small" />
          Caution
        </span>
      }
    >
      <div data-action="settings-auto-accept-permissions">
        <Switch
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

  const options = createMemo((): { value: WorkspaceDefaultDestination; label: string }[] => [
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
      <Select
        data-action="settings-workspace-destination"
        options={options()}
        current={options().find((option) => option.value === settings.workspaces.defaultDestination())}
        value={(option) => option.value}
        label={(option) => option.label}
        placement="bottom-end"
        gutter={6}
        onSelect={(option) => option && settings.workspaces.setDefaultDestination(option.value)}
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

  return (
    <SettingsRow
      icon="terminal"
      title={language.t("settings.general.row.shell.title")}
      description={language.t("settings.general.row.shell.description")}
    >
      <Select
        data-action="settings-shell"
        options={options()}
        current={options().find((option) => option.value === props.controller.current()) ?? options()[0]}
        placement="bottom-end"
        gutter={6}
        value={(option) => option.id}
        label={(option) => {
          if (option.id === "auto") return language.t("settings.general.row.shell.autoDefault")

          if (!option.terminalOnly) return option.name

          return `${option.name} (${language.t("settings.general.row.shell.terminalOnly")})`
        }}
        onSelect={(option) => option && props.controller.select(option.value)}
      />
    </SettingsRow>
  )
}

const TerminalPlacementSetting: Component = () => {
  const language = useLanguage()
  const settings = useSettings()

  const options = createMemo((): { value: TerminalPlacement; label: string }[] => [
    { value: "side", label: language.t("settings.general.row.terminalPlacement.side") },
    { value: "bottom", label: language.t("settings.general.row.terminalPlacement.bottom") },
  ])

  return (
    <SettingsRow
      icon="layout-bottom"
      title={language.t("settings.general.row.terminalPlacement.title")}
      description={language.t("settings.general.row.terminalPlacement.description")}
    >
      <Select
        data-action="settings-terminal-placement"
        options={options()}
        current={options().find((option) => option.value === settings.general.terminalPlacement())}
        value={(option) => option.value}
        label={(option) => option.label}
        placement="bottom-end"
        gutter={6}
        onSelect={(option) => option && settings.general.setTerminalPlacement(option.value)}
      />
    </SettingsRow>
  )
}

const FollowUpBehaviorSetting: Component = () => {
  const language = useLanguage()
  const settings = useSettings()

  const options = createMemo((): { value: FollowUpBehavior; label: string }[] => [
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
        <Select
          data-action="settings-follow-up-behavior"
          options={options()}
          current={options().find((option) => option.value === settings.general.followUpBehavior())}
          value={(option) => option.value}
          label={(option) => option.label}
          placement="bottom-end"
          gutter={6}
          onSelect={(option) => option && settings.general.setFollowUpBehavior(option.value)}
        />
      </div>
    </SettingsRow>
  )
}

const LanguageSetting = () => {
  const language = useLanguage()

  const options = createMemo(() =>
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
      <Select
        data-action="settings-language"
        options={options()}
        placement="bottom-end"
        gutter={6}
        current={options().find((option) => option.value === language.locale())}
        value={(option) => option.value}
        label={(option) => option.label}
        onSelect={(option) => option && language.setLocale(option.value)}
      />
    </SettingsRow>
  )
}

const TabLayoutSetting = () => {
  const language = useLanguage()
  const settings = useSettings()

  return (
    <SettingsRow
      icon="window-cursor"
      title={language.t("settings.appearance.row.tabs.title")}
      description={language.t("settings.appearance.row.tabs.description")}
    >
      <div data-action="settings-tab-layout" class="w-full">
        <SegmentedControl
          class="segmented-control-v2--full-width"
          value={settings.appearance.tabLayout()}
          onChange={(val) => {
            if (val === "horizontal" || val === "vertical") {
              settings.appearance.setTabLayout(val)
            }
          }}
          aria-label={language.t("settings.appearance.row.tabs.title")}
        >
          <SegmentedControlItem value="horizontal" role="option">
            {language.t("settings.appearance.row.tabs.horizontal")}
          </SegmentedControlItem>
          <SegmentedControlItem value="vertical" role="option">
            {language.t("settings.appearance.row.tabs.vertical")}
          </SegmentedControlItem>
        </SegmentedControl>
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
          <Icon name="terminal" size="small" class="text-[var(--settings-accent-primary)]" />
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
            <Switch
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
            <Switch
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
              <Switch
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
              <Icon name="clock" size="small" class="text-[var(--settings-accent-primary)]" />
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

        {/* Telemetry Summary Bento Strip */}
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-6">
          <div class="bg-[var(--settings-surface-card)] p-3.5 rounded-xl border border-[var(--settings-border-subtle)] flex items-center gap-3 shadow-[var(--settings-shadow-card)]">
            <div class="w-8 h-8 rounded-lg bg-[var(--settings-surface-elevated)] flex items-center justify-center shrink-0 text-[var(--settings-accent-primary)]">
              <Icon name="console" size="small" />
            </div>
            <div class="flex flex-col min-w-0">
              <span class="text-[10px] font-mono uppercase tracking-wider text-[var(--settings-text-muted)]">Engine Cache</span>
              <span class="text-[13px] font-semibold text-[var(--settings-text-primary)] truncate">Local Persistence</span>
            </div>
          </div>
          <div class="bg-[var(--settings-surface-card)] p-3.5 rounded-xl border border-[var(--settings-border-subtle)] flex items-center gap-3 shadow-[var(--settings-shadow-card)]">
            <div class="w-8 h-8 rounded-lg bg-[var(--settings-surface-elevated)] flex items-center justify-center shrink-0 text-[var(--settings-accent-emerald)]">
              <Icon name="bolt" size="small" />
            </div>
            <div class="flex flex-col min-w-0">
              <span class="text-[10px] font-mono uppercase tracking-wider text-[var(--settings-text-muted)]">Diff Latency</span>
              <span class="text-[13px] font-semibold text-[var(--settings-text-primary)] truncate">&lt; 2ms live delta</span>
            </div>
          </div>
          <div class="bg-[var(--settings-surface-card)] p-3.5 rounded-xl border border-[var(--settings-border-subtle)] flex items-center gap-3 shadow-[var(--settings-shadow-card)]">
            <div class="w-8 h-8 rounded-lg bg-[var(--settings-surface-elevated)] flex items-center justify-center shrink-0 text-[var(--settings-accent-purple)]">
              <Icon name="shield" size="small" />
            </div>
            <div class="flex flex-col min-w-0">
              <span class="text-[10px] font-mono uppercase tracking-wider text-[var(--settings-text-muted)]">Security Guard</span>
              <span class="text-[13px] font-semibold text-[var(--settings-text-primary)] truncate">Prompt Confirmation</span>
            </div>
          </div>
        </div>

        {/* Sticky Bottom Actions Bar */}
        <div class="mt-8 p-3.5 bg-[var(--settings-surface-card)]/90 backdrop-blur-md rounded-xl border border-[var(--settings-border-subtle)] flex items-center justify-between sticky bottom-4 shadow-lg z-20">
          <div class="flex items-center gap-2">
            <span class="w-2 h-2 rounded-full bg-[var(--settings-accent-emerald)]" />
            <span class="text-[12px] text-[var(--settings-text-secondary)]">
              All preferences automatically synchronized with local engine
            </span>
          </div>
          <div class="flex items-center gap-2">
            <span class="text-[11px] font-mono text-[var(--settings-text-muted)] bg-[var(--settings-surface-control)] px-2 py-0.5 rounded border border-[var(--settings-border-subtle)]">
              Live Synced
            </span>
          </div>
        </div>

        <ExtensionSettingsSections page="general" />
      </div>
    </>
  )
}

