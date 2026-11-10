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
    /** Empty string keeps legacy flat variables, which are not bound to one integration. */
    integration: text().$type<Environment.Integration>().notNull().default(""),
    value_text: text(),
    value_secret: text({ mode: "json" }).$type<CredentialEnvelope.Envelope>(),
    ...Timestamps,
  },
  (table) => [
    uniqueIndex("environment_variable_scope_key_idx").on(
      table.scope,
      table.project_id,
      table.profile,
      table.integration,
      table.key,
    ),
    index("environment_variable_lookup_idx").on(
      table.scope,
      table.project_id,
      table.profile,
      table.integration,
      table.key,
    ),
    index("environment_variable_environment_idx").on(table.profile),
    index("environment_variable_integration_idx").on(table.integration),
    index("environment_variable_updated_idx").on(table.time_updated),
  ],
)

/** One default per project and integration; integration "" is the project-wide default. */
export const EnvironmentDefaultTable = sqliteTable(
  "environment_default",
  {
    id: text().primaryKey(),
    scope: text().$type<Environment.Scope>().notNull(),
    project_id: text().notNull().default(""),
    integration: text().$type<Environment.Integration>().notNull().default(""),
    environment: text().$type<Environment.Profile>().notNull(),
    ...Timestamps,
  },
  (table) => [
    uniqueIndex("environment_default_scope_idx").on(table.scope, table.project_id, table.integration),
    index("environment_default_project_idx").on(table.project_id),
  ],
)

/** Explicit decisions only. The absence of a row is not an implicit project-wide grant. */
export const EnvironmentAccessGrantTable = sqliteTable(
  "environment_access_grant",
  {
    id: text().primaryKey(),
    project_id: text().notNull().default(""),
    environment: text().$type<Environment.Profile>().notNull(),
    integration: text().$type<Environment.Integration>().notNull(),
    /** Empty means the grant covers the whole integration; otherwise one variable. */
    variable_id: text().notNull().default(""),
    operation: text().$type<Environment.GrantOperation>().notNull(),
    decision: text().$type<Environment.GrantDecision>().notNull(),
    scope: text().$type<Environment.GrantScope>().notNull(),
    execution_id: text().notNull().default(""),
    expires_at: integer(),
    ...Timestamps,
  },
  (table) => [
    index("environment_access_grant_lookup_idx").on(
      table.project_id,
      table.environment,
      table.integration,
      table.operation,
    ),
    index("environment_access_grant_execution_idx").on(table.execution_id),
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
