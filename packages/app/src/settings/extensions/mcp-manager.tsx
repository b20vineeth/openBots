import { Icon } from "@openbots/ui/icon"
import { useQuery } from "@tanstack/solid-query"
import { For, Show, createMemo, createResource, createSignal, onCleanup, type Component } from "solid-js"
import type { Mcp } from "@openbots/schema/mcp"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { useMcpToggle } from "@/providers/connect/mcp"
import { GlobalPageLoader } from "@/shell/loading/page-loader"
import { SettingsBadge } from "@/settings/components/SettingsBadge"
import { SettingsButton, SettingsIconButton } from "@/settings/components/SettingsButton"
import { SettingsDialog } from "@/settings/components/SettingsDialog"
import { SettingsIcon } from "@/settings/components/SettingsIcon"
import { SettingsList } from "@/settings/list"
import {
  configuredMcpServers,
  describeCommand,
  transportLabel,
  type ConfiguredMcpServer,
  type McpConfigScope,
} from "./mcp-config"
import { McpServerDialog, type McpServerSave } from "./mcp-server-dialog"
import { McpToolsDialog } from "./mcp-tools-dialog"

type ServerRow = {
  name: string
  config?: Mcp.ServerConfig
  scope?: McpConfigScope
  /** Present in the running server but absent from every configuration document. */
  sessionOnly: boolean
}

const statusLabels: Record<string, string> = {
  connected: "settings.mcp.status.connected",
  pending: "settings.mcp.status.connecting",
  failed: "settings.mcp.status.failed",
  needs_auth: "settings.mcp.status.needsAuth",
  disabled: "settings.mcp.status.disabled",
}

/**
 * MCP server management for one configuration scope. Reads definitions from the configuration documents the server
 * reports, connection state from the running MCP service, and discovered tools from the tool catalog endpoint.
 */
