export * as SessionRevert from "./revert.js"

import { and, asc, eq, gt } from "drizzle-orm"
import { Effect } from "effect"
import { Database } from "../database/database.js"
import { Bus } from "../bus.js"
import { Instance } from "../instance/service.js"
import { RelativePath } from "../schema.js"
import { Snapshot } from "../snapshot.js"
import { SessionEvent } from "./event.js"
import { MessageNotFoundError, RevertConflictError } from "./error.js"
import { SessionMessage } from "./message.js"
import { SessionSchema } from "./schema.js"
import { SessionHistory } from "./history.js"
import { SessionMessageTable, SessionRevertUndoTable } from "./sql.js"

interface BoundaryInput {
  readonly sessionID: SessionSchema.ID
  readonly messageID: SessionMessage.ID
}

export const stage = Effect.fn("SessionRevert.stage")(function* (input: {
  session: SessionSchema.Info
  messageID: SessionMessage.ID
  files?: boolean
  /**
   * Restore only these project-relative paths. Every other file the task changed keeps the task's
   * content, so a selective revert leaves a partial change set the person can inspect and finish.
   */
  paths?: readonly string[]
}) {
  const instances = yield* Instance.Service
  const database = yield* Database.Service
  const bus = yield* Bus.Service

  return yield* Effect.gen(function* () {
    const snapshot = yield* Snapshot.Service
    const original = input.session.revert?.snapshot ?? (yield* snapshot.capture())
    const next = yield* plan(database.db, { sessionID: input.session.id, messageID: input.messageID })
    // A chosen subset is the whole point of a selective revert: a path the caller did not name is
    // never restored, so an unrelated change made by the same task survives untouched.
    const chosen =
      input.paths === undefined
        ? next
        : new Map([...next].filter(([file]) => new Set<string>(input.paths).has(file)))
    const restore = new Map<RelativePath, Snapshot.ID>()
    if (original) {
      for (const file of input.session.revert?.files ?? []) restore.set(RelativePath.make(file.file), original)
    }
    if (input.files !== false) for (const [file, tree] of chosen) restore.set(file, tree)
    if (restore.size) yield* snapshot.restore({ files: restore })
    const paths = input.files === false ? [] : Array.from(chosen.keys())
    const result = original ? yield* snapshot.capture() : undefined
    const files = original ? yield* snapshot.diff({ from: original, to: result ?? original, paths }) : []
    const revert = {
      messageID: input.messageID,
      snapshot: original,
      files,
      ...(files.length > 0 && result ? { result } : {}),
    } satisfies SessionSchema.Info["revert"]
    yield* bus.publish(SessionEvent.RevertEvent.Staged, {
      sessionID: input.session.id,
      revert,
    })
    return revert
  }).pipe(instances.provide(input.session))
})

export const clear = Effect.fn("SessionRevert.clear")(function* (session: SessionSchema.Info) {
  const instances = yield* Instance.Service
  const bus = yield* Bus.Service
  yield* Effect.gen(function* () {
    const snapshot = yield* Snapshot.Service
    if (!session.revert) return
    const original = session.revert.snapshot
    if (original)
      yield* snapshot.restore({
        files: new Map((session.revert.files ?? []).map((file) => [RelativePath.make(file.file), original])),
      })
    yield* bus.publish(SessionEvent.RevertEvent.Cleared, {
      sessionID: session.id,
    })
  }).pipe(instances.provide(session))
})

export const commit = Effect.fn("SessionRevert.commit")(function* (
  bus: Bus.Interface,
  session: SessionSchema.Info,
) {
  if (!session.revert) return
  const undo =
    session.revert.result && session.revert.snapshot
      ? { revert: session.revert, result: session.revert.result }
      : undefined
  yield* bus.publish(SessionEvent.RevertEvent.Committed, {
    sessionID: session.id,
    to: session.revert.messageID,
    ...(undo === undefined ? {} : { undo }),
  })
})

/**
 * Reverses a committed revert from its pre-revert capture.
 *
 * The workspace is compared with the tree the revert produced, restricted to the files the
 * revert touched. Any later edit to one of those files is a conflict: the undo refuses rather
 * than overwrite work the person made after the rollback. Unrelated files are never compared
 * or restored.
 */
export const undo = Effect.fn("SessionRevert.undo")(function* (session: SessionSchema.Info) {
  const instances = yield* Instance.Service
  const database = yield* Database.Service
  const bus = yield* Bus.Service

  return yield* Effect.gen(function* () {
    const stored = yield* database.db
      .select({ data: SessionRevertUndoTable.data })
      .from(SessionRevertUndoTable)
      .where(eq(SessionRevertUndoTable.session_id, session.id))
      .get()
      .pipe(Effect.orDie)
    if (!stored) return []

    const files = [...new Set((stored.data.revert.files ?? []).map((file) => file.file))]
    const original = stored.data.revert.snapshot
    if (files.length === 0 || !original) return []
    const snapshot = yield* Snapshot.Service
    const current = yield* snapshot.capture()
    if (!current)
      return yield* new Snapshot.Error({
        operation: "capture",
        message: "Could not capture the workspace before undoing the revert",
      })
    const changed = yield* snapshot.diff({
      from: stored.data.result,
      to: current,
      paths: files.map((file) => RelativePath.make(file)),
    })
    if (changed.length > 0)
      return yield* new RevertConflictError({ sessionID: session.id, files: changed.map((file) => file.file) })

    yield* snapshot.restore({
      files: new Map(files.map((file) => [RelativePath.make(file), original])),
    })
    yield* database.db
      .delete(SessionRevertUndoTable)
      .where(eq(SessionRevertUndoTable.session_id, session.id))
      .run()
      .pipe(Effect.orDie)
    yield* bus.publish(SessionEvent.RevertEvent.Cleared, { sessionID: session.id })
    return files
  }).pipe(instances.provide(session))
})

const plan = Effect.fn("SessionRevert.plan")(function* (db: Database.Interface["db"], input: BoundaryInput) {
  const boundary = yield* db
    .select({ seq: SessionMessageTable.seq })
    .from(SessionMessageTable)
    .where(and(eq(SessionMessageTable.session_id, input.sessionID), eq(SessionMessageTable.id, input.messageID)))
    .get()
    .pipe(Effect.orDie)
  if (!boundary) return yield* new MessageNotFoundError(input)
  const rows = yield* db
    .select()
    .from(SessionMessageTable)
    .where(
      and(
        eq(SessionMessageTable.session_id, input.sessionID),
        eq(SessionMessageTable.type, "assistant"),
        gt(SessionMessageTable.seq, boundary.seq),
      ),
    )
    .orderBy(asc(SessionMessageTable.seq))
    .all()
    .pipe(Effect.orDie)
  const files = new Map<RelativePath, Snapshot.ID>()
  for (const row of rows) {
    const message = SessionHistory.decodeMessageRowSync(row)
    if (message.type !== "assistant" || !message.snapshot?.start) continue
    for (const file of message.snapshot.files ?? [])
      if (!files.has(file)) files.set(file, message.snapshot.start)
  }
  return files
})
