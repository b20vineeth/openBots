import { Effect } from "effect"
import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261101161313_gorgeous_mother_askani",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`
        CREATE TABLE \`permission_audit\` (
          \`id\` text PRIMARY KEY,
          \`project_id\` text NOT NULL,
          \`session_id\` text NOT NULL,
          \`request_id\` text,
          \`tool_call_id\` text,
          \`action\` text NOT NULL,
          \`category\` text,
          \`mode\` text,
          \`decision\` text NOT NULL,
          \`execution\` text NOT NULL,
          \`reason\` text NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          CONSTRAINT \`fk_permission_audit_project_id_project_id_fk\` FOREIGN KEY (\`project_id\`) REFERENCES \`project\`(\`id\`) ON DELETE CASCADE
        );
      `)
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