export const McpServersManager: Component<{
  /** The location whose project configuration is managed; undefined uses the server default location. */
  directory?: () => string | undefined
  defaultScope: McpConfigScope
}> = (props) => {
  const language = useLanguage()
  const sdk = useServerSDK()
  const data = useData()

  const [editing, setEditing] = createSignal<{ mode: "add" | "edit"; server?: ConfiguredMcpServer }>()
  const [removing, setRemoving] = createSignal<ServerRow>()
  const [viewing, setViewing] = createSignal<string>()
  const [error, setError] = createSignal<string>()
  const [busy, setBusy] = createSignal<string>()

  const directory = () => props.directory?.()
  const locationRef = () => {
    const value = directory()

    return value ? { directory: value } : undefined
  }
  const connected = () => sdk.connection.status() === "connected"

  const config = useQuery(() => ({
    queryKey: [sdk.scope, "settings-mcp-config", directory() ?? null],
    enabled: connected(),
    queryFn: () => {
      const ref = locationRef()

      return ref ? sdk.api.config.get({ location: ref }) : sdk.api.config.get()
    },
  }))

  const [tools, { refetch: refetchTools }] = createResource(
    () => (connected() ? (directory() ?? "default") : undefined),
    () => {
      const ref = locationRef()

      return (ref ? sdk.api.mcp.tools({ location: ref }) : sdk.api.mcp.tools()).then((result) => result.data)
    },
    { initialValue: [] as Mcp.ServerTools[] },
  )

  const toggle = useMcpToggle(directory, () => refresh())

  // Configuration writes and new connections both publish events the child store already follows.
  onCleanup(
    sdk.event.on("mcp.status.changed", () => {
      void config.refetch()
      void refetchTools()
    }),
  )

  const statuses = createMemo(() => {
    const ref = locationRef()
    const list = ref ? data.location.mcp.server.list(ref) : data.location.mcp.server.list()

    return new Map((list ?? []).map((server) => [server.name, server]))
  })

  const toolCounts = createMemo(() => new Map((tools.latest ?? []).map((item) => [item.server, item.tools])))

  const rows = createMemo<ServerRow[]>(() => {
    const configured = configuredMcpServers(config.data ?? [], directory())
    const known = new Set(configured.map((server) => server.name))
    const sessionOnly = [...statuses().keys()]
      .filter((name) => !known.has(name))
      .map((name): ServerRow => ({ name, sessionOnly: true }))

    return [
      ...configured.map(
        (server): ServerRow => ({
          name: server.name,
          config: server.config,
          scope: server.scope,
          sessionOnly: false,
        }),
      ),
      ...sessionOnly,
    ].toSorted((a, b) => a.name.localeCompare(b.name))
  })

  const takenNames = (scope: McpConfigScope) =>
    configuredMcpServers(config.data ?? [], directory())
      .filter((server) => server.scope === scope)
      .map((server) => server.name)

  async function refresh() {
    const ref = locationRef()
    data.location.mcp.server.invalidate(ref)
    await data.location.mcp.server.sync(ref)
    data.location.mcp.resource.invalidate(ref)
    await Promise.all([config.refetch(), refetchTools()])
  }

  const report = (cause: unknown) => {
    setError(cause instanceof Error ? cause.message : String(cause))
  }

  // The form dialog has no trigger for Kobalte to restore, so closing it returns focus to the action that opened it.
  const closeEditor = () => {
    setEditing(undefined)
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-action="settings-mcp-add"]')?.focus())
  }

  const save = async (input: McpServerSave) => {
    await sdk.api.mcp.save({
      server: input.name,
      scope: input.scope,
      config: input.config,
      ...(locationRef() ? { location: locationRef() } : {}),
    })
    setError(undefined)
    await refresh()
    if (!input.connect) return

    // Connect raises the failure the server reports; the resolved status is what the dialog reports on success.
    const status = await toggle.mutateAsync({ name: input.name, enabled: true, directory: directory() })

    return { status }
  }

  const remove = async (row: ServerRow) => {
    setBusy(row.name)
    setError(undefined)

    try {
      await sdk.api.mcp.delete({
        server: row.name,
        scope: row.scope ?? props.defaultScope,
        ...(locationRef() ? { location: locationRef() } : {}),
      })
      await refresh()
      setRemoving(undefined)
    } catch (cause) {
      report(cause)
    } finally {
      setBusy()
    }
  }

  const toggleConnection = async (row: ServerRow) => {
    // A second click while this server is connecting would race the first connection attempt.
    if (busy() === row.name) return

    const status = statuses().get(row.name)?.status.status
    setBusy(row.name)
    setError(undefined)

    try {
      await toggle.mutateAsync({ name: row.name, enabled: status !== "connected", directory: directory() })
    } catch (cause) {
      report(cause)
    } finally {
      setBusy()
    }
  }

  return (
    <>
      <div class="settings-section">
        <div class="flex items-center justify-end gap-3">
          <SettingsButton
            size="sm"
            variant="primary"
            data-action="settings-mcp-add"
            disabled={!connected()}
            onClick={() => setEditing({ mode: "add" })}
          >
            {language.t("settings.mcp.action.add")}
          </SettingsButton>
        </div>

        <Show when={error()}>
          {(message) => (
            <p role="alert" class="text-11-regular text-settings-state-error">
              {message()}
            </p>
          )}
        </Show>

        <Show
          when={connected() && !config.isPending}
          fallback={<GlobalPageLoader />}
        >
          <Show
            when={!config.isError}
            fallback={
              <div class="flex items-center justify-between gap-3" role="status">
                <span class="text-11-regular text-settings-state-error">
                  {language.t("settings.mcp.loadFailed")}
                </span>
                <SettingsButton size="sm" variant="ghost" onClick={() => void config.refetch()}>
                  {language.t("settings.mcp.retry")}
                </SettingsButton>
              </div>
            }
          >
            <Show
              when={rows().length > 0}
              fallback={
                <div class="flex flex-col gap-1 py-3">
                  <span class="text-13-regular text-settings-text-secondary">{language.t("settings.mcp.empty")}</span>
                  <span class="text-11-regular text-settings-text-muted">
                    {language.t("settings.mcp.emptyDescription")}
                  </span>
                </div>
              }
            >
              <SettingsList variant="catalog">
                <For each={rows()}>
                  {(row) => {
                    const status = () => statuses().get(row.name)?.status
                    const count = () => toolCounts().get(row.name)?.length
                    const isConnected = () => status()?.status === "connected"
                    const pending = () => status()?.status === "pending"

                    return (
                      <div class="settings-extension-row">
                        <div class="settings-extension-lead">
                          <div class="settings-extension-icon-wrap">
                            <Icon name="mcp" class="text-v2-icon-icon-base shrink-0" />
                          </div>
                          <div class="flex min-w-0 flex-col">
                            <span class="settings-extension-name truncate">{row.name}</span>
                            <span class="text-11-regular text-settings-text-muted truncate">
                              {row.config ? describeCommand(row.config) : language.t("settings.mcp.sessionOnlyHint")}
                            </span>
                            <Show when={status()?.status === "failed" || status()?.status === "needs_auth"}>
                              <span class="text-11-regular text-settings-state-error truncate">
                                {(status() as { error?: string })?.error}
                              </span>
                            </Show>
                          </div>
                        </div>

                        <div class="flex flex-wrap items-center justify-end gap-2">
                          <SettingsBadge
                            size="sm"
                            variant={
                              isConnected()
                                ? "success"
                                : status()?.status === "failed"
                                  ? "error"
                                  : status()?.status === "needs_auth"
                                    ? "warning"
                                    : "outline"
                            }
                          >
                            {language.t(
                              status() ? (statusLabels[status()!.status] ?? "settings.mcp.status.unknown") : "settings.mcp.status.disabled",
                            )}
                          </SettingsBadge>
                          <SettingsBadge size="sm" variant="outline">
                            {language.t(transportLabel(row.config))}
                          </SettingsBadge>
                          <Show when={row.scope}>
                            {(scope) => (
                              <SettingsBadge size="sm" variant="outline">
                                {language.t(
                                  scope() === "project" ? "settings.mcp.scope.project" : "settings.mcp.scope.global",
                                )}
                              </SettingsBadge>
                            )}
                          </Show>
                          <Show when={count() !== undefined}>
                            <span class="text-11-regular text-settings-text-muted">
                              {language.t("settings.mcp.toolCount", { count: count() ?? 0 })}
                            </span>
                          </Show>

                          <SettingsButton
                            size="sm"
                            variant={isConnected() ? "ghost" : "secondary"}
                            loading={busy() === row.name}
                            disabled={pending() || busy() === row.name}
                            onClick={() => void toggleConnection(row)}
                          >
                            {language.t(
                              isConnected() ? "settings.mcp.action.disconnect" : "settings.mcp.action.connect",
                            )}
                          </SettingsButton>
                          <SettingsButton size="sm" variant="ghost" onClick={() => setViewing(row.name)}>
                            {language.t("settings.mcp.action.tools")}
                          </SettingsButton>
                          <Show when={row.config}>
                            <SettingsButton
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                setEditing({
                                  mode: "edit",
                                  server: {
                                    name: row.name,
                                    config: row.config!,
                                    scope: row.scope ?? props.defaultScope,
                                  },
                                })
                              }
                            >
                              {language.t("settings.mcp.action.edit")}
                            </SettingsButton>
                          </Show>
                          <SettingsIconButton
                            label={language.t("settings.mcp.action.delete")}
                            size="sm"
                            variant="ghost"
                            disabled={busy() === row.name}
                            onClick={() => setRemoving(row)}
                          >
                            <SettingsIcon name="outline-trash" size="small" />
                          </SettingsIconButton>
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

      <Show when={editing()}>
        {(dialog) => (
          <McpServerDialog
            mode={dialog().mode}
            server={dialog().server}
            directory={directory()}
            scope={dialog().server?.scope ?? props.defaultScope}
            taken={takenNames}
            onClose={closeEditor}
            onSave={save}
          />
        )}
      </Show>

      <Show when={removing()}>
        {(row) => (
          <SettingsDialog
            open
            maxWidth="sm"
            onClose={() => setRemoving(undefined)}
            title={language.t("settings.mcp.delete.title", { name: row().name })}
            description={language.t("settings.mcp.delete.description", {
              scope: language.t(
                (row().scope ?? props.defaultScope) === "project"
                  ? "settings.mcp.scope.project"
                  : "settings.mcp.scope.globalLower",
              ),
            })}
            footer={
              <>
                <SettingsButton variant="ghost" onClick={() => setRemoving(undefined)}>
                  {language.t("common.cancel")}
                </SettingsButton>
                <SettingsButton
                  variant="danger"
                  loading={busy() === row().name}
                  onClick={() => void remove(row())}
                >
                  {language.t("settings.mcp.action.delete")}
                </SettingsButton>
              </>
            }
          >
            <p class="text-11-regular text-settings-text-muted">{language.t("settings.mcp.delete.note")}</p>
          </SettingsDialog>
        )}
      </Show>

      <Show when={viewing()}>
        {(name) => (
          <McpToolsDialog
            server={name()}
            connected={statuses().get(name())?.status.status === "connected"}
            tools={toolCounts().get(name())}
            loading={tools.loading}
            onRefresh={() => void refetchTools()}
            onClose={() => setViewing(undefined)}
          />
        )}
      </Show>
    </>
  )
}
