import { Effect } from "effect"
import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261112011618_schedule",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`
        CREATE TABLE \`schedule_run\` (
          \`id\` text PRIMARY KEY,
          \`schedule_id\` text NOT NULL,
          \`trigger\` text NOT NULL,
          \`status\` text NOT NULL,
          \`slot\` integer NOT NULL,
          \`attempt\` integer DEFAULT 0 NOT NULL,
          \`session_id\` text,
          \`error\` text,
          \`time_started\` integer NOT NULL,
          \`time_completed\` integer,
          CONSTRAINT \`fk_schedule_run_schedule_id_schedule_id_fk\` FOREIGN KEY (\`schedule_id\`) REFERENCES \`schedule\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`schedule\` (
          \`id\` text PRIMARY KEY,
          \`title\` text NOT NULL,
          \`prompt\` text NOT NULL,
          \`agent\` text,
          \`model\` text,
          \`project_v2_id\` text,
          \`kind\` text NOT NULL,
          \`at\` integer,
          \`every_minutes\` integer,
          \`cron\` text,
          \`timezone\` text NOT NULL,
          \`enabled\` integer DEFAULT true NOT NULL,
          \`paused\` integer DEFAULT false NOT NULL,
          \`next_run_at\` integer,
          \`last_run_at\` integer,
          \`session_id\` text,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          CONSTRAINT \`fk_schedule_project_v2_id_project_v2_id_fk\` FOREIGN KEY (\`project_v2_id\`) REFERENCES \`project_v2\`(\`id\`) ON DELETE SET NULL
        );
      `)
      yield* tx.run(`CREATE UNIQUE INDEX \`schedule_run_slot_idx\` ON \`schedule_run\` (\`schedule_id\`,\`slot\`);`)
      yield* tx.run(`CREATE INDEX \`schedule_run_started_idx\` ON \`schedule_run\` (\`schedule_id\`,\`time_started\`);`)
      yield* tx.run(`CREATE INDEX \`schedule_next_run_idx\` ON \`schedule\` (\`next_run_at\`);`)
      yield* tx.run(`CREATE INDEX \`schedule_project_idx\` ON \`schedule\` (\`project_v2_id\`);`)
    })
  },
}

export default migration
