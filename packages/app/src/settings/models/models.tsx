import { Button } from "@openbots/ui/button"
import { Icon } from "@openbots/ui/icon"
import { Switch } from "@openbots/ui/switch"
import { useDialog } from "@openbots/ui/context/dialog"
import { type Component, createMemo, createSignal, For, Show } from "solid-js"

import { useLanguage } from "@/runtime/i18n/language"
import { useModels } from "@/providers/models/models"
import { useProviders } from "@/providers/catalog/providers"
import { DialogConnectProvider, useProviderConnectController } from "@/providers/connect/dialog"
import { ProviderModelIcon } from "@/providers/models/provider-group"
import { Schema } from "effect"
import { Persistence } from "@/runtime/persistence/schema"
import { GlobalPageLoader } from "@/shell/loading/page-loader"
import { createDelayedLoading } from "@/shell/loading/page-loading"

import "./models-dashboard.css"

export const ModelProvidersSchema = Schema.Struct({
  collapsed: Persistence.record(Persistence.fallback(Schema.Boolean, () => false)),
})

type ModelItem = ReturnType<ReturnType<typeof useModels>["list"]>[number]

// Provider brand visual styles (strictly scoped to Models dashboard)
const PROVIDER_BRAND_STYLES: Record<string, { bg: string; fg: string; border?: string }> = {
  openai: { bg: "rgba(16, 163, 127, 0.12)", fg: "#10a37f" },
  anthropic: { bg: "rgba(217, 119, 87, 0.12)", fg: "#d97757" },
  ollama: { bg: "rgba(243, 236, 227, 0.2)", fg: "#e5e5e5" },
  "ollama-cloud": { bg: "rgba(243, 236, 227, 0.2)", fg: "#e5e5e5" },
  azure: { bg: "rgba(0, 120, 212, 0.12)", fg: "#0078d4" },
  "azure-cognitive-services": { bg: "rgba(0, 120, 212, 0.12)", fg: "#0078d4" },
  openrouter: { bg: "rgba(101, 102, 241, 0.12)", fg: "#6566f1" },
  opencode: { bg: "rgba(99, 102, 241, 0.12)", fg: "#6366f1" },
}

