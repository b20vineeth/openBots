export * as ChangeSet from "./change-set.js"

/**
 * Session-scoped change-set accounting and limits.
 *
 * `write`, `edit` and `patch` reserve the change they are about to apply, so a
 * limit is checked against the projected result before anything reaches disk.
 * The shell tool cannot forecast its effect, so it is guarded differently: an
 * identical command that already failed the configured number of times is
 * refused before it runs, and a finished command is reconciled against the Git
 * working tree so files it created still count toward the change set.
 *
 * A reservation covers one exact operation. Exceeding a limit is refused, or
 * asked for when the workspace allows an override; an approval is never saved
 * as a wildcard rule, so it cannot release later changes.
 */

import path from "path"
import { diffLines } from "diff"
import { makeLocationNode } from "@openbots/util/effect/app-node"
import { Context, Effect, Layer, Schema } from "effect"
import { Config } from "./config.js"
import { Git } from "./git.js"
import { Location } from "./location.js"
import { Permission } from "./permission.js"
import type { FileAccess } from "./file-access.js"
import type { SessionErrors } from "./session/error.js"
import { SessionSchema } from "./session/schema.js"

/** Permission action for a change that exceeds the configured limit. */
export const action = "change_set"

export type Operation = "create" | "modify" | "delete" | "rename"

export interface Mutation {
  /** The path the operation reaches, with every link resolved. */
  readonly path: string
  readonly resource: string
  readonly operation: Operation
  /** Content before the change, or null when the file did not exist. */
  readonly before: string | null
  /** Content after the change, or null when the file is removed. */
  readonly after: string | null
  /** For a rename: the path the content came from. */
  readonly fromPath?: string
}

export interface ReserveInput {
  readonly sessionID: SessionSchema.ID
  readonly context: FileAccess.Invocation
  readonly mutations: readonly Mutation[]
}

export interface Reservation {
  readonly id: string
}

export interface Snapshot {
  readonly files: number
  readonly added_lines: number
  readonly deleted_lines: number
  readonly changed_bytes: number
  readonly paths: ReadonlyArray<string>
}

export interface Policy {
  readonly maxFiles?: number
  readonly maxAddedLines?: number
  readonly maxDeletedLines?: number
  readonly maxIdenticalFailures?: number
  readonly allowOverride: boolean
}

/** What a finished shell command changed beyond what the session had reserved. */
export interface Reconcile {
  /** Project-relative paths the command changed that were not part of the change set. */
  readonly paths: ReadonlyArray<string>
  readonly files: number
  readonly maxFiles?: number
  readonly exceeded: boolean
}

export class RefusedError extends Schema.TaggedError<RefusedError>()("ChangeSet.RefusedError", {
  /** One explanation per limit the change would exceed. */
  reasons: Schema.Array(Schema.String),
  paths: Schema.Array(Schema.String),
}) {
  override get message() {
    return `Refused: ${this.reasons.join(" ")}`
  }
}

