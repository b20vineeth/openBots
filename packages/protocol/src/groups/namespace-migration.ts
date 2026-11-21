import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import { V1MigrationStatus } from "./migration.js"

const Kind = Schema.Literals(["config", "skill", "plan", "database", "project"])

const NamespaceMigrationConflict = Schema.Struct({
  kind: Schema.optional(Kind),
  from: Schema.String,
  to: Schema.String,
  reason: Schema.String,
})

const NamespaceMigrationCopy = Schema.Struct({
  kind: Kind,
  from: Schema.String,
  to: Schema.String,
})

const NamespaceMigrationIntegrity = Schema.Struct({
  path: Schema.String,
  status: Schema.Literals(["ok", "failed", "unavailable"]),
  detail: Schema.optional(Schema.String),
})

export const NamespaceMigrationStatus = Schema.Struct({
  /**
   * `available` means an upgrade would copy something, `conflict` means at least one canonical target
   * already exists and needs a user decision, and `completed` means the previous installation is
   * already represented in the canonical tree.
   */
  phase: Schema.Literals(["none", "available", "running", "conflict", "completed", "failed"]),
  required: Schema.Boolean,
  legacy: Schema.Struct({ config: Schema.Boolean, data: Schema.Boolean }),
  counts: Schema.Struct({
    config: Schema.Int,
    skills: Schema.Int,
    plans: Schema.Int,
    databases: Schema.Int,
    projects: Schema.Int,
  }),
  copies: Schema.Array(NamespaceMigrationCopy),
  conflicts: Schema.Array(NamespaceMigrationConflict),
  /** The legacy roots the user can verify against and then remove deliberately. */
  backup: Schema.optional(Schema.Struct({ config: Schema.String, data: Schema.String })),
  completedAt: Schema.optional(Schema.String),
  integrity: Schema.optional(NamespaceMigrationIntegrity),
})

export const NamespaceMigrationApplyResult = Schema.Struct({
  migration: NamespaceMigrationStatus,
  v1: V1MigrationStatus,
  copied: Schema.Array(Schema.String),
  conflicts: Schema.Array(NamespaceMigrationConflict),
  /** Configuration documents are read at startup, so a completed upgrade needs one restart. */
  restartRequired: Schema.Boolean,
})

export const NamespaceMigrationQuery = Schema.Struct({
  directory: Schema.optional(Schema.String),
})

export const NamespaceMigrationGroup = HttpApiGroup.make("server.namespace-migration")
  .add(
    HttpApiEndpoint.get("namespaceMigration.status", "/api/experimental/migration/namespace", {
      query: NamespaceMigrationQuery,
      success: NamespaceMigrationStatus,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.migration.namespace.status",
        summary: "Get namespace upgrade status",
        description:
          "Report whether a previous OpenCode installation still holds configuration, plans, skills or session history that the canonical OpenBots tree does not. Copies nothing.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("namespaceMigration.apply", "/api/experimental/migration/namespace", {
      query: NamespaceMigrationQuery,
      // Copying real user data needs a decision, so a bare request is not enough to start one.
      payload: Schema.Struct({ confirm: Schema.Literal(true) }),
      success: NamespaceMigrationApplyResult,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.migration.namespace.apply",
        summary: "Copy a previous installation into the canonical tree",
        description:
          "Same-origin, authenticated copy of the previous installation's configuration, skills, plans, V1 database handoff and project settings. Never modifies or deletes the legacy tree.",
      }),
    ),
  )
  .annotateMerge(OpenApi.annotations({ title: "namespace migration" }))