export const SettingsModels: Component<{
  active?: boolean
  provider?: string
  directory?: string
  onReveal?: () => void
}> = (props) => {
  const language = useLanguage()
  const models = useModels()
  const providers = useProviders(() => props.directory)
  const dialog = useDialog()
  const providerConnect = useProviderConnectController()

  // Tab & Filters State
  const [activeTab, setActiveTab] = createSignal<"all" | "configured" | "favorites">("all")
  const [searchQuery, setSearchQuery] = createSignal("")
  const [selectedProviderFilter, setSelectedProviderFilter] = createSignal<string>("all")
  const [selectedCapabilityFilter, setSelectedCapabilityFilter] = createSignal<string>("all")
  const [selectedStatusFilter, setSelectedStatusFilter] = createSignal<string>("all")
  const [selectedModelKey, setSelectedModelKey] = createSignal<{ providerID: string; modelID: string } | undefined>(
    undefined,
  )
  const [drawerOpen, setDrawerOpen] = createSignal(false)

  const openConnectDialog = (providerID?: string) => {
    providerConnect.select(providerID)
    void dialog.show(() => (
      <DialogConnectProvider
        directory={props.directory}
        defaultLocation={props.directory === undefined}
        controller={providerConnect}
      />
    ))
  }

  // Authoritative Provider Summary Cards from Real Application Data
  const providerSummaryCards = createMemo(() => {
    const connectedSet = new Set(providers.connected().map((p) => p.id))
    const allProvidersMap = providers.all()
    const allModelsList = models.list()

    // Determine candidate provider list: connected providers first, plus any other discovered in models list
    const candidateIDs = new Set<string>()
    for (const p of providers.connected()) candidateIDs.add(p.id)
    for (const m of allModelsList) candidateIDs.add(m.provider.id)

    // Popular provider order or alphabetical
    return Array.from(candidateIDs).map((id) => {
      const isConnected = connectedSet.has(id)
      const providerInfo = allProvidersMap.get(id)
      const name = providerInfo?.name ?? id
      const modelCount = allModelsList.filter((m) => m.provider.id === id).length
      const brandStyle = PROVIDER_BRAND_STYLES[id] ?? {
        bg: "var(--v2-background-bg-layer-02)",
        fg: "var(--v2-text-text-base)",
      }

      return {
        id,
        name,
        isConnected,
        modelCount,
        brandStyle,
        provider: providerInfo ?? { id, name },
      }
    })
  })

  // Filtered & Sorted Models List
  const filteredModels = createMemo(() => {
    const query = searchQuery().toLowerCase().trim()
    const provFilter = selectedProviderFilter()
    const capFilter = selectedCapabilityFilter()
    const statusFilter = selectedStatusFilter()
    const tab = activeTab()

    return models
      .list()
      .filter((item) => {
        // Tab filtering
        if (tab === "configured") {
          // Configured models = currently visible in session picker
          if (!models.visible({ providerID: item.provider.id, modelID: item.id })) return false
        } else if (tab === "favorites") {
          // If persistence for favorites is not yet introduced, keep list clear or matching
          return false
        }

        // Provider Filter
        if (provFilter !== "all" && item.provider.id !== provFilter) return false

        // Capability Filter
        if (capFilter !== "all") {
          if (capFilter === "chat" && !item.capabilities.input.text) return false
          if (capFilter === "vision" && !item.capabilities.input.image) return false
          if (capFilter === "code" && !item.capabilities.toolcall) return false
          if (capFilter === "reasoning" && !item.capabilities.reasoning) return false
        }

        // Status Filter
        if (statusFilter !== "all" && item.status !== statusFilter) return false

        // Search Query
        if (query) {
          const matchName = item.name.toLowerCase().includes(query)
          const matchID = item.id.toLowerCase().includes(query)
          const matchProv = item.provider.name.toLowerCase().includes(query)
          if (!matchName && !matchID && !matchProv) return false
        }

        return true
      })
      .sort((a, b) => a.name.localeCompare(b.name))
  })

  // Selected Model for Inspector
  const activeModel = createMemo<ModelItem | undefined>(() => {
    const key = selectedModelKey()
    if (!key) {
      // Default to first item in filtered list if available
      return filteredModels()[0]
    }
    return models.find(key) ?? filteredModels()[0]
  })

  // Wait out the catalog fetch instead of rendering filters and counters against an empty list.
  // The threshold keeps a warm page from flashing the indicator.
  const pageLoading = createDelayedLoading(() => !models.ready() || !providers.ready())

  if (pageLoading()) return <GlobalPageLoader />

  return (
    <div class="models-dashboard">
      {/* Header Banner */}
      <div class="models-header-banner">
        <div class="models-header-left">
          <div class="models-header-icon">
            <Icon name="models" size="large" />
          </div>
          <div class="models-header-info">
            <h2 class="models-header-title">{language.t("settings.models.title")}</h2>
            <span class="models-header-desc">{language.t("settings.models.description")}</span>
          </div>
        </div>
      </div>

      {/* Provider Summary Cards Carousel */}
      <Show when={providerSummaryCards().length > 0}>
        <div class="models-providers-scroll" role="region" aria-label="Provider summary cards">
          <For each={providerSummaryCards()}>
            {(card) => {
              const isSelected = () => selectedProviderFilter() === card.id
              return (
                <button
                  type="button"
                  class="models-provider-card"
                  data-active={isSelected() ? "true" : "false"}
                  onClick={() => {
                    if (isSelected()) {
                      setSelectedProviderFilter("all")
                    } else {
                      setSelectedProviderFilter(card.id)
                    }
                  }}
                >
                  <div
                    class="models-provider-card-icon"
                    style={{
                      "background-color": card.brandStyle.bg,
                      color: card.brandStyle.fg,
                    }}
                  >
                    <ProviderModelIcon provider={card.provider} class="size-5" />
                  </div>
                  <div class="models-provider-card-body">
                    <span class="models-provider-card-name" title={card.name}>
                      {card.name}
                    </span>
                    <span class="models-provider-card-count">
                      {card.modelCount} {card.modelCount === 1 ? "model" : "models"}
                    </span>
                    <div
                      class="models-provider-card-status"
                      data-connected={card.isConnected ? "true" : "false"}
                    >
                      <span class="models-provider-card-dot" />
                      <span>{card.isConnected ? "Connected" : "Not configured"}</span>
                    </div>
                  </div>
                </button>
              )
            }}
          </For>
        </div>
      </Show>

      {/* Tabs & Top Actions Bar */}
      <div class="models-tabs-nav">
        <div class="models-tabs-list" role="tablist">
          <button
            type="button"
            role="tab"
            class="models-tab-btn"
            data-selected={activeTab() === "all" ? "true" : "false"}
            aria-selected={activeTab() === "all"}
            onClick={() => setActiveTab("all")}
          >
            All Models
          </button>
          <button
            type="button"
            role="tab"
            class="models-tab-btn"
            data-selected={activeTab() === "configured" ? "true" : "false"}
            aria-selected={activeTab() === "configured"}
            onClick={() => setActiveTab("configured")}
          >
            Configured
          </button>
          <button
            type="button"
            role="tab"
            class="models-tab-btn"
            data-selected={activeTab() === "favorites" ? "true" : "false"}
            aria-selected={activeTab() === "favorites"}
            onClick={() => setActiveTab("favorites")}
          >
            Favorites
          </button>
        </div>

        <div class="models-tabs-actions">
          <Button size="normal" variant="neutral" icon="plus" onClick={() => openConnectDialog()}>
            Discover Models
          </Button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div class="models-filter-bar">
        <div class="models-search-wrapper">
          <span class="models-search-icon">
            <Icon name="magnifying-glass" size="small" />
          </span>
          <input
            type="text"
            class="models-search-input"
            placeholder={language.t("dialog.model.search.placeholder")}
            value={searchQuery()}
            onInput={(e) => setSearchQuery(e.currentTarget.value)}
          />
        </div>

        <select
          class="models-filter-select"
          aria-label="Filter by provider"
          value={selectedProviderFilter()}
          onChange={(e) => setSelectedProviderFilter(e.currentTarget.value)}
        >
          <option value="all">All Providers</option>
          <For each={providerSummaryCards()}>
            {(card) => <option value={card.id}>{card.name}</option>}
          </For>
        </select>

        <select
          class="models-filter-select"
          aria-label="Filter by capability"
          value={selectedCapabilityFilter()}
          onChange={(e) => setSelectedCapabilityFilter(e.currentTarget.value)}
        >
          <option value="all">All Capabilities</option>
          <option value="chat">Chat (Text)</option>
          <option value="vision">Vision (Image)</option>
          <option value="code">Code / Tools</option>
          <option value="reasoning">Reasoning</option>
        </select>

        <select
          class="models-filter-select"
          aria-label="Filter by status"
          value={selectedStatusFilter()}
          onChange={(e) => setSelectedStatusFilter(e.currentTarget.value)}
        >
          <option value="all">All Status</option>
          <option value="active">Active</option>
          <option value="beta">Beta</option>
          <option value="alpha">Alpha</option>
          <option value="deprecated">Deprecated</option>
        </select>
      </div>

      {/* Main Content Layout: Table & Model Details Inspector */}
      <div class="models-content-layout">
        <div class="models-list-panel">
          <Show
            when={filteredModels().length > 0}
            fallback={
              <div class="models-detail-empty">
                <span>{language.t("dialog.model.empty")}</span>
              </div>
            }
          >
            <table class="models-table">
              <thead>
                <tr>
                  <th style={{ width: "38%" }}>Model</th>
                  <th style={{ width: "22%" }}>Provider</th>
                  <th style={{ width: "20%" }}>Capabilities</th>
                  <th style={{ width: "12%" }}>Status</th>
                  <th style={{ width: "8%", "text-align": "center" }}>Visible</th>
                </tr>
              </thead>
              <tbody>
                <For each={filteredModels()}>
                  {(item) => {
                    const isSelected = () =>
                      activeModel()?.id === item.id && activeModel()?.provider.id === item.provider.id
                    const isModelVisible = () =>
                      models.visible({ providerID: item.provider.id, modelID: item.id })

                    return (
                      <tr
                        class="models-table-row"
                        data-selected={isSelected() ? "true" : "false"}
                        onClick={() => {
                          setSelectedModelKey({ providerID: item.provider.id, modelID: item.id })
                          // If screen width is below 1200px, open sliding drawer
                          if (typeof window !== "undefined" && window.innerWidth < 1200) {
                            setDrawerOpen(true)
                          }
                        }}
                      >
                        <td>
                          <div class="models-table-model-col">
                            <div class="models-table-model-info">
                              <span class="models-table-model-name" title={item.name}>
                                {item.name}
                              </span>
                              <span class="models-table-model-sub" title={item.id}>
                                {item.id}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div class="models-table-provider-col">
                            <ProviderModelIcon provider={item.provider} class="size-4 shrink-0" />
                            <span>{item.provider.name}</span>
                          </div>
                        </td>
                        <td>
                          <div class="models-table-caps">
                            <Show when={item.capabilities.input.text}>
                              <span class="models-cap-icon" title="Chat (Text input)">
                                <Icon name="bubble-5" size="small" />
                              </span>
                            </Show>
                            <Show when={item.capabilities.input.image}>
                              <span class="models-cap-icon" title="Vision (Image input)">
                                <Icon name="photo" size="small" />
                              </span>
                            </Show>
                            <Show when={item.capabilities.toolcall}>
                              <span class="models-cap-icon" title="Tool call / Code">
                                <Icon name="code" size="small" />
                              </span>
                            </Show>
                          </div>
                        </td>
                        <td>
                          <span
                            class="models-status-badge"
                            data-status={item.status === "active" ? "active" : "inactive"}
                          >
                            {item.status}
                          </span>
                        </td>
                        <td style={{ "text-align": "center" }} onClick={(e) => e.stopPropagation()}>
                          <Switch
                            checked={isModelVisible()}
                            onChange={(checked) =>
                              models.setVisibility(
                                { providerID: item.provider.id, modelID: item.id },
                                checked,
                              )
                            }
                            hideLabel
                          >
                            {item.name}
                          </Switch>
                        </td>
                      </tr>
                    )
                  }}
                </For>
              </tbody>
            </table>
          </Show>
        </div>

        {/* Detail Inspector Panel (Inline on >= 1200px) */}
        <div class="models-detail-panel">
          <Show
            when={activeModel()}
            fallback={
              <div class="models-detail-empty">
                <span>Select a model to view details</span>
              </div>
            }
          >
            {(model) => {
              const brand = () =>
                PROVIDER_BRAND_STYLES[model().provider.id] ?? {
                  bg: "var(--v2-background-bg-layer-02)",
                  fg: "var(--v2-text-text-base)",
                }

              const isVisible = () =>
                models.visible({ providerID: model().provider.id, modelID: model().id })

              return (
                <>
                  <div class="models-detail-header">
                    <div class="models-detail-title-group">
                      <div
                        class="models-detail-icon"
                        style={{
                          "background-color": brand().bg,
                          color: brand().fg,
                        }}
                      >
                        <ProviderModelIcon provider={model().provider} class="size-6" />
                      </div>
                      <div class="models-detail-titles">
                        <span class="models-detail-name">{model().name}</span>
                        <span class="models-detail-provider">{model().provider.name}</span>
                      </div>
                    </div>
                    <span
                      class="models-status-badge"
                      data-status={model().status === "active" ? "active" : "inactive"}
                    >
                      {model().status}
                    </span>
                  </div>

                  <div class="models-detail-tags">
                    <Show when={model().capabilities.input.text}>
                      <span class="models-detail-pill">Chat</span>
                    </Show>
                    <Show when={model().capabilities.input.image}>
                      <span class="models-detail-pill">Vision</span>
                    </Show>
                    <Show when={model().capabilities.toolcall}>
                      <span class="models-detail-pill">Code</span>
                    </Show>
                    <Show when={model().capabilities.reasoning}>
                      <span class="models-detail-pill">Reasoning</span>
                    </Show>
                  </div>

                  <div class="models-detail-meta-list">
                    <div class="models-detail-meta-row">
                      <span class="models-detail-meta-label">Model ID</span>
                      <span class="models-detail-meta-value">{model().id}</span>
                    </div>
                    <Show when={model().limit.context}>
                      <div class="models-detail-meta-row">
                        <span class="models-detail-meta-label">Context Length</span>
                        <span class="models-detail-meta-value">
                          {model().limit.context.toLocaleString()} tokens
                        </span>
                      </div>
                    </Show>
                    <Show when={model().cost?.input !== undefined && model().cost.input > 0}>
                      <div class="models-detail-meta-row">
                        <span class="models-detail-meta-label">Input Cost</span>
                        <span class="models-detail-meta-value">${model().cost.input} / 1M tokens</span>
                      </div>
                    </Show>
                    <Show when={model().cost?.output !== undefined && model().cost.output > 0}>
                      <div class="models-detail-meta-row">
                        <span class="models-detail-meta-label">Output Cost</span>
                        <span class="models-detail-meta-value">${model().cost.output} / 1M tokens</span>
                      </div>
                    </Show>
                    <Show when={model().release_date}>
                      <div class="models-detail-meta-row">
                        <span class="models-detail-meta-label">Released</span>
                        <span class="models-detail-meta-value">{model().release_date}</span>
                      </div>
                    </Show>
                    <div class="models-detail-meta-row">
                      <span class="models-detail-meta-label">Provider</span>
                      <span class="models-detail-meta-value">{model().provider.name}</span>
                    </div>
                  </div>

                  <div class="models-detail-actions">
                    <Button
                      size="normal"
                      variant={isVisible() ? "neutral" : "contrast"}
                      onClick={() =>
                        models.setVisibility(
                          { providerID: model().provider.id, modelID: model().id },
                          !isVisible(),
                        )
                      }
                    >
                      {isVisible() ? "Hide from Chat" : "Enable for Chat"}
                    </Button>
                  </div>
                </>
              )
            }}
          </Show>
        </div>
      </div>

      {/* Slide-out Drawer for viewports < 1200px */}
      <Show when={drawerOpen() && activeModel()}>
        {(model) => {
          const brand = () =>
            PROVIDER_BRAND_STYLES[model().provider.id] ?? {
              bg: "var(--v2-background-bg-layer-02)",
              fg: "var(--v2-text-text-base)",
            }

          const isVisible = () =>
            models.visible({ providerID: model().provider.id, modelID: model().id })

          return (
            <>
              <div
                class="models-drawer-overlay"
                onClick={() => setDrawerOpen(false)}
                aria-hidden="true"
              />
              <div
                class="models-drawer-sheet"
                role="dialog"
                aria-modal="true"
                aria-label={`Details for ${model().name}`}
              >
                <div class="models-drawer-sheet-header">
                  <span class="models-drawer-sheet-title">Model Details</span>
                  <button
                    type="button"
                    class="models-drawer-close-btn"
                    onClick={() => setDrawerOpen(false)}
                    aria-label="Close details"
                  >
                    <Icon name="xmark-small" size="normal" />
                  </button>
                </div>
                <div class="models-drawer-sheet-body">
                  <div class="models-detail-header">
                    <div class="models-detail-title-group">
                      <div
                        class="models-detail-icon"
                        style={{
                          "background-color": brand().bg,
                          color: brand().fg,
                        }}
                      >
                        <ProviderModelIcon provider={model().provider} class="size-6" />
                      </div>
                      <div class="models-detail-titles">
                        <span class="models-detail-name">{model().name}</span>
                        <span class="models-detail-provider">{model().provider.name}</span>
                      </div>
                    </div>
                    <span
                      class="models-status-badge"
                      data-status={model().status === "active" ? "active" : "inactive"}
                    >
                      {model().status}
                    </span>
                  </div>

                  <div class="models-detail-tags">
                    <Show when={model().capabilities.input.text}>
                      <span class="models-detail-pill">Chat</span>
                    </Show>
                    <Show when={model().capabilities.input.image}>
                      <span class="models-detail-pill">Vision</span>
                    </Show>
                    <Show when={model().capabilities.toolcall}>
                      <span class="models-detail-pill">Code</span>
                    </Show>
                    <Show when={model().capabilities.reasoning}>
                      <span class="models-detail-pill">Reasoning</span>
                    </Show>
                  </div>

                  <div class="models-detail-meta-list">
                    <div class="models-detail-meta-row">
                      <span class="models-detail-meta-label">Model ID</span>
                      <span class="models-detail-meta-value">{model().id}</span>
                    </div>
                    <Show when={model().limit.context}>
                      <div class="models-detail-meta-row">
                        <span class="models-detail-meta-label">Context Length</span>
                        <span class="models-detail-meta-value">
                          {model().limit.context.toLocaleString()} tokens
                        </span>
                      </div>
                    </Show>
                    <Show when={model().cost?.input !== undefined && model().cost.input > 0}>
                      <div class="models-detail-meta-row">
                        <span class="models-detail-meta-label">Input Cost</span>
                        <span class="models-detail-meta-value">${model().cost.input} / 1M tokens</span>
                      </div>
                    </Show>
                    <Show when={model().cost?.output !== undefined && model().cost.output > 0}>
                      <div class="models-detail-meta-row">
                        <span class="models-detail-meta-label">Output Cost</span>
                        <span class="models-detail-meta-value">${model().cost.output} / 1M tokens</span>
                      </div>
                    </Show>
                    <Show when={model().release_date}>
                      <div class="models-detail-meta-row">
                        <span class="models-detail-meta-label">Released</span>
                        <span class="models-detail-meta-value">{model().release_date}</span>
                      </div>
                    </Show>
                    <div class="models-detail-meta-row">
                      <span class="models-detail-meta-label">Provider</span>
                      <span class="models-detail-meta-value">{model().provider.name}</span>
                    </div>
                  </div>

                  <div class="models-detail-actions">
                    <Button
                      size="normal"
                      variant={isVisible() ? "neutral" : "contrast"}
                      onClick={() =>
                        models.setVisibility(
                          { providerID: model().provider.id, modelID: model().id },
                          !isVisible(),
                        )
                      }
                    >
                      {isVisible() ? "Hide from Chat" : "Enable for Chat"}
                    </Button>
                  </div>
                </div>
              </div>
            </>
          )
        }}
      </Show>
    </div>
  )
}
