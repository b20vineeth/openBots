import { Popover } from "@kobalte/core/popover"
import { Component, ComponentProps, createEffect, createMemo, For, JSX, Show, Suspense, lazy, on } from "solid-js"
import { createStore } from "solid-js/store"
import { createMediaQuery } from "@solid-primitives/media"
import { useLocal, type ModelSelection } from "@/providers/models/selection"
import { isFreeModel } from "@/providers/models/models"
import { useDialog } from "@openbots/ui/context/dialog"
import { popularProviders } from "@/providers/catalog/providers"
import { Button } from "@openbots/ui/button"
import { Badge } from "@openbots/ui/badge"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@openbots/ui/dialog"
import { Icon } from "@openbots/ui/icon"
import { ScrollView } from "@openbots/ui/scroll-view"
import { Tooltip } from "@openbots/ui/tooltip"
import { Menu } from "@openbots/ui/menu"
import { TextInput } from "@openbots/ui/text-input"
import { ModelTooltip } from "./tooltip"
import { useLanguage } from "@/runtime/i18n/language"
import { useSettingsDialog } from "@/settings/command"
import { ExternalLink } from "@/runtime/platform/external-link"
import { useData } from "@/runtime/server/current"
import { useWorkspaceLocation } from "@/workspaces/location"
import { decode64 } from "@/runtime/persistence/base64"
import { matchesModelSearch } from "./search"
import { SettingsList } from "@/settings/list"
import { ProviderModelIcon, ProviderModelSections } from "@/providers/models/provider-group"
import "@/settings/settings.css"
import "./select-dialog.css"

const MobilePanelDrawer = lazy(async () => {
  const { MobilePanelDrawer } = await import("@/shell/mobile-panel-drawer")

  return { default: MobilePanelDrawer }
})

type ModelState = ModelSelection

type ModelItem = ReturnType<ModelState["list"]>[number]

const modelKey = (model: ModelItem) => `${model.provider.id}:${model.id}`

const sortModelGroups = (a: { category: string; items: ModelItem[] }, b: { category: string; items: ModelItem[] }) => {
  const aIndex = popularProviders.indexOf(a.category)
  const bIndex = popularProviders.indexOf(b.category)
  const aPopular = aIndex >= 0
  const bPopular = bIndex >= 0

  if (aPopular && !bPopular) return -1

  if (!aPopular && bPopular) return 1

  if (aPopular && bPopular) return aIndex - bIndex

  return a.items[0].provider.name.localeCompare(b.items[0].provider.name)
}

