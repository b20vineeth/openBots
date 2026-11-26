export * as ExtensionApproval from "./approval.js"

import { createHash, randomUUID } from "node:crypto"
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm"
import { Context, Effect, Layer, Schema } from "effect"
import { ExtensionApproval as Approval } from "@openbots/schema/extension-approval"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { Database } from "../database/database.js"
import { ExtensionApprovalTable, ExtensionAuditTable } from "./approval.sql.js"

/**
 * Every extension operation that changes what the server runs asks this service first. A record is
 * created by the server, answered once by an authenticated caller, and consumed once by the
 * operation it describes, so a client can neither assert that it approved something nor reuse an
 * answer for a different source, version, commit, permission set, dependency list or project.
 */

/** How long a person has to answer. A stale prompt is expired rather than silently valid forever. */
export const ttl = 15 * 60 * 1_000
/** Evidence is kept long enough to investigate an installation, and never grows without bound. */
const auditRetention = 2_000
const pageDefault = 50
const pageMax = 200

export { ID, type Request, type View, type AuditEvent, type Scope, type Operation, type Kind, type Status, type Decision } from "@openbots/schema/extension-approval"

export class Failure extends Schema.TaggedError<Failure>()("ExtensionApproval.Failure", {
  code: Approval.ErrorCode,
  message: Schema.String,
  approvalID: Schema.optional(Schema.String),
}) {}

export type SubmitInput = {
  readonly request: Approval.Request
  readonly requestedBy: string
  readonly projectID?: string
  readonly ttlMs?: number
}

export type DecideInput = {
  readonly id: string
  /** The verified caller answering; an empty value is never an approval. */
  readonly by: string
  readonly decision: Approval.Decision
  readonly reason?: string
}

export type ConsumeInput = {
  readonly id: string
  /** The operation as this request describes it; it must match what was approved. */
  readonly request: Approval.Request
  readonly actor: string
  /** The project the operation runs in, which a project-scoped approval is bound to. */
  readonly projectID?: string
}

export type AuditInput = {
  readonly event: Approval.Event
  readonly actor: string
  readonly outcome: string
  readonly operation?: Approval.Operation
  readonly kind?: Approval.Kind
  readonly target?: string
  readonly projectID?: string
  readonly detail?: string
}

export interface Interface {
  readonly submit: (input: SubmitInput) => Effect.Effect<Approval.View>
  readonly decide: (input: DecideInput) => Effect.Effect<Approval.View, Failure>
  readonly cancel: (input: { readonly id: string; readonly by: string }) => Effect.Effect<Approval.View, Failure>
  readonly consume: (input: ConsumeInput) => Effect.Effect<Approval.View, Failure>
  readonly get: (id: string) => Effect.Effect<Approval.View | undefined>
  readonly list: (input?: { readonly status?: Approval.Status; readonly limit?: number }) => Effect.Effect<Approval.View[]>
  /**
   * Every plugin source an approval has already authorized, spelled as the request spells it.
   *
   * Activation reads this instead of trusting configuration alone: a plugin added by hand to a
   * config file, or dropped into a `plugin/` directory, has no record here and must be approved
   * once before its code runs.
   */
  readonly approved: () => Effect.Effect<ReadonlySet<string>>
  readonly audit: (input: AuditInput) => Effect.Effect<void>
  readonly events: (limit?: number) => Effect.Effect<Approval.AuditEvent[]>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/ExtensionApproval") {}

/**
 * The canonical identity of one operation. It covers everything a decision is bound to, and nothing
 * a person would not see in the prompt: no option values, commands, or credentials.
 */
export function fingerprint(request: Approval.Request) {
  return createHash("sha256").update(Approval.canonical(request)).digest("hex")
}

/** A secret-shaped assignment is removed rather than stored, even though callers build the detail. */
const secret = /(?:api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|credential|authorization)\s*[:=]\s*\S+/gi

export function sanitize(detail: string) {
  return detail.replace(secret, "[redacted]").replaceAll(/[\r\n]+/g, " ").slice(0, 500)
}

type Row = typeof ExtensionApprovalTable.$inferSelect

const decodeScope = Schema.decodeUnknownSync(Approval.Scope)

const request = (row: Row): Approval.Request => ({
  operation: row.operation,
  kind: row.kind,
  target: row.target,
  scope: decodeScope(row.scope),
  source: row.source,
  ...(row.version === null ? {} : { version: row.version }),
  ...(row.commit_sha === null ? {} : { commit: row.commit_sha }),
  ...(row.digest === null ? {} : { digest: row.digest }),
  permissions: [...row.permissions],
  dependencies: [...row.dependencies],
  scripts: [...row.scripts],
  credentials: [...row.credentials],
})

const view = (row: Row): Approval.View => ({
  id: row.id,
  status: row.status,
  request: request(row),
  fingerprint: row.fingerprint,
  requestedBy: row.requested_by,
  requestedAt: row.requested_at,
  expiresAt: row.expires_at,
  ...(row.decided_by === null ? {} : { decidedBy: row.decided_by }),
  ...(row.decided_at === null ? {} : { decidedAt: row.decided_at }),
  ...(row.consumed_at === null ? {} : { consumedAt: row.consumed_at }),
  ...(row.reason === null ? {} : { reason: row.reason }),
})

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = (yield* Database.Service).db

