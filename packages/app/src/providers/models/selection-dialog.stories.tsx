// @ts-nocheck
import { Button } from "@openbots/ui/button"
import { useDialog } from "@openbots/ui/context/dialog"
import { createSignal, onMount } from "solid-js"
import { ModelSelectionDialog } from "./selection-dialog"
import type { ModelSelectionEntry } from "./selection-dialog.data"

const accountModels: ModelSelectionEntry[] = [
  {
    key: "openai:gpt-5.6-sol",
    id: "gpt-5.6-sol",
    name: "GPT-5.6 Sol",
    providerID: "openai",
    providerName: "OpenAI",
    source: "account",
    availability: "unverified",
    capabilities: ["text", "vision", "tools", "reasoning"],
    contextWindow: 400_000,
    isDefault: true,
    isSelected: true,
  },
  {
    key: "openai:gpt-5.6-terra",
    id: "gpt-5.6-terra",
    name: "GPT-5.6 Terra",
    providerID: "openai",
    providerName: "OpenAI",
    source: "account",
    availability: "unverified",
    capabilities: ["text", "vision", "tools"],
    contextWindow: 400_000,
  },
  {
    key: "openai:gpt-5.6-luna",
    id: "gpt-5.6-luna",
    name: "GPT-5.6 Luna",
    providerID: "openai",
    providerName: "OpenAI",
    source: "account",
    availability: "unverified",
    capabilities: ["text", "vision"],
    contextWindow: 200_000,
  },
  {
    key: "openai:gpt-5.6-nano",
    id: "gpt-5.6-nano",
    name: "GPT-5.6 Nano",
    providerID: "openai",
    providerName: "OpenAI",
    source: "account",
    availability: "unverified",
    capabilities: ["text"],
    contextWindow: 128_000,
  },
  {
    key: "openai:o4-mini",
    id: "o4-mini",
    name: "o4-mini",
    providerID: "openai",
    providerName: "OpenAI",
    source: "account",
    availability: "unknown",
    capabilities: undefined,
    contextWindow: undefined,
  },
  {
    key: "openai:gpt-4.1",
    id: "gpt-4.1",
    name: "GPT-4.1",
    providerID: "openai",
    providerName: "OpenAI",
    source: "account",
    availability: "unverified",
    capabilities: ["text", "vision", "tools"],
    contextWindow: 1_000_000,
  },
  {
    key: "openai:gpt-4.1-mini",
    id: "gpt-4.1-mini",
    name: "GPT-4.1 Mini",
    providerID: "openai",
    providerName: "OpenAI",
    source: "account",
    availability: "unverified",
    capabilities: ["text", "vision", "tools"],
    contextWindow: 1_000_000,
  },
  {
    key: "openai:gpt-4o",
    id: "gpt-4o",
    name: "GPT-4o",
    providerID: "openai",
    providerName: "OpenAI",
    source: "account",
    availability: "unverified",
    capabilities: ["text", "vision"],
    contextWindow: 128_000,
  },
]

const cliModels: ModelSelectionEntry[] = [
  {
    key: "openai:gpt-5.1-codex",
    id: "gpt-5.1-codex",
    name: "GPT-5.1 Codex",
    providerID: "openai",
    providerName: "OpenAI",
    source: "cli",
    availability: "unverified",
    capabilities: ["text", "tools", "reasoning"],
    contextWindow: 400_000,
    isDefault: true,
  },
  {
    key: "openai:gpt-5.1-codex-mini",
    id: "gpt-5.1-codex-mini",
    name: "GPT-5.1 Codex Mini",
    providerID: "openai",
    providerName: "OpenAI",
    source: "cli",
    availability: "verified",
    capabilities: ["text", "tools"],
    contextWindow: 272_000,
  },
  {
    key: "openai:gpt-5.1-codex-max",
    id: "gpt-5.1-codex-max",
    name: "GPT-5.1 Codex Max",
    providerID: "openai",
    providerName: "OpenAI",
    source: "cli",
    availability: "verified",
    capabilities: ["text", "tools", "reasoning"],
    contextWindow: 400_000,
  },
  {
    key: "openai:codex-legacy",
    id: "codex-legacy",
    name: "Codex Legacy",
    providerID: "openai",
    providerName: "OpenAI",
    source: "cli",
    availability: "unverified",
    capabilities: undefined,
    contextWindow: undefined,
  },
  {
    key: "openai:gpt-5-codex",
    id: "gpt-5-codex",
    name: "GPT-5 Codex",
    providerID: "openai",
    providerName: "OpenAI",
    source: "cli",
    availability: "unverified",
    capabilities: ["text", "tools", "reasoning"],
    contextWindow: 400_000,
  },
  {
    key: "openai:gpt-5.1",
    id: "gpt-5.1",
    name: "GPT-5.1",
    providerID: "openai",
    providerName: "OpenAI",
    source: "cli",
    availability: "unverified",
    capabilities: ["text", "vision", "tools"],
    contextWindow: 400_000,
  },
]

