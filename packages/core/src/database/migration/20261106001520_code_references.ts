import { Effect } from "effect"
import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261106001520_code_references",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`
        CREATE TABLE \`code_reference\` (
          \`project_id\` text NOT NULL,
          \`path\` text NOT NULL,
          \`name\` text NOT NULL,
          \`member\` text,
          \`kind\` text NOT NULL,
          \`specifier\` text,
          \`namespace\` integer DEFAULT false NOT NULL,
          \`line\` integer NOT NULL,
          \`column\` integer NOT NULL,
          \`end_line\` integer NOT NULL,
          \`end_column\` integer NOT NULL,
          \`enclosing\` text,
          CONSTRAINT \`code_reference_pk\` PRIMARY KEY(\`project_id\`, \`path\`, \`line\`, \`column\`, \`kind\`, \`name\`)
        );
      `)
      yield* tx.run(`ALTER TABLE \`code_import\` ADD \`bindings\` text;`)
      yield* tx.run(`CREATE INDEX \`code_reference_project_name_idx\` ON \`code_reference\` (\`project_id\`,\`name\`);`)
      yield* tx.run(
        `CREATE INDEX \`code_reference_project_member_idx\` ON \`code_reference\` (\`project_id\`,\`member\`);`,
      )
      yield* tx.run(`CREATE INDEX \`code_reference_project_path_idx\` ON \`code_reference\` (\`project_id\`,\`path\`);`)
    })
  },
}

export default migration