    const audit = Effect.fn("ExtensionApproval.audit")(function* (input: AuditInput) {
      yield* db
        .insert(ExtensionAuditTable)
        .values({
          id: randomUUID(),
          event: input.event,
          operation: input.operation,
          kind: input.kind,
          target: input.target,
          project_id: input.projectID,
          actor: input.actor,
          outcome: input.outcome,
          ...(input.detail === undefined ? {} : { detail: sanitize(input.detail) }),
          time_created: Date.now(),
        })
        .run()
        .pipe(Effect.orDie)
      // Evidence survives a restart, but it is still bounded: the newest rows are kept.
      yield* db
        .run(
          sql`DELETE FROM extension_audit
              WHERE id NOT IN (SELECT id FROM extension_audit ORDER BY time_created DESC LIMIT ${auditRetention})`,
        )
        .pipe(Effect.orDie)
    })

    const read = (id: string) =>
      db.select().from(ExtensionApprovalTable).where(eq(ExtensionApprovalTable.id, id)).get().pipe(Effect.orDie)

    const submit = Effect.fn("ExtensionApproval.submit")(function* (input: SubmitInput) {
      const at = Date.now()
      const id = Approval.ID.create()
      const row: typeof ExtensionApprovalTable.$inferInsert = {
        id,
        operation: input.request.operation,
        kind: input.request.kind,
        target: input.request.target,
        scope: input.request.scope,
        source: input.request.source,
        version: input.request.version,
        commit_sha: input.request.commit,
        digest: input.request.digest,
        permissions: input.request.permissions,
        dependencies: input.request.dependencies,
        scripts: input.request.scripts,
        credentials: input.request.credentials,
        fingerprint: fingerprint(input.request),
        status: "pending",
        project_id: input.request.scope.type === "project" ? input.request.scope.projectID : input.projectID,
        requested_by: input.requestedBy,
        requested_at: at,
        expires_at: at + (input.ttlMs ?? ttl),
      }
      const inserted = yield* db.insert(ExtensionApprovalTable).values(row).returning().get().pipe(Effect.orDie)
      yield* audit({
        event: "approval.requested",
        actor: input.requestedBy,
        outcome: "pending",
        operation: row.operation,
        kind: row.kind,
        target: row.target,
        projectID: row.project_id ?? undefined,
        detail: `${row.source} ${row.fingerprint.slice(0, 12)}`,
      })
      return view(inserted)
    })

    /** Marks an unanswered record expired, so a later answer cannot revive it. */
    const expire = (row: Row, at: number) =>
      Effect.gen(function* () {
        yield* db
          .update(ExtensionApprovalTable)
          .set({ status: "expired", time_updated: at })
          .where(and(eq(ExtensionApprovalTable.id, row.id), eq(ExtensionApprovalTable.status, "pending")))
          .run()
          .pipe(Effect.orDie)
        yield* audit({
          event: "approval.expired",
          actor: "system",
          outcome: "expired",
          operation: row.operation,
          kind: row.kind,
          target: row.target,
          projectID: row.project_id ?? undefined,
        })
        return yield* new Failure({
          code: "EXPIRED",
          message: "This approval expired before it was answered. Request it again.",
          approvalID: row.id,
        })
      })

