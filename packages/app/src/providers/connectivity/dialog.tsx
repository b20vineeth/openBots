import { Badge } from "@openbots/ui/badge"
import { Button } from "@openbots/ui/button"
import { useDialog } from "@openbots/ui/context/dialog"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@openbots/ui/dialog"
import { Icon } from "@openbots/ui/icon"
import { IconButton } from "@openbots/ui/icon-button"
import { Tooltip } from "@openbots/ui/tooltip"
import { createMemo, For, Show, type Component } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useProviders } from "@/providers/catalog/providers"
import { useIntegrations } from "@/providers/catalog/integrations"
import { popularProviders } from "@/providers/catalog/order"
import { DialogConnectProvider, useProviderConnectController } from "@/providers/connect/dialog"
import { useCliProviders } from "@/providers/cli/state"
import { DialogCliProvider } from "@/providers/cli/dialog"
import { DialogCliModels } from "@/providers/cli/models"
import { statusLabelKey, statusTone, type CliInfo } from "@/providers/cli/presentation"
import { ProviderBrandIcon } from "@/settings/providers/brand-icon"
import { useProviderAccountActions } from "@/settings/providers/account-actions"
import { groupConnectivity, type ConnectivityApiProvider } from "./sections"
import "./dialog.css"

/**
 * AI Provider Connectivity: one surface for every provider the build can actually reach.
 *
 * The connect flows themselves are the existing ones — the provider credential dialog for API and
 * local providers, the CLI dialog for detected executables — so a provider is never offered twice
 * with two behaviours. Status comes from the server's connected provider list and from CLI
 * detection; a provider that is installed but signed out never reads as connected.
 */
