import { For, Show, type Component } from "solid-js"
import type { Mcp } from "@openbots/schema/mcp"
import { useLanguage } from "@/runtime/i18n/language"
import { SettingsButton } from "@/settings/components/SettingsButton"
import { SettingsDialog } from "@/settings/components/SettingsDialog"
import { SettingsList } from "@/settings/list"

/**
 * Read-only tool catalog of one MCP server. Tools are whatever the connected server reported at discovery time;
 * this view never exposes the server's command, environment, or headers.
 */
export const McpToolsDialog: Component<{
  server: string
  tools: readonly Mcp.ToolInfo[] | undefined
  connected: boolean
  loading: boolean
  onRefresh: () => void
  onClose: () => void
}> = (props) => {
  const language = useLanguage()

  return (
    <SettingsDialog
      open
      maxWidth="lg"
      onClose={props.onClose}
      title={language.t("settings.mcp.tools.title", { name: props.server })}
      description={language.t("settings.mcp.tools.description")}
      footer={
        <>
          <SettingsButton
            variant="ghost"
            loading={props.loading}
            onClick={props.onRefresh}
            disabled={props.loading || !props.connected}
          >
            {language.t("settings.mcp.tools.refresh")}
          </SettingsButton>
          <SettingsButton variant="secondary" onClick={props.onClose}>
            {language.t("common.close")}
          </SettingsButton>
        </>
      }
    >
      <div class="flex max-h-[60vh] min-h-24 flex-col overflow-y-auto pe-1">
        <Show
          when={props.connected}
          fallback={
            <p class="text-11-regular text-settings-text-muted" role="status">
              {language.t("settings.mcp.tools.disconnected")}
            </p>
          }
        >
          <Show
            when={!props.loading}
            fallback={
              <div class="flex items-center gap-2 py-2" role="status">
                <span class="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                <span class="text-11-regular text-settings-text-muted">{language.t("settings.mcp.tools.loading")}</span>
              </div>
            }
          >
            <Show
              when={(props.tools ?? []).length > 0}
              fallback={
                <p class="text-11-regular text-settings-text-muted" role="status">
                  {language.t("settings.mcp.tools.empty")}
                </p>
              }
            >
              <SettingsList variant="catalog">
                <For each={props.tools}>
                  {(tool) => (
                    <div class="settings-extension-row flex-col items-start gap-1">
                      <div class="flex w-full items-center gap-2">
                        <span class="settings-extension-name truncate font-mono">{tool.name}</span>
                      </div>
                      <Show when={tool.description}>
                        {(description) => (
                          <span class="text-11-regular text-settings-text-muted">{description()}</span>
                        )}
                      </Show>
                      <Show when={tool.parameters.length > 0}>
                        <div class="flex flex-wrap gap-1">
                          <For each={tool.parameters}>
                            {(parameter) => (
                              <span class="rounded border border-settings-border-subtle px-1.5 py-0.5 font-mono text-[10px] text-settings-text-secondary">
                                {parameter.name}: {parameter.type}
                                {parameter.required ? " *" : ""}
                              </span>
                            )}
                          </For>
                        </div>
                      </Show>
                    </div>
                  )}
                </For>
              </SettingsList>
            </Show>
          </Show>
        </Show>
      </div>
    </SettingsDialog>
  )
}
