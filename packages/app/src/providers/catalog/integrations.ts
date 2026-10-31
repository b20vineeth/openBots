import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { createEffect, type Accessor } from "solid-js"
import { isRetiredHostedProvider } from "./hosted"

export function useIntegrations(directory: Accessor<string | undefined>) {
  const serverSDK = useServerSDK()
  const data = useData()

  createEffect(() => {
    if (serverSDK.connection.status() !== "connected") return
    const value = directory()
    void (async () => {
      const ref = value ? { directory: value } : undefined

      if (!ref) await data.location.syncInfo()
      await data.location.integration.sync(ref ?? data.location.default())
    })().catch(() => undefined)
  })

  const location = () => {
    const value = directory()

    return value ? { directory: value } : undefined
  }

  return {
    ready: () => data.location.integration.list(location()) !== undefined,
    // Retired hosted providers are dropped here rather than per surface, so no Settings row,
    // picker, model group or account action can reach their sign-in.
    list: () => (data.location.integration.list(location()) ?? []).filter((item) => !isRetiredHostedProvider(item.id)),
  }
}
