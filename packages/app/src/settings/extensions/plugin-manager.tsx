import { For, Show, createMemo, createResource, createSignal, type Component } from "solid-js"
import { Icon } from "@openbots/ui/icon"
import type { PluginInfo } from "@openbots/client"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { externalPlugins, pluginLabel } from "@/providers/catalog/plugin"
import { GlobalPageLoader } from "@/shell/loading/page-loader"
import { SettingsBadge } from "@/settings/components/SettingsBadge"
import { SettingsButton } from "@/settings/components/SettingsButton"
import { SettingsDialog } from "@/settings/components/SettingsDialog"
import { SettingsList } from "@/settings/list"
import { SettingsSearchField } from "@/settings/search-field"
import { filterPlugins, type PluginStatusFilter } from "./plugins-overview"

const statusFilters: readonly PluginStatusFilter[] = ["all", "active", "failed"]

const statusFilterLabels: Record<PluginStatusFilter, string> = {
  all: "settings.plugins.filter.all",
  active: "settings.plugins.filter.active",
  failed: "settings.plugins.filter.failed",
}

function DetailRow(props: { label: string; value: string }) {
  return (
    <div class="settings-plugin-detail-row">
      <span class="settings-plugin-detail-label">{props.label}</span>
      <span class="settings-plugin-detail-value">{props.value}</span>
    </div>
  )
}

function pluginError(plugin: PluginInfo) {
  return plugin.state.status === "failed" ? plugin.state.error : undefined
}

function pluginSource(plugin: PluginInfo) {
  if (plugin.source.type === "package")
    return `${plugin.source.target}${plugin.source.version ? ` · ${plugin.source.version}` : ""}`

  if (plugin.source.type === "local") return plugin.source.path

  return plugin.source.type
}

/**
 * The Plugins screen manages the inventory the running server actually loaded. The server exposes
 * listing, update checks and updates; installation and removal are CLI operations (`openbots plugin
 * add|remove`) with no route, so this screen offers no action the API cannot perform.
 */
