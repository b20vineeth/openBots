/**
 * Runs one real migration step in its own process so the crash-recovery tests can terminate it at a
 * known point. It is a fixture, not production code: the kill is triggered by observing the migration's
 * own temporary file (or a growing canonical database) and then terminating this process.
 *
 * usage: bun migration-crash-child.ts <copy|import> <fixture-root> <crash:0|1> [config|data]
 */
import { SqliteClient } from "@effect/sql-sqlite-bun"
import { ConfigMigration } from "@openbots/core/config/migration"
import { Database } from "@openbots/core/database/database"
import { DatabaseMigration } from "@openbots/core/database/migration"
import { V1Migration } from "@openbots/core/database/v1-migration"
import { EffectDrizzleSqlite } from "@openbots/core/database/drizzle"
import { Global } from "@openbots/util/global"
import { Effect, Layer } from "effect"
import { readdir, stat, writeFile } from "node:fs/promises"
import path from "node:path"

const [mode, root = "", crash = "0", target = "config"] = process.argv.slice(2)
const home = path.join(root, "home")

const paths: ConfigMigration.Paths = {
  home,
  config: path.join(home, ".config", "openbots"),
  legacyConfig: path.join(home, ".config", "opencode"),
  data: path.join(home, ".local", "share", "openbots"),
  legacyData: path.join(home, ".local", "share", "opencode"),
  state: path.join(home, ".local", "state", "openbots"),
  project: path.join(root, "project"),
}

const marker = path.join(root, `crashed-${mode}`)

async function terminate() {
  await writeFile(marker, "1")
  process.kill(process.pid, "SIGKILL")
}

/** Kills this process as soon as the migration has a temporary sibling on disk, i.e. mid-copy. */
async function killDuringCopy(directory: string) {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    const entries = await readdir(directory, { recursive: true }).catch(() => [] as string[])
    if (entries.some((entry) => String(entry).includes(".migrating-"))) return terminate()
    await Bun.sleep(2)
  }
}

/**
 * Kills this process once the canonical database has absorbed some of the import. The import runs in a
 * transaction, so the WAL is what grows while it is in flight.
 */
async function killDuringImport(file: string) {
  const size = async () =>
    (await stat(file).then(
      (info) => info.size,
      () => 0,
    )) +
    (await stat(`${file}-wal`).then(
      (info) => info.size,
      () => 0,
    ))
  const baseline = await size()
  const deadline = Date.now() + 60_000

  while (Date.now() < deadline) {
    if ((await size()) > baseline + 32_000) return terminate()
    await Bun.sleep(1)
  }
}

if (mode === "copy") {
  if (crash === "1") void killDuringCopy(target === "data" ? paths.data : paths.config)
  const report = await ConfigMigration.migrate(paths, { confirm: true })
  console.log(JSON.stringify({ copied: report.copied.length, conflicts: report.conflicts.length }))
}

if (mode === "import") {
  const canonical = path.join(root, "canonical.db")
  const handoff = path.join(root, "handoff.db")
  const makeDb = EffectDrizzleSqlite.makeWithDefaults()
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const db = yield* makeDb
        yield* DatabaseMigration.apply(db)
        if (crash === "1") void killDuringImport(canonical)
        yield* V1Migration.importHandoff({ nextDatabasePath: handoff }).pipe(
          Effect.provide(Layer.succeed(Database.Service, { db })),
        )
      }).pipe(
        Effect.provideService(Global.Service, Global.make({ data: root })),
        Effect.provide(SqliteClient.layer({ filename: canonical, disableWAL: false })),
      ),
    ),
  )
  console.log(JSON.stringify({ canonical }))
}
