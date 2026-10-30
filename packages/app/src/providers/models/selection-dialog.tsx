import { Badge } from "@openbots/ui/badge"
import { Button } from "@openbots/ui/button"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@openbots/ui/dialog"
import { Icon } from "@openbots/ui/icon"
import { IconButton } from "@openbots/ui/icon-button"
import { Spinner } from "@openbots/ui/spinner"
import { TextInput } from "@openbots/ui/text-input"
import { Tooltip } from "@openbots/ui/tooltip"
import { ProviderBrandIcon } from "@/settings/providers/brand-icon"
import { capabilityLabelKey, formatContextWindow } from "@/providers/cli/presentation"
import { useLanguage } from "@/runtime/i18n/language"
import { createEffect, createMemo, For, Show, type Component } from "solid-js"
import { createStore } from "solid-js/store"
import {
  aggregateAvailability,
  capabilityFilterOptions,
  MODEL_CAPABILITY_ORDER,
  modelAvailabilityLabelKey,
  modelSourceLabelKey,
  visibleModelEntries,
  type ModelAvailability,
  type ModelCapability,
  type ModelSelectionEntry,
  type ModelSource,
} from "./selection-dialog.data"
import "./selection-dialog.css"

export type ModelSelectionDialogProps = {
  /** Provider this connection belongs to. Rows carry their own provider for mixed catalogs. */
  provider: { id: string; name: string }
  title: string
  description?: string
  source: ModelSource
  /** Optional catalog identity, for example a CLI compatibility-catalog version. */
  catalogLabel?: string
  models: () => readonly ModelSelectionEntry[]
  loading?: boolean
  refreshing?: boolean
  error?: string
  onRefresh?: () => void
  onSelect: (entry: ModelSelectionEntry) => void
  emptyCatalog: string
  /** Informational detail rendered as compact footer text. */
  note?: string
  /** A connection limitation that must stay visible, rendered as a compact notice. */
  notice?: string
}

/**
 * One provider-aware model browser for account, API, and CLI connections. Each caller owns data
 * loading and persistence; this component only searches, filters, and reports a selection.
 */
