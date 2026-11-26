import { For, Show, createMemo, createResource, createSignal, type Component } from "solid-js"
import { Icon } from "@openbots/ui/icon"
import type { JsonValue, PluginInfo, PluginPreview } from "@openbots/client"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { externalPlugins, pluginLabel } from "@/providers/catalog/plugin"
import { GlobalPageLoader } from "@/shell/loading/page-loader"
import { showToast } from "@/shell/notifications/toast"
import { SettingsBadge } from "@/settings/components/SettingsBadge"
import { SettingsButton } from "@/settings/components/SettingsButton"
import { SettingsDialog } from "@/settings/components/SettingsDialog"
import { SettingsTextarea, SettingsTextInput } from "@/settings/components/SettingsInput"
import { SettingsSelect } from "@/settings/components/SettingsSelect"
import { SettingsList } from "@/settings/list"
import { SettingsSearchField } from "@/settings/search-field"
import { answerApproval } from "./approval"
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

/** The configured target: packages keep their spec; local plugins are configured by folder. */
function pluginTarget(plugin: PluginInfo) {
  if (plugin.source.type === "package") return plugin.source.target
  if (plugin.source.type !== "local") return undefined
  if (plugin.state.status === "disabled") return plugin.source.path
  const separator = Math.max(plugin.source.path.lastIndexOf("/"), plugin.source.path.lastIndexOf("\\"))
  return separator > 0 ? plugin.source.path.slice(0, separator) : plugin.source.path
}

function optionsText(plugin: PluginInfo) {
  return plugin.options && Object.keys(plugin.options).length > 0 ? JSON.stringify(plugin.options, null, 2) : ""
}

const defaultManagement = {
  enable: false,
  disable: false,
  configure: false,
  uninstall: false,
  update: false,
}

/**
 * The Plugins screen manages the inventory the running server actually loaded. Installation writes the
 * global config through the plugin route; packages are installed with npm scripts disabled, and local
 * folders are validated before their path is saved.
 */
