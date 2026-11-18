import { createEffect, onCleanup } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerConnection } from "@/runtime/server/registry"
import { showToast } from "@/shell/notifications/toast"

/** How long to wait for the shell's toast region before publishing anyway. */
const REGION_WAIT_MS = 2_000

/** How long the message stays up: long enough to read the fix, short enough not to block the window. */
const DURATION_MS = 30_000

/**
 * Says once per session when the local server keeps credentials outside the operating-system store.
 *
 * That is what a Mac without a default keychain does: macOS refuses the keychain write, the server
 * carries on with a permission-protected file, and until now only the log line said so. The message
 * names the state and the way back, because the user cannot infer either from the window.
 *
 * Nothing is announced when an operating-system store protects the key, or when the server has none to
 * begin with — a normal Keychain or DPAPI setup looks exactly as it did before.
 */
export function StartupCredentialNotice() {
  const language = useLanguage()
  const global = useGlobal()
  let published = false

  createEffect(() => {
    if (published) return

    const unprotected = global.servers
      .list()
      // Only this machine's server: a remote one would be describing a keychain the user is not on.
      .filter((conn) => conn.type === "sidecar")
      .map((conn) => global.servers.health[ServerConnection.key(conn)]?.credentials)
      .find((credentials) => credentials !== undefined && !credentials.protected && credentials.reason !== undefined)

    if (!unprotected?.reason) return

    published = true

    // This runs as the shell mounts, beside the region rather than after it, and the region drops
    // anything published before it subscribed. Waiting for its marker keeps the message from being
    // lost; timers rather than frames, because a window can start hidden and frames do not run there.
    const deadline = performance.now() + REGION_WAIT_MS
    let disposed = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const publish = () => {
      if (disposed) return

      if (!document.querySelector('[data-component="toast-region"]') && performance.now() < deadline) {
        timer = setTimeout(publish, 16)

        return
      }

      showToast({
        variant: "error",
        title: language.t("startup.credentials.unprotected.title"),
        description: language.t("startup.credentials.unprotected.description"),
        duration: DURATION_MS,
      })
    }

    timer = setTimeout(publish, 0)
    onCleanup(() => {
      disposed = true
      clearTimeout(timer)
    })
  })

  return null
}