const ModelList: Component<{
  mobile?: boolean
  open?: boolean
  provider?: string
  onSelect: () => void
  model?: ModelState
}> = (props) => {
  const language = useLanguage()

  const controller = createModelSelectorController({
    model: props.model,
    provider: () => props.provider,
    onSelect: props.onSelect,
  })

  const [store, setStore] = createStore<{ search: string; active: string; collapsed: Record<string, boolean> }>({
    search: "",
    active: props.mobile ? (controller.current() ?? "") : "",
    collapsed: {},
  })

  createEffect(
    on(
      () => props.open,
      (open) => {
        if (!props.mobile || !open) return
        setStore({ search: "", active: controller.current() ?? "" })
      },
    ),
  )
  const models = createMemo(() => controller.models(store.search))
  const modelGroups = createMemo(() => controller.groups(models()))
  const expanded = (provider: string) => store.search.length > 0 || !store.collapsed[provider]

  const visibleModels = () => models().filter((item) => expanded(item.provider.id))

  let scrollRef: HTMLDivElement | undefined

  const setSearch = (value: string) => {
    const first = controller.models(value).find((item) => value.length > 0 || !store.collapsed[item.provider.id])
    setStore({ search: value, active: first ? modelKey(first) : "" })
  }

  const moveActive = (delta: number) => {
    const keys = visibleModels().map(modelKey)

    if (keys.length === 0) return
    const index = keys.indexOf(store.active)
    const start = index === -1 ? (delta > 0 ? -1 : 0) : index
    setStore("active", keys[(start + delta + keys.length) % keys.length])
    queueMicrotask(() => {
      scrollRef
        ?.querySelector<HTMLElement>(`[data-option-key="${CSS.escape(store.active)}"]`)
        ?.scrollIntoView({ block: "nearest" })
    })
  }

  const selectActive = () => {
    const item = visibleModels().find((item) => modelKey(item) === store.active)

    if (item) controller.select(item)
  }

  function ModelRows(props: { items: ModelItem[]; mobile?: boolean }) {
    return (
      <SettingsList variant="catalog">
        <For each={props.items}>
          {(item) => (
            <button
              type="button"
              data-component="settings-row"
              data-option-key={modelKey(item)}
              aria-pressed={controller.current() === modelKey(item)}
              class="-mx-4 w-[calc(100%+32px)] px-4 text-start first:rounded-t-lg last:rounded-b-lg hover:bg-v2-overlay-simple-overlay-hover focus-visible:bg-v2-overlay-simple-overlay-hover focus-visible:outline-none"
              classList={{ "bg-v2-overlay-simple-overlay-hover": store.active === modelKey(item) }}
              onMouseEnter={() => setStore("active", modelKey(item))}
              onMouseLeave={() => setStore("active", "")}
              onClick={() => controller.select(item)}
            >
              <div data-slot="settings-row-copy">
                <div data-slot="settings-row-title" class="flex items-center gap-2">
                  <Tooltip
                    inactive={props.mobile}
                    placement="right-start"
                    gutter={12}
                    openDelay={0}
                    value={
                      <ModelTooltip model={item} latest={item.latest} free={isFreeModel(item)} v2 />
                    }
                  >
                    <span class="min-w-0 truncate">{item.name}</span>
                  </Tooltip>
                  <Show when={isFreeModel(item)}>
                    <Badge class="shrink-0">{language.t("model.tag.free")}</Badge>
                  </Show>
                  <Show when={item.latest}>
                    <Badge class="shrink-0">{language.t("model.tag.latest")}</Badge>
                  </Show>
                </div>
              </div>
              <div data-slot="settings-row-control" class="size-4">
                <Show when={controller.current() === modelKey(item)}>
                  <Icon name="check" size="small" class="shrink-0 text-v2-icon-icon-base" />
                </Show>
              </div>
            </button>
          )}
        </For>
      </SettingsList>
    )
  }

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div data-slot="model-selector-search" class="shrink-0 pt-px pb-3" classList={{ "px-4": !props.mobile }}>
        <TextInput
          type="search"
          appearance="base"
          class="!w-full self-stretch"
          placeholder={language.t("dialog.model.search.placeholder")}
          value={store.search}
          autofocus={!props.mobile}
          spellcheck={false}
          autocorrect="off"
          autocomplete="off"
          autocapitalize="off"
          onInput={(event) => setSearch(event.currentTarget.value)}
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
          aria-label={language.t("dialog.model.search.placeholder")}
          showClearButton={!!store.search}
          clearIcon="circle-xmark"
          clearLabel={language.t("common.clear")}
          onClearClick={() => setSearch("")}
        />
      </div>
      <div class="relative min-h-0" classList={{ "flex-1": !props.mobile }}>
        <div
          ref={(element) => (scrollRef = element)}
          class="settings-panel settings-models pt-1 pb-4"
          classList={{ "h-full px-4": !props.mobile, "max-h-[min(360px,40dvh)]": props.mobile }}
        >
          <Show
            when={models().length > 0}
            fallback={<div class="settings-models-status">{language.t("dialog.model.empty")}</div>}
          >
            <ProviderModelSections
              groups={modelGroups()}
              expanded={expanded}
              disabled={store.search.length > 0}
              onExpandedChange={(key, value) => setStore("collapsed", key, !value)}
              rows={(items) => <ModelRows items={items} mobile={props.mobile} />}
            />
          </Show>
        </div>
      </div>
    </div>
  )
}

