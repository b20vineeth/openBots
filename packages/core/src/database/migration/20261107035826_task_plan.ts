import { Effect } from "effect"
import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261107035826_task_plan",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`
        CREATE TABLE \`session_task_edge\` (
          \`plan_id\` text NOT NULL,
          \`task_id\` text NOT NULL,
          \`depends_on\` text NOT NULL,
          CONSTRAINT \`session_task_edge_pk\` PRIMARY KEY(\`task_id\`, \`depends_on\`),
          CONSTRAINT \`fk_session_task_edge_plan_id_session_task_plan_id_fk\` FOREIGN KEY (\`plan_id\`) REFERENCES \`session_task_plan\`(\`id\`) ON DELETE CASCADE,
          CONSTRAINT \`fk_session_task_edge_task_id_session_task_id_fk\` FOREIGN KEY (\`task_id\`) REFERENCES \`session_task\`(\`id\`) ON DELETE CASCADE,
          CONSTRAINT \`fk_session_task_edge_depends_on_session_task_id_fk\` FOREIGN KEY (\`depends_on\`) REFERENCES \`session_task\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`session_task_plan\` (
          \`id\` text PRIMARY KEY,
          \`session_id\` text NOT NULL,
          \`request\` text NOT NULL,
          \`status\` text NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          CONSTRAINT \`fk_session_task_plan_session_id_session_v2_id_fk\` FOREIGN KEY (\`session_id\`) REFERENCES \`session_v2\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`session_task\` (
          \`id\` text PRIMARY KEY,
          \`plan_id\` text NOT NULL,
          \`parent_id\` text,
          \`position\` integer NOT NULL,
          \`description\` text NOT NULL,
          \`objective\` text NOT NULL,
          \`type\` text NOT NULL,
          \`status\` text NOT NULL,
          \`agent\` text NOT NULL,
          \`mutation\` text NOT NULL,
          \`access\` text NOT NULL,
          \`capabilities\` text NOT NULL,
          \`expected_output\` text NOT NULL,
          \`cost\` text,
          \`attempts\` integer DEFAULT 0 NOT NULL,
          \`reason\` text,
          \`error\` text,
          \`result\` text,
          \`task_session_id\` text,
          \`time_started\` integer,
          \`time_completed\` integer,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          CONSTRAINT \`fk_session_task_plan_id_session_task_plan_id_fk\` FOREIGN KEY (\`plan_id\`) REFERENCES \`session_task_plan\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`CREATE INDEX \`session_task_edge_plan_idx\` ON \`session_task_edge\` (\`plan_id\`);`)
      yield* tx.run(`CREATE INDEX \`session_task_edge_depends_on_idx\` ON \`session_task_edge\` (\`depends_on\`);`)
      yield* tx.run(
        `CREATE INDEX \`session_task_plan_session_idx\` ON \`session_task_plan\` (\`session_id\`,\`time_created\`);`,
      )
      yield* tx.run(`CREATE INDEX \`session_task_plan_status_idx\` ON \`session_task_plan\` (\`status\`);`)
      yield* tx.run(`CREATE INDEX \`session_task_plan_position_idx\` ON \`session_task\` (\`plan_id\`,\`position\`);`)
      yield* tx.run(`CREATE INDEX \`session_task_status_idx\` ON \`session_task\` (\`plan_id\`,\`status\`);`)
      yield* tx.run(`CREATE INDEX \`session_task_parent_idx\` ON \`session_task\` (\`parent_id\`);`)
    })
  },
}

export default migration
