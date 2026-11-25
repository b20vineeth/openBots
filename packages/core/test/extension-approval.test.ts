import { describe, expect } from "bun:test"
import { Context, Effect, Exit, Layer } from "effect"
import { Database } from "@openbots/core/database/database"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { ExtensionApproval } from "@openbots/core/extension-repository/approval"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { testEffect } from "./lib/effect"

const it = testEffect(AppNodeBuilder.build(LayerNode.group([Database.node, ExtensionApproval.node])))

const projectA = "prj_a"
const projectB = "prj_b"

const request = (overrides: Partial<ExtensionApproval.Request> = {}): ExtensionApproval.Request => ({
  operation: "install",
  kind: "plugin",
  target: "demo-plugin",
  scope: { type: "global" },
  source: "demo-plugin",
  permissions: ["server"],
  dependencies: [],
  scripts: [],
  credentials: [],
  ...overrides,
})

/** Submits and answers one approval, returning both the record and the request it is bound to. */
const approved = (input: ExtensionApproval.Request = request()) =>
  Effect.gen(function* () {
    const approvals = yield* ExtensionApproval.Service
    const submitted = yield* approvals.submit({ request: input, requestedBy: "owner:test" })
    const decided = yield* approvals.decide({ id: submitted.id, by: "owner:test", decision: "approve" })
    return { approvals, id: decided.id, request: input }
  })

describe("extension approval lifecycle", () => {
  it.live("records a pending request that names the facts it is bound to", () =>
    Effect.gen(function* () {
      const approvals = yield* ExtensionApproval.Service
      const view = yield* approvals.submit({ request: request(), requestedBy: "owner:test" })
      expect(view.status).toBe("pending")
      expect(view.request.source).toBe("demo-plugin")
      expect(view.fingerprint).toMatch(/^[0-9a-f]{64}$/)
      expect(view.expiresAt).toBeGreaterThan(view.requestedAt)
    }),
  )

  it.live("is spent exactly once", () =>
    Effect.gen(function* () {
      const one = yield* approved()
      const spent = yield* one.approvals.consume({ id: one.id, request: one.request, actor: "owner:test" })
      expect(spent.status).toBe("consumed")

      const replay = yield* one.approvals.consume({ id: one.id, request: one.request, actor: "owner:test" }).pipe(Effect.flip)
      expect(replay.code).toBe("CONSUMED")
    }),
  )

  it.live("refuses a denied approval", () =>
    Effect.gen(function* () {
      const approvals = yield* ExtensionApproval.Service
      const submitted = yield* approvals.submit({ request: request(), requestedBy: "owner:test" })
      yield* approvals.decide({ id: submitted.id, by: "owner:test", decision: "deny", reason: "not now" })
      const denied = yield* approvals.consume({ id: submitted.id, request: request(), actor: "owner:test" }).pipe(Effect.flip)
      expect(denied.code).toBe("NOT_APPROVED")
    }),
  )

  it.live("expires an unanswered request and refuses a late answer", () =>
    Effect.gen(function* () {
      const approvals = yield* ExtensionApproval.Service
      const submitted = yield* approvals.submit({ request: request(), requestedBy: "owner:test", ttlMs: 0 })
      const late = yield* approvals.decide({ id: submitted.id, by: "owner:test", decision: "approve" }).pipe(Effect.flip)
      expect(late.code).toBe("EXPIRED")
      const current = yield* approvals.get(submitted.id)
      expect(current?.status).toBe("expired")
    }),
  )

  it.live("refuses a cancelled approval", () =>
    Effect.gen(function* () {
      const approvals = yield* ExtensionApproval.Service
      const submitted = yield* approvals.submit({ request: request(), requestedBy: "owner:test" })
      yield* approvals.cancel({ id: submitted.id, by: "owner:test" })
      const cancelled = yield* approvals.consume({ id: submitted.id, request: request(), actor: "owner:test" }).pipe(Effect.flip)
      expect(cancelled.code).toBe("NOT_APPROVED")
      const again = yield* approvals.decide({ id: submitted.id, by: "owner:test", decision: "approve" }).pipe(Effect.flip)
      expect(again.code).toBe("NOT_APPROVED")
    }),
  )

  it.live("requires a caller identity for the decision", () =>
    Effect.gen(function* () {
      const approvals = yield* ExtensionApproval.Service
      const submitted = yield* approvals.submit({ request: request(), requestedBy: "owner:test" })
      const anonymous = yield* approvals.decide({ id: submitted.id, by: "   ", decision: "approve" }).pipe(Effect.flip)
      expect(anonymous.code).toBe("FORBIDDEN")
    }),
  )

  it.live("binds an approval to its project", () =>
    Effect.gen(function* () {
      const scoped = request({ kind: "skill", operation: "install", scope: { type: "project", projectID: projectA } })
      const one = yield* approved(scoped)
      const wrongProject = yield* one.approvals
        .consume({ id: one.id, request: scoped, actor: "owner:test", projectID: projectB })
        .pipe(Effect.flip)
      expect(wrongProject.code).toBe("PROJECT_MISMATCH")
      const rightProject = yield* one.approvals.consume({
        id: one.id,
        request: scoped,
        actor: "owner:test",
        projectID: projectA,
      })
      expect(rightProject.status).toBe("consumed")
    }),
  )

  const changed: Array<[string, ExtensionApproval.Request]> = [
    ["source", request({ source: "https://example.com/other.git" })],
    ["version", request({ version: "2.0.0" })],
    ["commit", request({ commit: "b".repeat(40) })],
    ["permissions", request({ permissions: ["server", "extension.execute"] })],
    ["dependencies", request({ dependencies: ["left-pad"] })],
    ["target", request({ target: "other-plugin" })],
  ]

  for (const [name, mutated] of changed) {
    it.live(`refuses a request whose ${name} changed after approval`, () =>
      Effect.gen(function* () {
        const one = yield* approved()
        const refused = yield* one.approvals.consume({ id: one.id, request: mutated, actor: "owner:test" }).pipe(Effect.flip)
        expect(refused.code).toBe("CHANGED")
        // The approval is untouched, so the operation it really describes can still spend it once.
        const spent = yield* one.approvals.consume({ id: one.id, request: one.request, actor: "owner:test" })
        expect(spent.status).toBe("consumed")
      }),
    )
  }

  it.live("lets only one of two concurrent consumptions win", () =>
    Effect.gen(function* () {
      const one = yield* approved()
      const [first, second] = yield* Effect.all(
        [
          one.approvals.consume({ id: one.id, request: one.request, actor: "owner:test" }).pipe(Effect.exit),
          one.approvals.consume({ id: one.id, request: one.request, actor: "owner:test" }).pipe(Effect.exit),
        ],
        { concurrency: "unbounded" },
      )
      expect([first, second].filter(Exit.isSuccess)).toHaveLength(1)
      expect([first, second].filter(Exit.isFailure)).toHaveLength(1)
    }),
  )

  it.live("refuses an approval id it never issued", () =>
    Effect.gen(function* () {
      const approvals = yield* ExtensionApproval.Service
      const missing = yield* approvals
        .consume({ id: ExtensionApproval.ID.create(), request: request(), actor: "owner:test" })
        .pipe(Effect.flip)
      expect(missing.code).toBe("NOT_FOUND")
    }),
  )
})

