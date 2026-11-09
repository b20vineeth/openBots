import { Effect } from "effect"
import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261109233656_ob-env-secure-environment-management",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`
        CREATE TABLE \`environment_access_audit\` (
          \`id\` text PRIMARY KEY,
          \`variable_id\` text NOT NULL,
          \`project_id\` text DEFAULT '' NOT NULL,
          \`integration_id\` text,
          \`operation\` text NOT NULL,
          \`decision\` text NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`environment_variable\` (
          \`id\` text PRIMARY KEY,
          \`key\` text NOT NULL,
          \`type\` text NOT NULL,
          \`description\` text,
          \`is_secret\` integer NOT NULL,
          \`scope\` text NOT NULL,
          \`project_id\` text DEFAULT '' NOT NULL,
          \`profile\` text DEFAULT 'default' NOT NULL,
          \`value_text\` text,
          \`value_secret\` text,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(
        `CREATE INDEX \`environment_access_audit_variable_idx\` ON \`environment_access_audit\` (\`variable_id\`,\`time_created\`);`,
      )
      yield* tx.run(
        `CREATE UNIQUE INDEX \`environment_variable_scope_key_idx\` ON \`environment_variable\` (\`scope\`,\`project_id\`,\`profile\`,\`key\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`environment_variable_lookup_idx\` ON \`environment_variable\` (\`scope\`,\`project_id\`,\`profile\`,\`key\`);`,
      )
      yield* tx.run(`CREATE INDEX \`environment_variable_updated_idx\` ON \`environment_variable\` (\`time_updated\`);`)
    })
  },
}

export default migration
