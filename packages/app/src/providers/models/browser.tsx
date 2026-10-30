import { useLanguage } from "@/runtime/i18n/language"
import { useData } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import { type Component, createMemo, onMount } from "solid-js"
import { createStore } from "solid-js/store"
import { useModels } from "./models"
import { ModelSelectionDialog } from "./selection-dialog"
import {
  modelSourceLabelKey,
  type ModelCapability,
  type ModelSelectionEntry,
  type ModelSource,
} from "./selection-dialog.data"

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

/**
 * Provider-scoped browser for connected API/OAuth catalog models. The catalog lists identifiers for
 * the active connection; it does not prove account entitlement, so every row stays unverified until
 * the model runs.
 */
export const DialogProviderModels: Component<{
  provider: BrowserProvider
  source: ModelSource
  defaultID?: string
  directory?: string
}> = (props) => {
  const language = useLanguage()
  const models = useModels()
  const data = useData()

  const [store, setStore] = createStore<{ refreshing: boolean; error?: string }>({ refreshing: false })

  const refresh = async () => {
    setStore({ refreshing: true, error: undefined })

    const ref = props.directory ? { directory: props.directory } : undefined
    const resolved = ref ?? data.location.default()

    const result = await Promise.all([data.location.provider.sync(resolved), data.location.model.sync(resolved)]).then(
      () => ({ ok: true as const }),
      (error) => ({ ok: false as const, error }),
    )

    if (!result.ok) {
      setStore({ refreshing: false, error: formatServerError(result.error, language.t) })

      return
    }

    setStore({ refreshing: false })
  }

  onMount(() => void refresh())

  const selected = createMemo(() =>
    models.recent.list().find((item) => item.providerID === props.provider.id),
  )

  const capabilitiesFor = (model: BrowserModel) => {
    const values: ModelCapability[] = []

    if (model.capabilities.input.text) values.push("text")

    if (model.capabilities.input.image) values.push("vision")

    if (model.capabilities.toolcall) values.push("tools")

    if (model.capabilities.reasoning) values.push("reasoning")

    // An empty list would claim the source reported "no capabilities"; omitting it means unreported.
    return values.length > 0 ? values : undefined
  }

  const entries = createMemo<ModelSelectionEntry[]>(() =>
    Object.values(props.provider.models)
      .toSorted((a, b) => a.name.localeCompare(b.name))
      .map((model) => ({
        key: `${model.providerID}:${model.id}`,
        id: model.id,
        name: model.name,
        providerID: model.providerID,
        providerName: props.provider.name,
        source: props.source,
        availability: "unverified" as const,
        capabilities: capabilitiesFor(model),
        contextWindow: model.limit?.context,
        isDefault: props.defaultID === model.id,
        isSelected: selected()?.modelID === model.id,
      })),
  )

  const select = (entry: ModelSelectionEntry) => {
    const listed = props.provider.models[entry.id]

    if (!listed || entry.providerID !== props.provider.id) {
      showToast({
        title: language.t("common.requestFailed"),
        description: language.t("models.browser.select.failed"),
      })

      return
    }

    models.setVisibility({ providerID: props.provider.id, modelID: listed.id }, true)
    models.recent.push({ providerID: props.provider.id, modelID: listed.id })
    showToast({
      variant: "success",
      icon: "circle-check",
      title: language.t("models.browser.selected.title"),
      description: language.t("models.browser.selected.description", { model: listed.name }),
    })
  }

  return (
    <ModelSelectionDialog
      provider={props.provider}
      title={language.t("models.browser.title", { provider: props.provider.name })}
      description={language.t("models.browser.description", {
        connection: language.t(modelSourceLabelKey(props.source)),
      })}
      source={props.source}
      models={entries}
      refreshing={store.refreshing}
      error={store.error}
      onRefresh={() => void refresh()}
      onSelect={select}
      emptyCatalog={language.t("models.browser.empty")}
      note={language.t("models.browser.availabilityNote")}
    />
  )
}
