import { Component, Show, createMemo } from "solid-js"
import { createMediaQuery } from "@solid-primitives/media"
import {
  SettingsSelect,
  SettingsSwitch,
  SettingsSegmentedControl,
  SettingsIcon,
  type SettingsSelectOption,
} from "@/settings/components"
import { RowIconBadge } from "@/settings/icons"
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
      variant="caution"
      icon={<RowIconBadge name="shield-alert" tint="red" />}
      title={language.t("command.permissions.autoaccept.enable")}
      description={language.t("settings.permissions.autoAccept.default.description")}
      badge={
        <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--settings-state-error-bg)] text-[var(--settings-state-error)]">
          <SettingsIcon name="warning" size="small" />
          {language.t("settings.general.card.caution")}
        </span>
      }
      warning={language.t("settings.general.card.permissions.warning")}
    >
      <div class="settings-card-footer-control" data-action="settings-auto-accept-permissions">
        <span>{language.t("settings.general.card.permissions.footer")}</span>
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
      icon={<RowIconBadge name="folder-open" tint="amber" />}
      title={language.t("settings.workspaces.default.title")}
      description={language.t("settings.workspaces.default.description")}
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
      icon={<RowIconBadge name="terminal" tint="teal" />}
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
      icon={<RowIconBadge name="terminal" tint="teal" />}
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
      icon={<RowIconBadge name="git-branch" tint="blue" />}
      title={language.t("settings.general.row.followUpBehavior.title")}
      description={language.t("settings.general.row.followUpBehavior.description", {
        keybind: formatKeybind("mod+enter", language.t),
      })}
    >
      <div class="w-full">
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
      icon={<RowIconBadge name="languages" tint="purple" />}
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
    {
      value: "horizontal" as const,
      label: language.t("settings.appearance.row.tabs.horizontal"),
      icon: <SettingsIcon name="layout-bottom" size="small" />,
    },
    {
      value: "vertical" as const,
      label: language.t("settings.appearance.row.tabs.vertical"),
      icon: <SettingsIcon name="layout-left" size="small" />,
    },
  ])

  return (
    <SettingsRow
      title={language.t("settings.appearance.row.tabs.title")}
      description="Choose horizontal or vertical session tab layout."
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
    <div class="settings-general-sections">
      <section class="settings-section settings-general-group">
        <h3 class="settings-general-section-label">{language.t("settings.group.workspace")}</h3>
        <SettingsList>
          <LanguageSetting />
          <WorkspaceDestinationSetting />
          <TabLayoutSetting />
          <TerminalPlacementSetting />
        </SettingsList>
      </section>

      <section class="settings-section settings-general-group">
        <h3 class="settings-general-section-label">{language.t("settings.group.ai")}</h3>
        <SettingsList>
          <AutoApprovePermissionsSetting />

          <SettingsRow
            icon={<RowIconBadge name="bot" tint="violet" />}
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

          <FollowUpBehaviorSetting />
          <ExtensionSettingsSections page="general" section="general" />
        </SettingsList>
      </section>

      <section class="settings-section settings-general-group">
        <h3 class="settings-general-section-label">{language.t("settings.general.timeline.heading")}</h3>
        <SettingsList>
          <SettingsRow
            icon={<RowIconBadge name="history" tint="purple" />}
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

          <div class="settings-timeline-card-wrapper">
            <TimelineDetailControl
              value={settings.general.timelineDetail()}
              onChange={settings.general.setTimelineDetail}
            />
          </div>
        </SettingsList>
      </section>

      <Show when={mobile()}>
        <section class="settings-section settings-general-group">
          <h3 class="settings-general-section-label">{language.t("settings.group.general")}</h3>
          <SettingsList>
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
          </SettingsList>
        </section>
      </Show>
    </div>
  )

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="settings-general-heading">
            <div class="settings-general-title-row">
              <h2 class="settings-tab-title">{language.t("settings.general.header.title")}</h2>
            </div>
            <span class="settings-general-subtitle">{language.t("settings.general.header.description")}</span>
          </div>
        </div>
      </div>
      <div class="settings-tab-body settings-tab-body--sectioned">
        <GeneralSection />

        <ExtensionSettingsSections page="general" />
      </div>
    </>
  )
}
