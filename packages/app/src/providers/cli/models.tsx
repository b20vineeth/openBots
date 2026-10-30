import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import { ModelSelectionDialog } from "@/providers/models/selection-dialog"
import type { ModelSelectionEntry } from "@/providers/models/selection-dialog.data"
import type { CliModelsOutput } from "@openbots/client/promise"
import { type Component, createMemo, onMount } from "solid-js"
import { createStore } from "solid-js/store"
import { useCliModelSelection } from "./selection"
import type { CliInfo } from "./presentation"

/**
 * Model browser for one CLI connection. Rows keep the availability and capability values the CLI or
 * its compatibility catalog reported; the dialog never upgrades an unverified identifier.
 */
export const DialogCliModels: Component<{
  cliID: CliInfo["id"]
  info: () => CliInfo | undefined
  providerName?: string
}> = (props) => {
  const language = useLanguage()
  const sdk = useServerSDK()
  const selection = useCliModelSelection()

  const [store, setStore] = createStore<{
    loading: boolean
    data?: CliModelsOutput
    error?: string
    refreshing: boolean
  }>({ loading: true, refreshing: false })

  const load = async (refresh = false) => {
    setStore(refresh ? { refreshing: true, error: undefined } : { loading: true, error: undefined })

    const result = await sdk.api.cli.models({ cliID: props.cliID }).then(
      (data) => ({ ok: true as const, data }),
      (error) => ({ ok: false as const, error }),
    )

    if (!result.ok) {
      setStore({ loading: false, refreshing: false, error: formatServerError(result.error, language.t) })

      return
    }

    setStore({ loading: false, refreshing: false, data: result.data, error: undefined })
  }

  onMount(() => void load())

  const models = () => store.data?.models ?? []
  const selected = () => selection.selected(props.cliID)

  const provider = () => ({
    id: props.info()?.providerID ?? props.cliID,
    name: props.providerName ?? props.info()?.name ?? props.cliID,
  })

  const entries = createMemo<ModelSelectionEntry[]>(() =>
    models().map((model) => {
      // The transport serializes non-finite numbers as strings, so parse before trusting the value.
      const contextWindow = Number(model.contextWindow)

      return {
        key: `${model.providerID}:${model.id}`,
        id: model.id,
        name: model.name,
        providerID: model.providerID,
        providerName: provider().name,
        source: "cli" as const,
        availability: model.availability,
        // The CLI schema reports an empty array when the source knows nothing about capabilities.
        capabilities: model.capabilities.length > 0 ? model.capabilities : undefined,
        contextWindow: Number.isFinite(contextWindow) && contextWindow > 0 ? contextWindow : undefined,
        isDefault: model.default,
        isSelected: selected() === model.id,
      }
    }),
  )

  const select = (entry: ModelSelectionEntry) => {
    const listed = models().find((model) => model.id === entry.id && model.providerID === entry.providerID)

    if (!listed) {
      showToast({
        title: language.t("common.requestFailed"),
        description: language.t("cli.models.select.failed"),
      })

      return
    }

    selection.select(props.cliID, listed.id)
    showToast({
      variant: "success",
      icon: "circle-check",
      title: language.t("cli.models.selected.title"),
      description: language.t("cli.models.selected.description", { model: listed.name }),
    })
  }

  return (
    <ModelSelectionDialog
      provider={provider()}
      title={language.t("cli.models.title", { provider: props.info()?.name ?? props.cliID })}
      description={language.t("cli.models.description")}
      source="cli"
      catalogLabel={
        store.data?.catalogVersion
          ? language.t("cli.models.catalogVersion", { version: store.data.catalogVersion })
          : undefined
      }
      models={entries}
      loading={store.loading}
      refreshing={store.refreshing}
      error={store.error}
      onRefresh={() => void load(true)}
      onSelect={select}
      emptyCatalog={language.t("cli.models.empty.catalog")}
      note={store.data?.note}
      notice={language.t("cli.models.executionUnavailable")}
    />
  )
}