export const DialogProviderConnectivity: Component<{ directory?: string }> = (props) => {
  const language = useLanguage()
  const dialog = useDialog()
  const providers = useProviders(() => props.directory)
  const integrations = useIntegrations(() => props.directory)
  const cli = useCliProviders()
  const accounts = useProviderAccountActions(() => props.directory)
  const controller = useProviderConnectController()

  // Every listed integration is something the server can connect, so the surface shows all of
  // them rather than a curated subset; featured providers keep their configured order first.
  const catalog = createMemo(() => {
    const rank = (id: string) => {
      const index = popularProviders.indexOf(id)

      return index === -1 ? popularProviders.length : index
    }

    return integrations
      .list()
      .filter((integration) => integration.methods.length > 0)
      .map((integration) => ({ id: integration.id, name: integration.name }))
      .sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name))
  })

  const groups = createMemo(() => groupConnectivity({ api: catalog() }))

  const refresh = () => void accounts.refresh().catch(() => undefined)

  const connectedIDs = createMemo(() => new Set(providers.connected().map((provider) => provider.id)))

  const integrationOf = (provider: ConnectivityApiProvider) =>
    integrations.list().find((entry) => entry.id === provider.id)

  const connectionType = (provider: ConnectivityApiProvider) => {
    const methods = integrationOf(provider)?.methods ?? []

    if (methods.some((method) => method.type === "oauth")) return language.t("connectivity.type.account")

    return language.t("connectivity.type.apiKey")
  }

  // The credential dialog owns API keys, OAuth grants and local endpoints; opening it preselected
  // is the same path Settings uses, so a new provider needs no second implementation here. The
  // method is left to the provider: one method auto-selects, several show their own chooser.
  const connect = (provider: ConnectivityApiProvider) => {
    controller.select(provider.id)
    void dialog.show(
      () => (
        <DialogConnectProvider
          directory={props.directory}
          defaultLocation={props.directory === undefined}
          controller={controller}
        />
      ),
      () => {
        controller.reset()
        refresh()
      },
    )
  }

  const openCli = (info: CliInfo) =>
    void dialog.show(() => <DialogCliProvider cli={cli} info={() => cli.find(info.id)} />)

  const openCliModels = (info: CliInfo) =>
    void dialog.show(() => <DialogCliModels cliID={info.id} info={() => cli.find(info.id)} />)

  return (
    <Dialog size="normal" variant="settings" class="connectivity-dialog">
      <DialogHeader closeLabel={language.t("common.close")}>
        <DialogTitleGroup
          title={language.t("connectivity.title")}
          description={language.t("connectivity.subtitle")}
        />
      </DialogHeader>
      <DialogBody class="connectivity-body">
        <section class="connectivity-section" data-component="connectivity-api">
          <h3 class="connectivity-section-title">{language.t("connectivity.section.api")}</h3>
          <Show
            when={groups().api.length > 0}
            fallback={
              <p class="connectivity-muted">
                {language.t(integrations.ready() ? "dialog.provider.empty" : "common.loading")}
              </p>
            }
          >
            <For each={groups().api}>
              {(provider) => (
                <div class="connectivity-row" data-component="connectivity-provider" data-provider={provider.id}>
                  <div class="connectivity-row-lead">
                    <ProviderBrandIcon provider={{ id: provider.id, name: provider.name }} />
                    <div class="connectivity-row-copy">
                      <div class="connectivity-row-title">
                        <span class="connectivity-row-name truncate">{provider.name}</span>
                        <Badge>{connectionType(provider)}</Badge>
                        <Show when={connectedIDs().has(provider.id)}>
                          <span class="connectivity-status" data-tone="success">
                            <Icon name="check" size="small" />
                            {language.t("connectivity.status.connected")}
                          </span>
                        </Show>
                      </div>
                    </div>
                  </div>
                  <div class="connectivity-row-actions">
                    <Button size="normal" variant="outline" onClick={() => connect(provider)}>
                      {language.t(
                        connectedIDs().has(provider.id)
                          ? "connectivity.action.configure"
                          : "connectivity.action.connect",
                      )}
                    </Button>
                  </div>
                </div>
              )}
            </For>
          </Show>
        </section>

        <section class="connectivity-section" data-component="connectivity-cli">
          <h3 class="connectivity-section-title">{language.t("connectivity.section.cli")}</h3>
          <Show
            when={cli.items().length > 0}
            fallback={
              <p class="connectivity-muted">
                {language.t(cli.ready() ? "connectivity.cli.empty" : "common.loading")}
              </p>
            }
          >
            <For each={cli.items()}>
              {(info) => (
                <div class="connectivity-row" data-component="connectivity-cli-row" data-cli={info.id}>
                  <div class="connectivity-row-lead">
                    <ProviderBrandIcon provider={{ id: info.providerID, name: info.name }} />
                    <div class="connectivity-row-copy">
                      <div class="connectivity-row-title">
                        <span class="connectivity-row-name truncate">{info.name}</span>
                        <Badge>{language.t("connectivity.type.cli")}</Badge>
                        <span class="connectivity-status" data-tone={statusTone(info.status)}>
                          {language.t(statusLabelKey(info.status))}
                        </span>
                      </div>
                      <p class="connectivity-row-detail">
                        <Show
                          when={info.installed}
                          fallback={<span class="connectivity-warning">{language.t("connectivity.cli.missing")}</span>}
                        >
                          <code class="connectivity-executable">{info.executablePath ?? info.executable}</code>
                          <Show when={info.version}>{(version) => <span>{version()}</span>}</Show>
                        </Show>
                      </p>
                    </div>
                  </div>
                  <div class="connectivity-row-actions">
                    <Show when={info.status === "connected"}>
                      <Tooltip value={language.t("connectivity.action.models")}>
                        <IconButton
                          variant="ghost-muted"
                          size="normal"
                          icon={<Icon name="filetree" />}
                          aria-label={language.t("connectivity.action.modelsFor", { provider: info.name })}
                          onClick={() => openCliModels(info)}
                        />
                      </Tooltip>
                    </Show>
                    <Tooltip value={language.t("connectivity.action.recheck")}>
                      <IconButton
                        variant="ghost-muted"
                        size="normal"
                        icon={<Icon name="refresh" />}
                        aria-label={language.t("connectivity.action.recheck")}
                        disabled={cli.loading()}
                        onClick={() => void cli.refresh()}
                      />
                    </Tooltip>
                    <Button size="normal" variant="outline" icon="edit" onClick={() => openCli(info)}>
                      {language.t(
                        info.status === "connected" || !info.installed
                          ? "connectivity.action.configure"
                          : "connectivity.action.connect",
                      )}
                    </Button>
                  </div>
                </div>
              )}
            </For>
          </Show>
        </section>

        <Show when={groups().local.length > 0}>
          <section class="connectivity-section" data-component="connectivity-local">
            <h3 class="connectivity-section-title">{language.t("connectivity.section.local")}</h3>
            <For each={groups().local}>
              {(provider) => (
                <div class="connectivity-row" data-component="connectivity-provider" data-provider={provider.id}>
                  <div class="connectivity-row-lead">
                    <ProviderBrandIcon provider={{ id: provider.id, name: provider.name }} />
                    <div class="connectivity-row-copy">
                      <div class="connectivity-row-title">
                        <span class="connectivity-row-name truncate">{provider.name}</span>
                        <Badge>{language.t("connectivity.type.local")}</Badge>
                        <Show when={connectedIDs().has(provider.id)}>
                          <span class="connectivity-status" data-tone="success">
                            <Icon name="check" size="small" />
                            {language.t("connectivity.status.connected")}
                          </span>
                        </Show>
                      </div>
                    </div>
                  </div>
                  <div class="connectivity-row-actions">
                    <Button size="normal" variant="outline" onClick={() => connect(provider)}>
                      {language.t(
                        connectedIDs().has(provider.id)
                          ? "connectivity.action.reconnect"
                          : "connectivity.action.connect",
                      )}
                    </Button>
                  </div>
                </div>
              )}
            </For>
          </section>
        </Show>

        <section class="connectivity-section" data-component="connectivity-remote">
          <h3 class="connectivity-section-title">{language.t("connectivity.section.remote")}</h3>
          <p class="connectivity-muted">{language.t("connectivity.remote.note")}</p>
          <For each={groups().remote}>
            {(id) => (
              <div class="connectivity-row" data-component="connectivity-remote-row" data-remote={id} aria-disabled="true">
                <div class="connectivity-row-lead">
                  <span class="connectivity-remote-icon" aria-hidden="true">
                    <Icon name="globe" size="small" />
                  </span>
                  <div class="connectivity-row-copy">
                    <div class="connectivity-row-title">
                      <span class="connectivity-row-name truncate">{language.t(`connectivity.remote.${id}`)}</span>
                      <Badge>{language.t("connectivity.status.setup")}</Badge>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </For>
        </section>
      </DialogBody>
    </Dialog>
  )
}
