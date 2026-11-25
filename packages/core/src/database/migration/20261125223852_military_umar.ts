import { Effect } from "effect"
import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261125223852_military_umar",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`
        CREATE TABLE \`extension_approval\` (
          \`id\` text PRIMARY KEY,
          \`operation\` text NOT NULL,
          \`kind\` text NOT NULL,
          \`target\` text NOT NULL,
          \`scope\` text NOT NULL,
          \`source\` text NOT NULL,
          \`version\` text,
          \`commit_sha\` text,
          \`digest\` text,
          \`permissions\` text NOT NULL,
          \`dependencies\` text NOT NULL,
          \`scripts\` text NOT NULL,
          \`credentials\` text NOT NULL,
          \`fingerprint\` text NOT NULL,
          \`status\` text NOT NULL,
          \`project_id\` text,
          \`requested_by\` text NOT NULL,
          \`requested_at\` integer NOT NULL,
          \`expires_at\` integer NOT NULL,
          \`decided_by\` text,
          \`decided_at\` integer,
          \`consumed_at\` integer,
          \`reason\` text,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`extension_audit\` (
          \`id\` text PRIMARY KEY,
          \`event\` text NOT NULL,
          \`operation\` text,
          \`kind\` text,
          \`target\` text,
          \`project_id\` text,
          \`actor\` text NOT NULL,
          \`outcome\` text NOT NULL,
          \`detail\` text,
          \`time_created\` integer NOT NULL
        );
      `)
      yield* tx.run(
        `CREATE INDEX \`extension_approval_status_time_idx\` ON \`extension_approval\` (\`status\`,\`requested_at\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`extension_approval_project_idx\` ON \`extension_approval\` (\`project_id\`,\`requested_at\`);`,
      )
      yield* tx.run(`CREATE INDEX \`extension_audit_time_idx\` ON \`extension_audit\` (\`time_created\`);`)
    })
  },
}

export default migration