export const PluginManager: Component<{ installOpen: boolean; onInstallOpenChange: (open: boolean) => void }> = (
  props,
) => {
  const language = useLanguage()
  const platform = usePlatform()
  const sdk = useServerSDK()
  const connected = () => sdk.connection.status() === "connected"
  const [error, setError] = createSignal<string>()
  const [checking, setChecking] = createSignal(false)
  const [busy, setBusy] = createSignal<string>()
  const [viewing, setViewing] = createSignal<PluginInfo>()
  const [configuring, setConfiguring] = createSignal<PluginInfo>()
  const [confirmingUninstall, setConfirmingUninstall] = createSignal(false)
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

  /**
   * The backend records the operation, and a person answers it in the protected surface, which signs
   * the answer. This window never asserts the approval itself: it passes the signed proof, which the
   * server checks against the record, so a caller holding only the server credential cannot approve
   * its own installation. The install call then spends that record once. Returns undefined when the
   * person dismissed the confirmation, so the caller performs nothing.
   */
  async function approve(input: Parameters<typeof sdk.api.plugin.approval>[0]) {
    const requested = await sdk.api.plugin.approval(input)
    const view = requested.data
    const proof = await answerApproval(
      platform,
      { approvalID: view.id, fingerprint: view.fingerprint, target: view.request.target },
      () => sdk.api["server.extension"].approval.cancel({ approvalID: view.id }),
    )

    if (proof === undefined) return undefined
    await sdk.api["server.extension"].approval.decide({
      approvalID: view.id,
      decision: "approve",
      ...(proof === "unsigned" ? {} : { proof }),
    })
    return view.id
  }

  /**
   * An installed plugin appears in the inventory once the backend's configuration reload has
   * activated it, which can settle just after the install response. Re-read until the plugin that
   * was just installed is present, so the screen never shows the state before the installation.
   */
  async function refreshInstalled(target: string) {
    for (let attempt = 0; attempt < 25; attempt++) {
      await refetch()
      if ((plugins() ?? []).some((plugin) => pluginTarget(plugin) === target)) return
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }

  async function update(target: string) {
    setBusy(target)
    setError(undefined)

    try {
      const approval = await approve({ action: "update", target })

      if (approval === undefined) return
      await sdk.api.plugin.update({ targets: [target], approvals: { [target]: approval } })
      await refetch()
    } catch (cause) {
      report(cause)
    } finally {
      setBusy()
    }
  }

  async function setEnabled(plugin: PluginInfo) {
    const target = pluginTarget(plugin)
    if (!target) return
    const enabled = plugin.state.status === "disabled"
    setBusy(target)
    setError(undefined)

    try {
      const approval = enabled ? await approve({ action: "enable", target }) : undefined

      if (enabled && approval === undefined) return
      await sdk.api.plugin.enabled({ target, enabled, ...(approval === undefined ? {} : { approval }) })
      await refetch()
    } catch (cause) {
      report(cause)
    } finally {
      setBusy()
    }
  }

  async function uninstall(plugin: PluginInfo) {
    const target = pluginTarget(plugin)
    if (!target) return
    setBusy(target)
    setError(undefined)

    try {
      const approval = await approve({ action: "uninstall", target })

      if (approval === undefined) return
      await sdk.api.plugin.remove({ target, approval })
      setConfirmingUninstall(false)
      setViewing(undefined)
      await refetch()
      showToast({ variant: "success", title: language.t("settings.plugins.uninstall.success") })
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
                  <div class="flex flex-col items-start gap-2 py-3" role="status">
                    <span class="text-13-regular text-settings-text-secondary">
                      {language.t("settings.plugins.empty.title")}
                    </span>
                    <span class="text-11-regular text-settings-text-muted">
                      {language.t("settings.plugins.empty.description")}
                    </span>
                    <SettingsButton size="sm" variant="primary" onClick={() => props.onInstallOpenChange(true)}>
                      {language.t("settings.plugins.install")}
                    </SettingsButton>
                  </div>
                }
              >
                <Show
                  when={visible().length > 0}
                  fallback={
                    <div class="flex flex-col gap-1 py-3" role="status">
                      <span class="text-13-regular text-settings-text-secondary">
                        {language.t(
                          query().trim()
                            ? "settings.plugins.filtered.searchTitle"
                            : status() === "active"
                              ? "settings.plugins.filtered.activeTitle"
                              : "settings.plugins.filtered.failedTitle",
                        )}
                      </span>
                      <span class="text-11-regular text-settings-text-muted">
                        {language.t("settings.plugins.filtered.description")}
                      </span>
                      <SettingsButton
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setQuery("")
                          setStatus("all")
                        }}
                      >
                        {language.t("settings.plugins.filtered.clear")}
                      </SettingsButton>
                    </div>
                  }
                >
                  <SettingsList variant="catalog">
                    <For each={visible()}>
                      {(plugin) => {
                        const target = () => pluginTarget(plugin)
                        const outdated = () => plugin.source.type === "package" && plugin.source.outdated === true
                        const actions = () => plugin.management ?? defaultManagement
                        const disabled = () => plugin.state.status === "disabled"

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
                                      <Show
                                        when={disabled()}
                                        fallback={
                                          <SettingsBadge variant="error">
                                            {language.t("settings.plugins.status.failed")}
                                          </SettingsBadge>
                                        }
                                      >
                                        <SettingsBadge variant="outline">
                                          {language.t("settings.plugins.status.disabled")}
                                        </SettingsBadge>
                                      </Show>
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
                              <Show when={actions().enable || actions().disable}>
                                <SettingsButton
                                  size="sm"
                                  variant="ghost"
                                  loading={busy() === target()}
                                  disabled={busy() === target()}
                                  onClick={() => void setEnabled(plugin)}
                                >
                                  {language.t(
                                    disabled() ? "settings.plugins.action.enable" : "settings.plugins.action.disable",
                                  )}
                                </SettingsButton>
                              </Show>
                              <Show when={actions().configure}>
                                <SettingsButton
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => {
                                    setConfirmingUninstall(false)
                                    setConfiguring(plugin)
                                  }}
                                >
                                  {language.t("settings.plugins.action.configure")}
                                </SettingsButton>
                              </Show>
                              <Show when={target() && outdated() && actions().update}>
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
                              <SettingsButton
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setConfirmingUninstall(false)
                                  setViewing(plugin)
                                }}
                              >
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

      <PluginInstallDialog
        open={props.installOpen}
        onClose={() => props.onInstallOpenChange(false)}
        onInstalled={(target) => void refreshInstalled(target)}
      />

      <Show when={viewing()}>
        {(plugin) => (
          <SettingsDialog
            open
            maxWidth="lg"
            onClose={() => {
              setConfirmingUninstall(false)
              setViewing(undefined)
            }}
            title={pluginLabel(plugin())}
            description={pluginSource(plugin())}
            footer={
              <>
                <Show when={(plugin().management ?? defaultManagement).uninstall}>
                  <SettingsButton
                    variant="danger"
                    loading={busy() === pluginTarget(plugin())}
                    onClick={() => (confirmingUninstall() ? void uninstall(plugin()) : setConfirmingUninstall(true))}
                  >
                    {language.t(
                      confirmingUninstall()
                        ? "settings.plugins.uninstall.confirmAction"
                        : "settings.plugins.action.uninstall",
                    )}
                  </SettingsButton>
                </Show>
                <SettingsButton variant="ghost" onClick={() => setViewing(undefined)}>
                  {language.t("settings.plugins.detail.close")}
                </SettingsButton>
              </>
            }
          >
            <div class="settings-plugin-detail-grid">
              <Show when={confirmingUninstall()}>
                <p role="alert" class="rounded-lg border border-current px-3 py-2 text-11-regular text-settings-state-error">
                  {language.t("settings.plugins.uninstall.confirmBody")}
                </p>
              </Show>
              <DetailRow
                label={language.t("settings.plugins.detail.status")}
                value={language.t(
                  plugin().state.status === "active"
                    ? "settings.plugins.status.active"
                    : plugin().state.status === "disabled"
                      ? "settings.plugins.status.disabled"
                      : "settings.plugins.status.failed",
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
                label={language.t("settings.plugins.detail.configuration")}
                value={language.t(
                  (plugin().management ?? defaultManagement).configure
                    ? "settings.plugins.detail.configurationManaged"
                    : "settings.plugins.detail.configurationValue",
                )}
              />
              <Show when={plugin().options}>
                {(options) => (
                  <DetailRow
                    label={language.t("settings.plugins.detail.options")}
                    value={JSON.stringify(options(), null, 2)}
                  />
                )}
              </Show>
              <DetailRow
                label={language.t("settings.plugins.detail.errors")}
                value={pluginError(plugin()) ?? language.t("settings.plugins.detail.errorsNone")}
              />
            </div>
          </SettingsDialog>
        )}
      </Show>

      <Show when={configuring()}>
        {(plugin) => (
          <PluginConfigureDialog
            plugin={plugin()}
            onClose={() => setConfiguring(undefined)}
            onSaved={() => {
              setConfiguring(undefined)
              void refetch()
            }}
          />
        )}
      </Show>
    </>
  )
}