const scenarios = {
  account: {
    title: "OpenAI models",
    description: "Models listed for this Account connection",
    source: "account" as const,
    models: accountModels,
    note: "This list comes from the provider catalog for the active connection. Account entitlement is confirmed when the model runs.",
    notice: undefined,
    catalogLabel: undefined,
    error: undefined,
    loading: false,
    emptyCatalog: "No models are listed for this provider",
  },
  cli: {
    title: "OpenAI Codex CLI models",
    description: "Models available to this CLI connection",
    source: "cli" as const,
    models: cliModels,
    note: "The CLI does not publish a machine-readable model list, so this is a compatibility catalog.",
    notice:
      "CLI execution is not connected to chat in this build. Selecting a model stores the preference for the CLI connection only.",
    catalogLabel: "Catalog 2026-10",
    error: undefined,
    loading: false,
    emptyCatalog: "This CLI does not publish model identifiers",
  },
  empty: {
    title: "OpenAI models",
    description: "Models listed for this API key connection",
    source: "api" as const,
    models: [],
    note: "This list comes from the provider catalog for the active connection.",
    notice: undefined,
    catalogLabel: undefined,
    error: undefined,
    loading: false,
    emptyCatalog: "No models are listed for this provider",
  },
  error: {
    title: "OpenAI models",
    description: "Models listed for this Account connection",
    source: "account" as const,
    models: [],
    note: undefined,
    notice: undefined,
    catalogLabel: undefined,
    error: "Could not refresh this provider's model catalog. Check the connection and try again.",
    loading: false,
    emptyCatalog: "No models are listed for this provider",
  },
  loading: {
    title: "OpenAI models",
    description: "Models listed for this Account connection",
    source: "account" as const,
    models: [],
    note: undefined,
    notice: undefined,
    catalogLabel: undefined,
    error: undefined,
    loading: true,
    emptyCatalog: "No models are listed for this provider",
  },
  local: {
    title: "LM Studio models",
    description: "Models listed for this Local connection",
    source: "local" as const,
    models: [
      {
        key: "lmstudio:qwen3-coder-30b",
        id: "qwen/qwen3-coder-30b",
        name: "Qwen3 Coder 30B",
        providerID: "lmstudio",
        providerName: "LM Studio",
        source: "local" as const,
        availability: "unverified",
        capabilities: undefined,
        contextWindow: 32_768,
      },
    ],
    note: "Local runtimes report the models they have loaded; capability metadata is unavailable.",
    notice: undefined,
    catalogLabel: undefined,
    error: undefined,
    loading: false,
    emptyCatalog: "No models are loaded in this runtime",
  },
}

function Harness(props: { scenario: keyof typeof scenarios }) {
  const dialog = useDialog()
  const scenario = scenarios[props.scenario]
  const [models, setModels] = createSignal(scenario.models)

  const select = (entry: ModelSelectionEntry) => {
    setModels((current) =>
      current.map((model) => ({
        ...model,
        isSelected: model.key === entry.key,
      })),
    )
  }

  const open = () =>
    dialog.show(() => (
      <ModelSelectionDialog
        provider={
          props.scenario === "local" ? { id: "lmstudio", name: "LM Studio" } : { id: "openai", name: "OpenAI" }
        }
        title={scenario.title}
        description={scenario.description}
        source={scenario.source}
        catalogLabel={scenario.catalogLabel}
        models={models}
        loading={scenario.loading}
        error={scenario.error}
        onRefresh={() => undefined}
        onSelect={select}
        emptyCatalog={scenario.emptyCatalog}
        note={scenario.note}
        notice={scenario.notice}
      />
    ))

  onMount(open)

  return (
    <Button variant="neutral" onClick={open}>
      Open model selection
    </Button>
  )
}

export default {
  title: "App/Dialogs/Model Selection",
  id: "app-dialogs-model-selection",
  parameters: { layout: "fullscreen" },
}

export const Account = { render: () => <Harness scenario="account" /> }

export const Cli = { render: () => <Harness scenario="cli" /> }

export const Empty = { render: () => <Harness scenario="empty" /> }

export const Error = { render: () => <Harness scenario="error" /> }

export const Loading = { render: () => <Harness scenario="loading" /> }

export const Local = { render: () => <Harness scenario="local" /> }
