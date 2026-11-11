import type { IconProps } from "@openbots/ui/icon"
import type { useLanguage } from "@/runtime/i18n/language"
import type { SettingsProjectTab, SettingsRootTab } from "./surface"

export const pageIcons = {
  profile: "user",
  general: "sliders",
  appearance: "appearance",
  browser: "globe",
  environments: "lock",
  notifications: "notifications",
  shortcuts: "keyboard",
  projects: "folder",
  providers: "providers",
  agents: "user",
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
  skills: "post-skill",
} as const satisfies Record<SettingsProjectTab, IconProps["name"]>

export const projectPageLabels = {
  general: "settings.general.section.general",
  permissions: "project.settings.permissions.tab",
  activity: "project.settings.activity.tab",
  skills: "project.settings.skills.tab",
} as const satisfies Record<SettingsProjectTab, Parameters<ReturnType<typeof useLanguage>["t"]>[0]>

export const pageLabels = {
  profile: "settings.tab.profile",
  general: "settings.tab.preferences",
  appearance: "settings.general.section.appearance",
  browser: "settings.browser.title",
  environments: "settings.environments.nav",
  notifications: "settings.tab.notifications",
  shortcuts: "settings.shortcuts.title",
  projects: "settings.tab.projects",
  providers: "settings.providers.title",
  agents: "settings.tab.agents",
  extensions: "settings.tab.extensions",
  servers: "settings.section.server",
  experimental: "settings.tab.experimental",
  "gui-extensions": "settings.guiExtensions.title",
  about: "settings.tab.about",
} as const satisfies Record<SettingsRootTab, Parameters<ReturnType<typeof useLanguage>["t"]>[0]>
