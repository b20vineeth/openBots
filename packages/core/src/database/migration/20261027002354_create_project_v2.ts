import { Effect } from "effect"
import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261027002354_create_project_v2",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`
        CREATE TABLE \`project_v2\` (
          \`id\` text PRIMARY KEY,
          \`name\` text NOT NULL,
          \`description\` text,
          \`instructions\` text,
          \`icon\` text,
          \`color\` text,
          \`roots\` text NOT NULL,
          \`default_root\` text,
          \`preferences\` text,
          \`is_pinned\` integer DEFAULT false NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          \`time_active\` integer DEFAULT 0 NOT NULL,
          \`time_archived\` integer
        );
      `)
      yield* tx.run(`CREATE INDEX \`project_v2_time_active_idx\` ON \`project_v2\` (\`time_active\`);`)
      yield* tx.run(`CREATE INDEX \`project_v2_time_archived_idx\` ON \`project_v2\` (\`time_archived\`);`)
      yield* tx.run(`CREATE INDEX \`project_v2_is_pinned_idx\` ON \`project_v2\` (\`is_pinned\`);`)
    })
  },
}

export default migration
