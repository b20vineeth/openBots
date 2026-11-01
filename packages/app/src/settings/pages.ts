import type { IconProps } from "@openbots/ui/icon"
import type { useLanguage } from "@/runtime/i18n/language"
import type { SettingsProjectTab, SettingsRootTab } from "./surface"

export const pageIcons = {
  general: "sliders",
  appearance: "appearance",
  notifications: "notifications",
  shortcuts: "keyboard",
  projects: "folder",
  workspaces: "outline-worktree",
  providers: "providers",
  extensions: "extensions",
  servers: "server",
  experimental: "flask",
  "gui-extensions": "extensions",
  about: "info",
} as const satisfies Record<SettingsRootTab, IconProps["name"]>

export const projectPageIcons = {
  general: "folder",
  permissions: "lock",
  activity: "bullet-list",
  workspaces: "outline-worktree",
  extensions: "extensions",
} as const satisfies Record<SettingsProjectTab, IconProps["name"]>

export const projectPageLabels = {
  general: "settings.general.section.general",
  permissions: "project.settings.permissions.tab",
  activity: "project.settings.activity.tab",
  workspaces: "settings.tab.workspaces",
  extensions: "settings.tab.extensions",
} as const satisfies Record<SettingsProjectTab, Parameters<ReturnType<typeof useLanguage>["t"]>[0]>

export const pageLabels = {
  general: "settings.tab.preferences",
  appearance: "settings.general.section.appearance",
  notifications: "settings.tab.notifications",
  shortcuts: "settings.shortcuts.title",
  projects: "settings.tab.projects",
  workspaces: "settings.tab.workspaces",
  providers: "settings.providers.title",
  extensions: "settings.tab.extensions",
  servers: "settings.section.server",
  experimental: "settings.tab.experimental",
  "gui-extensions": "settings.guiExtensions.title",
  about: "settings.tab.about",
} as const satisfies Record<SettingsRootTab, Parameters<ReturnType<typeof useLanguage>["t"]>[0]>