export const ModelSelectionDialog: Component<ModelSelectionDialogProps> = (props) => {
  const language = useLanguage()

  const [state, setState] = createStore<{ search: string; capabilities: ModelCapability[]; active: string }>({
    search: "",
    capabilities: [],
    active: "",
  })

  const entries = createMemo(() => props.models())
  const filters = createMemo(() => capabilityFilterOptions(entries()))
  const visible = createMemo(() => visibleModelEntries(entries(), state.search, state.capabilities))
  const availability = createMemo(() => aggregateAvailability(entries()))
  const filtering = () => state.search.trim().length > 0 || state.capabilities.length > 0

  let listRef: HTMLUListElement | undefined

  createEffect(() => {
    const list = visible()

    if (list.some((entry) => entry.key === state.active)) return
    setState("active", list[0]?.key ?? "")
  })

  const activeRow = () =>
    state.active ? listRef?.querySelector<HTMLElement>(`[data-option-key="${CSS.escape(state.active)}"]`) : undefined

  const moveActive = (delta: number) => {
    const list = visible()

    if (list.length === 0) return
    const index = list.findIndex((entry) => entry.key === state.active)
    const next = (index === -1 ? (delta > 0 ? 0 : list.length - 1) : index + delta + list.length) % list.length
    setState("active", list[next].key)
    queueMicrotask(() => activeRow()?.scrollIntoView({ block: "nearest" }))
  }

  const selectActive = () => {
    const entry = visible().find((item) => item.key === state.active)

    if (entry) props.onSelect(entry)
  }

  const toggleCapability = (capability: ModelCapability) => {
    setState("capabilities", (current) =>
      current.includes(capability) ? current.filter((item) => item !== capability) : [...current, capability],
    )
  }

  const capabilities = (entry: ModelSelectionEntry) => {
    if (!entry.capabilities || entry.capabilities.length === 0) return

    return MODEL_CAPABILITY_ORDER.filter((capability) => entry.capabilities?.includes(capability))
      .map((capability) => language.t(capabilityLabelKey(capability)))
      .join(", ")
  }

  const count = () => (filtering() || props.loading ? visible().length : entries().length)

  return (
    <Dialog
      size="large"
      variant="settings"
      class="model-dialog"
      containerClass="model-dialog-container"
    >
      <DialogHeader closeLabel={language.t("common.close")}>
        <div class="model-dialog-heading">
          <ProviderBrandIcon provider={props.provider} class="model-dialog-brand" />
          <DialogTitleGroup title={props.title} description={props.description} />
        </div>
      </DialogHeader>
      <DialogBody class="model-dialog-body">
        <div class="model-dialog-toolbar">
          <Badge variant="accent">{language.t(modelSourceLabelKey(props.source))}</Badge>
          <Show when={availability()}>
            {(value) => (
              <span class="model-dialog-verification" data-tone={availabilityTone(value())}>
                <Icon name={availabilityIcon(value())} size="small" />
                {language.t(availabilityLabelKey(value()))}
              </span>
            )}
          </Show>
          <Show when={props.catalogLabel}>{(label) => <Badge variant="subtle">{label()}</Badge>}</Show>
          <span class="model-dialog-count" aria-live="polite">
            {language.plural("models.browser.count", count(), { count: count() })}
          </span>
          <div class="model-dialog-spacer" />
          <Show when={props.onRefresh}>
            <Tooltip value={language.t("cli.models.refresh")}>
              <IconButton
                variant="ghost-muted"
                size="normal"
                aria-label={language.t("cli.models.refresh")}
                disabled={props.loading || props.refreshing}
                icon={
                  <Show when={props.refreshing} fallback={<Icon name="refresh-cw" />}>
                    <Spinner />
                  </Show>
                }
                onClick={() => props.onRefresh?.()}
              />
            </Tooltip>
          </Show>
        </div>

        <div class="model-dialog-search" data-slot="model-dialog-search">
          <TextInput
            type="search"
            appearance="base"
            leadingIcon={<Icon name="magnifying-glass" />}
            value={state.search}
            disabled={props.loading}
            autofocus
            placeholder={language.t("cli.models.search")}
            aria-label={language.t("cli.models.search")}
            spellcheck={false}
            autocorrect="off"
            autocomplete="off"
            autocapitalize="off"
            showClearButton={!!state.search}
            clearIcon="circle-xmark"
            clearLabel={language.t("common.clear")}
            onClearClick={() => setState("search", "")}
            onInput={(event) => setState("search", event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.altKey || event.metaKey) return

              if (event.key === "ArrowDown") {
                event.preventDefault()
                moveActive(1)

                return
              }

              if (event.key === "ArrowUp") {
                event.preventDefault()
                moveActive(-1)

                return
              }

              if (event.key === "Enter" && !event.isComposing) {
                event.preventDefault()
                selectActive()
              }
            }}
          />
        </div>

        <Show when={filters().length > 0}>
          <div class="model-dialog-filters" role="group" aria-label={language.t("cli.models.filter")}>
            <For each={filters()}>
              {(capability) => (
                <Button
                  size="small"
                  variant={state.capabilities.includes(capability) ? "contrast" : "outline"}
                  aria-pressed={state.capabilities.includes(capability)}
                  onClick={() => toggleCapability(capability)}
                >
                  {language.t(capabilityLabelKey(capability))}
                </Button>
              )}
            </For>
          </div>
        </Show>

        <Show when={props.error}>
          {(error) => (
            <p class="model-dialog-error" role="alert" data-component="model-dialog-error">
              <Icon name="alert-circle" size="small" />
              <span>{error()}</span>
            </p>
          )}
        </Show>

        <div class="model-dialog-results">
          <Show
            when={!props.loading}
            fallback={
              <div class="model-dialog-status" role="status" aria-busy="true">
                <Spinner />
                <span>
                  {language.t("common.loading")}
                  {language.t("common.loading.ellipsis")}
                </span>
              </div>
            }
          >
            <Show
              when={visible().length > 0}
              fallback={
                <Show when={!props.error}>
                  <div class="model-dialog-status" role="status">
                    {filtering() ? language.t("cli.models.empty.search") : props.emptyCatalog}
                  </div>
                </Show>
              }
            >
              <ul
                ref={listRef}
                class="model-dialog-list"
                aria-label={language.t("model.dialog.list.aria", { provider: props.provider.name })}
              >
                <For each={visible()}>
                  {(entry) => (
                    <li>
                      <button
                        type="button"
                        class="model-dialog-row"
                        data-slot="model-dialog-row"
                        data-option-key={entry.key}
                        data-selected={entry.isSelected ? "" : undefined}
                        data-active={state.active === entry.key ? "" : undefined}
                        aria-pressed={entry.isSelected === true}
                        aria-label={language.t("model.dialog.use", {
                          model: entry.name,
                          availability: language.t(modelAvailabilityLabelKey(entry.availability)),
                        })}
                        onMouseEnter={() => setState("active", entry.key)}
                        onClick={() => props.onSelect(entry)}
                      >
                        <span class="model-dialog-row-main">
                          <span class="model-dialog-row-heading">
                            <span class="model-dialog-row-name">{entry.name}</span>
                            <Show when={entry.isDefault}>
                              <Badge variant="subtle">{language.t("cli.models.default")}</Badge>
                            </Show>
                          </span>
                          <span class="model-dialog-row-id">{entry.id}</span>
                          <span class="model-dialog-row-meta">
                            <span>{entry.providerName}</span>
                            <Show when={formatContextWindow(entry.contextWindow)}>
                              {(value) => <span>{language.t("model.dialog.context", { value: value() })}</span>}
                            </Show>
                            <span>{capabilities(entry) ?? language.t("model.dialog.capabilities.notReported")}</span>
                          </span>
                          <span class="model-dialog-availability" data-tone={availabilityTone(entry.availability)}>
                            <Icon name={availabilityIcon(entry.availability)} size="small" />
                            {language.t(modelAvailabilityLabelKey(entry.availability))}
                          </span>
                        </span>
                        <span class="model-dialog-row-end">
                          <span class="model-dialog-row-action" aria-hidden="true">
                            {language.t(entry.isSelected ? "cli.models.selected" : "model.dialog.select")}
                          </span>
                        </span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Show>
        </div>

        <Show when={props.note || props.notice}>
          <div class="model-dialog-footer">
            <Show when={props.note}>{(note) => <p class="model-dialog-note">{note()}</p>}</Show>
            <Show when={props.notice}>
              {(notice) => (
                <p class="model-dialog-notice" role="note">
                  <Icon name="alert-circle" size="small" />
                  <span>{notice()}</span>
                </p>
              )}
            </Show>
          </div>
        </Show>
      </DialogBody>
    </Dialog>
  )
}

function availabilityLabelKey(availability: ModelAvailability | "mixed") {
  if (availability === "mixed") return "model.dialog.availability.mixed" as const

  return modelAvailabilityLabelKey(availability)
}

function availabilityTone(availability: ModelAvailability | "mixed") {
  if (availability === "verified") return "success"

  if (availability === "unverified") return "warning"

  return "muted"
}

function availabilityIcon(availability: ModelAvailability | "mixed") {
  if (availability === "verified") return "check-circle-2" as const

  if (availability === "unverified") return "alert-circle" as const

  return "plug" as const
}
