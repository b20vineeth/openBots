import { createEffect, on } from "solid-js"
import { createStore } from "solid-js/store"
import { useServerSDK } from "@/runtime/server/client"
import { useLanguage } from "@/runtime/i18n/language"
import { formatServerError } from "@/runtime/server/errors"
import type { CliInfo } from "./presentation"

/**
 * Single owner of the CLI list in the renderer. Dialogs receive the same store so detection is
 * never duplicated or re-derived from component-local flags.
 */
export type CliConfigureInput = {
  name?: string
  executable?: string
  documentation?: string
  versionArgs?: string[]
  loginArgs?: string[]
  statusArgs?: string[]
  /** Fixed arguments that put the CLI in non-interactive print mode; the prompt is appended. */
  chatArgs?: string[]
  environment?: string[]
  transport?: "one-shot" | "jsonl" | "http" | "none"
  /** Consent to run this custom provider's executable and arguments. */
  approve?: boolean
}

export function useCliProviders() {
  const sdk = useServerSDK()
  const language = useLanguage()
  const [state, setState] = createStore<{
    ready: boolean
    loading: boolean
    items: CliInfo[]
    error?: string
  }>({ ready: false, loading: false, items: [] })

  let generation = 0

  const load = async (refresh = false) => {
    const current = ++generation
    setState("loading", true)
    const result = await sdk.api.cli
      .list(refresh ? { refresh: "1" } : undefined)
      .then((items) => ({ ok: true as const, items }))
      .catch((error) => ({ ok: false as const, error }))
    if (current !== generation) return
    if (!result.ok) {
      setState({ ready: true, loading: false, error: formatServerError(result.error, language.t) })
      return
    }
    setState({ ready: true, loading: false, items: result.items, error: undefined })
  }

  createEffect(
    on(
      () => sdk.connection.status(),
      (status) => {
        if (status === "connected") void load()
      },
    ),
  )

  /** Saves one provider and folds the returned status into the shared list. */
  const configure = async (id: string, input: CliConfigureInput) => {
    const info = await sdk.api.cli.configure({ cliID: id, ...input })
    const index = state.items.findIndex((item) => item.id === id)
    setState("items", index === -1 ? [...state.items, info] : state.items.map((item) => (item.id === id ? info : item)))
    return info
  }

  const remove = async (id: string) => {
    await sdk.api.cli.remove({ cliID: id })
    setState("items", state.items.filter((item) => item.id !== id))
  }

  return {
    ready: () => state.ready,
    loading: () => state.loading,
    error: () => state.error,
    items: () => state.items,
    refresh: () => load(true),
    configure,
    remove,
    find: (id: string) => state.items.find((item) => item.id === id),
    forProvider: (providerID: string) => state.items.find((item) => item.providerID === providerID),
  }
}

export type CliProviders = ReturnType<typeof useCliProviders>
