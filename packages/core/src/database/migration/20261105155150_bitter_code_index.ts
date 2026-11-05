import { Effect } from "effect"
import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261105155150_bitter_code_index",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`
        CREATE TABLE \`code_file\` (
          \`project_id\` text NOT NULL,
          \`path\` text NOT NULL,
          \`content_hash\` text NOT NULL,
          \`size\` integer NOT NULL,
          \`mtime\` integer DEFAULT 0 NOT NULL,
          \`language\` text NOT NULL,
          \`grammar_version\` text NOT NULL,
          \`index_version\` integer NOT NULL,
          \`time_indexed\` integer NOT NULL,
          CONSTRAINT \`code_file_pk\` PRIMARY KEY(\`project_id\`, \`path\`)
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`code_import\` (
          \`project_id\` text NOT NULL,
          \`path\` text NOT NULL,
          \`specifier\` text NOT NULL,
          \`kind\` text NOT NULL,
          \`names\` text NOT NULL,
          \`line\` integer NOT NULL,
          \`column\` integer NOT NULL,
          CONSTRAINT \`code_import_pk\` PRIMARY KEY(\`project_id\`, \`path\`, \`specifier\`, \`line\`, \`column\`)
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`code_index_metadata\` (
          \`project_id\` text PRIMARY KEY,
          \`directory\` text NOT NULL,
          \`status\` text DEFAULT 'idle' NOT NULL,
          \`index_version\` integer NOT NULL,
          \`grammar_version\` text NOT NULL,
          \`files_total\` integer DEFAULT 0 NOT NULL,
          \`files_indexed\` integer DEFAULT 0 NOT NULL,
          \`symbols_total\` integer DEFAULT 0 NOT NULL,
          \`time_started\` integer,
          \`time_indexed\` integer,
          \`error\` text,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`code_symbol\` (
          \`project_id\` text NOT NULL,
          \`id\` text NOT NULL,
          \`path\` text NOT NULL,
          \`language\` text NOT NULL,
          \`name\` text NOT NULL,
          \`qualified_name\` text NOT NULL,
          \`kind\` text NOT NULL,
          \`parent_id\` text,
          \`signature\` text NOT NULL,
          \`visibility\` text NOT NULL,
          \`exported\` text NOT NULL,
          \`line\` integer NOT NULL,
          \`column\` integer NOT NULL,
          \`end_line\` integer NOT NULL,
          \`end_column\` integer NOT NULL,
          \`decorators\` text,
          \`framework\` text,
          \`imports\` text NOT NULL,
          CONSTRAINT \`code_symbol_pk\` PRIMARY KEY(\`project_id\`, \`id\`)
        );
      `)
      yield* tx.run(`CREATE INDEX \`code_file_project_language_idx\` ON \`code_file\` (\`project_id\`,\`language\`);`)
      yield* tx.run(`CREATE INDEX \`code_import_project_path_idx\` ON \`code_import\` (\`project_id\`,\`path\`);`)
      yield* tx.run(`CREATE INDEX \`code_symbol_project_name_idx\` ON \`code_symbol\` (\`project_id\`,\`name\`);`)
      yield* tx.run(`CREATE INDEX \`code_symbol_project_path_idx\` ON \`code_symbol\` (\`project_id\`,\`path\`);`)
      yield* tx.run(`CREATE INDEX \`code_symbol_project_kind_idx\` ON \`code_symbol\` (\`project_id\`,\`kind\`);`)
    })
  },
}

export default migration
