import { Effect } from "effect"
import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261107043627_task_revisions",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`
        CREATE TABLE \`session_task_revision\` (
          \`plan_id\` text NOT NULL,
          \`revision\` integer NOT NULL,
          \`previous_revision\` integer NOT NULL,
          \`actor\` text NOT NULL,
          \`reason\` text,
          \`operations\` text NOT NULL,
          \`time_created\` integer NOT NULL,
          CONSTRAINT \`session_task_revision_pk\` PRIMARY KEY(\`plan_id\`, \`revision\`),
          CONSTRAINT \`fk_session_task_revision_plan_id_session_task_plan_id_fk\` FOREIGN KEY (\`plan_id\`) REFERENCES \`session_task_plan\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`ALTER TABLE \`session_task\` ADD \`priority\` integer DEFAULT 0 NOT NULL;`)
      yield* tx.run(
        `CREATE INDEX \`session_task_revision_plan_idx\` ON \`session_task_revision\` (\`plan_id\`,\`revision\`);`,
      )
    })
  },
}

export default migration
