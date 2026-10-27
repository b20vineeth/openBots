import { Effect } from "effect"
import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261027021934_right_mach_iv",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(
        `ALTER TABLE \`session_v2\` ADD \`project_v2_id\` text REFERENCES project_v2(id) ON DELETE SET NULL;`,
      )
      yield* tx.run(`CREATE INDEX \`session_v2_project_v2_idx\` ON \`session_v2\` (\`project_v2_id\`);`)
    })
  },
}

export default migration
