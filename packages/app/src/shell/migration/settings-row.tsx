import { Button } from "@openbots/ui/button"
import { createResource, Show } from "solid-js"
import { useGlobal } from "@/runtime/server/runtime"
import { useServers, ServerConnection } from "@/runtime/server/registry"
import { useLanguage } from "@/runtime/i18n/language"
import { SettingsRow } from "@/settings/row"
import { RowIconBadge } from "@/settings/icons"
import { needsAttention, readDeferral, type MigrationStatus } from "./model"
import { requestMigrationRestore } from "./state"

/**
 * Settings keeps the restore available after a deferral. It reads the same status endpoint as the
 * startup offer, so it never claims data is waiting when the server reports none.
 */
export function MigrationSettingsRow() {
  const servers = useServers()
  const global = useGlobal()
  const language = useLanguage()

  const conn = () =>
    servers.list.find((server) => server.type === "sidecar" || isLocalHost(server.http.url)) ?? servers.list[0]

  const [status] = createResource(
    () => conn(),
    async (server): Promise<MigrationStatus | undefined> => {
      if (!server) return

      return global
        .ensureServerCtx(server)
        .sdk.api["server.namespace-migration"].experimental.migration.namespace.status()
        .catch(() => undefined)
    },
  )

  const deferral = () => {
    const server = conn()

    if (!server) return

    return readDeferral(ServerConnection.key(server))
  }

  const visible = () => {
    const current = status()

    if (current && needsAttention(current)) return true

    return deferral() !== undefined
  }

  const available = () => {
    const current = status()

    return current !== undefined && needsAttention(current)
  }

  const settingsDescription = () => {
    const current = status()

    if (current?.phase === "conflict") return language.t("migration.settings.conflict")

    if (current && needsAttention(current)) return language.t("migration.settings.available")

    if (deferral()) return language.t("migration.settings.deferred")

    return language.t("migration.settings.description")
  }

  return (
    <Show when={visible()}>
      <SettingsRow
        icon={<RowIconBadge name="history" tint="amber" />}
        title={language.t("migration.settings.title")}
        description={settingsDescription()}
      >
        <Button
          size="small"
          variant="outline"
          disabled={!available()}
          onClick={() => {
            const server = conn()
            const current = status()

            if (!server || !current) return

            requestMigrationRestore(server, current)
          }}
        >
          {language.t("migration.settings.action")}
        </Button>
      </SettingsRow>
    </Show>
  )
}

function isLocalHost(url: string) {
  const host = url.replace(/^https?:\/\//, "").split(":")[0]

  return host === "localhost" || host === "127.0.0.1"
}
