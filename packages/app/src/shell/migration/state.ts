import { createSignal } from "solid-js"
import type { ServerConnection } from "@/runtime/server/registry"
import type { MigrationStatus } from "./model"

/**
 * A single dialog instance serves both the startup offer and the Settings entry. The Settings row
 * publishes a request here; the gate mounted in the shell renders it.
 */
const [request, setRequest] = createSignal<{ server: ServerConnection.Any; status: MigrationStatus }>()

export function requestMigrationRestore(server: ServerConnection.Any, status: MigrationStatus) {
  setRequest({ server, status })
}

export function useMigrationRestoreRequest() {
  return request
}

export function clearMigrationRestoreRequest() {
  setRequest(undefined)
}