type ModelSelectorTriggerProps = Omit<ComponentProps<typeof Popover.Trigger>, "as" | "ref">

type ModelSelectorTrigger = (props: ModelSelectorTriggerProps) => JSX.Element

export function ModelSelectorPopover(props: {
  provider?: string
  model?: ModelState
  unpaid?: boolean
  trigger: ModelSelectorTrigger
  onClose?: () => void
}) {
  const dialog = useDialog()
  const mobile = createMediaQuery("(max-width: 767px)")
  const data = useData()
  const location = useWorkspaceLocation()

  const controller = createModelSelectorController({
    model: props.model,
    provider: () => props.provider,
    onSelect: () => props.onClose?.(),
  })

  const chatgptPlan = () => {
    if (!controller.current()?.startsWith("openai:")) return false

    const connection = data.location.integration
      .list(location().ref)
      ?.find((integration) => integration.id === "openai")?.connections[0]

    return connection?.type === "credential" && connection.method === "oauth"
  }

  // Managing providers is the Settings page, so the conversation stays behind it.
  const openSettings = useSettingsDialog("providers")
  const manage = () => openSettings()

  const connect = async () => {
    const { DialogConnectProvider } = await import("@/providers/connect/dialog")
    void dialog.show(() => <DialogConnectProvider directory={location().directory} />)
  }

  return (
    <Show
      when={mobile()}
      fallback={
        <ModelSelectorPopoverView
          trigger={props.trigger}
          all={controller.all}
          models={controller.models}
          groups={controller.groups}
          current={controller.current()}
          chatgptPlan={chatgptPlan()}
          select={controller.select}
          onManage={manage}
          onClose={() => props.onClose?.()}
        />
      }
    >
      <ModelSelectorDrawer
        trigger={props.trigger}
        model={props.model}
        provider={props.provider}
        onConnect={props.unpaid ? connect : undefined}
        chatgptPlan={chatgptPlan()}
        onClose={() => props.onClose?.()}
        onManage={manage}
      />
    </Show>
  )
}

