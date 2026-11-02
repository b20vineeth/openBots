import { For, Show, createMemo, createSignal, type Component } from "solid-js"
import type { Mcp } from "@openbots/schema/mcp"
import { useLanguage } from "@/runtime/i18n/language"
import { SettingsButton, SettingsIconButton } from "@/settings/components/SettingsButton"
import { SettingsDialog } from "@/settings/components/SettingsDialog"
import { SettingsIcon } from "@/settings/components/SettingsIcon"
import { SettingsSelect } from "@/settings/components/SettingsSelect"
import { SettingsTextInput } from "@/settings/components/SettingsInput"
import {
  buildMcpServerConfig,
  resolveSecretRows,
  secretRows,
  validateMcpDraft,
  type ConfiguredMcpServer,
  type McpConfigScope,
  type McpDraftErrors,
  type McpSecretRow,
  type McpTransport,
} from "./mcp-config"

export type McpServerSave = {
  name: string
  scope: McpConfigScope
  config: Mcp.ServerConfig
  connect: boolean
}

/**
 * Add and edit form for one MCP server. Editing keeps everything the form does not show, and stored secrets stay
 * masked: an untouched row keeps the value already written to the configuration document.
 */
export const McpServerDialog: Component<{
  mode: "add" | "edit"
  server?: ConfiguredMcpServer
  directory?: string
  scope: McpConfigScope
  taken: (scope: McpConfigScope) => readonly string[]
  onClose: () => void
  onSave: (input: McpServerSave) => Promise<void>
}> = (props) => {
  const language = useLanguage()
  const local = () => (props.server?.config.type === "local" ? props.server.config : undefined)
  const remote = () => (props.server?.config.type === "remote" ? props.server.config : undefined)

  const [name, setName] = createSignal(props.server?.name ?? "")
  const [scope, setScope] = createSignal<McpConfigScope>(props.server?.scope ?? props.scope)
  const [transport, setTransport] = createSignal<McpTransport>(props.server?.config.type ?? "local")
  const [command, setCommand] = createSignal(local()?.command[0] ?? "")
  const [args, setArgs] = createSignal(local()?.command.slice(1).join(" ") ?? "")
  const [cwd, setCwd] = createSignal(local()?.cwd ?? "")
  const [url, setUrl] = createSignal(remote()?.url ?? "")
  const [startup, setStartup] = createSignal(props.server?.config.timeout?.startup?.toString() ?? "")
  const [environment, setEnvironment] = createSignal(secretRows(local()?.environment))
  const [headers, setHeaders] = createSignal(secretRows(remote()?.headers))
  const [submitted, setSubmitted] = createSignal(false)
  const [busy, setBusy] = createSignal<"save" | "connect">()
  const [error, setError] = createSignal<string>()

  const errors = createMemo<McpDraftErrors>(() =>
    validateMcpDraft({
      name: name(),
      transport: transport(),
      command: command(),
      url: url(),
      timeout: startup(),
      taken: props.taken(scope()).filter((item) => item !== props.server?.name),
    }),
  )

  const fieldError = (field: keyof McpDraftErrors) => {
    const key = submitted() ? errors()[field] : undefined

    return key ? language.t(key) : undefined
  }

  // A running server keeps its old definition until it reconnects, so a transport or command change is called out.
  const reconnectHint = createMemo(() => {
    const original = props.server?.config
    if (!original) return false

    const next = buildMcpServerConfig({
      transport: transport(),
      command: command(),
      arguments: args(),
      directory: cwd(),
      url: url(),
      timeout: startup(),
      environment: resolveSecretRows(environment(), local()?.environment),
      headers: resolveSecretRows(headers(), remote()?.headers),
      original,
    })

    if (next.type !== original.type) return true
    if (next.type === "local" && original.type === "local") return next.command.join(" ") !== original.command.join(" ")
    if (next.type === "remote" && original.type === "remote") return next.url !== original.url

    return false
  })

  const submit = async (connect: boolean) => {
    setSubmitted(true)
    if (Object.keys(errors()).length > 0) return

    setBusy(connect ? "connect" : "save")
    setError(undefined)

    try {
      const config = buildMcpServerConfig({
        transport: transport(),
        command: command(),
        arguments: args(),
        directory: cwd(),
        url: url(),
        timeout: startup(),
        environment: resolveSecretRows(environment(), local()?.environment),
        headers: resolveSecretRows(headers(), remote()?.headers),
        original: props.server?.config,
      })

      await props.onSave({
        name: name().trim(),
        scope: scope(),
        connect,
        // Connecting enables the definition. Otherwise a new server stays inert until it is connected, while an
        // existing one keeps the enabled or disabled state it already had.
        config: { ...config, disabled: connect ? undefined : props.mode === "add" ? true : config.disabled },
      })
      props.onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy()
    }
  }

  return (
    <SettingsDialog
      open
      onClose={props.onClose}
      maxWidth="lg"
      title={language.t(props.mode === "add" ? "settings.mcp.dialog.add" : "settings.mcp.dialog.edit", {
        name: props.server?.name ?? "",
      })}
      description={language.t("settings.mcp.dialog.description")}
      footer={
        <>
          <SettingsButton variant="ghost" onClick={props.onClose} disabled={!!busy()}>
            {language.t("common.cancel")}
          </SettingsButton>
          <SettingsButton variant="secondary" loading={busy() === "save"} onClick={() => void submit(false)}>
            {language.t("settings.mcp.action.save")}
          </SettingsButton>
          <SettingsButton variant="primary" loading={busy() === "connect"} onClick={() => void submit(true)}>
            {language.t("settings.mcp.action.saveConnect")}
          </SettingsButton>
        </>
      }
    >
      {/* The provider dialog trap: fields must scroll on a short window so every control stays reachable. */}
      <div class="flex max-h-[60vh] flex-col gap-3 overflow-y-auto pe-1">
        <label class="flex flex-col gap-1">
          <span class="text-11-medium text-settings-text-secondary">{language.t("settings.mcp.field.name")}</span>
          <SettingsTextInput
            size="md"
            value={name()}
            disabled={props.mode === "edit"}
            error={!!fieldError("name")}
            onInput={(event) => setName(event.currentTarget.value)}
          />
          <Show when={fieldError("name")}>
            {(message) => (
              <span role="alert" class="text-11-regular text-settings-state-error">
                {message()}
              </span>
            )}
          </Show>
        </label>

        <div class="flex flex-col gap-1">
          <span class="text-11-medium text-settings-text-secondary">{language.t("settings.mcp.field.scope")}</span>
          <Show
            when={props.mode === "add"}
            fallback={
              <span class="text-11-regular text-settings-text-muted">
                {language.t(
                  props.server?.scope === "project" ? "settings.mcp.scope.project" : "settings.mcp.scope.global",
                )}
              </span>
            }
          >
            <SettingsSelect
              options={[
                { value: "global" as const, label: language.t("settings.mcp.scope.global") },
                ...(props.directory
                  ? [{ value: "project" as const, label: language.t("settings.mcp.scope.project") }]
                  : []),
              ]}
              current={scope()}
              onSelect={(value) => setScope(value)}
            />
            <Show when={scope() === "project"}>
              <span class="text-11-regular text-settings-text-muted">
                {language.t("settings.mcp.scope.projectHint")}
              </span>
            </Show>
          </Show>
        </div>

        <div class="flex flex-col gap-1">
          <span class="text-11-medium text-settings-text-secondary">{language.t("settings.mcp.field.transport")}</span>
          <SettingsSelect
            options={[
              { value: "local" as const, label: language.t("settings.mcp.transport.local") },
              { value: "remote" as const, label: language.t("settings.mcp.transport.remote") },
            ]}
            current={transport()}
            onSelect={(value) => setTransport(value)}
          />
        </div>

        <Show when={transport() === "local"}>
          <label class="flex flex-col gap-1">
            <span class="text-11-medium text-settings-text-secondary">{language.t("settings.mcp.field.command")}</span>
            <SettingsTextInput
              size="md"
              value={command()}
              placeholder="npx"
              error={!!fieldError("command")}
              onInput={(event) => setCommand(event.currentTarget.value)}
            />
            <Show when={fieldError("command")}>
              {(message) => (
                <span role="alert" class="text-11-regular text-settings-state-error">
                  {message()}
                </span>
              )}
            </Show>
          </label>

          <label class="flex flex-col gap-1">
            <span class="text-11-medium text-settings-text-secondary">{language.t("settings.mcp.field.arguments")}</span>
            <SettingsTextInput
              size="md"
              value={args()}
              placeholder="-y @modelcontextprotocol/server-filesystem"
              onInput={(event) => setArgs(event.currentTarget.value)}
            />
            <span class="text-11-regular text-settings-text-muted">{language.t("settings.mcp.field.argumentsHint")}</span>
          </label>

          <label class="flex flex-col gap-1">
            <span class="text-11-medium text-settings-text-secondary">
              {language.t("settings.mcp.field.directory")}
            </span>
            <SettingsTextInput
              size="md"
              value={cwd()}
              placeholder={props.directory}
              onInput={(event) => setCwd(event.currentTarget.value)}
            />
          </label>

          <SecretRows
            label={language.t("settings.mcp.field.environment")}
            hint={language.t("settings.mcp.field.secretHint")}
            rows={environment()}
            onChange={setEnvironment}
          />
        </Show>

        <Show when={transport() === "remote"}>
          <label class="flex flex-col gap-1">
            <span class="text-11-medium text-settings-text-secondary">{language.t("settings.mcp.field.url")}</span>
            <SettingsTextInput
              size="md"
              value={url()}
              placeholder="https://example.com/mcp"
              error={!!fieldError("url")}
              onInput={(event) => setUrl(event.currentTarget.value)}
            />
            <Show when={fieldError("url")}>
              {(message) => (
                <span role="alert" class="text-11-regular text-settings-state-error">
                  {message()}
                </span>
              )}
            </Show>
          </label>

          <SecretRows
            label={language.t("settings.mcp.field.headers")}
            hint={language.t("settings.mcp.field.secretHint")}
            rows={headers()}
            onChange={setHeaders}
          />
        </Show>

        <label class="flex flex-col gap-1">
          <span class="text-11-medium text-settings-text-secondary">{language.t("settings.mcp.field.timeout")}</span>
          <SettingsTextInput
            size="md"
            value={startup()}
            placeholder="30000"
            error={!!fieldError("timeout")}
            onInput={(event) => setStartup(event.currentTarget.value)}
          />
          <span class="text-11-regular text-settings-text-muted">{language.t("settings.mcp.field.timeoutHint")}</span>
          <Show when={fieldError("timeout")}>
            {(message) => (
              <span role="alert" class="text-11-regular text-settings-state-error">
                {message()}
              </span>
            )}
          </Show>
        </label>

        <Show when={reconnectHint()}>
          <p class="text-11-regular text-settings-text-muted" role="status">
            {language.t("settings.mcp.dialog.reconnectRequired")}
          </p>
        </Show>

        <Show when={error()}>
          {(message) => (
            <p role="alert" class="text-11-regular text-settings-state-error">
              {message()}
            </p>
          )}
        </Show>
      </div>
    </SettingsDialog>
  )
}

