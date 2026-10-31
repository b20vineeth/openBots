import { Badge } from "@openbots/ui/badge"
import { useDialog } from "@openbots/ui/context/dialog"
import { Icon } from "@openbots/ui/icon"
import { IconButton } from "@openbots/ui/icon-button"
import { Menu } from "@openbots/ui/menu"
import { OpenCodeLogo } from "@/providers/opencode-logo"
import { showToast } from "@/shell/notifications/toast"
import { popularProviders, useProviders } from "@/providers/catalog/providers"
import { consoleProviderGroup } from "@/providers/catalog/console"
import { useIntegrations } from "@/providers/catalog/integrations"
import { createEffect, createMemo, type Component, For, Show } from "solid-js"
import { createStore, reconcile } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { CONSOLE_INTEGRATION, CONSOLE_PROVIDERS } from "@/providers/connect/controller"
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

export const SettingsProviders: Component<{
  directory: string | undefined
  onSelectProvider?: (providerID: string) => void
}> = (props) => {
  const dialog = useDialog()
  const language = useLanguage()
  const serverSdk = useServerSDK()
  const providers = useProviders(() => props.directory)
  const integrations = useIntegrations(() => props.directory)
  const providerConnect = useProviderConnectController()
  const accountActions = useProviderAccountActions(() => props.directory)
  const cli = useCliProviders()

  const [state, setState] = createStore<{
    disconnecting: Record<string, "removing" | "removed" | "absent" | undefined>
    consoleExpanded: boolean
    credentialID?: string
    renaming?: string
    held?: ProviderItem[]
  }>({
    disconnecting: {},
    consoleExpanded: false,
  })

  const updateDisconnecting = (ids: string[], status: "removing" | "removed" | "absent" | undefined) =>
    setState("disconnecting", (current) => ({
      ...current,
      ...Object.fromEntries(ids.map((id) => [id, status])),
    }))

  // Console-managed providers (`opencode-go`, `console-*`) connect through the `opencode`
  // integration, so the lookup must follow `integrationID` rather than the provider id.
  const integration = (item: { id: string; integrationID?: string }) => {
    const id = item.integrationID ?? item.id

    return integrations.list().find((entry) => entry.id === id)
  }

  const connect = (provider?: string, method?: "key" | "oauth") => {
    // The list stays as it was while the dialog connects, so a new sign-in that briefly drops the
    // Console workspace providers from the catalog can't flash rows behind the dialog.
    setState("held", available())
    providerConnect.select(provider, method)
    void dialog.show(
      () => (
        <DialogConnectProvider
          directory={props.directory}
          defaultLocation={props.directory === undefined}
          controller={providerConnect}
          preferredMethod={method}
          onConnected={(providerID) => {
            if (CONSOLE_PROVIDERS.has(providerID)) {
              setState("disconnecting", reconcile({}))

              return
            }

            setState("disconnecting", providerID, undefined)
          }}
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

  const available = createMemo(() => {
    if (state.held) return state.held
    const connected = providers.connected()
    const managedConsole = consoleProviderGroup(connected)

    const consoleConnected = integrations
      .list()
      .find((item) => item.id === CONSOLE_INTEGRATION)
      ?.connections.some((connection) => connection.type === "credential" || connection.type === "env")

    return connected
      .filter(
        (provider) =>
          provider.id !== "opencode" ||
          managedConsole !== undefined ||
          consoleConnected ||
          Object.values(provider.models).some((model) => model.cost.input > 0),
      )
      .toSorted((a, b) => Number(b.id === "opencode-go") - Number(a.id === "opencode-go"))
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

  const consoleGroup = createMemo(() => consoleProviderGroup(available()))

  const displayed = createMemo(() => {
    const group = consoleGroup()

    if (!group) return connected()
    const grouped = new Set(group.providers.filter((item) => item.id !== group.root.id).map((item) => item.id))

    return connected().filter((item) => !grouped.has(item.id))
  })

  const popular = createMemo(() => {
    const connectedIDs = new Set(connected().map((p) => p.id))
    // The Console account (integration `opencode`) shares its id with the Zen provider. A stored API
    // key, including one imported from a v1 auth.json, makes Zen "connected" without any account, so
    // the Popular list keeps the sign-in row until the active credential is an OAuth grant. Until the
    // integration list arrives the row is still the models.dev Zen provider, so dedupe it as before.
    const account = integrations.list().find((entry) => entry.id === CONSOLE_INTEGRATION)

    const items = providers
      .popular()
      .filter((p) => {
        if (p.id !== CONSOLE_INTEGRATION || !account) return !connectedIDs.has(p.id)

        return account.connections.find((connection) => connection.type === "credential")?.method !== "oauth"
      })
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
    const group = consoleGroup()
    const ids = group?.root.id === item.id ? group.providers.map((provider) => provider.id) : [item.id]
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

  if (pageLoading()) return <GlobalPageLoader />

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
        <div class="settings-section" data-component="connected-providers-section">
          <h3 class="settings-section-title">{language.t("settings.providers.section.connected")}</h3>
          <SettingsList variant="catalog">
            <Show
              when={displayed().length > 0}
              fallback={<div class="settings-provider-empty">{language.t("settings.providers.connected.empty")}</div>}
            >
              <For each={displayed()}>
                {(item) => {
                  const managedGroup = () => (consoleGroup()?.root.id === item.id ? consoleGroup() : undefined)

                  return (
                    <Show
                      when={managedGroup()}
                      fallback={
                        <div class="settings-provider-row group">
                          <div class="settings-provider-lead">
                            <ProviderBrandIcon provider={item} />

                            <div class="settings-provider-main">
                              <span class="settings-provider-name truncate">
                                {item.name}
                              </span>
                              <Badge>{type(item)}</Badge>
                              <span class="settings-provider-status">
                                <Icon name="check-circle-2" size="small" />
                                {language.t("settings.providers.connected.status")}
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
                      }
                    >
                      {(group) => (
                        <div class="settings-provider-console group">
                          <div class="settings-provider-console-header">
                            <div class="settings-provider-lead">
                              <OpenCodeLogo class="settings-provider-logo shrink-0" />
                              <div class="settings-provider-console-summary">
                                <div class="settings-provider-main">
                                  <span class="settings-provider-name truncate">
                                    {language.t("provider.connect.opencode.name")}
                                  </span>
                                  <Badge>{group().workspace}</Badge>
                                </div>
                                <Show when={group().providers.length > 1}>
                                  <button
                                    type="button"
                                    class="settings-provider-console-toggle"
                                    aria-expanded={state.consoleExpanded}
                                    onClick={() => setState("consoleExpanded", (value) => !value)}
                                  >
                                    <span>
                                      {language.plural(
                                        "settings.providers.console.available",
                                        group().providers.length,
                                        { count: group().providers.length },
                                      )}
                                    </span>
                                    <Icon
                                      name="chevron-right"
                                      size="small"
                                      classList={{
                                        "settings-provider-console-chevron": true,
                                        open: state.consoleExpanded,
                                      }}
                                    />
                                  </button>
                                </Show>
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
                              <AccountMenu
                                provider={item}
                                name={language.t("provider.connect.opencode.name")}
                                canDisconnect={canDisconnect(item)}
                              />
                            </div>
                          </div>
                          <Show when={state.consoleExpanded}>
                            <div class="settings-provider-console-list">
                              <div class="settings-provider-console-separator" aria-hidden="true" />
                              <For each={group().providers}>
                                {(provider) => (
                                  <button
                                    type="button"
                                    class="settings-provider-console-item"
                                    onClick={() => props.onSelectProvider?.(provider.id)}
                                  >
                                    <span>{provider.name.slice(group().prefix.length)}</span>
                                    <Icon
                                      name="chevron-right"
                                      size="small"
                                      class="settings-provider-console-item-chevron"
                                    />
                                  </button>
                                )}
                              </For>
                            </div>
                          </Show>
                        </div>
                      )}
                    </Show>
                  )
                }}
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

          <button type="button" class="settings-providers-view-all" onClick={() => connect()}>
            {language.t("dialog.provider.viewAll")}
          </button>
        </div>
      </div>
    </>
  )
}
