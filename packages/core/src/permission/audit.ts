export * as PermissionAudit from "./audit.js"

import { and, desc, eq, inArray, lt, or, sql } from "drizzle-orm"
import { Context, DateTime, Effect, Layer } from "effect"
import { Decision, ExecutionStatus, ID, Info, ReasonCode } from "@openbots/schema/permission-audit"
import type { CriticalCategory } from "@openbots/schema/permission"
import type { Sandbox } from "@openbots/schema/sandbox"
import type { ApprovalMode } from "@openbots/schema/permission"
import type { Project } from "@openbots/schema/project"
import type { Session } from "@openbots/schema/session"
import { Database } from "../database/database.js"
import { makeLocationNode } from "@openbots/util/effect/app-node"
import { PluginHooks } from "../plugin/hooks.js"
import { PermissionAuditTable } from "./audit.sql.js"

export { ID } from "@openbots/schema/permission-audit"
export type { Decision, ExecutionStatus, ReasonCode } from "@openbots/schema/permission-audit"

/** How many decisions one project keeps. Enough to investigate a session, small enough to stay cheap. */
export const retentionPerProject = 500
/** The largest page the API hands out, so history is always read in bounded pieces. */
export const pageMax = 100
export const pageDefault = 25

export interface RecordInput {
  readonly projectID: Project.ID
  readonly sessionID: Session.ID
  readonly requestID?: string
  readonly toolCallID?: string
  readonly action: string
  readonly category?: CriticalCategory
  /** The project policy that decided; absent when an explicit rule answered instead. */
  readonly mode?: ApprovalMode
  /** The revision of that policy when it was evaluated. */
  readonly policyRevision?: number
  /** The sandbox capability the decision concerned, when the sandbox judged the operation. */
  readonly capability?: Sandbox.Capability
  /** How the decision was backed: the policy alone, verified isolation, or neither. */
  readonly enforcement?: Sandbox.Enforcement
  /** The sandbox policy revision the evaluation read. */
  readonly sandboxRevision?: number
  readonly decision: Decision
  readonly execution: ExecutionStatus
  readonly reason: ReasonCode
}

export interface ResolveInput {
  readonly projectID: Project.ID
  readonly requestID: string
  readonly decision: Decision
  readonly execution?: ExecutionStatus
  readonly reason: ReasonCode
  /** The policy revision the deciding evaluation used, when the decision came from one. */
  readonly policyRevision?: number
  /** The call whose outcome will follow this decision, so the tool hook can match it. */
  readonly toolCallID?: string
}

export interface ExecutionInput {
  readonly sessionID: Session.ID
  readonly toolCallID: string
  readonly status: Extract<ExecutionStatus, "completed" | "failed">
}

export interface ListInput {
  readonly projectID: Project.ID
  readonly limit?: number
  /**
   * The record to page past: its timestamp and its ID. Timestamps alone are not a cursor, because
   * decisions in the same millisecond would be skipped or repeated.
   */
  readonly cursor?: { readonly time: number; readonly id: ID }
}

export interface Interface {
  readonly record: (input: RecordInput) => Effect.Effect<void>
  /** Answers the decision a prompt was waiting for, leaving the execution untouched unless given. */
  readonly resolve: (input: ResolveInput) => Effect.Effect<void>
  /** Records how the tool call a decision allowed actually ended. */
  readonly execution: (input: ExecutionInput) => Effect.Effect<void>
  readonly list: (input: ListInput) => Effect.Effect<ReadonlyArray<Info>>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/PermissionAudit") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = (yield* Database.Service).db
    const hooks = yield* PluginHooks.Service
    /** Calls whose decision allowed execution and whose outcome has not been recorded yet. */
    const awaiting = new Set<string>()

    /** Keeps the newest rows for one project and drops the rest, so history cannot grow without bound. */
    const trim = (projectID: Project.ID) =>
      db
        .run(
          sql`DELETE FROM permission_audit
              WHERE project_id = ${projectID}
                AND id NOT IN (
                  SELECT id FROM permission_audit
                  WHERE project_id = ${projectID}
                  ORDER BY time_created DESC, id DESC
                  LIMIT ${retentionPerProject}
                )`,
        )
        .pipe(Effect.orDie)