/** Masked editor for environment variables and HTTP headers; blank values keep the stored secret. */
const SecretRows: Component<{
  label: string
  hint: string
  rows: readonly McpSecretRow[]
  onChange: (rows: McpSecretRow[]) => void
}> = (props) => {
  const language = useLanguage()
  const update = (index: number, patch: Partial<McpSecretRow>) =>
    props.onChange(props.rows.map((row, current) => (current === index ? { ...row, ...patch } : row)))

  return (
    <div class="flex flex-col gap-1.5">
      <div class="flex items-center justify-between gap-2">
        <span class="text-11-medium text-settings-text-secondary">{props.label}</span>
        <SettingsButton
          size="sm"
          variant="ghost"
          onClick={() => props.onChange([...props.rows, { key: "", value: "" }])}
        >
          {language.t("settings.mcp.field.secretAdd")}
        </SettingsButton>
      </div>
      <For each={props.rows}>
        {(row, index) => (
          <div class="flex items-center gap-2">
            <SettingsTextInput
              size="sm"
              value={row.key}
              placeholder="KEY"
              aria-label={language.t("settings.mcp.field.secretKey")}
              onInput={(event) => update(index(), { key: event.currentTarget.value })}
            />
            <SettingsTextInput
              size="sm"
              type="password"
              value={row.value}
              placeholder="••••••••"
              aria-label={language.t("settings.mcp.field.secretValue")}
              onInput={(event) => update(index(), { value: event.currentTarget.value })}
            />
            <SettingsIconButton
              label={language.t("settings.mcp.field.secretRemove")}
              size="sm"
              onClick={() => props.onChange(props.rows.filter((_, current) => current !== index()))}
            >
              <SettingsIcon name="outline-xmark" size="small" />
            </SettingsIconButton>
          </div>
        )}
      </For>
      <span class="text-11-regular text-settings-text-muted">{props.hint}</span>
    </div>
  )
}
