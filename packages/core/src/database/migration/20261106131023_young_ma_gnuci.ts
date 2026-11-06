import { Effect } from "effect"
import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261106131023_young_ma_gnuci",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`
        CREATE TABLE \`sandbox_policy\` (
          \`project_id\` text PRIMARY KEY,
          \`mode\` text DEFAULT 'standard' NOT NULL,
          \`capabilities\` text,
          \`revision\` integer DEFAULT 1 NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(`ALTER TABLE \`permission_audit\` ADD \`capability\` text;`)
      yield* tx.run(`ALTER TABLE \`permission_audit\` ADD \`enforcement\` text;`)
      yield* tx.run(`ALTER TABLE \`permission_audit\` ADD \`sandbox_revision\` integer;`)
    })
  },
}

export default migration
