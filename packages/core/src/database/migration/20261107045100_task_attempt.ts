import { Effect } from "effect"
import type { DatabaseMigration } from "../migration.js"

// Task attempts entered the bootstrap schema after existing installs had already migrated, so those
// databases never received the table. The following history migration then rebuilt a table that did
// not exist, which failed the background service boot with "no such table: session_task_attempt".
// This migration fills the gap in the same shape the history migration expects. A database that
// bootstraps from schema.gen already has the table and records this migration without running it.
const migration: DatabaseMigration.Migration = {
  id: "20261107045100_task_attempt",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`
        CREATE TABLE IF NOT EXISTS \`session_task_attempt\` (
          \`plan_id\` text NOT NULL,
          \`task_id\` text NOT NULL,
          \`attempt\` integer NOT NULL,
          \`agent\` text NOT NULL,
          \`status\` text NOT NULL,
          \`error\` text,
          \`time_started\` integer,
          \`time_completed\` integer,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          CONSTRAINT \`fk_session_task_attempt_plan_id_session_task_plan_id_fk\` FOREIGN KEY (\`plan_id\`) REFERENCES \`session_task_plan\`(\`id\`) ON DELETE CASCADE,
          CONSTRAINT \`fk_session_task_attempt_task_id_session_task_id_fk\` FOREIGN KEY (\`task_id\`) REFERENCES \`session_task\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(
        `CREATE UNIQUE INDEX IF NOT EXISTS \`session_task_attempt_key_idx\` ON \`session_task_attempt\` (\`task_id\`,\`attempt\`);`,
      )
      yield* tx.run(
        `CREATE INDEX IF NOT EXISTS \`session_task_attempt_plan_idx\` ON \`session_task_attempt\` (\`plan_id\`,\`attempt\`);`,
      )
    })
  },
}

export default migration
