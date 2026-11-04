import { For, Show, createMemo, createResource, createSignal, type Component } from "solid-js"
import { Icon } from "@openbots/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { externalPlugins, pluginLabel } from "@/providers/catalog/plugin"
import { GlobalPageLoader } from "@/shell/loading/page-loader"
import { SettingsBadge } from "@/settings/components/SettingsBadge"
import { SettingsButton } from "@/settings/components/SettingsButton"
import { SettingsList } from "@/settings/list"

/**
 * Installed plugins come from the running server's inventory, so an entry is shown as active only
 * when the server reports it active. Discovery and installation screens are not shown: the plugin
 * installation route and approval flow do not exist yet.
 */
export const PluginManager: Component = () => {
  const language = useLanguage()
  const sdk = useServerSDK()
  const connected = () => sdk.connection.status() === "connected"
  const [error, setError] = createSignal<string>()
  const [checking, setChecking] = createSignal(false)
  const [busy, setBusy] = createSignal<string>()

  const [plugins, { refetch }] = createResource(
    connected,
    () =>
      sdk.api.plugin
        .list()
        .then((result) => result.data)
        .catch(() => []),
    { initialValue: [] },
  )

  // Built-in tools share the plugin registry but are not installed extensions, so the tab lists
  // only entries that came from a package, a local directory, or the SDK.
  const installed = createMemo(() => externalPlugins(plugins.latest ?? []))
  const packages = createMemo(() => installed().filter((plugin) => plugin.source.type === "package"))

  const report = (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause))

  async function check() {
    setChecking(true)
    setError(undefined)

    try {
      await sdk.api.plugin.check()
      await refetch()
    } catch (cause) {
      report(cause)
    } finally {
      setChecking(false)
    }
  }

  async function update(target: string) {
    setBusy(target)
    setError(undefined)

    try {
      await sdk.api.plugin.update({ targets: [target] })
      await refetch()
    } catch (cause) {
      report(cause)
    } finally {
      setBusy()
    }
  }

  return (
    <div class="settings-section">
      <div class="flex items-center justify-between gap-3">
        <span class="settings-extension-heading text-13-medium">{language.t("settings.extensions.availableAll")}</span>
        <SettingsButton
          size="sm"
          variant="secondary"
          loading={checking()}
          disabled={!connected() || packages().length === 0}
          onClick={() => void check()}
        >
          {checking() ? "Checking…" : "Check for updates"}
        </SettingsButton>
      </div>

      <Show when={error()}>
        <p role="alert" class="text-11-regular text-settings-state-error break-words">
          {error()}
        </p>
      </Show>

      <Show when={connected()} fallback={<GlobalPageLoader />}>
        <Show
          when={installed().length > 0}
          fallback={
            <div class="flex flex-col gap-1 py-3">
              <span class="text-13-regular text-settings-text-secondary">
                {language.t("settings.extensions.empty.plugins.title")}
              </span>
              <span class="text-11-regular text-settings-text-muted">
                {language.t("settings.extensions.empty.plugins.description")}
              </span>
            </div>
          }
        >
          <SettingsList variant="catalog">
            <For each={installed()}>
              {(plugin) => {
                const target = () => (plugin.source.type === "package" ? plugin.source.target : undefined)
                const outdated = () => plugin.source.type === "package" && plugin.source.outdated === true

                const sourceLabel = () => {
                  if (plugin.source.type === "package")
                    return `${plugin.source.target}${plugin.source.version ? ` · ${plugin.source.version}` : ""}`

                  if (plugin.source.type === "local") return plugin.source.path

                  return plugin.source.type
                }

                return (
                  <div class="settings-extension-row" data-slot="plugin-row">
                    <div class="settings-extension-lead">
                      <div class="settings-extension-icon-wrap">
                        <Icon name="cube" class="text-v2-icon-icon-base shrink-0" />
                      </div>
                      <div class="flex min-w-0 flex-col gap-1">
                        <div class="flex min-w-0 flex-wrap items-center gap-2">
                          <span class="settings-extension-name truncate">{pluginLabel(plugin)}</span>
                          <Show when={plugin.state.status === "active"} fallback={<SettingsBadge variant="error">Failed</SettingsBadge>}>
                            <SettingsBadge variant="success">Active</SettingsBadge>
                          </Show>
                          <Show when={outdated()}>
                            <SettingsBadge variant="warning">Update available</SettingsBadge>
                          </Show>
                        </div>
                        <span class="text-11-regular text-settings-text-muted break-all">
                          {sourceLabel()}
                        </span>
                        <Show when={plugin.state.status === "failed" ? plugin.state.error : undefined}>
                          {(message) => <span class="text-11-regular text-settings-state-error break-words">{message()}</span>}
                        </Show>
                      </div>
                    </div>
                    <Show when={outdated() ? target() : undefined}>
                      {(value) => (
                        <SettingsButton
                          size="sm"
                          variant="secondary"
                          loading={busy() === value()}
                          onClick={() => void update(value())}
                        >
                          Update
                        </SettingsButton>
                      )}
                    </Show>
                  </div>
                )
              }}
            </For>
          </SettingsList>
        </Show>
      </Show>
    </div>
  )
}