    const record = Effect.fn("PermissionAudit.record")(function* (input: RecordInput) {
      if (input.execution === "running" || input.execution === "not_started") {
        if (input.toolCallID !== undefined) awaiting.add(input.toolCallID)
      }
      yield* db
        .insert(PermissionAuditTable)
        .values({
          id: ID.create(),
          project_id: input.projectID,
          session_id: input.sessionID,
          request_id: input.requestID,
          tool_call_id: input.toolCallID,
          action: input.action,
          category: input.category,
          mode: input.mode,
          policy_revision: input.policyRevision,
          capability: input.capability,
          enforcement: input.enforcement,
          sandbox_revision: input.sandboxRevision,
          decision: input.decision,
          execution: input.execution,
          reason: input.reason,
        })
        .run()
        .pipe(Effect.orDie)
      yield* trim(input.projectID)
    })

    const resolve = Effect.fn("PermissionAudit.resolve")(function* (input: ResolveInput) {
      if (input.execution === "running" && input.toolCallID !== undefined) awaiting.add(input.toolCallID)
      yield* db
        .update(PermissionAuditTable)
        .set({
          decision: input.decision,
          reason: input.reason,
          ...(input.execution === undefined ? {} : { execution: input.execution }),
          ...(input.policyRevision === undefined ? {} : { policy_revision: input.policyRevision }),
          time_updated: Date.now(),
        })
        .where(
          and(
            eq(PermissionAuditTable.project_id, input.projectID),
            eq(PermissionAuditTable.request_id, input.requestID),
          ),
        )
        .run()
        .pipe(Effect.orDie)
    })

    const execution = Effect.fn("PermissionAudit.execution")(function* (input: ExecutionInput) {
      // Only a decision that let the call run has an outcome to record; a blocked or denied row keeps
      // saying that nothing started, so a late tool event cannot turn a denial into a failure.
      yield* db
        .update(PermissionAuditTable)
        .set({ execution: input.status, time_updated: Date.now() })
        .where(
          and(
            eq(PermissionAuditTable.session_id, input.sessionID),
            eq(PermissionAuditTable.tool_call_id, input.toolCallID),
            eq(PermissionAuditTable.decision, "allowed"),
            inArray(PermissionAuditTable.execution, ["not_started", "running"]),
          ),
        )
        .run()
        .pipe(Effect.orDie)
    })

    // The tool hook is the only place that knows how an allowed call ended. Recording an outcome
    // must never fail the call, and only a decision this process allowed can have one.
    yield* hooks.register("tool", "execute.after", (event) => {
      // Only a call this process recorded has an outcome to update, so an ordinary tool call costs
      // a set lookup and no database write.
      if (!awaiting.delete(event.id)) return Effect.void
      return execution({
        sessionID: event.sessionID,
        toolCallID: event.id,
        status: event.status === "completed" ? "completed" : "failed",
      }).pipe(Effect.catchCause(() => Effect.void))
    })

    const list = Effect.fn("PermissionAudit.list")(function* (input: ListInput) {
      const limit = Math.min(Math.max(input.limit ?? pageDefault, 1), pageMax)
      const rows = yield* db
        .select()
        .from(PermissionAuditTable)
        .where(
          and(
            eq(PermissionAuditTable.project_id, input.projectID),
            input.cursor === undefined
              ? undefined
              : or(
                  lt(PermissionAuditTable.time_created, input.cursor.time),
                  and(
                    eq(PermissionAuditTable.time_created, input.cursor.time),
                    lt(PermissionAuditTable.id, input.cursor.id),
                  ),
                ),
          ),
        )
        .orderBy(desc(PermissionAuditTable.time_created), desc(PermissionAuditTable.id))
        .limit(limit)
        .all()
        .pipe(Effect.orDie)
      return rows.map(
        (row): Info => ({
          id: row.id,
          projectID: row.project_id,
          sessionID: row.session_id,
          ...(row.request_id === null ? {} : { requestID: row.request_id }),
          ...(row.tool_call_id === null ? {} : { toolCallID: row.tool_call_id }),
          action: row.action,
          ...(row.category === null ? {} : { category: row.category }),
          ...(row.mode === null ? {} : { mode: row.mode }),
          ...(row.policy_revision === null ? {} : { policyRevision: row.policy_revision }),
          ...(row.capability === null ? {} : { capability: row.capability }),
          ...(row.enforcement === null ? {} : { enforcement: row.enforcement }),
          ...(row.sandbox_revision === null ? {} : { sandboxRevision: row.sandbox_revision }),
          decision: row.decision,
          execution: row.execution,
          reason: row.reason,
          time: {
            created: DateTime.makeUnsafe(row.time_created),
            updated: DateTime.makeUnsafe(row.time_updated),
          },
        }),
      )
    })

    return Service.of({ record, resolve, execution, list })
  }),
)

export const node = makeLocationNode({ service: Service, layer, deps: [Database.node, PluginHooks.node] })
