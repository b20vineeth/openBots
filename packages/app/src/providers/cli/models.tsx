import { Badge } from "@openbots/ui/badge"
import { Button } from "@openbots/ui/button"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@openbots/ui/dialog"
import { Icon } from "@openbots/ui/icon"
import { IconButton } from "@openbots/ui/icon-button"
import { Spinner } from "@openbots/ui/spinner"
import { TextInput } from "@openbots/ui/text-input"
import { Tooltip } from "@openbots/ui/tooltip"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import { ProviderBrandIcon } from "@/settings/providers/brand-icon"
import type { CliModelsOutput } from "@openbots/client/promise"
import { type Component, createMemo, For, onMount, Show } from "solid-js"
import { createStore } from "solid-js/store"
import {
  capabilityLabelKey,
  CLI_CAPABILITIES,
  filterModels,
  formatContextWindow,
  type CliCapability,
  type CliInfo,
} from "./presentation"
import { useCliModelSelection } from "./selection"
import "./cli.css"

/**
 * Model browser for one CLI connection. Every entry is labelled with where it came from: none of the
 * supported CLIs documents a machine-readable model list, so these are compatibility-catalog
 * identifiers rather than verified account availability.
 */
export const DialogCliModels: Component<{
  cliID: CliInfo["id"]
  info: () => CliInfo | undefined
}> = (props) => {
  const language = useLanguage()
  const sdk = useServerSDK()
  const selection = useCliModelSelection()
  const [store, setStore] = createStore<{
    loading: boolean
    data?: CliModelsOutput
    error?: string
    search: string
    capabilities: CliCapability[]
    refreshing: boolean
  }>({ loading: true, search: "", capabilities: [], refreshing: false })

  const load = async (refresh = false) => {
    setStore(refresh ? { refreshing: true, error: undefined } : { loading: true, error: undefined })
    const result = await sdk.api.cli.models({ cliID: props.cliID })
      .then((data) => ({ ok: true as const, data }))
      .catch((error) => ({ ok: false as const, error }))
    if (!result.ok) {
      setStore({ loading: false, refreshing: false, error: formatServerError(result.error, language.t) })
      return
    }
    setStore({ loading: false, refreshing: false, data: result.data, error: undefined })
  }

  onMount(() => void load())

  const models = () => store.data?.models ?? []
  const available = createMemo(() => {
    const present = new Set(models().flatMap((model) => model.capabilities))
    return CLI_CAPABILITIES.filter((capability) => present.has(capability))
  })
  const visible = createMemo(() => filterModels(models(), store.search, store.capabilities))
  const selected = () => selection.selected(props.cliID)

  const toggleCapability = (capability: CliCapability) => {
    setStore("capabilities", (current) =>
      current.includes(capability) ? current.filter((item) => item !== capability) : [...current, capability],
    )
  }

  const select = (modelID: string) => {
    const model = models().find((item) => item.id === modelID)
    if (!model) return
    selection.select(props.cliID, model.id)
    showToast({
      variant: "success",
      icon: "circle-check",
      title: language.t("cli.models.selected.title"),
      description: language.t("cli.models.selected.description", { model: model.name }),
    })
  }

  return (
    <Dialog size="large" variant="settings" class="cli-models-dialog">
      <DialogHeader closeLabel={language.t("common.close")}>
        <div class="cli-dialog-heading">
          <ProviderBrandIcon provider={{ id: props.info()?.providerID ?? "openai", name: props.info()?.name ?? "" }} />
          <DialogTitleGroup
            title={language.t("cli.models.title", { provider: props.info()?.name ?? "" })}
            description={language.t("cli.models.description")}
          />
        </div>
      </DialogHeader>
      <DialogBody class="cli-models-body">
        <div class="cli-models-toolbar">
          <Badge variant="accent">{language.t("cli.models.connection")}</Badge>
          <Show when={store.data?.catalogVersion}>
            {(version) => (
              <Badge>{language.t("cli.models.catalogVersion", { version: version() })}</Badge>
            )}
          </Show>
          <Badge variant="subtle">{language.t("cli.models.unverified")}</Badge>
          <div class="cli-models-toolbar-spacer" />
          <Tooltip value={language.t("cli.models.refresh")}>
            <IconButton
              variant="ghost-muted"
              size="normal"
              aria-label={language.t("cli.models.refresh")}
              disabled={store.loading || store.refreshing}
              icon={
                <Show when={store.refreshing} fallback={<Icon name="refresh-cw" />}>
                  <Spinner />
                </Show>
              }
              onClick={() => void load(true)}
            />
          </Tooltip>
        </div>

        <TextInput
          type="search"
          appearance="base"
          class="cli-models-search"
          value={store.search}
          onInput={(event) => setStore("search", event.currentTarget.value)}
          placeholder={language.t("cli.models.search")}
          aria-label={language.t("cli.models.search")}
          spellcheck={false}
          autocorrect="off"
          autocomplete="off"
          autocapitalize="off"
          showClearButton={!!store.search}
          clearIcon="circle-xmark"
          clearLabel={language.t("common.clear")}
          onClearClick={() => setStore("search", "")}
        />

        <Show when={available().length > 0}>
          <div class="cli-models-filters" role="group" aria-label={language.t("cli.models.filter")}>
            <For each={available()}>
              {(capability) => (
                <Button
                  size="small"
                  variant={store.capabilities.includes(capability) ? "contrast" : "outline"}
                  aria-pressed={store.capabilities.includes(capability)}
                  onClick={() => toggleCapability(capability)}
                >
                  {language.t(capabilityLabelKey(capability))}
                </Button>
              )}
            </For>
          </div>
        </Show>

        <Show when={store.error}>
          {(error) => (
            <p class="cli-alert" role="alert" data-component="cli-models-error">
              <Icon name="alert-circle" size="small" />
              <span>{error()}</span>
            </p>
          )}
        </Show>

        <Show when={store.loading} fallback={
          <Show
            when={visible().length > 0}
            fallback={
              <div class="cli-models-empty" role="status">
                {language.t(models().length === 0 ? "cli.models.empty.catalog" : "cli.models.empty.search")}
              </div>
            }
          >
            <ul class="cli-models-list" aria-label={language.t("cli.models.title", { provider: props.info()?.name ?? "" })}>
              <For each={visible()}>
                {(model) => (
                  <li class="cli-model" data-selected={selected() === model.id ? "true" : "false"}>
                    <div class="cli-model-main">
                      <div class="cli-model-heading">
                        <span class="cli-model-name">{model.name}</span>
                        <Show when={model.default}>
                          <Badge variant="accent">{language.t("cli.models.default")}</Badge>
                        </Show>
                        <Show when={selected() === model.id}>
                          <Badge variant="accent">
                            <Icon name="check-circle-2" size="small" />
                            {language.t("cli.models.selected")}
                          </Badge>
                        </Show>
                      </div>
                      <dl class="cli-model-meta">
                        <div>
                          <dt>{language.t("cli.models.modelID")}</dt>
                          <dd class="cli-model-id">{model.id}</dd>
                        </div>
                        <div>
                          <dt>{language.t("cli.models.provider")}</dt>
                          <dd>{props.info()?.name ?? model.providerID}</dd>
                        </div>
                        <div>
                          <dt>{language.t("cli.models.availability")}</dt>
                          <dd>{language.t("cli.models.availability.unverified")}</dd>
                        </div>
                        <div>
                          <dt>{language.t("cli.models.context")}</dt>
                          <dd>
                            {formatContextWindow(typeof model.contextWindow === "number" ? model.contextWindow : undefined) ??
                              language.t("cli.models.context.unknown")}
                          </dd>
                        </div>
                        <div>
                          <dt>{language.t("cli.models.capabilities")}</dt>
                          <dd>
                            <Show
                              when={model.capabilities.length > 0}
                              fallback={language.t("cli.models.capabilities.unknown")}
                            >
                              {model.capabilities.map((capability) => language.t(capabilityLabelKey(capability))).join(", ")}
                            </Show>
                          </dd>
                        </div>
                      </dl>
                    </div>
                    <Button
                      size="normal"
                      variant={selected() === model.id ? "ghost-muted" : "outline"}
                      disabled={selected() === model.id}
                      onClick={() => select(model.id)}
                      aria-label={language.t("cli.models.select.aria", { model: model.name })}
                    >
                      {language.t(selected() === model.id ? "cli.models.selected" : "cli.models.select")}
                    </Button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        }>
          <div class="cli-models-empty" role="status">
            {language.t("common.loading")}
            {language.t("common.loading.ellipsis")}
          </div>
        </Show>

        <Show when={store.data?.note}>
          {(note) => <p class="cli-models-note">{note()}</p>}
        </Show>
        <p class="cli-models-warning" role="note">
          <Icon name="alert-circle" size="small" />
          <span>{language.t("cli.models.executionUnavailable")}</span>
        </p>
      </DialogBody>
    </Dialog>
  )
}
