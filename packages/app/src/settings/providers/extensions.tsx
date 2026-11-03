import { Component } from "solid-js"
import { Tabs } from "@openbots/ui/tabs"
import { useLanguage } from "@/runtime/i18n/language"
import { useData } from "@/runtime/server/current"
import { McpServersManager } from "@/settings/extensions/mcp-manager"
import { PluginManager } from "@/settings/extensions/plugin-manager"
import { SkillManager } from "@/settings/extensions/skill-manager"
import type { SettingsView } from "@/settings/surface"
import "@/settings/settings.css"

export const SettingsExtensions: Component<{
  subtab?: SettingsView["subtab"]
  onSubtab: (value: SettingsView["subtab"]) => void
}> = (props) => {
  const language = useLanguage()
  const data = useData()

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="flex flex-col gap-1">
            <h2 class="settings-tab-title">{language.t("settings.tab.extensions")}</h2>
            <span class="text-11-regular text-v2-text-text-muted">{language.t("settings.extensions.description")}</span>
          </div>
        </div>
      </div>

      <div class="settings-tab-body">
        <Tabs
          variant="pill"
          value={props.subtab ?? "mcps"}
          onChange={(value) => {
            if (value === "mcps" || value === "plugins" || value === "skills") props.onSubtab(value)
          }}
          class="settings-extensions-tabs settings-subtabs"
        >
          <Tabs.List>
            <Tabs.Trigger value="mcps">{language.t("settings.extensions.tab.mcps")}</Tabs.Trigger>
            <Tabs.Trigger value="plugins">{language.t("settings.extensions.tab.plugins")}</Tabs.Trigger>
            <Tabs.Trigger value="skills">{language.t("settings.extensions.tab.skills")}</Tabs.Trigger>
          </Tabs.List>

          <Tabs.Content value="mcps">
            <McpServersManager
              defaultScope="global"
              directory={() => data.location.default().directory || undefined}
            />
          </Tabs.Content>

          <Tabs.Content value="plugins">
            <PluginManager />
          </Tabs.Content>

          <Tabs.Content value="skills">
            <SkillManager />
          </Tabs.Content>
        </Tabs>
      </div>
    </>
  )
}