function ModelSelectorDrawer(props: {
  trigger: ModelSelectorTrigger
  model?: ModelState
  provider?: string
  chatgptPlan?: boolean
  onClose: () => void
  onManage: () => void
  onConnect?: () => void
}) {
  const language = useLanguage()

  const [store, setStore] = createStore<{
    open: boolean
    loaded: boolean
    restoreTrigger: boolean
    action?: "select" | "manage" | "connect"
  }>({
    open: false,
    loaded: false,
    restoreTrigger: true,
  })

  let trigger: HTMLDivElement | undefined
  let content: HTMLDivElement | undefined

  return (
    <>
      <div ref={trigger} class="min-w-0">
        {props.trigger({
          "aria-haspopup": "dialog",
          get "aria-expanded"() {
            return store.open
          },
          onClick: () => setStore({ open: true, loaded: true, restoreTrigger: true }),
        })}
      </div>
      <Show when={store.loaded}>
        <Suspense>
          <MobilePanelDrawer
            hideHeader
            title={language.t("dialog.model.select.title")}
            open={store.open}
            onOpenChange={(open) => setStore("open", open)}
            initialFocus={() => content}
            returnFocus={() => trigger?.querySelector("button") ?? undefined}
            onFinalFocus={(event) => {
              if (!store.restoreTrigger) event.preventDefault()
            }}
            onContentPresentChange={(present) => {
              if (present) return
              const action = store.action
              setStore("action", undefined)

              if (action === "manage") {
                props.onManage()

                return
              }

              if (action === "connect") {
                props.onConnect?.()

                return
              }

              if (action === "select") queueMicrotask(props.onClose)
            }}
          >
            <div
              ref={content}
              tabIndex={-1}
              data-slot="model-selector-drawer"
              class="flex min-h-0 flex-col gap-2 outline-none"
            >
              <div class="flex min-h-0 flex-col">
                <ModelList
                  mobile
                  open={store.open}
                  model={props.model}
                  provider={props.provider}
                  onSelect={() => setStore({ open: false, action: "select", restoreTrigger: false })}
                />
              </div>
              <div data-slot="model-selector-actions" class="flex flex-col gap-2">
                <Button
                  variant="ghost"
                  class="w-full !h-10 !justify-start"
                  icon="outline-sliders"
                  onClick={() => setStore({ open: false, action: "manage", restoreTrigger: false })}
                >
                  {language.t("dialog.model.manage")}
                </Button>
                <Show when={props.onConnect}>
                  <Button
                    variant="ghost"
                    class="w-full !h-10 !justify-start"
                    icon="plus"
                    onClick={() => setStore({ open: false, action: "connect", restoreTrigger: false })}
                  >
                    {language.t("command.provider.connect")}
                  </Button>
                </Show>
                <Show when={props.chatgptPlan}>
                  <div class="flex min-h-10 items-center gap-2 border-t border-v2-border-border-muted px-3 py-2 text-[13px] leading-5 text-v2-text-text-base">
                    <ProviderModelIcon provider={{ id: "openai", name: "OpenAI" }} class="shrink-0" />
                    <span class="min-w-0 flex-1 truncate">{language.t("dialog.model.chatgptPlan")}</span>
                    <ExternalLink
                      href="https://chatgpt.com/settings/usage"
                      class="flex shrink-0 items-center gap-1 rounded-sm text-v2-text-text-muted no-underline hover:text-v2-text-text-base focus-visible:outline focus-visible:outline-2"
                    >
                      {language.t("dialog.model.chatgptManageUsage")}
                      <Icon name="arrow-up-right" size="small" />
                    </ExternalLink>
                  </div>
                </Show>
              </div>
            </div>
          </MobilePanelDrawer>
        </Suspense>
      </Show>
    </>
  )
}

function createModelSelectorController(input: {
  provider: () => string | undefined
  model?: ModelState
  onSelect: () => void
}) {
  const model = input.model ?? useLocal().model

  const allModels = createMemo(() =>
    model
      .list()
      .filter((item) => model.visible({ modelID: item.id, providerID: item.provider.id }))
      .filter((item) => (input.provider() ? item.provider.id === input.provider() : true)),
  )

  return {
    all: () => model.list().filter((item) => (input.provider() ? item.provider.id === input.provider() : true)),
    models: (search: string) => {
      const query = search.trim()

      const filtered = query
        ? allModels().filter((item) => matchesModelSearch(query, [item.name, item.id, item.provider.name]))
        : allModels()

      return [...filtered].sort((a, b) => a.name.localeCompare(b.name))
    },
    groups: (models: ModelItem[]) => {
      const byProvider = new Map<string, ModelItem[]>()

      for (const item of models) {
        byProvider.set(item.provider.id, [...(byProvider.get(item.provider.id) ?? []), item])
      }

      return Array.from(byProvider, ([category, items]) => ({ category, items })).sort(sortModelGroups)
    },
    current: () => {
      const value = model.current()

      return value ? modelKey(value) : undefined
    },
    select: (item: ModelItem) => {
      model.set({ modelID: item.id, providerID: item.provider.id }, { recent: true })
      input.onSelect()
    },
  }
}

