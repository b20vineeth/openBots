import { Badge } from "@openbots/ui/badge"
import { Button } from "@openbots/ui/button"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@openbots/ui/dialog"
import { Icon } from "@openbots/ui/icon"
import { IconButton } from "@openbots/ui/icon-button"
import { Spinner } from "@openbots/ui/spinner"
import { TextInput } from "@openbots/ui/text-input"
import { Tooltip } from "@openbots/ui/tooltip"
import { useLanguage } from "@/runtime/i18n/language"
import { useData } from "@/runtime/server/current"
import { showToast } from "@/shell/notifications/toast"
import { ProviderBrandIcon } from "@/settings/providers/brand-icon"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import { type Component, createMemo, onMount, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { useModels } from "./models"
import {
  capabilityLabelKey,
  CLI_CAPABILITIES,
  formatContextWindow,
  matchesModel,
  type CliCapability,
} from "@/providers/cli/presentation"
import "@/providers/cli/cli.css"

type BrowserModel = {
  id: string
  name: string
  providerID: string
  capabilities: {
    reasoning?: boolean
    attachment?: boolean
    toolcall?: boolean
    input: Record<string, boolean>
  }
  limit?: { context: number }
}

export type BrowserProvider = {
  id: string
  name: string
  models: Record<string, BrowserModel>
}

/** Provider-scoped browser for connected API/OAuth catalog models. */
export const DialogProviderModels: Component<{
  provider: BrowserProvider
  connection: string
  defaultID?: string
  directory?: string
  onClose?: () => void
}> = (props) => {
  const language = useLanguage()
  const models = useModels()
  const data = useData()
  const [store, setStore] = createStore<{
    search: string
    refreshing: boolean
    capabilities: CliCapability[]
  }>({ search: "", refreshing: false, capabilities: [] })

  const refresh = async () => {
    setStore("refreshing", true)
    const ref = props.directory ? { directory: props.directory } : undefined
    const resolved = ref ?? data.location.default()
    await Promise.all([data.location.provider.sync(resolved), data.location.model.sync(resolved)]).catch(
      () => undefined,
    )
    setStore("refreshing", false)
  }

  onMount(() => void refresh())

  const selected = createMemo(() => models.recent.list()[0])
  const capabilitiesFor = (model: BrowserModel): CliCapability[] => {
    const values: CliCapability[] = ["text"]
    if (model.capabilities.reasoning) values.push("reasoning")
    if (model.capabilities.attachment || model.capabilities.input.image) values.push("vision")
    if (model.capabilities.toolcall) values.push("tools")
    return values
  }
  const availableCapabilities = createMemo(() => {
    const present = new Set(Object.values(props.provider.models).flatMap(capabilitiesFor))
    return CLI_CAPABILITIES.filter((capability) => present.has(capability))
  })
  const list = createMemo(() =>
    Object.values(props.provider.models)
      .filter((model) => {
        const capabilities = capabilitiesFor(model)
        return matchesModel({ ...model, capabilities }, store.search, store.capabilities)
      })
      .toSorted((a, b) => a.name.localeCompare(b.name)),
  )

  const isSelected = (model: BrowserModel) =>
    selected()?.providerID === model.providerID && selected()?.modelID === model.id

  const capabilities = (model: BrowserModel) =>
    capabilitiesFor(model)
      .map((capability) => language.t(capabilityLabelKey(capability)))
      .join(", ")

  const toggleCapability = (capability: CliCapability) => {
    setStore("capabilities", (current) =>
      current.includes(capability) ? current.filter((item) => item !== capability) : [...current, capability],
    )
  }

  const select = (model: BrowserModel) => {
    if (!props.provider.models[model.id]) return
    models.setVisibility({ providerID: props.provider.id, modelID: model.id }, true)
    models.recent.push({ providerID: props.provider.id, modelID: model.id })
    showToast({
      variant: "success",
      icon: "circle-check",
      title: language.t("models.browser.selected.title"),
      description: language.t("models.browser.selected.description", { model: model.name }),
    })
  }

  return (
    <Dialog size="large" variant="settings">
      <DialogHeader closeLabel={language.t("common.close")}>
        <div class="cli-dialog-heading">
          <ProviderBrandIcon provider={props.provider} />
          <DialogTitleGroup
            title={language.t("models.browser.title", { provider: props.provider.name })}
            description={language.t("models.browser.description", { connection: props.connection })}
          />
        </div>
      </DialogHeader>
      <DialogBody class="cli-models-body">
        <div class="cli-models-toolbar">
          <Badge variant="accent">{props.connection}</Badge>
          <Badge variant="subtle">
            {language.plural("models.browser.count", list().length, { count: list().length })}
          </Badge>
          <div class="cli-models-toolbar-spacer" />
          <Tooltip value={language.t("cli.models.refresh")}>
            <IconButton
              variant="ghost-muted"
              size="normal"
              aria-label={language.t("cli.models.refresh")}
              disabled={store.refreshing}
              icon={
                <Show when={store.refreshing} fallback={<Icon name="refresh-cw" />}>
                  <Spinner />
                </Show>
              }
              onClick={() => void refresh()}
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

        <Show when={availableCapabilities().length > 0}>
          <div class="cli-models-filters" role="group" aria-label={language.t("cli.models.filter")}>
            {availableCapabilities().map((capability) => (
              <Button
                size="small"
                variant={store.capabilities.includes(capability) ? "contrast" : "outline"}
                aria-pressed={store.capabilities.includes(capability)}
                onClick={() => toggleCapability(capability)}
              >
                {language.t(capabilityLabelKey(capability))}
              </Button>
            ))}
          </div>
        </Show>

        <Show
          when={list().length > 0}
          fallback={<div class="cli-models-empty">{language.t("models.browser.empty")}</div>}
        >
          <SettingsList variant="catalog">
            {list().map((model) => (
              <SettingsRow
                title={
                  <span class="flex items-center gap-2">
                    {model.name}
                    <Show when={props.defaultID === model.id}>
                      <Badge variant="accent">{language.t("cli.models.default")}</Badge>
                    </Show>
                    <Show when={isSelected(model)}>
                      <Badge variant="accent">
                        <Icon name="check-circle-2" size="small" />
                        {language.t("cli.models.selected")}
                      </Badge>
                    </Show>
                  </span>
                }
                description={
                  <span class="cli-model-description">
                    <span class="cli-model-id">{model.id}</span>
                    <span>
                      {language.t("cli.models.context")}:{" "}
                      {formatContextWindow(model.limit?.context) ?? language.t("cli.models.context.unknown")}
                    </span>
                    <span>{capabilities(model)}</span>
                    <span>{language.t("models.browser.availability")}</span>
                  </span>
                }
              >
                <Button
                  size="normal"
                  variant={isSelected(model) ? "ghost-muted" : "outline"}
                  disabled={isSelected(model)}
                  onClick={() => select(model)}
                  aria-label={language.t("models.browser.select.aria", { model: model.name })}
                >
                  {language.t(isSelected(model) ? "cli.models.selected" : "cli.models.select")}
                </Button>
              </SettingsRow>
            ))}
          </SettingsList>
        </Show>

        <p class="cli-models-note">{language.t("models.browser.availabilityNote")}</p>
      </DialogBody>
    </Dialog>
  )
}
