import { useDialog } from "@openbots/ui/context/dialog"
import { createEffect, createSignal, onCleanup, onMount } from "solid-js"
import { useGlobal } from "@/runtime/server/runtime"
import { useServers, ServerConnection } from "@/runtime/server/registry"
import { usePlatform } from "@/runtime/platform/platform"
import { useLanguage } from "@/runtime/i18n/language"
import { showToast } from "@/shell/notifications/toast"
import { MigrationDialog } from "./dialog"
import {
  dismissForRun,
  dismissedThisRun,
  type MigrationPanel,
  type MigrationStage,
  type MigrationStatus,
  needsAttention,
  recordDeferral,
  restoreOutcome,
  startOnce,
} from "./model"
import { clearMigrationRestoreRequest, useMigrationRestoreRequest } from "./state"

type Target = { server: ServerConnection.Any; status: MigrationStatus }

/**
 * The startup offer. It reads the existing status endpoint, so a fresh installation continues into the
 * normal application and only a tree that still holds legacy data opens the dialog. Nothing is copied
 * until the user explicitly chooses Restore.
 */
export function StartupMigrationGate() {
  const servers = useServers()
  const global = useGlobal()
  const dialog = useDialog()
  const platform = usePlatform()
  const language = useLanguage()
  const requested = useMigrationRestoreRequest()

  const [target, setTarget] = createSignal<Target>()
  const [status, setStatus] = createSignal<MigrationStatus>()
  const [panel, setPanel] = createSignal<MigrationPanel>("offer")
  const [stage, setStage] = createSignal<MigrationStage>("checking")
  const [error, setError] = createSignal<string>()
  const [restartRequired, setRestartRequired] = createSignal(false)
  let showing = false
  let disposed = false
  let chosen = false
  let poll: ReturnType<typeof setTimeout> | undefined

  const server = () =>
    servers.list.find((conn) => conn.type === "sidecar" || isLocalHost(conn.http.url)) ?? servers.list[0]

  const endpoint = (conn: ServerConnection.Any) =>
    global.ensureServerCtx(conn).sdk.api["server.namespace-migration"].experimental.migration.namespace

  function close() {
    dialog.close()
    showing = false

    if (poll) clearTimeout(poll)
  }

  function open(next: Target) {
    setTarget(next)
    setStatus(next.status)
    setError(undefined)
    setRestartRequired(false)
    setPanel("offer")
    chosen = false

    if (showing) return

    showing = true
    dialog.show(() => <View />, dismissed)
  }

  /**
   * Closing the offer without choosing is a deferral, not a silent dismissal: it records the same
   * deferral the Restore Later confirmation writes, so the restore stays available from Settings.
   * Panels that already report a finished, conflicted or failed restore only clear the poll.
   */
  function dismissed() {
    showing = false

    if (poll) clearTimeout(poll)

    const current = target()

    if (!current || chosen) return

    if (panel() !== "offer" && panel() !== "decline") return

    const key = ServerConnection.key(current.server)

    recordDeferral(key)
    dismissForRun(key)
  }

  const View = () => (
    <MigrationDialog
      status={status() ?? target()!.status}
      panel={panel()}
      stage={stage()}
      error={error()}
      restartRequired={restartRequired()}
      onPanel={setPanel}
      onRestore={() => void restore()}
      onDecline={decline}
      onClose={close}
    />
  )

  function decline() {
    const current = target()

    chosen = true

    if (current) {
      recordDeferral(ServerConnection.key(current.server))
      dismissForRun(ServerConnection.key(current.server))
    }

    close()
  }

  async function restore() {
    const current = target()

    if (!current) return

    const key = ServerConnection.key(current.server)

    setPanel("progress")
    setStage("restoring")
    setError(undefined)

    const attempt = startOnce(`namespace-migration:${key}`, async () => {
      const api = endpoint(current.server)
      const result = await api.apply({ confirm: true })
      setStage("verifying")
      const after = await api.status()

      return { result, after }
    })

    try {
      if (!attempt.started) return
      const { result, after } = await attempt.promise
      setStatus(after)
      setRestartRequired(result.restartRequired)

      if (result.v1.status === "error") throw new Error(result.v1.error)

      if (result.v1.status === "running") {
        poll = setTimeout(() => void restore(), 1_000)

        return
      }

      const outcome = restoreOutcome(after)

      if (outcome === "conflict") {
        setPanel("conflict")

        return
      }

      if (outcome === "failed") {
        setPanel("error")
        setError(language.t("migration.error.incomplete"))

        return
      }

      setStage("refreshing")
      setPanel("complete")
      dismissForRun(key)

      // Configuration is read at startup, so a completed upgrade only becomes effective after a relaunch;
      // everything else is served from the database and appears on a normal reload.
      if (result.restartRequired) await platform.restart()
      else window.location.reload()
    } catch (cause) {
      setPanel("error")
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  async function check() {
    const current = server()

    if (!current) return

    const key = ServerConnection.key(current)

    if (dismissedThisRun(key)) return

    try {
      const next = await endpoint(current).status()

      if (disposed) return

      if (next.phase === "running") {
        open({ server: current, status: next })
        setPanel("progress")
        setStage("restoring")
        poll = setTimeout(() => void check(), 1_500)

        return
      }

      if (!needsAttention(next)) return

      open({ server: current, status: next })
    } catch (cause) {
      // A status endpoint that cannot answer must not block a fresh installation, but the failure is
      // reported rather than treated as "nothing to restore".
      if (disposed) return
      showToast({
        variant: "error",
        title: language.t("migration.error.unavailable"),
        description: cause instanceof Error ? cause.message : String(cause),
        duration: 10_000,
      })
    }
  }

  createEffect(() => {
    const request = requested()

    if (!request) return

    clearMigrationRestoreRequest()

    open(request)
  })

  onMount(() => {
    void check()
  })

  onCleanup(() => {
    disposed = true

    if (poll) clearTimeout(poll)
  })

  return null
}

function isLocalHost(url: string) {
  const host = url.replace(/^https?:\/\//, "").split(":")[0]

  return host === "localhost" || host === "127.0.0.1"
}