export function ModelSelectorPopoverView(props: {
  trigger: ModelSelectorTrigger
  all: () => ModelItem[]
  models: (search: string) => ModelItem[]
  groups: (models: ModelItem[]) => { category: string; items: ModelItem[] }[]
  current: string | undefined
  chatgptPlan?: boolean
  select: (item: ModelItem) => void
  onManage: () => void
  onClose: () => void
}) {
  const language = useLanguage()
  const [store, setStore] = createStore<{ open: boolean; provider?: string }>({ open: false })
  let contentRef: HTMLDivElement | undefined

  /** Every provider the catalog reports as connected, in catalog order and named by the catalog. */
  const providers = createMemo(() => {
    const seen = new Map<string, ModelItem["provider"]>()
    for (const item of props.all()) if (!seen.has(item.provider.id)) seen.set(item.provider.id, item.provider)
    return [...seen.values()]
  })

  const currentProvider = () => {
    const key = props.current
    if (!key) return undefined
    return providers().find((provider) => key.startsWith(`${provider.id}:`))?.id
  }

  /** The left column follows the click, then the selected model, then the first connected provider. */
  const providerID = () => store.provider ?? currentProvider() ?? providers()[0]?.id

  const provider = () => providers().find((item) => item.id === providerID())
  const models = createMemo(() => props.models("").filter((item) => item.provider.id === providerID()))

  const setOpen = (open: boolean) => setStore({ open, provider: open ? providerID() : undefined })

  // Focus prefers the selected row of a column, so crossing back lands on what the reader has chosen.
  const focus = (...selectors: string[]) =>
    queueMicrotask(() => {
      for (const selector of selectors) {
        const target = contentRef?.querySelector<HTMLElement>(selector)
        if (!target) continue
        target.focus()
        return
      }
    })

  // Arrow keys walk one column; left and right move between the two.
  const move = (event: KeyboardEvent, direction: 1 | -1) => {
    const list = (event.currentTarget as HTMLElement).closest('[data-slot="model-switcher-list"]')
    const rows = [...(list?.querySelectorAll<HTMLElement>("[data-option]") ?? [])]
    if (rows.length === 0) return
    event.preventDefault()
    const index = rows.indexOf(document.activeElement as HTMLElement)
    rows[(index + direction + rows.length) % rows.length]?.focus()
  }

  return (
    <Menu open={store.open} modal={false} placement="top-end" gutter={6} onOpenChange={setOpen}>
      <Menu.Trigger as={props.trigger} />
      <Menu.Portal>
        <Menu.Content
          ref={(element: HTMLDivElement) => (contentRef = element)}
          aria-label={language.t("dialog.model.select.title")}
          class="w-[500px] max-w-[calc(100vw-16px)] overflow-hidden rounded-[10px] bg-v2-background-bg-layer-01 p-0 shadow-[var(--v2-elevation-floating)] outline-none data-[expanded]:animate-in data-[expanded]:fade-in data-[expanded]:slide-in-from-bottom-1 duration-100 motion-reduce:animate-none"
          classList={{ "!w-[524px]": props.chatgptPlan }}
        >
          <Show
            when={providers().length > 0}
            fallback={
              <div class="flex flex-col items-start gap-2 px-4 py-4">
                <span class="text-[13px] font-[440] leading-5 text-v2-text-text-muted">
                  {language.t("dialog.model.providers.empty")}
                </span>
                <button
                  type="button"
                  class="rounded-md bg-v2-background-bg-layer-02 px-2.5 py-1 text-[12px] font-[530] text-v2-text-text-base hover:bg-v2-overlay-simple-overlay-hover focus-visible:outline-2 focus-visible:outline-v2-border-border-focus"
                  onClick={() => props.onManage()}
                >
                  {language.t("dialog.model.provider.configure")}
                </button>
              </div>
            }
          >
            <div class="grid grid-cols-[minmax(0,188px)_minmax(0,1fr)]">
              <div
                data-slot="model-switcher-providers"
                class="flex min-w-0 flex-col border-r border-v2-border-border-muted bg-v2-background-bg-layer-02 py-1.5"
              >
                <span
                  data-slot="model-switcher-header"
                  class="px-2.5 pb-1.5 text-[11px] font-[530] leading-4 tracking-[0.01em] text-v2-text-text-faint"
                >
                  {language.t("dialog.model.providers.connected")}
                </span>
                <div
                  role="listbox"
                  aria-label={language.t("dialog.model.providers.connected")}
                  data-slot="model-switcher-list"
                >
                  <For each={providers()}>
                    {(item) => (
                      <button
                        type="button"
                        role="option"
                        data-option
                        data-provider={item.id}
                        aria-selected={providerID() === item.id}
                        class="flex h-8 w-full min-w-0 items-center gap-2 px-2.5 text-start text-[13px] font-[440] leading-5 text-v2-text-text-base outline-none hover:bg-v2-overlay-simple-overlay-hover focus-visible:bg-v2-overlay-simple-overlay-hover"
                        classList={{ "bg-v2-state-bg-info text-v2-state-fg-info": providerID() === item.id }}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => setStore("provider", item.id)}
                        onKeyDown={(event) => {
                          if (event.key === "ArrowDown") return move(event, 1)
                          if (event.key === "ArrowUp") return move(event, -1)
                          if (event.key === "ArrowRight") {
                            event.preventDefault()
                            focus(
                              '[data-slot="model-switcher-models"] [data-option][aria-selected="true"]',
                              '[data-slot="model-switcher-models"] [data-option]',
                            )
                          }
                        }}
                      >
                        <ProviderModelIcon provider={item} class="shrink-0" />
                        <span class="min-w-0 flex-1 truncate">{item.name}</span>
                        <span
                          data-slot="model-switcher-connected"
                          aria-hidden="true"
                          class="size-1.5 shrink-0 rounded-full bg-v2-state-fg-success"
                        />
                        <Show when={providerID() === item.id}>
                          <Icon name="check" size="small" class="shrink-0" />
                        </Show>
                      </button>
                    )}
                  </For>
                </div>
              </div>

              <div data-slot="model-switcher-models" class="flex min-h-[164px] min-w-0 flex-col py-1.5">
                <span
                  data-slot="model-switcher-header"
                  class="flex min-w-0 items-center gap-1.5 px-3 pb-1.5 text-[11px] font-[530] leading-4 tracking-[0.01em] text-v2-text-text-faint"
                >
                  <span>{language.t("dialog.model.selectedProvider")}</span>
                  <span class="min-w-0 truncate text-v2-text-text-muted">{provider()?.name}</span>
                </span>
                <Show
                  when={models().length > 0}
                  fallback={
                    <span class="px-3 py-2 text-[12px] leading-5 text-v2-text-text-faint">
                      {language.t("dialog.model.empty")}
                    </span>
                  }
                >
                  <ScrollView data-slot="model-switcher-scroll" class="max-h-[240px] min-h-0">
                    <div
                      role="listbox"
                      aria-label={language.t("dialog.model.selectedProvider")}
                      data-slot="model-switcher-list"
                    >
                      <For each={models()}>
                        {(item) => (
                          <button
                            type="button"
                            role="option"
                            data-option
                            data-model={item.id}
                            data-selected-model={props.current === modelKey(item) ? true : undefined}
                            aria-selected={props.current === modelKey(item)}
                            class="flex h-8 w-full min-w-0 items-center gap-2 px-3 text-start text-[13px] font-[440] leading-5 text-v2-text-text-base outline-none hover:bg-v2-overlay-simple-overlay-hover focus-visible:bg-v2-overlay-simple-overlay-hover"
                            classList={{
                              "bg-v2-state-bg-info text-v2-state-fg-info": props.current === modelKey(item),
                            }}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => {
                              setOpen(false)
                              props.select(item)
                            }}
                            onKeyDown={(event) => {
                              if (event.key === "ArrowDown") return move(event, 1)
                              if (event.key === "ArrowUp") return move(event, -1)
                              if (event.key === "ArrowLeft") {
                                event.preventDefault()
                                focus(
                                  '[data-slot="model-switcher-providers"] [data-option][aria-selected="true"]',
                                  '[data-slot="model-switcher-providers"] [data-option]',
                                )
                              }
                            }}
                          >
                            <span
                              data-slot="model-switcher-radio"
                              aria-hidden="true"
                              class="flex size-3.5 shrink-0 items-center justify-center rounded-full border border-v2-border-border-base"
                              classList={{ "border-current": props.current === modelKey(item) }}
                            >
                              <Show when={props.current === modelKey(item)}>
                                <span class="size-1.5 rounded-full bg-current" />
                              </Show>
                            </span>
                            <span class="min-w-0 flex-1 truncate">{item.name}</span>
                            <Show when={isFreeModel(item)}>
                              <Badge>{language.t("model.tag.free")}</Badge>
                            </Show>
                            <Show when={item.latest}>
                              <Badge>{language.t("model.tag.latest")}</Badge>
                            </Show>
                          </button>
                        )}
                      </For>
                    </div>
                  </ScrollView>
                </Show>
              </div>
            </div>
          </Show>

          <div class="flex items-center border-t border-v2-border-border-muted">
            <button
              type="button"
              data-slot="model-switcher-manage"
              class="flex h-9 min-w-0 flex-1 items-center gap-2 px-3 text-start text-[12px] font-[530] leading-5 text-v2-text-text-muted outline-none hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-text-text-base focus-visible:bg-v2-overlay-simple-overlay-hover focus-visible:outline-none"
              onClick={() => {
                setOpen(false)
                props.onManage()
              }}
            >
              <Icon name="outline-sliders" size="small" />
              <span class="min-w-0 truncate">{language.t("dialog.model.providers.manage")}</span>
            </button>
            <Show when={props.chatgptPlan}>
              <ExternalLink
                href="https://chatgpt.com/settings/usage"
                class="flex shrink-0 items-center gap-1 px-3 text-[12px] text-v2-text-text-muted no-underline hover:text-v2-text-text-base focus-visible:outline focus-visible:outline-2"
              >
                {language.t("dialog.model.chatgptManageUsage")}
                <Icon name="arrow-up-right" size="small" />
              </ExternalLink>
            </Show>
          </div>
        </Menu.Content>
      </Menu.Portal>
    </Menu>
  )
}

