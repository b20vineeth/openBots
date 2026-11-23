import { Effect } from "effect"
import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261123052356_loud_rafael_vega",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`ALTER TABLE \`session_v2\` ADD \`queue_held\` integer DEFAULT false NOT NULL;`)
    })
  },
}

export default migration
