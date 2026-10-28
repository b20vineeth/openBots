import { Schema } from "effect"
import { Persistence } from "@/runtime/persistence/schema"
import { Persist, persisted } from "@/runtime/persistence/storage"

// CLI accounts belong to the machine running the server, so the preference is client-global rather
// than workspace-scoped. CLI execution is not wired into sessions in this build; this only records
// which catalog entry the user picked for when a CLI transport exists.
const CliModelSelectionSchema = Schema.Struct({
  selected: Persistence.record(Persistence.fallback(Schema.String, () => "")),
})

export type CliModelSelection = typeof CliModelSelectionSchema.Type

export function useCliModelSelection() {
  const [store, setStore, , ready] = persisted(Persist.global("cli-model-selection.v1"), CliModelSelectionSchema, {
    selected: {},
  })

  return {
    ready,
    selected: (cliID: string) => store.selected[cliID] || undefined,
    select: (cliID: string, modelID: string) => setStore("selected", cliID, modelID),
    clear: (cliID: string) => setStore("selected", cliID, ""),
  }
}