export const DialogSelectModel: Component<{ provider?: string; model?: ModelState }> = (props) => {
  const dialog = useDialog()
  const language = useLanguage()
  const local = useLocal()
  const directory = () => decode64(local.slug())

  const provider = () => {
    void import("@/providers/connect/dialog").then((x) => {
      void dialog.show(() => <x.DialogConnectProvider directory={directory()} />)
    })
  }

  const manage = () => {
    void import("./manage").then((x) => {
      dialog.show(() => <x.DialogManageModels />)
    })
  }

  return (
    <Dialog size="large" variant="settings">
      <DialogHeader hideClose closeLabel={language.t("common.close")}>
        <DialogTitleGroup title={language.t("dialog.model.select.title")} />
        <Button icon="plus" onClick={provider}>
          {language.t("command.provider.connect")}
        </Button>
      </DialogHeader>
      <DialogBody class="flex min-h-0 flex-1 flex-col">
        <ModelList provider={props.provider} model={props.model} onSelect={() => dialog.close()} />
        <div class="shrink-0 border-t border-v2-border-border-muted px-4 py-3">
          <button
            type="button"
            class="flex h-9 w-full items-center gap-2 rounded-md px-3 text-left text-[13px] font-[530] leading-text-compact tracking-[-0.04px] text-v2-text-text-base hover:bg-v2-overlay-simple-overlay-hover focus-visible:bg-v2-overlay-simple-overlay-hover focus-visible:outline-none"
            onClick={manage}
          >
            <Icon name="outline-sliders" size="small" />
            <span class="min-w-0 flex-1 truncate">{language.t("dialog.model.manage")}</span>
          </button>
        </div>
      </DialogBody>
    </Dialog>
  )
}