const PluginConfigureDialog: Component<{ plugin: PluginInfo; onClose: () => void; onSaved: () => void }> = (props) => {
  const language = useLanguage()
  const sdk = useServerSDK()
  const [text, setText] = createSignal(optionsText(props.plugin))
  const [error, setError] = createSignal<string>()
  const [saving, setSaving] = createSignal(false)

  const save = async () => {
    setSaving(true)
    setError(undefined)
    try {
      const parsed: unknown = text().trim() ? JSON.parse(text()) : {}
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        throw new Error(language.t("settings.plugins.configure.invalid"))
      const target = pluginTarget(props.plugin)
      if (!target) throw new Error(language.t("settings.plugins.configure.unavailable"))
      await sdk.api.plugin.configure({ target, options: parsed as Record<string, unknown> })
      showToast({ variant: "success", title: language.t("settings.plugins.configure.success") })
      props.onSaved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <SettingsDialog
      open
      maxWidth="lg"
      onClose={props.onClose}
      title={language.t("settings.plugins.configure.title", { name: pluginLabel(props.plugin) })}
      description={language.t("settings.plugins.configure.description")}
      footer={
        <>
          <SettingsButton variant="ghost" disabled={saving()} onClick={props.onClose}>
            {language.t("common.cancel")}
          </SettingsButton>
          <SettingsButton variant="primary" loading={saving()} onClick={() => void save()}>
            {language.t("common.save")}
          </SettingsButton>
        </>
      }
    >
      <div class="flex flex-col gap-3">
        <Show when={error()}>
          {(message) => (
            <p role="alert" class="rounded-lg border border-current px-3 py-2 text-11-regular text-settings-state-error break-words">
              {message()}
            </p>
          )}
        </Show>
        <label class="flex flex-col gap-1">
          <span class="text-11-medium text-settings-text-secondary">
            {language.t("settings.plugins.configure.options")}
          </span>
          <SettingsTextarea
            rows={10}
            spellcheck={false}
            value={text()}
            class="font-[var(--settings-font-mono)]"
            placeholder={'{\n  "example": true\n}'}
            onInput={(event) => setText(event.currentTarget.value)}
          />
          <span class="text-11-regular text-settings-text-muted">
            {language.t("settings.plugins.configure.optionsHint")}
          </span>
        </label>
      </div>
    </SettingsDialog>
  )
}

const PluginInstallDialog: Component<{
  open: boolean
  onClose: () => void
  /** The installed plugin's configured target, so the inventory can be read until it appears. */
  onInstalled: (target: string) => void
}> = (props) => {
  const language = useLanguage()
  const platform = usePlatform()
  const sdk = useServerSDK()
  const [type, setType] = createSignal<"package" | "local">("package")
  const [value, setValue] = createSignal("")
  const [preview, setPreview] = createSignal<PluginPreview>()
  const [approved, setApproved] = createSignal(false)
  const [options, setOptions] = createSignal("")
  const [error, setError] = createSignal<string>()
  const [validating, setValidating] = createSignal(false)
  const [installing, setInstalling] = createSignal(false)

  const reset = () => {
    setPreview(undefined)
    setApproved(false)
    setError(undefined)
  }

  const source = () =>
    type() === "package"
      ? ({ type: "package" as const, package: value().trim() })
      : ({ type: "local" as const, path: value().trim() })

  const chooseFolder = async () => {
    if (platform.platform !== "desktop") return
    const picked = await platform.openDirectoryPickerDialog({
      title: language.t("settings.plugins.install.local.browse"),
      multiple: false,
    })
    const path = Array.isArray(picked) ? picked[0] : picked
    if (path) {
      setValue(path)
      reset()
    }
  }

  const validate = async () => {
    setValidating(true)
    setError(undefined)
    setPreview(undefined)
    setApproved(false)
    try {
      const result = await sdk.api.plugin.preview({ source: source() })
      setPreview(result.data)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setValidating(false)
    }
  }

  const install = async () => {
    if (!preview() || !approved()) return
    setInstalling(true)
    setError(undefined)
    try {
      const parsed: unknown = options().trim() ? JSON.parse(options()) : undefined
      if (parsed !== undefined && (!parsed || typeof parsed !== "object" || Array.isArray(parsed)))
        throw new Error(language.t("settings.plugins.install.optionsInvalid"))
      // The review the person just completed is recorded by the backend as its own decision, and the
      // protected surface signs the answer; the install then spends that record once.
      const requested = await sdk.api.plugin.approval({
        action: "install",
        source: source(),
        options: parsed as { [key: string]: JsonValue } | undefined,
      })
      const proof = await answerApproval(
        platform,
        {
          approvalID: requested.data.id,
          fingerprint: requested.data.fingerprint,
          target: requested.data.request.target,
        },
        () => sdk.api["server.extension"].approval.cancel({ approvalID: requested.data.id }),
      )

      if (proof === undefined) return
      await sdk.api["server.extension"].approval.decide({
        approvalID: requested.data.id,
        decision: "approve",
        ...(proof === "unsigned" ? {} : { proof }),
      })
      await sdk.api.plugin.install({
        source: source(),
        approval: requested.data.id,
        options: parsed as { [key: string]: JsonValue } | undefined,
      })
      showToast({ variant: "success", title: language.t("settings.plugins.install.success") })
      props.onInstalled(requested.data.request.target)
      props.onClose()
      setValue("")
      setOptions("")
      reset()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setInstalling(false)
    }
  }

  const close = () => {
    if (installing()) return
    props.onClose()
  }

  return (
    <SettingsDialog
      open={props.open}
      maxWidth="lg"
      onClose={close}
      dismissible={!installing()}
      title={language.t("settings.plugins.install.title")}
      description={language.t("settings.plugins.install.description")}
      footer={
        <>
          <SettingsButton variant="ghost" disabled={installing()} onClick={close}>
            {language.t("common.cancel")}
          </SettingsButton>
          <SettingsButton
            variant="secondary"
            loading={validating()}
            disabled={!value().trim() || installing()}
            onClick={() => void validate()}
          >
            {language.t("settings.plugins.install.validate")}
          </SettingsButton>
          <SettingsButton
            variant="primary"
            loading={installing()}
            disabled={!preview() || !approved() || installing()}
            onClick={() => void install()}
          >
            {language.t("settings.plugins.install.action")}
          </SettingsButton>
        </>
      }
    >
      <div class="flex flex-col gap-4">
        <Show when={error()}>
          {(message) => (
            <p role="alert" class="rounded-lg border border-current px-3 py-2 text-11-regular text-settings-state-error break-words">
              {message()}
            </p>
          )}
        </Show>

        <div class="flex flex-col gap-1">
          <span class="text-11-medium text-settings-text-secondary">
            {language.t("settings.plugins.install.source")}
          </span>
          <SettingsSelect
            aria-label={language.t("settings.plugins.install.source")}
            options={[
              { value: "package" as const, label: language.t("settings.plugins.install.source.package") },
              { value: "local" as const, label: language.t("settings.plugins.install.source.local") },
            ]}
            current={type()}
            onSelect={(next) => {
              setType(next)
              setValue("")
              reset()
            }}
          />
          <span class="text-11-regular text-settings-text-muted">
            {language.t("settings.plugins.install.noMarketplace")}
          </span>
        </div>

        <label class="flex flex-col gap-1">
          <span class="text-11-medium text-settings-text-secondary">
            {language.t(
              type() === "package"
                ? "settings.plugins.install.package.label"
                : "settings.plugins.install.local.label",
            )}
          </span>
          <div class="flex items-center gap-2">
            <SettingsTextInput
              size="md"
              class="flex-1"
              value={value()}
              placeholder={language.t(
                type() === "package"
                  ? "settings.plugins.install.package.placeholder"
                  : "settings.plugins.install.local.placeholder",
              )}
              onInput={(event) => {
                setValue(event.currentTarget.value)
                reset()
              }}
            />
            <Show when={type() === "local" && platform.platform === "desktop"}>
              <SettingsButton size="md" variant="secondary" class="h-9" onClick={() => void chooseFolder()}>
                {language.t("settings.plugins.install.local.browse")}
              </SettingsButton>
            </Show>
          </div>
          <span class="text-11-regular text-settings-text-muted">
            {language.t(
              type() === "package"
                ? "settings.plugins.install.package.hint"
                : "settings.plugins.install.local.hint",
            )}
          </span>
        </label>

        <label class="flex flex-col gap-1">
          <span class="text-11-medium text-settings-text-secondary">
            {language.t("settings.plugins.install.options")}
          </span>
          <SettingsTextarea
            rows={4}
            spellcheck={false}
            value={options()}
            class="font-[var(--settings-font-mono)]"
            placeholder={'{\n  "example": true\n}'}
            onInput={(event) => setOptions(event.currentTarget.value)}
          />
          <span class="text-11-regular text-settings-text-muted">
            {language.t("settings.plugins.install.optionsHint")}
          </span>
        </label>

        <Show when={preview()}>
          {(plugin) => (
            <div class="settings-plugin-detail-grid rounded-lg border border-settings-border-subtle p-3">
              <DetailRow label={language.t("settings.plugins.detail.name")} value={plugin().name} />
              <Show when={plugin().version}>
                {(version) => (
                  <DetailRow label={language.t("settings.plugins.detail.version")} value={version()} />
                )}
              </Show>
              <Show when={plugin().publisher}>
                {(publisher) => (
                  <DetailRow label={language.t("settings.plugins.detail.publisher")} value={publisher()} />
                )}
              </Show>
              <DetailRow label={language.t("settings.plugins.detail.source")} value={pluginSource({ ...plugin(), state: { status: "active" }, features: { server: true } } as PluginInfo)} />
              <DetailRow
                label={language.t("settings.plugins.detail.permissions")}
                value={plugin().permissions
                  .map((permission) =>
                    permission === "server"
                      ? language.t("settings.plugins.install.permission.server")
                      : permission,
                  )
                  .join(", ")}
              />
              <Show when={plugin().warning}>
                {(message) => (
                  <p class="text-11-regular text-settings-text-muted" role="status">
                    {message()}
                  </p>
                )}
              </Show>
            </div>
          )}
        </Show>

        <Show when={preview()}>
          <label class="flex items-start gap-2 text-11-regular text-settings-text-secondary">
            <input
              type="checkbox"
              class="mt-0.5 accent-[var(--settings-accent-primary)]"
              checked={approved()}
              onChange={(event) => setApproved(event.currentTarget.checked)}
            />
            <span>{language.t("settings.plugins.install.approve")}</span>
          </label>
        </Show>
      </div>
    </SettingsDialog>
  )
}