    const decide = Effect.fn("ExtensionApproval.decide")(function* (input: DecideInput) {
      const by = input.by.trim()
      if (!by) return yield* new Failure({ code: "FORBIDDEN", message: "An approval must name the caller who answered it." })
      const at = Date.now()
      const current = yield* read(input.id)
      if (!current) return yield* new Failure({ code: "NOT_FOUND", message: "This approval no longer exists.", approvalID: input.id })
      if (current.status !== "pending")
        return yield* new Failure({
          code: "NOT_APPROVED",
          message: `This approval was already ${current.status}.`,
          approvalID: input.id,
        })
      if (current.expires_at <= at) return yield* expire(current, at)

      const updated = yield* db
        .update(ExtensionApprovalTable)
        .set({
          status: input.decision === "approve" ? "approved" : "denied",
          decided_by: by,
          decided_at: at,
          ...(input.reason === undefined ? {} : { reason: sanitize(input.reason) }),
          time_updated: at,
        })
        .where(
          and(
            eq(ExtensionApprovalTable.id, input.id),
            eq(ExtensionApprovalTable.status, "pending"),
            gt(ExtensionApprovalTable.expires_at, at),
          ),
        )
        .returning()
        .get()
        .pipe(Effect.orDie)
      // The record was answered or expired between the read and the write; report that state instead.
      if (!updated) {
        const latest = yield* read(input.id)
        if (!latest) return yield* new Failure({ code: "NOT_FOUND", message: "This approval no longer exists.", approvalID: input.id })
        if (latest.status === "pending" && latest.expires_at <= at) return yield* expire(latest, at)
        return yield* new Failure({
          code: 'NOT_APPROVED',
          message: `This approval was already ${latest.status}.`,
          approvalID: input.id,
        })
      }
      yield* audit({
        event: input.decision === "approve" ? "approval.granted" : "approval.denied",
        actor: by,
        outcome: updated.status,
        operation: updated.operation,
        kind: updated.kind,
        target: updated.target,
        projectID: updated.project_id ?? undefined,
        ...(input.reason === undefined ? {} : { detail: input.reason }),
      })
      return view(updated)
    })

    const cancel = Effect.fn("ExtensionApproval.cancel")(function* (input: { readonly id: string; readonly by: string }) {
      const at = Date.now()
      const updated = yield* db
        .update(ExtensionApprovalTable)
        .set({ status: "cancelled", time_updated: at })
        .where(and(eq(ExtensionApprovalTable.id, input.id), eq(ExtensionApprovalTable.status, "pending")))
        .returning()
        .get()
        .pipe(Effect.orDie)
      if (!updated) {
        const latest = yield* read(input.id)
        if (!latest) return yield* new Failure({ code: "NOT_FOUND", message: "This approval no longer exists.", approvalID: input.id })
        return yield* new Failure({
          code: latest.status === "expired" ? "EXPIRED" : "NOT_APPROVED",
          message: `This approval was already ${latest.status}.`,
          approvalID: input.id,
        })
      }
      yield* audit({
        event: "approval.cancelled",
        actor: input.by,
        outcome: "cancelled",
        operation: updated.operation,
        kind: updated.kind,
        target: updated.target,
        projectID: updated.project_id ?? undefined,
      })
      return view(updated)
    })

