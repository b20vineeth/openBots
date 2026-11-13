import { type Component, type JSX, Show, createSignal } from "solid-js"
import { Icon, type IconProps } from "@openbots/ui/icon"
import { SettingsButton } from "@/settings/components/SettingsButton"
import { useLanguage } from "@/runtime/i18n/language"
import { useData } from "@/runtime/server/current"
import { McpServersManager } from "@/settings/extensions/mcp-manager"
import { PluginManager } from "@/settings/extensions/plugin-manager"
import { SkillManager } from "@/settings/extensions/skill-manager"
import type { SettingsView } from "@/settings/surface"
import "@/settings/settings.css"

/**
 * MCP Servers, Plugins and Skills are three settings screens rather than tabs of one page: each sidebar item
 * renders its own heading and its own manager, so there is no shared Extensions page, no horizontal tab bar and
 * no overview card layer above the real inventory.
 */
export const SettingsExtensions: Component<{ subtab?: SettingsView["subtab"] }> = (props) => {
  const data = useData()
  const page = () => props.subtab ?? "mcps"

  return (
    <Show
      when={page() === "mcps"}
      fallback={
        <Show when={page() === "plugins"} fallback={<SkillsPage />}>
          <PluginsPage />
        </Show>
      }
    >
      <McpServersPage directory={() => data.location.default().directory || undefined} />
    </Show>
  )
}

/** One heading treatment for all three extension screens, so their layout cannot drift apart. */
function ExtensionPageHeader(props: {
  icon: IconProps["name"]
  title: string
  description: string
  action?: JSX.Element
}) {
  return (
    <div class="settings-tab-header" data-component="settings-page-header">
      <div class="settings-tab-header-row flex items-center justify-between gap-4">
        <div class="flex min-w-0 items-center gap-3">
          <div class="settings-extension-icon-wrap flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--settings-surface-control)]">
            <Icon name={props.icon} class="size-5 shrink-0 text-v2-icon-icon-base" />
          </div>
          <div class="flex min-w-0 flex-col gap-1">
            <h2 class="settings-tab-title truncate">{props.title}</h2>
            <span class="text-11-regular text-v2-text-text-muted">{props.description}</span>
          </div>
        </div>
        <Show when={props.action}>{props.action}</Show>
      </div>
    </div>
  )
}

function McpServersPage(props: { directory: () => string | undefined }) {
  const language = useLanguage()

  return (
    <>
      <ExtensionPageHeader
        icon="mcp"
        title={language.t("settings.extensions.mcps.title")}
        description={language.t("settings.extensions.mcps.description")}
      />
      <div class="settings-tab-body">
        <McpServersManager defaultScope="global" directory={props.directory} />
      </div>
    </>
  )
}

function PluginsPage() {
  const language = useLanguage()
  const [installOpen, setInstallOpen] = createSignal(false)

  return (
    <>
      <ExtensionPageHeader
        icon="cube"
        title={language.t("settings.extensions.plugins.title")}
        description={language.t("settings.extensions.plugins.description")}
        action={
          <SettingsButton variant="primary" onClick={() => setInstallOpen(true)}>
            {language.t("settings.plugins.install")}
          </SettingsButton>
        }
      />
      <div class="settings-tab-body">
        <PluginManager installOpen={installOpen()} onInstallOpenChange={setInstallOpen} />
      </div>
    </>
  )
}

function SkillsPage() {
  const language = useLanguage()

  return (
    <>
      <ExtensionPageHeader
        icon="post-skill"
        title={language.t("settings.extensions.skills.title")}
        description={language.t("settings.extensions.skills.description")}
      />
      <div class="settings-tab-body">
        <SkillManager />
      </div>
    </>
  )
}