describe("extension audit", () => {
  it.live("keeps evidence after the service is rebuilt over the same database", () =>
    Effect.gen(function* () {
      const one = yield* approved()
      yield* one.approvals.consume({ id: one.id, request: one.request, actor: "owner:test" })
      const db = yield* Database.Service
      const context = yield* Effect.scoped(
        Layer.build(
          ExtensionApproval.layer.pipe(Layer.provide(Layer.succeed(Database.Service, db))),
        ),
      )
      const restarted = Context.get(context, ExtensionApproval.Service)
      const events = yield* restarted.events(50)
      expect(events.map((event) => event.event)).toContain("approval.requested")
      expect(events.map((event) => event.event)).toContain("approval.granted")
      expect(events.map((event) => event.event)).toContain("approval.consumed")
    }),
  )

  it.live("never stores a secret-shaped detail", () =>
    Effect.gen(function* () {
      const approvals = yield* ExtensionApproval.Service
      yield* approvals.audit({
        event: "installation.failed",
        actor: "owner:test",
        outcome: "failed",
        detail: "token=super-secret-value password: hunter2",
      })
      const events = yield* approvals.events(1)
      expect(events[0]?.detail ?? "").not.toContain("super-secret-value")
      expect(events[0]?.detail ?? "").not.toContain("hunter2")
      expect(events[0]?.detail ?? "").toContain("[redacted]")
    }),
  )
})
