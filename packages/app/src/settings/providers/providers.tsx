import { Badge } from "@openbots/ui/badge"
import { Button } from "@openbots/ui/button"
import { useDialog } from "@openbots/ui/context/dialog"
import { Icon } from "@openbots/ui/icon"
import { IconButton } from "@openbots/ui/icon-button"
import { Menu } from "@openbots/ui/menu"
import { showToast } from "@/shell/notifications/toast"
import { popularProviders, useProviders } from "@/providers/catalog/providers"
import { isRetiredHostedProvider } from "@/providers/catalog/hosted"
import { useIntegrations } from "@/providers/catalog/integrations"
import { createEffect, createMemo, type Component, For, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import type { ProviderHealthInfo } from "@openbots/client/promise"
import { formatServerError } from "@/runtime/server/errors"
import { DialogConnectProvider, useProviderConnectController } from "@/providers/connect/dialog"
import { providerDescriptionKey } from "@/providers/catalog/descriptions"
import { ProviderBrandIcon } from "./brand-icon"
import { SettingsList } from "@/settings/list"
import { activeProviderAccount, providerAccounts, type ProviderAccount } from "./accounts"
import { AccountNameInput } from "./account-name"
import { useProviderAccountActions } from "./account-actions"
import { ProviderConnectMenu } from "./connect-menu"
import { Tooltip } from "@openbots/ui/tooltip"
import { CliProviderSection } from "@/providers/cli/section"
import { GlobalPageLoader } from "@/shell/loading/page-loader"
import { createDelayedLoading } from "@/shell/loading/page-loading"
import { DialogCliProvider } from "@/providers/cli/dialog"
import { DialogCliModels } from "@/providers/cli/models"
import { useCliProviders } from "@/providers/cli/state"
import { CLI_PROVIDER_IDS, type CliInfo } from "@/providers/cli/presentation"
import { DialogProviderModels } from "@/providers/models/browser"
import "@/settings/settings.css"

type ProviderSource = "env" | "api" | "account" | "config" | "custom"

type ProviderItem = ReturnType<ReturnType<typeof useProviders>["connected"]>[number]

const healthLabel = {
  configured: "settings.providers.health.configured",
  available: "settings.providers.health.available",
  unavailable: "settings.providers.health.unavailable",
  authentication_required: "settings.providers.health.authentication_required",
  unknown: "settings.providers.health.unknown",
} as const

const healthIcon = {
  configured: "help",
  available: "check-circle-2",
  unavailable: "circle-xmark",
  authentication_required: "alert-circle",
  unknown: "help",
} as const

export const SettingsProviders: Component<{
  directory: string | undefined
}> = (props) => {
  const dialog = useDialog()
  const language = useLanguage()
  const serverSdk = useServerSDK()
  const data = useData()
  const providers = useProviders(() => props.directory)
  const integrations = useIntegrations(() => props.directory)
  const providerConnect = useProviderConnectController()
  const accountActions = useProviderAccountActions(() => props.directory)
  const cli = useCliProviders()

  const location = () => (props.directory ? { directory: props.directory } : undefined)
  const healthList = () => data.location.providerHealth.list(location()) ?? []
  const healthFor = (item: ProviderItem) => healthList().find((entry) => entry.providerID === item.id)

  // Health is a separate, cached read: it never gates the provider page and a failure leaves the
  // existing connection state visible.
  createEffect(() => {
    if (serverSdk.connection.status() !== "connected") return
    void data.location.providerHealth.sync(location()).catch(() => undefined)
  })

  const checkedAt = (info: ProviderHealthInfo) =>
    info.checkedAt === undefined
      ? language.t("settings.providers.health.never")
      : language.t("settings.providers.health.checked", {
          time: new Date(info.checkedAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }),
        })

  const [state, setState] = createStore<{
    disconnecting: Record<string, "removing" | "removed" | "absent" | undefined>
    credentialID?: string
    renaming?: string
    held?: ProviderItem[]
  }>({
    disconnecting: {},
  })

  const updateDisconnecting = (ids: string[], status: "removing" | "removed" | "absent" | undefined) =>
    setState("disconnecting", (current) => ({
      ...current,
      ...Object.fromEntries(ids.map((id) => [id, status])),
    }))

  // Console-managed providers (`openbots-go`, `console-*`) connected through the `openbots`
  // integration, so the lookup must follow `integrationID` rather than the provider id.
  const integration = (item: { id: string; integrationID?: string }) => {
    const id = item.integrationID ?? item.id

    return integrations.list().find((entry) => entry.id === id)
  }

  const connect = (provider?: string, method?: "key" | "oauth") => {
    // The list stays as it was while the dialog connects, so a new sign-in that briefly drops
    // providers from the catalog can't flash rows behind the dialog.
    setState("held", available())
    providerConnect.select(provider, method)
    void dialog.show(
      () => (
        <DialogConnectProvider
          directory={props.directory}
          defaultLocation={props.directory === undefined}
          controller={providerConnect}
          preferredMethod={method}
          onConnected={(providerID) => setState("disconnecting", providerID, undefined)}
        />
      ),
      () => {
        providerConnect.reset()
        void accountActions
          .refresh()
          .catch(() => undefined)
          .finally(() => setState("held", undefined))
      },
    )
  }

  const openCli = (info: CliInfo) =>
    void dialog.show(() => <DialogCliProvider cli={cli} info={() => cli.find(info.id)} />)

  const openCliModels = (info: CliInfo) =>
    void dialog.show(() => (
      <DialogCliModels
        cliID={info.id}
        info={() => cli.find(info.id)}
        providerName={providers.all().get(info.providerID)?.name}
      />
    ))

  const openModels = (item: ProviderItem) =>
    void dialog.show(() => (
      <DialogProviderModels
        provider={item}
        source={source(item) ?? "other"}
        defaultID={providers.default()[item.id]}
        directory={props.directory}
      />
    ))

  // Detection can finish after the page renders, so a first click refreshes before opening.
  const connectCli = async (providerID: string) => {
    const current = cli.forProvider(providerID)

    if (current) return openCli(current)

    await cli.refresh()

    const found = cli.forProvider(providerID)

    if (found) openCli(found)
  }

  // OpenBots connects providers directly, so the openbots-hosted entries stay out of Settings even
  // when the server still reports a stored Console credential for them.
  const available = createMemo(() => {
    if (state.held) return state.held

    return providers
      .connected()
      .filter((provider) => !isRetiredHostedProvider(provider.id))
      .toSorted((a, b) => a.name.localeCompare(b.name))
  })

  createEffect(() => {
    const ids = new Set(available().map((item) => item.id))
    Object.entries(state.disconnecting).forEach(([id, status]) => {
      if ((status === "removing" || status === "removed") && !ids.has(id)) {
        setState("disconnecting", id, "absent")

        return
      }

      if (status === "absent" && ids.has(id)) setState("disconnecting", id, undefined)
    })
  })

  const connected = createMemo(() => available().filter((item) => !state.disconnecting[item.id]))

  const displayed = connected

  const popular = createMemo(() => {
    const connectedIDs = new Set(connected().map((p) => p.id))

    const items = providers
      .popular()
      .filter((p) => !isRetiredHostedProvider(p.id) && !connectedIDs.has(p.id))
      .slice()

    items.sort((a, b) => popularProviders.indexOf(a.id) - popularProviders.indexOf(b.id))

    return items
  })

  // Connection state comes from the integration list like the TUI: credential
  // connections mean an API key or OAuth grant, env connections mean detected
  // environment variables, and a connectionless integration is config-provided.
  const source = (item: ProviderItem): ProviderSource | undefined => {
    const current = integration(item)
    const credential = current?.connections.find((connection) => connection.type === "credential")

    if (credential) return credential.method === "oauth" ? "account" : "api"

    if (current?.connections.some((connection) => connection.type === "env")) return "env"

    if (current) return "config"

    if (!("source" in item)) return
    const value = item.source

    if (value === "env" || value === "api" || value === "config" || value === "custom") return value

    return
  }

  const type = (item: ProviderItem) => {
    const current = source(item)

    if (current === "env") return language.t("settings.providers.tag.environment")

    if (current === "api") return language.t("provider.connect.method.apiKey")

    if (current === "account") return language.t("settings.providers.tag.account")

    if (current === "config") return language.t("settings.providers.tag.config")

    if (current === "custom") return language.t("settings.providers.tag.custom")

    return language.t("settings.providers.tag.other")
  }

  const canDisconnect = (item: ProviderItem) => {
    const current = integration(item)

    if (current) return current.connections.some((connection) => connection.type === "credential")
    const currentSource = source(item)

    return currentSource !== "env" && currentSource !== "config"
  }

  const canManageAccounts = (item: ProviderItem) => providerAccounts(integration(item)).length > 0

  const disconnect = async (item: ProviderItem, name: string) => {
    if (state.disconnecting[item.id]) return
    const ids = [item.id]
    updateDisconnecting(ids, "removing")
    const location = props.directory ? { directory: props.directory } : undefined
    await serverSdk.api.integration
      .get({ integrationID: item.integrationID ?? item.id, location })
      .then(async (integration) => {
        const credentials = integration.data?.connections.filter((item) => item.type === "credential") ?? []

        if (credentials.length === 0) {
          showToast({
            title: language.t("common.requestFailed"),
            description: language.t("provider.disconnect.toast.noCredentials.description", { provider: name }),
          })

          return
        }

        await Promise.all(
          credentials.map((credential) => serverSdk.api.credential.remove({ credentialID: credential.id })),
        )
        updateDisconnecting(ids, "removed")
        showToast({
          variant: "success",
          icon: "circle-check",
          title: language.t("provider.disconnect.toast.disconnected.title", { provider: name }),
          description: language.t("provider.disconnect.toast.disconnected.description", { provider: name }),
        })
      })
      .catch((err) => {
        updateDisconnecting(ids, undefined)
        const message = formatServerError(err, language.t)
        showToast({
          title: language.t("common.requestFailed"),
          description: language.tDynamic("provider.disconnect.toast.failed.description", message, { provider: name }),
        })
      })
  }

  const activate = async (provider: ProviderItem, providerName: string, account: ProviderAccount) => {
    if (activeProviderAccount(integration(provider))?.id === account.id) return
    setState({ credentialID: account.id, held: available() })
    await accountActions.activate({ integrationID: provider.integrationID ?? provider.id, provider: providerName, account })
    setState({ credentialID: undefined, held: undefined })
  }

  const remove = async (provider: ProviderItem, providerName: string, account: ProviderAccount) => {
    setState({ credentialID: account.id, held: available() })
    await accountActions.remove({
      integrationID: provider.integrationID ?? provider.id,
      provider: providerName,
      account,
      final: providerAccounts(integration(provider)).length === 1,
    })
    setState({ credentialID: undefined, held: undefined })
  }

  function AccountMenu(menuProps: { provider: ProviderItem; name?: string; canDisconnect: boolean }) {
    const accounts = () => providerAccounts(integration(menuProps.provider))
    const active = () => activeProviderAccount(integration(menuProps.provider))
    const renaming = () => accounts().find((account) => account.id === state.renaming)

    return (
      <Show
        when={renaming()}
        fallback={<ManageMenu {...menuProps} accounts={accounts()} active={active()} />}
      >
        {(account) => (
          <AccountNameInput
            value={account().label}
            class="settings-provider-account-input"
            onSave={(label) => accountActions.rename(account(), label)}
            onClose={() => setState("renaming", undefined)}
          />
        )}
      </Show>
    )
  }

  function ManageMenu(props: {
    provider: ProviderItem
    name?: string
    canDisconnect: boolean
    accounts: ProviderAccount[]
    active: ProviderAccount | undefined
  }) {
    const name = () => props.name ?? props.provider.name

    return (
      <Menu placement="bottom-end" gutter={6}>
        <Menu.Trigger
          as={IconButton}
          variant="ghost-muted"
          size="normal"
          icon={<Icon name="settings-2" />}
          aria-label={language.t("settings.providers.actions.manage", { provider: name() })}
        />
        <Menu.Portal>
          <Menu.Content
            onEscapeKeyDown={(event) => event.stopPropagation()}
            onCloseAutoFocus={(event) => state.renaming && event.preventDefault()}
          >
            <Show when={props.accounts.length > 0}>
              <Menu.Group>
                <Menu.GroupLabel>{language.t("settings.providers.account.group")}</Menu.GroupLabel>
                <Menu.RadioGroup
                  class="settings-provider-account-list"
                  value={props.active?.id}
                  onChange={(credentialID) => {
                    const account = props.accounts.find((item) => item.id === credentialID)

                    if (account) void activate(props.provider, name(), account)
                  }}
                >
                  <For each={props.accounts}>
                    {(account) => (
                      <Menu.RadioItem value={account.id} closeOnSelect disabled={state.credentialID !== undefined}>
                        <span class="settings-provider-account-label">{account.label}</span>
                      </Menu.RadioItem>
                    )}
                  </For>
                </Menu.RadioGroup>
              </Menu.Group>
              <Menu.Separator />
              <Menu.Item
                disabled={state.credentialID !== undefined}
                onSelect={() => setState("renaming", props.active?.id)}
              >
                {language.t("common.rename")}
              </Menu.Item>
              <Menu.Item
                disabled={state.credentialID !== undefined}
                onSelect={() => {
                  const account = props.active

                  if (account) void accountActions.refreshModels({ provider: name(), account })
                }}
              >
                {language.t("settings.providers.models.refresh")}
              </Menu.Item>
              <Menu.Item
                disabled={state.credentialID !== undefined}
                onSelect={() => {
                  const account = props.active

                  if (account) void remove(props.provider, name(), account)
                }}
              >
                {language.t("dialog.provider.accounts.remove")}
              </Menu.Item>
              <Menu.Separator />
            </Show>
            <Menu.Item disabled={state.credentialID !== undefined} onSelect={() => connect(props.provider.id)}>
              <Icon name="plus" size="small" class="shrink-0" />
              {language.t("settings.providers.account.add")}
            </Menu.Item>
            <Show when={props.canDisconnect}>
              <Menu.Item onSelect={() => void disconnect(props.provider, name())}>
                {language.t("common.disconnect")}
              </Menu.Item>
            </Show>
          </Menu.Content>
        </Menu.Portal>
      </Menu>
    )
  }

  // Wait out the provider and integration catalogs so the page never renders a half-known list;
  // the threshold keeps a warm page from flashing the indicator.
  const pageLoading = createDelayedLoading(() => !providers.ready() || !integrations.ready())
  const catalogError = () => providers.error() ?? integrations.error()
  const retryCatalog = () => void Promise.all([providers.retry(), integrations.retry()])

  if (pageLoading() && !catalogError()) return <GlobalPageLoader />

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="flex flex-col gap-1.5">
            <h2 class="settings-tab-title">{language.t("settings.providers.title")}</h2>
            <span class="settings-tab-subtitle">{language.t("settings.providers.description")}</span>
          </div>
        </div>
      </div>

      <div class="settings-tab-body settings-tab-body--sectioned settings-providers">
        <Show when={catalogError()}>
          {(error) => (
            <div class="cli-alert" role="alert">
              <Icon name="alert-circle" size="small" />
              <span>{language.t("settings.providers.catalog.error", { error: error() })}</span>
              <Button size="small" variant="outline" onClick={retryCatalog}>
                {language.t("common.retry")}
              </Button>
            </div>
          )}
        </Show>
        <div class="settings-section" data-component="connected-providers-section">
          <h3 class="settings-section-title">{language.t("settings.providers.section.connected")}</h3>
          <SettingsList variant="catalog">
            <Show
              when={displayed().length > 0}
              fallback={<div class="settings-provider-empty">{language.t("settings.providers.connected.empty")}</div>}
            >
              <For each={displayed()}>
                {(item) => (
                  <div class="settings-provider-row group">
                    <div class="settings-provider-lead">
                      <ProviderBrandIcon provider={item} />

                      <div class="settings-provider-main">
                        <span class="settings-provider-name truncate">
                          {item.name}
                        </span>
                        <Badge>{type(item)}</Badge>
                        <span
                          class={`settings-provider-status settings-provider-health settings-provider-health--${healthFor(item)?.status ?? "unknown"}`}
                          title={healthFor(item)?.message ?? checkedAt(healthFor(item) ?? { status: "unknown", providerID: item.id, verified: false })}
                        >
                          <Icon name={healthIcon[healthFor(item)?.status ?? "unknown"]} size="small" />
                          {language.t(healthLabel[healthFor(item)?.status ?? "unknown"])}
                          <span class="settings-provider-health-time">
                            {checkedAt(healthFor(item) ?? { status: "unknown", providerID: item.id, verified: false })}
                          </span>
                        </span>
                      </div>
                    </div>
                    <div class="settings-provider-actions">
                      <Tooltip value={language.t("settings.providers.actions.viewModels")}>
                        <IconButton
                          variant="ghost-muted"
                          size="normal"
                          icon={<Icon name="layers" />}
                          aria-label={language.t("settings.providers.actions.viewModels")}
                          onClick={() => openModels(item)}
                        />
                      </Tooltip>
                      <Show
                        when={canManageAccounts(item) || canDisconnect(item)}
                        fallback={
                          <span class="settings-provider-env-hint">
                            {language.t("settings.providers.connected.environmentDescription")}
                          </span>
                        }
                      >
                        <AccountMenu provider={item} canDisconnect={canDisconnect(item)} />
                      </Show>
                    </div>
                  </div>
                )}
              </For>
            </Show>
          </SettingsList>
        </div>

        <CliProviderSection cli={cli} onOpen={openCli} onModels={openCliModels} />

        <div class="settings-section" data-component="popular-providers-section">
          <h3 class="settings-section-title">{language.t("settings.providers.section.popular")}</h3>
          <SettingsList variant="catalog">
            <For each={popular()}>
              {(item) => (
                <div class="settings-provider-row">
                  <div class="settings-provider-lead">
                    <ProviderBrandIcon provider={item} />

                    <div class="settings-provider-copy">
                      <div class="settings-provider-main">
                        <span class="settings-provider-name">
                          {item.name}
                        </span>
                      </div>
                      <Show when={providerDescriptionKey(item.id)}>
                        {(key) => <p class="settings-provider-description">{language.t(key())}</p>}
                      </Show>
                    </div>
                  </div>
                  <ProviderConnectMenu
                    methods={integration(item)?.methods ?? []}
                    cliAvailable={!!(cli.forProvider(item.id) ?? CLI_PROVIDER_IDS[item.id])}
                    cliLoading={cli.loading()}
                    onKey={() => connect(item.id, "key")}
                    onAccount={() => connect(item.id, "oauth")}
                    onCli={() => void connectCli(item.id)}
                  />
                </div>
              )}
            </For>
          </SettingsList>

          <Button variant="link" size="small" class="settings-providers-view-all" onClick={() => connect()}>
            {language.t("dialog.provider.viewAll")}
          </Button>
        </div>
      </div>
    </>
  )
}
