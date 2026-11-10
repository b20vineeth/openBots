import { Effect } from "effect"
import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261110000751_ob-env-environments-and-defaults",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`
        CREATE TABLE \`environment_access_grant\` (
          \`id\` text PRIMARY KEY,
          \`project_id\` text DEFAULT '' NOT NULL,
          \`environment\` text NOT NULL,
          \`integration\` text NOT NULL,
          \`variable_id\` text DEFAULT '' NOT NULL,
          \`operation\` text NOT NULL,
          \`decision\` text NOT NULL,
          \`scope\` text NOT NULL,
          \`execution_id\` text DEFAULT '' NOT NULL,
          \`expires_at\` integer,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`environment_default\` (
          \`id\` text PRIMARY KEY,
          \`scope\` text NOT NULL,
          \`project_id\` text DEFAULT '' NOT NULL,
          \`integration\` text DEFAULT '' NOT NULL,
          \`environment\` text NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(`ALTER TABLE \`environment_variable\` ADD \`integration\` text DEFAULT '' NOT NULL;`)
      // The original uniqueness rule predates integrations, so two environments could not hold the same key.
      yield* tx.run(`DROP INDEX \`environment_variable_scope_key_idx\`;`)
      yield* tx.run(`DROP INDEX \`environment_variable_lookup_idx\`;`)
      yield* tx.run(
        `CREATE UNIQUE INDEX \`environment_variable_scope_key_idx\` ON \`environment_variable\` (\`scope\`,\`project_id\`,\`profile\`,\`integration\`,\`key\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`environment_variable_lookup_idx\` ON \`environment_variable\` (\`scope\`,\`project_id\`,\`profile\`,\`integration\`,\`key\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`environment_access_grant_lookup_idx\` ON \`environment_access_grant\` (\`project_id\`,\`environment\`,\`integration\`,\`operation\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`environment_access_grant_execution_idx\` ON \`environment_access_grant\` (\`execution_id\`);`,
      )
      yield* tx.run(
        `CREATE UNIQUE INDEX \`environment_default_scope_idx\` ON \`environment_default\` (\`scope\`,\`project_id\`,\`integration\`);`,
      )
      yield* tx.run(`CREATE INDEX \`environment_default_project_idx\` ON \`environment_default\` (\`project_id\`);`)
      yield* tx.run(`CREATE INDEX \`environment_variable_environment_idx\` ON \`environment_variable\` (\`profile\`);`)
      yield* tx.run(
        `CREATE INDEX \`environment_variable_integration_idx\` ON \`environment_variable\` (\`integration\`);`,
      )
    })
  },
}

export default migration
