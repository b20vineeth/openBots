import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { useLanguage } from "@/runtime/i18n/language"
import { createEffect, type Accessor } from "solid-js"
import { createStore } from "solid-js/store"
import { isRetiredHostedProvider } from "./hosted"

export function useIntegrations(directory: Accessor<string | undefined>) {
  const serverSDK = useServerSDK()
  const data = useData()
  const language = useLanguage()
  const [state, setState] = createStore<{ error?: string }>({})

  const sync = async () => {
    const value = directory()
    await (async () => {
      const ref = value ? { directory: value } : undefined

      if (!ref) await data.location.syncInfo()
      await data.location.integration.sync(ref ?? data.location.default())
    })()
      .then(() => setState("error", undefined))
      .catch((error) => setState("error", formatServerError(error, language.t)))
  }

  createEffect(() => {
    if (serverSDK.connection.status() !== "connected") return
    void sync()
  })

  const location = () => {
    const value = directory()

    return value ? { directory: value } : undefined
  }

  return {
    ready: () => data.location.integration.list(location()) !== undefined,
    error: () => state.error,
    retry: sync,
    // Retired hosted providers are dropped here rather than per surface, so no Settings row,
    // picker, model group or account action can reach their sign-in.
    list: () => (data.location.integration.list(location()) ?? []).filter((item) => !isRetiredHostedProvider(item.id)),
  }
}
