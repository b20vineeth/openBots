import { useCommand } from "@/shell/commands/command"
import { useLanguage } from "@/runtime/i18n/language"
import { peekSettingsSurface } from "./surface"
import type { SettingsRootTab } from "./surface"

export function useSettingsDialog(defaultValue?: SettingsRootTab) {
  // A surface is optional in hosts that render the application's parts without its settings routes, such as the
  // component stories; there is simply no dialog to open and the caller stays inert.
  const settings = peekSettingsSurface()

  return () => settings?.open(defaultValue)
}

export function useSettingsCommand() {
  const command = useCommand()
  const language = useLanguage()
  const show = useSettingsDialog()

  command.register("settings", () => [
    {
      id: "settings.open",
      title: language.t("command.settings.open"),
      category: language.t("command.category.settings"),
      keybind: "mod+comma",
      onSelect: show,
    },
  ])

  return show
}