export interface Interface {
  readonly policy: () => Effect.Effect<Policy>
  readonly snapshot: (sessionID: SessionSchema.ID) => Effect.Effect<Snapshot>
  /**
   * Check the projected change set, ask for an override when the workspace
   * allows one, and record the change. Release the reservation when the
   * operation did not reach disk.
   */
  readonly reserve: (
    input: ReserveInput,
  ) => Effect.Effect<Reservation, RefusedError | Permission.Error | SessionErrors.NotFoundError>
  readonly release: (reservation: Reservation) => Effect.Effect<void>
  /** Refuse a command that has already failed unchanged the configured number of times. */
  readonly checkCommand: (input: {
    readonly sessionID: SessionSchema.ID
    readonly command: string
  }) => Effect.Effect<void, RefusedError>
  readonly recordCommand: (input: {
    readonly sessionID: SessionSchema.ID
    readonly command: string
    readonly failed: boolean
  }) => Effect.Effect<void>
  /** Count files a finished shell command changed; undefined when no file limit is configured. */
  readonly reconcile: (sessionID: SessionSchema.ID) => Effect.Effect<Reconcile | undefined>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/ChangeSet") {}

interface Entry {
  readonly resource: string
  readonly operation: Operation
  /** Content before the session first changed this path, and null when unknown. */
  readonly baseline: string | null
  readonly added: number
  readonly deleted: number
  readonly bytes: number
}

interface Session {
  readonly files: Map<string, Entry>
  /** Consecutive failures per normalized command. */
  readonly failures: Map<string, number>
}

const bytes = (value: string) => new TextEncoder().encode(value).byteLength

/** Added and removed line counts against a baseline, matching the diffs tools show. */
const delta = (baseline: string, current: string) =>
  diffLines(baseline, current).reduce(
    (result, part) => ({
      added: result.added + (part.added ? (part.count ?? 0) : 0),
      deleted: result.deleted + (part.removed ? (part.count ?? 0) : 0),
    }),
    { added: 0, deleted: 0 },
  )

const commandKey = (command: string) => command.trim().replace(/\s+/g, " ")

const normalize = (value: string) => value.replaceAll("\\", "/").replace(/^\.\//, "")

const summarize = (policy: Policy, files: Map<string, Entry>) => {
  const total = [...files.values()].reduce(
    (result, entry) => ({
      added: result.added + entry.added,
      deleted: result.deleted + entry.deleted,
      bytes: result.bytes + entry.bytes,
    }),
    { added: 0, deleted: 0, bytes: 0 },
  )
  return {
    files: files.size,
    added_lines: total.added,
    deleted_lines: total.deleted,
    changed_bytes: total.bytes,
    paths: [...files.values()].map((entry) => entry.resource),
  } satisfies Snapshot
}

const limit = (value: number | undefined, reached: number, label: string, hint: string) =>
  value === undefined || reached <= value
    ? undefined
    : `${label} would reach ${reached}, over the configured maximum of ${value}. ${hint}`

/** The change set that would exist if every mutation were applied, plus any limit it breaks. */
function project(policy: Policy, session: Session, mutations: readonly Mutation[]) {
  const files = new Map(session.files)
  for (const mutation of mutations) {
    if (mutation.fromPath !== undefined) files.delete(mutation.fromPath)
    const previous = files.get(mutation.path)
    // A created file starts from nothing; a path a shell command created has no baseline at all.
    const baseline = previous
      ? previous.baseline
      : mutation.operation === "create"
        ? ""
        : mutation.before
    const current = mutation.after ?? ""
    const counts = baseline === null ? { added: 0, deleted: 0 } : delta(baseline, current)
    files.set(mutation.path, {
      resource: mutation.resource,
      operation: previous?.operation ?? mutation.operation,
      baseline,
      added: counts.added,
      deleted: counts.deleted,
      bytes: baseline === null ? 0 : Math.abs(bytes(current) - bytes(baseline)),
    })
  }
  const snapshot = summarize(policy, files)
  const reasons = [
    limit(
      policy.maxFiles,
      snapshot.files,
      `${snapshot.files} changed file${snapshot.files === 1 ? "" : "s"}`,
      `This session may change at most ${policy.maxFiles} file${policy.maxFiles === 1 ? "" : "s"}; split the work or ask the user to raise change_set.max_files.`,
    ),
    limit(
      policy.maxAddedLines,
      snapshot.added_lines,
      `${snapshot.added_lines} added line${snapshot.added_lines === 1 ? "" : "s"}`,
      "Ask the user to raise change_set.max_added_lines.",
    ),
    limit(
      policy.maxDeletedLines,
      snapshot.deleted_lines,
      `${snapshot.deleted_lines} deleted line${snapshot.deleted_lines === 1 ? "" : "s"}`,
      "Ask the user to raise change_set.max_deleted_lines.",
    ),
  ].filter((reason): reason is string => reason !== undefined)
  return { files, snapshot, reasons }
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const config = yield* Config.Service
    const git = yield* Git.Service
    const location = yield* Location.Service
    const permission = yield* Permission.Service

    const sessions = new Map<string, Session>()
    const reservations = new Map<
      string,
      { readonly sessionID: SessionSchema.ID; readonly undo: Array<readonly [string, Entry | undefined]> }
    >()
    const state = (sessionID: SessionSchema.ID) => {
      const existing = sessions.get(sessionID)
      if (existing !== undefined) return existing
      const created: Session = { files: new Map(), failures: new Map() }
      sessions.set(sessionID, created)
      return created
    }

    const policy = Effect.fn("ChangeSet.policy")(function* () {
      const info = Config.latest(yield* config.entries(), "change_set")
      return {
        maxFiles: info?.max_files,
        maxAddedLines: info?.max_added_lines,
        maxDeletedLines: info?.max_deleted_lines,
        maxIdenticalFailures: info?.max_identical_failures,
        // An unattended run auto-approves, so an approval-only limit would release itself.
        allowOverride: info?.allow_override ?? false,
      } satisfies Policy
    })

    const snapshot = Effect.fn("ChangeSet.snapshot")(function* (sessionID: SessionSchema.ID) {
      return summarize(yield* policy(), state(sessionID).files)
    })

    const record = (sessionID: SessionSchema.ID, files: Map<string, Entry>, paths: readonly string[]) => {
      const current = state(sessionID)
      const undo: Array<readonly [string, Entry | undefined]> = []
      for (const key of paths) {
        undo.push([key, current.files.get(key)] as const)
        const entry = files.get(key)
        if (entry === undefined) current.files.delete(key)
        else current.files.set(key, entry)
      }
      const id = crypto.randomUUID()
      reservations.set(id, { sessionID, undo })
      return { id } satisfies Reservation
    }

    const release = Effect.fn("ChangeSet.release")(function* (reservation: Reservation) {
      const reserved = reservations.get(reservation.id)
      if (reserved === undefined) return
      reservations.delete(reservation.id)
      const files = state(reserved.sessionID).files
      for (const [key, entry] of reserved.undo) {
        if (entry === undefined) files.delete(key)
        else files.set(key, entry)
      }
    })

    const reserve = Effect.fn("ChangeSet.reserve")(function* (input: ReserveInput) {
      const current = yield* policy()
      const session = state(input.sessionID)
      const projected = project(current, session, input.mutations)
      if (projected.reasons.length === 0) return record(input.sessionID, projected.files, input.mutations.map((mutation) => mutation.path))

      const paths = [...new Set(input.mutations.map((mutation) => mutation.resource))]
      if (!current.allowOverride)
        return yield* new RefusedError({ reasons: projected.reasons, paths })

      const before = summarize(current, session.files)
      yield* permission.assert({
        action,
        resources: paths,
        // One approval for this one change: no pattern is offered to save.
        save: [],
        metadata: {
          files: paths,
          summary: [
            `Changed files: ${before.files} of ${current.maxFiles ?? "unlimited"}`,
            `Added/deleted lines: ${before.added_lines}/${before.deleted_lines}`,
            `Proposed: ${input.mutations.map((mutation) => `${mutation.operation} ${mutation.resource}`).join(", ")}`,
            `Affected files: ${paths.join(", ")}`,
            `Blocked: ${projected.reasons.join(" ")}`,
            "Approving allows this change only.",
          ],
        },
        sessionID: input.sessionID,
        agent: input.context.agent,
        source: { type: "tool", messageID: input.context.messageID, id: input.context.id },
      })
      return record(input.sessionID, projected.files, input.mutations.map((mutation) => mutation.path))
    })

    const checkCommand = Effect.fn("ChangeSet.checkCommand")(function* (input: {
      sessionID: SessionSchema.ID
      command: string
    }) {
      const current = yield* policy()
      if (current.maxIdenticalFailures === undefined) return
      const failures = state(input.sessionID).failures.get(commandKey(input.command)) ?? 0
      if (failures < current.maxIdenticalFailures) return
      return yield* new RefusedError({
        reasons: [
          `the command "${commandKey(input.command)}" already failed ${failures} time${failures === 1 ? "" : "s"} in this session, so it was not retried unchanged. Diagnose why it fails, or run a different command.`,
        ],
        paths: [],
      })
    })

    const recordCommand = Effect.fn("ChangeSet.recordCommand")(function* (input: {
      sessionID: SessionSchema.ID
      command: string
      failed: boolean
    }) {
      const failures = state(input.sessionID).failures
      const key = commandKey(input.command)
      if (!input.failed) {
        failures.delete(key)
        return
      }
      failures.set(key, (failures.get(key) ?? 0) + 1)
    })

    /**
     * Neither the shell tool nor anything it starts can be predicted, so a
     * finished command is compared against the Git working tree instead. A path
     * the session never reserved is counted at that point; its line counts stay
     * unknown, because the content before the command is gone.
     */
    const reconcile = Effect.fn("ChangeSet.reconcile")(function* (sessionID: SessionSchema.ID) {
      const current = yield* policy()
      // Reconciling is how a command's own writes become activity evidence, so it runs whether or not
      // a file limit is configured; the limit only decides whether the result reports an overflow.
      const repository = yield* git.repo
        .discover(location.project.directory)
        .pipe(Effect.orElseSucceed(() => undefined))
      if (repository === undefined) return
      // A project can be a folder inside a much larger repository - a package in a monorepo, or a
      // scratch directory below a home directory that happens to be a repository. A repository-wide
      // status there walks every unrelated file on every finished command, which is a stall proportional
      // to the repository, not to the command. The scan is therefore bounded to the project, and a
      // project outside the repository has no changes this session can claim.
      const scope = path.relative(repository.worktree, location.project.directory)
      if (path.isAbsolute(scope) || scope === ".." || scope.startsWith(".." + path.sep)) return
      const changes = yield* git.changes
        .status(repository, { paths: scope === "" ? [] : [scope] })
        .pipe(Effect.orElseSucceed(() => [] as readonly Git.Change[]))
      const session = state(sessionID)
      // Git reports paths relative to the repository worktree; the session records them relative to
      // the project, which is what its other tools reserve against.
      const local = (file: string) => normalize(scope === "" ? file : path.relative(scope, file))
      const relative = (absolute: string) => {
        const value = normalize(path.relative(location.project.directory, absolute))
        return value === "" ? "." : value
      }
      const tracked = new Map([...session.files].map(([key, entry]) => [relative(key), entry] as const))
      const unknown = changes.filter((change) => !tracked.has(local(change.path)))
      for (const change of unknown) {
        const operation: Operation = change.untracked
          ? "create"
          : change.staged === "D" || change.unstaged === "D"
            ? "delete"
            : "modify"
        session.files.set(path.resolve(location.project.directory, local(change.path)), {
          resource: local(change.path),
          operation,
          baseline: null,
          added: 0,
          deleted: 0,
          bytes: 0,
        })
      }
      return {
        paths: unknown.map((change) => local(change.path)),
        files: session.files.size,
        ...(current.maxFiles === undefined ? {} : { maxFiles: current.maxFiles }),
        exceeded: current.maxFiles !== undefined && session.files.size > current.maxFiles,
      } satisfies Reconcile
    })

    return Service.of({ policy, snapshot, reserve, release, checkCommand, recordCommand, reconcile })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Config.node, Git.node, Location.node, Permission.node],
})

/** No limits at all: the path focused tests take when limits are not what they test. */
export const noopLayer = Layer.succeed(
  Service,
  Service.of({
    policy: () =>
      Effect.succeed({
        allowOverride: true,
      }),
    snapshot: () => Effect.succeed({ files: 0, added_lines: 0, deleted_lines: 0, changed_bytes: 0, paths: [] }),
    reserve: () => Effect.succeed({ id: "noop" }),
    release: () => Effect.void,
    checkCommand: () => Effect.void,
    recordCommand: () => Effect.void,
    reconcile: () => Effect.succeed(undefined),
  }),
)
