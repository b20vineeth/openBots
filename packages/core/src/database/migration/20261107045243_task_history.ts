import { Effect } from "effect"
import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261107045243_task_history",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`ALTER TABLE \`session_task_attempt\` ADD \`id\` integer;`)
      yield* tx.run(`PRAGMA foreign_keys=OFF;`)
      yield* tx.run(`
        CREATE TABLE \`__new_session_task_attempt\` (
          \`id\` integer PRIMARY KEY AUTOINCREMENT,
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
        `INSERT INTO \`__new_session_task_attempt\`(\`plan_id\`, \`task_id\`, \`attempt\`, \`agent\`, \`status\`, \`error\`, \`time_started\`, \`time_completed\`, \`time_created\`, \`time_updated\`) SELECT \`plan_id\`, \`task_id\`, \`attempt\`, \`agent\`, \`status\`, \`error\`, \`time_started\`, \`time_completed\`, \`time_created\`, \`time_updated\` FROM \`session_task_attempt\`;`,
      )
      yield* tx.run(`DROP TABLE \`session_task_attempt\`;`)
      yield* tx.run(`ALTER TABLE \`__new_session_task_attempt\` RENAME TO \`session_task_attempt\`;`)
      yield* tx.run(`PRAGMA foreign_keys=ON;`)
      yield* tx.run(
        `CREATE UNIQUE INDEX \`session_task_attempt_key_idx\` ON \`session_task_attempt\` (\`task_id\`,\`attempt\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`session_task_attempt_plan_idx\` ON \`session_task_attempt\` (\`plan_id\`,\`attempt\`);`,
      )
    })
  },
}

export default migration
