import { Effect } from "effect"
import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261107041551_task_controls",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`
        CREATE TABLE \`session_task_control\` (
          \`id\` integer PRIMARY KEY AUTOINCREMENT,
          \`plan_id\` text NOT NULL,
          \`task_id\` text,
          \`action\` text NOT NULL,
          \`actor\` text NOT NULL,
          \`reason\` text,
          \`attempt\` integer,
          \`accepted\` integer NOT NULL,
          \`time_created\` integer NOT NULL,
          CONSTRAINT \`fk_session_task_control_plan_id_session_task_plan_id_fk\` FOREIGN KEY (\`plan_id\`) REFERENCES \`session_task_plan\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`ALTER TABLE \`session_task_plan\` ADD \`paused\` integer DEFAULT false NOT NULL;`)
      yield* tx.run(
        `CREATE INDEX \`session_task_control_plan_idx\` ON \`session_task_control\` (\`plan_id\`,\`time_created\`);`,
      )
      yield* tx.run(`CREATE INDEX \`session_task_control_task_idx\` ON \`session_task_control\` (\`task_id\`);`)
    })
  },
}

export default migration
