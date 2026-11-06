import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core"
import { absoluteColumn } from "../database/path.js"
import type {
  ExportStatus,
  FrameworkMetadata,
  LanguageName,
  ReferenceKind,
  SymbolKind,
  Visibility,
} from "../parser/symbol.js"
import { ProjectSchema } from "../project/schema.js"
import { CodeIndexSchema } from "./schema.js"

/**
 * One row per indexed project. `status` is durable so a crashed or interrupted
 * pass can be detected after a restart; it is not a lock.
 */
export const CodeIndexMetadataTable = sqliteTable("code_index_metadata", {
  project_id: text().$type<ProjectSchema.ID>().primaryKey(),
  directory: absoluteColumn().notNull(),
  status: text().$type<CodeIndexSchema.IndexStatus>().notNull().default("idle"),
  index_version: integer().notNull(),
  grammar_version: text().notNull(),
  files_total: integer().notNull().default(0),
  files_indexed: integer().notNull().default(0),
  symbols_total: integer().notNull().default(0),
  time_started: integer(),
  time_indexed: integer(),
  error: text(),
  time_created: integer()
    .notNull()
    .$default(() => Date.now()),
  time_updated: integer()
    .notNull()
    .$onUpdate(() => Date.now()),
})

/** Project-relative POSIX paths, so the index survives checkouts on another OS. */
export const CodeFileTable = sqliteTable(
  "code_file",
  {
    project_id: text().$type<ProjectSchema.ID>().notNull(),
    path: text().notNull(),
    content_hash: text().notNull(),
    size: integer().notNull(),
    mtime: integer().notNull().default(0),
    language: text().$type<LanguageName>().notNull(),
    grammar_version: text().notNull(),
    index_version: integer().notNull(),
    time_indexed: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.project_id, table.path] }),
    index("code_file_project_language_idx").on(table.project_id, table.language),
  ],
)

export const CodeSymbolTable = sqliteTable(
  "code_symbol",
  {
    project_id: text().$type<ProjectSchema.ID>().notNull(),
    id: text().notNull(),
    path: text().notNull(),
    language: text().$type<LanguageName>().notNull(),
    name: text().notNull(),
    qualified_name: text().notNull(),
    kind: text().$type<SymbolKind>().notNull(),
    parent_id: text(),
    signature: text().notNull(),
    visibility: text().$type<Visibility>().notNull(),
    exported: text().$type<ExportStatus>().notNull(),
    line: integer().notNull(),
    column: integer().notNull(),
    end_line: integer().notNull(),
    end_column: integer().notNull(),
    decorators: text({ mode: "json" }).$type<string[]>(),
    framework: text({ mode: "json" }).$type<FrameworkMetadata>(),
    imports: text({ mode: "json" }).$type<string[]>().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.project_id, table.id] }),
    index("code_symbol_project_name_idx").on(table.project_id, table.name),
    index("code_symbol_project_path_idx").on(table.project_id, table.path),
    index("code_symbol_project_kind_idx").on(table.project_id, table.kind),
  ],
)

export const CodeImportTable = sqliteTable(
  "code_import",
  {
    project_id: text().$type<ProjectSchema.ID>().notNull(),
    path: text().notNull(),
    specifier: text().notNull(),
    kind: text().$type<"export-from" | "import" | "require">().notNull(),
    names: text({ mode: "json" }).$type<string[]>().notNull(),
    /** Local-to-imported pairs for alias resolution, absent on older rows. */
    bindings: text({ mode: "json" }).$type<{ local: string; imported: string }[]>(),
    line: integer().notNull(),
    column: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.project_id, table.path, table.specifier, table.line, table.column] }),
    index("code_import_project_path_idx").on(table.project_id, table.path),
  ],
)

/**
 * One row per syntactic reference site. Resolution against project declarations
 * is computed from current symbols and imports at query time, so an edited file
 * can never leave a stale confirmation behind.
 */
export const CodeReferenceTable = sqliteTable(
  "code_reference",
  {
    project_id: text().$type<ProjectSchema.ID>().notNull(),
    path: text().notNull(),
    name: text().notNull(),
    member: text(),
    kind: text().$type<ReferenceKind>().notNull(),
    specifier: text(),
    namespace: integer({ mode: "boolean" }).notNull().default(false),
    line: integer().notNull(),
    column: integer().notNull(),
    end_line: integer().notNull(),
    end_column: integer().notNull(),
    enclosing: text(),
  },
  (table) => [
    primaryKey({
      columns: [table.project_id, table.path, table.line, table.column, table.kind, table.name],
    }),
    index("code_reference_project_name_idx").on(table.project_id, table.name),
    index("code_reference_project_member_idx").on(table.project_id, table.member),
    index("code_reference_project_path_idx").on(table.project_id, table.path),
  ],
)