export const PluginManager: Component = () => {
  const language = useLanguage()
  const sdk = useServerSDK()
  const connected = () => sdk.connection.status() === "connected"
  const [error, setError] = createSignal<string>()
  const [checking, setChecking] = createSignal(false)
  const [busy, setBusy] = createSignal<string>()
  const [viewing, setViewing] = createSignal<PluginInfo>()
  const [query, setQuery] = createSignal("")
  const [status, setStatus] = createSignal<PluginStatusFilter>("all")

  const [plugins, { refetch }] = createResource(
    connected,
    () => sdk.api.plugin.list().then((result) => result.data),
    { initialValue: [] as PluginInfo[] },
  )

  // Built-in registry entries share the plugin registry but are not installed extensions, so the
  // screen lists only entries that came from a package, a local directory, or the SDK.
  const installed = createMemo(() => externalPlugins(plugins.latest ?? []))
  const visible = createMemo(() => filterPlugins(installed(), { query: query(), status: status() }))

  const loadError = () => {
    const cause = plugins.error

    if (!cause) return
    return cause instanceof Error ? cause.message : String(cause)
  }

  const report = (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause))

  const features = (plugin: PluginInfo) =>
    [
      plugin.features.server ? language.t("settings.plugins.detail.feature.server") : undefined,
      plugin.features.tui ? language.t("settings.plugins.detail.feature.tui") : undefined,
      plugin.features.rpc ? language.t("settings.plugins.detail.feature.rpc") : undefined,
    ].filter((value): value is string => value !== undefined)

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
    <>
      <div class="settings-section" data-component="installed-plugins">
        <div class="flex flex-wrap items-center gap-2">
          <div class="min-w-0 flex-1">
            <SettingsSearchField
              value={query()}
              placeholder={language.t("settings.plugins.search")}
              active
              onInput={setQuery}
            />
          </div>
          <div class="flex items-center gap-1" role="group" aria-label={language.t("settings.plugins.filter.label")}>
            <For each={statusFilters}>
              {(value) => (
                <SettingsButton
                  size="sm"
                  variant={status() === value ? "secondary" : "ghost"}
                  aria-pressed={status() === value}
                  onClick={() => setStatus(value)}
                >
                  {language.t(statusFilterLabels[value])}
                </SettingsButton>
              )}
            </For>
          </div>
          <SettingsButton
            size="sm"
            variant="secondary"
            loading={plugins.loading}
            disabled={!connected()}
            onClick={() => void refetch()}
          >
            {language.t("settings.plugins.refresh")}
          </SettingsButton>
          <SettingsButton
            size="sm"
            variant="secondary"
            loading={checking()}
            disabled={!connected() || installed().length === 0}
            onClick={() => void check()}
          >
            {language.t("settings.plugins.installed.check")}
          </SettingsButton>
        </div>

        <Show when={error()}>
          {(message) => (
            <p role="alert" class="text-11-regular text-settings-state-error break-words">
              {message()}
            </p>
          )}
        </Show>

        <Show
          when={connected()}
          fallback={
            <div class="flex flex-col gap-1 py-3" role="status">
              <span class="text-13-regular text-settings-text-secondary">
                {language.t("settings.plugins.unavailable.title")}
              </span>
              <span class="text-11-regular text-settings-text-muted">
                {language.t("settings.plugins.unavailable.description")}
              </span>
            </div>
          }
        >
          <Show when={!plugins.loading} fallback={<GlobalPageLoader />}>
            <Show
              when={!loadError()}
              fallback={
                <div class="flex items-center justify-between gap-3" role="status">
                  <span class="text-11-regular text-settings-state-error break-words">
                    {language.t("settings.plugins.loadFailed")}: {loadError()}
                  </span>
                  <SettingsButton size="sm" variant="ghost" onClick={() => void refetch()}>
                    {language.t("settings.plugins.retry")}
                  </SettingsButton>
                </div>
              }
            >
              <Show
                when={installed().length > 0}
                fallback={
                  <div class="flex flex-col gap-1 py-3">
                    <span class="text-13-regular text-settings-text-secondary">
                      {language.t("settings.plugins.empty.title")}
                    </span>
                    <span class="text-11-regular text-settings-text-muted">
                      {language.t("settings.plugins.empty.description")}
                    </span>
                  </div>
                }
              >
                <Show
                  when={visible().length > 0}
                  fallback={
                    <div class="flex flex-col gap-1 py-3">
                      <span class="text-13-regular text-settings-text-secondary">
                        {language.t("settings.plugins.filtered.title")}
                      </span>
                      <span class="text-11-regular text-settings-text-muted">
                        {language.t("settings.plugins.filtered.description")}
                      </span>
                    </div>
                  }
                >
                  <SettingsList variant="catalog">
                    <For each={visible()}>
                      {(plugin) => {
                        const target = () => (plugin.source.type === "package" ? plugin.source.target : undefined)
                        const outdated = () => plugin.source.type === "package" && plugin.source.outdated === true

                        return (
                          <div class="settings-extension-row" data-slot="plugin-row">
                            <div class="settings-extension-lead">
                              <div class="settings-extension-icon-wrap">
                                <Icon name="cube" class="text-v2-icon-icon-base shrink-0" />
                              </div>
                              <div class="flex min-w-0 flex-col gap-1">
                                <div class="flex min-w-0 flex-wrap items-center gap-2">
                                  <span class="settings-extension-name truncate">{pluginLabel(plugin)}</span>
                                  <Show
                                    when={plugin.state.status === "active"}
                                    fallback={
                                      <SettingsBadge variant="error">
                                        {language.t("settings.plugins.status.failed")}
                                      </SettingsBadge>
                                    }
                                  >
                                    <SettingsBadge variant="success">
                                      {language.t("settings.plugins.status.active")}
                                    </SettingsBadge>
                                  </Show>
                                  <Show when={outdated()}>
                                    <SettingsBadge variant="warning">
                                      {language.t("settings.plugins.status.update")}
                                    </SettingsBadge>
                                  </Show>
                                </div>
                                <span class="text-11-regular text-settings-text-muted break-all">
                                  {pluginSource(plugin)}
                                </span>
                                <Show when={pluginError(plugin)}>
                                  {(message) => (
                                    <span class="text-11-regular text-settings-state-error break-words">
                                      {message()}
                                    </span>
                                  )}
                                </Show>
                              </div>
                            </div>
                            <div class="flex flex-wrap items-center justify-end gap-2">
                              <Show when={target() && outdated()}>
                                <SettingsButton
                                  size="sm"
                                  variant="secondary"
                                  loading={busy() === target()}
                                  disabled={busy() === target()}
                                  onClick={() => void update(target()!)}
                                >
                                  {language.t("settings.plugins.action.update")}
                                </SettingsButton>
                              </Show>
                              <SettingsButton size="sm" variant="ghost" onClick={() => setViewing(plugin)}>
                                {language.t("settings.plugins.detail.action")}
                              </SettingsButton>
                            </div>
                          </div>
                        )
                      }}
                    </For>
                  </SettingsList>
                </Show>
              </Show>
            </Show>
          </Show>
        </Show>
      </div>

      <Show when={viewing()}>
        {(plugin) => (
          <SettingsDialog
            open
            maxWidth="lg"
            onClose={() => setViewing(undefined)}
            title={pluginLabel(plugin())}
            description={pluginSource(plugin())}
            footer={
              <SettingsButton variant="ghost" onClick={() => setViewing(undefined)}>
                {language.t("settings.plugins.detail.close")}
              </SettingsButton>
            }
          >
            <div class="settings-plugin-detail-grid">
              <DetailRow
                label={language.t("settings.plugins.detail.status")}
                value={language.t(
                  plugin().state.status === "active" ? "settings.plugins.status.active" : "settings.plugins.status.failed",
                )}
              />
              <DetailRow
                label={language.t("settings.plugins.detail.features")}
                value={features(plugin()).join(", ") || language.t("settings.plugins.detail.none")}
              />
              <DetailRow
                label={language.t("settings.plugins.detail.tools")}
                value={language.t("settings.plugins.detail.toolsValue")}
              />
              <DetailRow
                label={language.t("settings.plugins.detail.permissions")}
                value={language.t("settings.plugins.detail.permissionsValue")}
              />
              <DetailRow
                label={language.t("settings.plugins.detail.test")}
                value={language.t("settings.plugins.detail.testValue")}
              />
              <DetailRow
                label={language.t("settings.plugins.detail.configuration")}
                value={language.t("settings.plugins.detail.configurationValue")}
              />
              <DetailRow
                label={language.t("settings.plugins.detail.errors")}
                value={pluginError(plugin()) ?? language.t("settings.plugins.detail.errorsNone")}
              />
            </div>
          </SettingsDialog>
        )}
      </Show>
    </>
  )
}
