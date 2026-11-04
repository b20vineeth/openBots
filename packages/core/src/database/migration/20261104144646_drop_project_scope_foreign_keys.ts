import { Effect } from "effect"
import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261104144646_drop_project_scope_foreign_keys",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`PRAGMA foreign_keys=OFF;`)
      yield* tx.run(`
        CREATE TABLE \`__new_project_approval\` (
          \`project_id\` text PRIMARY KEY,
          \`mode\` text DEFAULT 'ask' NOT NULL,
          \`categories\` text,
          \`revision\` integer DEFAULT 1 NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(
        `INSERT INTO \`__new_project_approval\`(\`project_id\`, \`mode\`, \`categories\`, \`revision\`, \`time_created\`, \`time_updated\`) SELECT \`project_id\`, \`mode\`, \`categories\`, \`revision\`, \`time_created\`, \`time_updated\` FROM \`project_approval\`;`,
      )
      yield* tx.run(`DROP TABLE \`project_approval\`;`)
      yield* tx.run(`ALTER TABLE \`__new_project_approval\` RENAME TO \`project_approval\`;`)
      yield* tx.run(`PRAGMA foreign_keys=ON;`)
      yield* tx.run(`PRAGMA foreign_keys=OFF;`)
      yield* tx.run(`
        CREATE TABLE \`__new_permission_audit\` (
          \`id\` text PRIMARY KEY,
          \`project_id\` text NOT NULL,
          \`session_id\` text NOT NULL,
          \`request_id\` text,
          \`tool_call_id\` text,
          \`action\` text NOT NULL,
          \`category\` text,
          \`mode\` text,
          \`policy_revision\` integer,
          \`decision\` text NOT NULL,
          \`execution\` text NOT NULL,
          \`reason\` text NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(
        `INSERT INTO \`__new_permission_audit\`(\`id\`, \`project_id\`, \`session_id\`, \`request_id\`, \`tool_call_id\`, \`action\`, \`category\`, \`mode\`, \`policy_revision\`, \`decision\`, \`execution\`, \`reason\`, \`time_created\`, \`time_updated\`) SELECT \`id\`, \`project_id\`, \`session_id\`, \`request_id\`, \`tool_call_id\`, \`action\`, \`category\`, \`mode\`, \`policy_revision\`, \`decision\`, \`execution\`, \`reason\`, \`time_created\`, \`time_updated\` FROM \`permission_audit\`;`,
      )
      yield* tx.run(`DROP TABLE \`permission_audit\`;`)
      yield* tx.run(`ALTER TABLE \`__new_permission_audit\` RENAME TO \`permission_audit\`;`)
      yield* tx.run(`PRAGMA foreign_keys=ON;`)
      yield* tx.run(
        `CREATE INDEX \`permission_audit_project_time_idx\` ON \`permission_audit\` (\`project_id\`,\`time_created\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`permission_audit_session_call_idx\` ON \`permission_audit\` (\`session_id\`,\`tool_call_id\`);`,
      )
    })
  },
}

export default migration