    /**
     * Spends the approval for exactly this operation. The comparison and the write are one
     * statement, so two concurrent installations cannot both spend the same record, and the
     * permission that was approved cannot be used for a request that has since changed.
     */
    const consume = Effect.fn("ExtensionApproval.consume")(function* (input: ConsumeInput) {
      const at = Date.now()
      const current = yield* read(input.id)
      if (!current) return yield* new Failure({ code: "NOT_FOUND", message: "This operation has no approval. Request one.", approvalID: input.id })
      if (current.status === "consumed")
        return yield* new Failure({ code: "CONSUMED", message: "This approval was already used.", approvalID: input.id })
      if (current.status === "pending" || current.status === "denied" || current.status === "cancelled" || current.status === "expired")
        return yield* new Failure({
          code: current.status === "expired" ? "EXPIRED" : "NOT_APPROVED",
          message: `This operation is not approved (the approval is ${current.status}).`,
          approvalID: input.id,
        })
      if (current.status === "approved" && current.expires_at <= at) {
        yield* expire({ ...current, status: "approved" }, at)
      }
      if (current.scope.type === "project" && current.scope.projectID !== input.projectID)
        return yield* new Failure({
          code: "PROJECT_MISMATCH",
          message: "This approval was issued for another project.",
          approvalID: input.id,
        })
      const expected = fingerprint(input.request)
      if (current.fingerprint !== expected)
        return yield* new Failure({
          code: "CHANGED",
          message: "The operation changed after it was approved. Review it and request a new approval.",
          approvalID: input.id,
        })

      const updated = yield* db
        .update(ExtensionApprovalTable)
        .set({ status: "consumed", consumed_at: at, time_updated: at })
        .where(
          and(
            eq(ExtensionApprovalTable.id, input.id),
            eq(ExtensionApprovalTable.status, "approved"),
            isNull(ExtensionApprovalTable.consumed_at),
            gt(ExtensionApprovalTable.expires_at, at),
            eq(ExtensionApprovalTable.fingerprint, expected),
          ),
        )
        .returning()
        .get()
        .pipe(Effect.orDie)
      if (!updated)
        return yield* new Failure({
          code: "CONSUMED",
          message: "This approval was already used or expired.",
          approvalID: input.id,
        })
      yield* audit({
        event: "approval.consumed",
        actor: input.actor,
        outcome: "consumed",
        operation: updated.operation,
        kind: updated.kind,
        target: updated.target,
        projectID: input.projectID ?? updated.project_id ?? undefined,
      })
      return view(updated)
    })

    const get = Effect.fnUntraced(function* (id: string) {
      const row = yield* read(id)
      return row ? view(row) : undefined
    })

    const list = Effect.fnUntraced(function* (input?: { readonly status?: Approval.Status; readonly limit?: number }) {
      const limit = Math.min(Math.max(input?.limit ?? pageDefault, 1), pageMax)
      const rows = yield* db
        .select()
        .from(ExtensionApprovalTable)
        .where(input?.status === undefined ? undefined : eq(ExtensionApprovalTable.status, input.status))
        .orderBy(desc(ExtensionApprovalTable.requested_at))
        .limit(limit)
        .all()
        .pipe(Effect.orDie)
      return rows.map(view)
    })

    const approved = Effect.fn("ExtensionApproval.approved")(function* () {
      const rows = yield* db
        .selectDistinct({ source: ExtensionApprovalTable.source })
        .from(ExtensionApprovalTable)
        .where(and(eq(ExtensionApprovalTable.kind, "plugin"), eq(ExtensionApprovalTable.status, "consumed")))
        .all()
        .pipe(Effect.orDie)
      return new Set(rows.map((row) => row.source))
    })

    const events = Effect.fnUntraced(function* (limit?: number) {
      const rows = yield* db
        .select()
        .from(ExtensionAuditTable)
        .orderBy(desc(ExtensionAuditTable.time_created))
        .limit(Math.min(Math.max(limit ?? pageDefault, 1), pageMax))
        .all()
        .pipe(Effect.orDie)
      return rows.map(
        (row): Approval.AuditEvent => ({
          id: row.id,
          event: row.event,
          ...(row.operation === null ? {} : { operation: row.operation }),
          ...(row.kind === null ? {} : { kind: row.kind }),
          ...(row.target === null ? {} : { target: row.target }),
          ...(row.project_id === null ? {} : { projectID: row.project_id }),
          actor: row.actor,
          outcome: row.outcome,
          ...(row.detail === null ? {} : { detail: row.detail }),
          at: row.time_created,
        }),
      )
    })

    return Service.of({ submit, decide, cancel, consume, get, list, approved, audit, events })
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [Database.node] })
