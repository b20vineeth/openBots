import { ConfigMigration } from "@openbots/core/config/migration"
import { V1Migration } from "@openbots/core/database/v1-migration"
import { Global } from "@openbots/util/global"
import { HttpApiBuilder } from "effect/http-api"
import { Effect } from "effect"
import path from "node:path"
import { Api } from "../api"

/**
 * The upgrade path for an existing OpenCode installation. `status` is read-only and safe to poll on
 * startup; `apply` copies the legacy tree into the canonical one and then imports the V1 session
 * database, so the user does not land in an empty workspace. Nothing here deletes the legacy tree.
 */

function paths(global: Global.Interface, directory: string | undefined): ConfigMigration.Paths {
  return {
    home: global.home,
    config: global.config,
    legacyConfig: global.legacyConfig,
    data: global.data,
    legacyData: global.legacyData,
    state: global.state,
    ...(directory === undefined ? {} : { project: path.resolve(directory) }),
  }
}

type Summary = {
  phase: ConfigMigration.Phase
  required: boolean
  legacy: { config: boolean; data: boolean }
  counts: ConfigMigration.Snapshot["counts"]
  copies: { kind: ConfigMigration.Copy["kind"]; from: string; to: string }[]
  conflicts: { kind?: ConfigMigration.Copy["kind"]; from: string; to: string; reason: string }[]
  backup?: { config: string; data: string }
  completedAt?: string
  integrity?: ConfigMigration.Integrity
}

function summary(snapshot: ConfigMigration.Snapshot): Summary {
  return {
    phase: snapshot.phase,
    required: snapshot.required,
    legacy: snapshot.legacy,
    counts: snapshot.counts,
    copies: snapshot.copies.map((copy) => ({ kind: copy.kind, from: copy.from, to: copy.to })),
    conflicts: snapshot.conflicts.map((conflict) => ({
      ...(conflict.kind === undefined ? {} : { kind: conflict.kind }),
      from: conflict.from,
      to: conflict.to,
      reason: conflict.reason,
    })),
    ...(snapshot.status === undefined ? {} : { backup: snapshot.status.backup }),
    ...(snapshot.status?.completedAt === undefined ? {} : { completedAt: snapshot.status.completedAt }),
    ...(snapshot.status?.integrity === undefined ? {} : { integrity: snapshot.status.integrity }),
  }
}

export const NamespaceMigrationHandler = HttpApiBuilder.group(Api, "server.namespace-migration", (handlers) =>
  handlers
    .handle(
      "namespaceMigration.status",
      Effect.fn(function* (ctx) {
        const global = yield* Global.Service
        return summary(yield* Effect.promise(() => ConfigMigration.status(paths(global, ctx.query.directory))))
      }),
    )
    .handle(
      "namespaceMigration.apply",
      Effect.fn(function* (ctx) {
        const global = yield* Global.Service
        const target = paths(global, ctx.query.directory)
        const report = yield* Effect.promise(() => ConfigMigration.migrate(target, { confirm: true }))
        // The copy puts the V1 database where the importer looks for it. Startup already recorded the
        // migration complete against the empty canonical database, so the ordinary run would skip the
        // handoff; importing it explicitly is what makes the user's history visible here and after a restart.
        const v1 = yield* V1Migration.importHandoff()
        const after = yield* Effect.promise(() => ConfigMigration.status(target))
        return {
          migration: summary(after),
          v1,
          copied: [...report.copied],
          conflicts: report.conflicts.map((conflict) => ({
            ...(conflict.kind === undefined ? {} : { kind: conflict.kind }),
            from: conflict.from,
            to: conflict.to,
            reason: conflict.reason,
          })),
          restartRequired: report.copies.some((copy) => copy.kind === "config"),
        }
      }),
    ),
)
