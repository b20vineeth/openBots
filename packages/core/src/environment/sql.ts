import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core"
import { Timestamps } from "../database/schema.sql.js"
import type { Environment } from "@openbots/schema/environment"
import type { CredentialEnvelope } from "../credential/envelope.js"

/** Metadata and ciphertext live here; the key that opens `value_secret` never does. */
export const EnvironmentVariableTable = sqliteTable(
  "environment_variable",
  {
    id: text().$type<Environment.ID>().primaryKey(),
    key: text().$type<Environment.Key>().notNull(),
    type: text().$type<Environment.VariableType>().notNull(),
    description: text(),
    is_secret: integer({ mode: "boolean" }).notNull(),
    scope: text().$type<Environment.Scope>().notNull(),
    /** Empty string means the row is global, so the unique key covers both scopes. */
    project_id: text().notNull().default(""),
    profile: text().$type<Environment.Profile>().notNull().default("default"),
    value_text: text(),
    value_secret: text({ mode: "json" }).$type<CredentialEnvelope.Envelope>(),
    ...Timestamps,
  },
  (table) => [
    uniqueIndex("environment_variable_scope_key_idx").on(table.scope, table.project_id, table.profile, table.key),
    index("environment_variable_lookup_idx").on(table.scope, table.project_id, table.profile, table.key),
    index("environment_variable_updated_idx").on(table.time_updated),
  ],
)

/** Access decisions, never values. An audit row may outlive the variable it names. */
export const EnvironmentAccessAuditTable = sqliteTable(
  "environment_access_audit",
  {
    id: text().primaryKey(),
    variable_id: text().notNull(),
    project_id: text().notNull().default(""),
    integration_id: text(),
    operation: text().$type<"reveal" | "use" | "delete">().notNull(),
    decision: text().$type<"allowed" | "denied">().notNull(),
    ...Timestamps,
  },
  (table) => [index("environment_access_audit_variable_idx").on(table.variable_id, table.time_created)],
)
