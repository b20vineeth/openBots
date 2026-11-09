import { For, Show, createMemo, createResource, createSignal, type Component } from "solid-js"
import { Icon, type IconProps } from "@openbots/ui/icon"
import type { PluginInfo } from "@openbots/client"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { useIntegrations } from "@/providers/catalog/integrations"
import { externalPlugins, pluginLabel } from "@/providers/catalog/plugin"
import { GlobalPageLoader } from "@/shell/loading/page-loader"
import { SettingsBadge } from "@/settings/components/SettingsBadge"
import { SettingsButton } from "@/settings/components/SettingsButton"
import { SettingsDialog } from "@/settings/components/SettingsDialog"
import { SettingsList } from "@/settings/list"
import { useSettingsSurface } from "@/settings/surface"
import { summarizeIntegrations } from "./plugins-overview"

type CategoryCardProps = {
  id: string
  icon: IconProps["name"]
  title: string
  description: string
  summary: string
  badge?: string
  badgeVariant?: "outline" | "warning"
  action?: { label: string; onClick: () => void }
}

function CategoryCard(props: CategoryCardProps) {
  return (
    <div class="settings-plugin-category" data-slot={`plugins-category-${props.id}`}>
      <div class="settings-plugin-category-lead">
        <div class="settings-extension-icon-wrap">
          <Icon name={props.icon} class="text-v2-icon-icon-base shrink-0" />
        </div>
        <div class="flex min-w-0 flex-col gap-1">
          <span class="settings-plugin-category-title">{props.title}</span>
          <span class="settings-plugin-category-description">{props.description}</span>
        </div>
      </div>

      <div class="settings-plugin-category-footer">
        <div class="flex min-w-0 flex-wrap items-center gap-1.5">
          <span class="settings-plugin-category-summary">{props.summary}</span>
          <Show when={props.badge}>
            {(badge) => (
              <SettingsBadge size="sm" variant={props.badgeVariant ?? "outline"}>
                {badge()}
              </SettingsBadge>
            )}
          </Show>
        </div>
        <Show when={props.action}>
          {(action) => (
            <SettingsButton size="sm" variant="ghost" onClick={() => action().onClick()}>
              {action().label}
            </SettingsButton>
          )}
        </Show>
      </div>
    </div>
  )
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
 * The Plugins tab is the extension inventory's navigation hub. It summarizes the surfaces the
 * running server actually exposes, links to the existing managers instead of duplicating them,
 * and marks capabilities without an endpoint as unavailable.
 */
export const PluginManager: Component = () => {
  const language = useLanguage()
  const sdk = useServerSDK()
  const data = useData()
  const surface = useSettingsSurface()
  const integrations = useIntegrations(() => undefined)
  const connected = () => sdk.connection.status() === "connected"
  const [error, setError] = createSignal<string>()
  const [checking, setChecking] = createSignal(false)
  const [busy, setBusy] = createSignal<string>()
  const [viewing, setViewing] = createSignal<PluginInfo>()
  let installedSection: HTMLDivElement | undefined

  const [plugins, { refetch }] = createResource(
    connected,
    () => sdk.api.plugin.list().then((result) => result.data),
    { initialValue: [] as PluginInfo[] },
  )

  // Built-in tools share the plugin registry but are not installed extensions, so the tab lists
  // only entries that came from a package, a local directory, or the SDK.
  const installed = createMemo(() => externalPlugins(plugins.latest ?? []))
  const packages = createMemo(() => installed().filter((plugin) => plugin.source.type === "package"))
  const failed = createMemo(() => installed().filter((plugin) => plugin.state.status === "failed").length)
  const integrationSummary = createMemo(() => summarizeIntegrations(integrations.list()))
  const attention = createMemo(
    () =>
      integrationSummary().connected.filter((integration) =>
        integration.connections.some((connection) => connection.status !== undefined),
      ).length,
  )
  const mcpServers = createMemo(() => data.location.mcp.server.list() ?? [])
  const mcpConnected = createMemo(
    () => mcpServers().filter((server) => server.status.status === "connected").length,
  )

  const pluginLoadError = () => {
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
      <div class="settings-section" data-component="plugins-overview">
        <div class="flex items-center justify-between gap-3">
          <div class="flex min-w-0 flex-col gap-1">
            <span class="settings-extension-heading text-13-medium">{language.t("settings.plugins.title")}</span>
            <span class="text-11-regular text-settings-text-muted">{language.t("settings.plugins.description")}</span>
          </div>
        </div>

        <div class="settings-plugin-categories">
          <CategoryCard
            id="mcp"
            icon="mcp"
            title={language.t("settings.plugins.category.mcp.title")}
            description={language.t("settings.plugins.category.mcp.description")}
            summary={
              mcpServers().length > 0
                ? language.t("settings.plugins.category.mcp.summary", {
                    connected: mcpConnected(),
                    total: mcpServers().length,
                  })
                : language.t("settings.plugins.category.mcp.empty")
            }
            action={{
              label: language.t("settings.plugins.action.manage"),
              onClick: () => surface.select("extensions", "mcps"),
            }}
          />

          <CategoryCard
            id="utcp"
            icon="providers"
            title={language.t("settings.plugins.category.utcp.title")}
            description={language.t("settings.plugins.category.utcp.description")}
            summary={language.t("settings.plugins.category.utcp.summary")}
            badge={language.t("settings.plugins.unavailable")}
            badgeVariant="warning"
          />

          <CategoryCard
            id="installed"
            icon="cube"
            title={language.t("settings.plugins.category.installed.title")}
            description={language.t("settings.plugins.category.installed.description")}
            summary={
              installed().length > 0
                ? language.t("settings.plugins.category.installed.summary", { count: installed().length })
                : language.t("settings.plugins.category.installed.empty")
            }
            badge={
              failed() > 0 ? language.t("settings.plugins.category.installed.failed", { count: failed() }) : undefined
            }
            badgeVariant={failed() > 0 ? "warning" : "outline"}
            action={{
              label: language.t("settings.plugins.action.viewInstalled"),
              onClick: () => installedSection?.scrollIntoView({ behavior: "smooth", block: "start" }),
            }}
          />

          <CategoryCard
            id="available"
            icon="providers"
            title={language.t("settings.plugins.category.available.title")}
            description={language.t("settings.plugins.category.available.description")}
            summary={
              integrationSummary().available.length > 0
                ? language.t("settings.plugins.category.available.summary", {
                    count: integrationSummary().available.length,
                  })
                : language.t("settings.plugins.category.available.empty")
            }
            action={{
              label: language.t("settings.plugins.action.openProviders"),
              onClick: () => surface.select("providers"),
            }}
          />

          <CategoryCard
            id="connected"
            icon="server"
            title={language.t("settings.plugins.category.connected.title")}
            description={language.t("settings.plugins.category.connected.description")}
            summary={
              integrationSummary().connected.length > 0
                ? language.t("settings.plugins.category.connected.summary", {
                    count: integrationSummary().connected.length,
                  })
                : language.t("settings.plugins.category.connected.empty")
            }
            badge={
              attention() > 0
                ? language.t("settings.plugins.category.connected.attention", { count: attention() })
                : undefined
            }
            badgeVariant={attention() > 0 ? "warning" : "outline"}
            action={{
              label: language.t("settings.plugins.action.openProviders"),
              onClick: () => surface.select("providers"),
            }}
          />

          <CategoryCard
            id="settings"
            icon="settings-2"
            title={language.t("settings.plugins.category.settings.title")}
            description={language.t("settings.plugins.category.settings.description")}
            summary={language.t("settings.plugins.category.settings.summary")}
            action={{
              label: language.t("settings.plugins.action.openProviders"),
              onClick: () => surface.select("providers"),
            }}
          />
        </div>
      </div>

      <div class="settings-section" data-component="integration-configuration-references">
        <div class="flex flex-col gap-1">
          <span class="settings-extension-heading text-13-medium">{language.t("settings.plugins.config.title")}</span>
          <span class="text-11-regular text-settings-text-muted">{language.t("settings.plugins.config.description")}</span>
        </div>

        <Show
          when={integrationSummary().environment.length > 0}
          fallback={
            <div class="flex flex-col gap-1 py-3">
              <span class="text-13-regular text-settings-text-secondary">{language.t("settings.plugins.config.empty")}</span>
              <span class="text-11-regular text-settings-text-muted">
                {language.t("settings.plugins.config.emptyDescription")}
              </span>
            </div>
          }
        >
          <SettingsList variant="catalog">
            <For each={integrationSummary().environment}>
              {(entry) => (
                <div class="settings-extension-row" data-slot="integration-config-row">
                  <div class="settings-extension-lead">
                    <div class="settings-extension-icon-wrap">
                      <Icon name="providers" class="text-v2-icon-icon-base shrink-0" />
                    </div>
                    <div class="flex min-w-0 flex-col gap-1">
                      <span class="settings-extension-name truncate">{entry.name}</span>
                      <span class="text-11-regular text-settings-text-muted break-all">{entry.id}</span>
                    </div>
                  </div>
                  <div class="flex flex-wrap items-center justify-end gap-1.5">
                    <For each={entry.names}>
                      {(name) => (
                        <SettingsBadge size="sm" variant="outline">
                          {name}
                        </SettingsBadge>
                      )}
                    </For>
                  </div>
                </div>
              )}
            </For>
          </SettingsList>
        </Show>
      </div>

      <div
        class="settings-section"
        data-component="installed-plugins"
        ref={(element) => (installedSection = element)}
      >
        <div class="flex items-center justify-between gap-3">
          <div class="flex min-w-0 flex-col gap-1">
            <span class="settings-extension-heading text-13-medium">
              {language.t("settings.plugins.installed.title")}
            </span>
            <span class="text-11-regular text-settings-text-muted">
              {language.t("settings.plugins.installed.description")}
            </span>
          </div>
          <SettingsButton
            size="sm"
            variant="secondary"
            loading={checking()}
            disabled={!connected() || packages().length === 0}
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

        <Show when={connected()} fallback={<GlobalPageLoader />}>
          <Show
            when={!pluginLoadError()}
            fallback={
              <div class="flex items-center justify-between gap-3" role="status">
                <span class="text-11-regular text-settings-state-error break-words">{pluginLoadError()}</span>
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
                                fallback={<SettingsBadge variant="error">{language.t("settings.plugins.status.failed")}</SettingsBadge>}
                              >
                                <SettingsBadge variant="success">{language.t("settings.plugins.status.active")}</SettingsBadge>
                              </Show>
                              <Show when={outdated()}>
                                <SettingsBadge variant="warning">{language.t("settings.plugins.status.update")}</SettingsBadge>
                              </Show>
                            </div>
                            <span class="text-11-regular text-settings-text-muted break-all">{pluginSource(plugin)}</span>
                            <Show when={pluginError(plugin)}>
                              {(message) => (
                                <span class="text-11-regular text-settings-state-error break-words">{message()}</span>
                              )}
                            </Show>
                          </div>
                        </div>
                        <div class="flex flex-wrap items-center justify-end gap-2">
                          <SettingsButton size="sm" variant="ghost" onClick={() => setViewing(plugin)}>
                            {language.t("settings.plugins.detail.action")}
                          </SettingsButton>
                          <Show when={outdated() ? target() : undefined}>
                            {(value) => (
                              <SettingsButton
                                size="sm"
                                variant="secondary"
                                loading={busy() === value()}
                                onClick={() => void update(value())}
                              >
                                {language.t("settings.plugins.action.update")}
                              </SettingsButton>
                            )}
                          </Show>
                        </div>
                      </div>
                    )
                  }}
                </For>
              </SettingsList>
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
                label={language.t("settings.plugins.detail.description")}
                value={language.t("settings.plugins.detail.descriptionValue")}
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
                label={language.t("settings.plugins.detail.environment")}
                value={language.t("settings.plugins.detail.environmentValue")}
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
