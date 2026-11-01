#!/usr/bin/env bun

/**
 * Measures the permission pipeline on the real services over an in-memory database.
 *
 * Every scenario reports per-operation milliseconds so a change can be compared against a
 * captured baseline. Nothing here weakens or skips a check: each sample runs the production
 * evaluation, classification, approval creation, or audit write.
 *
 * Run from packages/core: `bun run script/benchmark-permission.ts`.
 */

import { Effect, Layer } from "effect"
import { AppNodeBuilder } from "../src/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Agent } from "../src/agent"
import { Bus } from "../src/bus"
import { Database } from "../src/database/database"
import { Location } from "../src/location"
import { Project } from "../src/project"
import { ProjectTable } from "../src/project/sql"
import { Permission } from "../src/permission"
import { ProjectApproval } from "../src/permission/approval"
import { PermissionAudit } from "../src/permission/audit"
import { CriticalAction } from "../src/permission/critical"
import { PermissionSaved } from "../src/permission/saved"
import { AbsolutePath } from "../src/schema"
import { Session } from "../src/session"
import { SessionTable } from "../src/session/sql"
import { SessionStore } from "../src/session/store"

const churnIndex = process.argv.indexOf("--churn")
/** How many approvals to create and answer while watching the heap. */
const churnCount = churnIndex === -1 ? 200 : Number(process.argv[churnIndex + 1])

const directory = "/bench"
const agentID = Agent.ID.make("bench")
const sessionID = Session.ID.make("ses_bench")
const projectID = Project.ID.global

const layer = AppNodeBuilder.build(
  LayerNode.group([
    Database.node,
    Bus.node,
    SessionStore.node,
    PermissionSaved.node,
    ProjectApproval.node,
    PermissionAudit.node,
    Agent.node,
    Permission.node,
  ]),
  [
    Location.node.replace(
      Layer.succeed(
        Location.Service,
        Location.Service.of({
          directory: AbsolutePath.make(directory),
          project: { id: projectID, directory: AbsolutePath.make(directory), canonical: AbsolutePath.make(directory) },
          workspaceID: undefined,
          vcs: undefined,
        }),
      ),
    ),
  ],
)

const setup = Effect.gen(function* () {
  const { db } = yield* Database.Service
  yield* db
    .insert(ProjectTable)
    .values({ id: projectID, worktree: AbsolutePath.make(directory), sandboxes: [] })
    .onConflictDoNothing()
    .run()
    .pipe(Effect.orDie)
  yield* db
    .insert(SessionTable)
    .values({
      id: sessionID,
      project_id: projectID,
      slug: "bench",
      directory,
      title: "bench",
      version: "test",
      agent: agentID,
    })
    .onConflictDoNothing()
    .run()
    .pipe(Effect.orDie)
  const agents = yield* Agent.Service
  yield* agents.transform((editor) =>
    editor.update(agentID, (agent) => {
      // Only the project policy may raise a prompt for these commands.
      agent.permissions = [{ action: "shell", resource: "*", effect: "allow" }]
    }),
  )
})

const measure = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const start = performance.now()
    yield* effect
    return performance.now() - start
  })

const percentile = (sorted: ReadonlyArray<number>, value: number) =>
  sorted[Math.min(Math.ceil(sorted.length * value) - 1, sorted.length - 1)] ?? 0

const stats = (samples: ReadonlyArray<number>) => {
  const sorted = samples.toSorted((left, right) => left - right)
  const mean = samples.reduce((total, sample) => total + sample, 0) / samples.length
  return {
    mean: Number(mean.toFixed(3)),
    p50: Number(percentile(sorted, 0.5).toFixed(3)),
    p95: Number(percentile(sorted, 0.95).toFixed(3)),
    max: Number((sorted.at(-1) ?? 0).toFixed(3)),
  }
}

const run = <A, E, R>(name: string, count: number, effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const samples = yield* Effect.forEach(Array.from({ length: count }, (_, index) => index), () =>
      measure(effect),
    )
    return { name, count, ms: stats(samples) }
  })

/** A fresh request per sample, because a prompt and an approval are identified by their request. */
const fresh = <A, E, R>(make: () => Effect.Effect<A, E, R>) => Effect.suspend(make)

const command = (value: string) => ({ command: value, workdir: directory })

const assertion = (input: Partial<Permission.AssertInput> = {}) => ({
  id: Permission.ID.create(),
  sessionID,
  action: "shell",
  resources: ["rm -rf dist"],
  metadata: command("rm -rf dist"),
  ...input,
})

const program = Effect.gen(function* () {
  yield* setup
  const approvals = yield* ProjectApproval.Service
  const permission = yield* Permission.Service
  const audit = yield* PermissionAudit.Service
  const saved = yield* PermissionSaved.Service
  const results: Array<{ name: string; count: number; ms: ReturnType<typeof stats> }> = []

  // Ask mode is the default; the agent rule allows the action, so only classification and the
  // project policy decide.
  results.push(yield* run("policy.get", 2000, approvals.get(projectID)))
  results.push(yield* run("classify.simple", 5000, Effect.sync(() => CriticalAction.classify(assertion()))))
  results.push(
    yield* run(
      "classify.readonly",
      5000,
      Effect.sync(() =>
        CriticalAction.classify(assertion({ resources: ["git status"], metadata: command("git status") })),
      ),
    ),
  )
  results.push(
    yield* run(
      "assert.readonly",
      1000,
      fresh(() =>
        permission.assert(
          assertion({ resources: ["git status"], metadata: command("git status"), id: Permission.ID.create() }),
        ),
      ),
    ),
  )
  results.push(
    yield* run(
      "assert.ask",
      200,
      fresh(() => permission.ask(assertion({ id: Permission.ID.create() }))),
    ),
  )

  yield* approvals.set({ projectID, settings: { mode: "allow", categories: {} } })
  results.push(
    yield* run(
      "assert.allow-critical",
      500,
      fresh(() => permission.assert(assertion({ id: Permission.ID.create() }))),
    ),
  )

  yield* approvals.set({
    projectID,
    settings: { mode: "custom", categories: { folder_delete: "deny" } },
  })
  results.push(
    yield* run(
      "assert.custom-deny",
      500,
      fresh(() => permission.assert(assertion({ id: Permission.ID.create() })).pipe(Effect.exit)),
    ),
  )

  yield* approvals.set({ projectID, settings: { mode: "ask", categories: {} } })

  const record = (index: number) =>
    audit.record({
      projectID,
      sessionID,
      action: "shell",
      category: "folder_delete",
      mode: "ask",
      decision: "approval_required",
      execution: "not_started",
      reason: "approval_requested",
      requestID: `per_bench_${index}`,
    })
  results.push(yield* run("audit.record", 2000, record(0)))

  // A bounded page read over a table that now holds thousands of rows.
  results.push(yield* run("audit.list", 200, audit.list({ projectID, limit: 25 })))

  // Saved "always" answers are read on every evaluation, so their cost has to be visible.
  yield* Effect.forEach(Array.from({ length: 200 }, (_, index) => index), (index) =>
    saved.add({ projectID, action: "shell", resources: [`bench-${index}`] }),
    { discard: true },
  )
  results.push(yield* run("saved.list", 1000, saved.list({ projectID })))
  results.push(
    yield* run(
      "assert.readonly.saved200",
      500,
      fresh(() =>
        permission.assert(
          assertion({ resources: ["git status"], metadata: command("git status"), id: Permission.ID.create() }),
        ),
      ),
    ),
  )

  yield* Effect.forEach(Array.from({ length: 1800 }, (_, index) => index), (index) =>
    saved.add({ projectID, action: "edit", resources: [`bench-edit-${index}`] }),
    { discard: true },
  )
  results.push(
    yield* run(
      "assert.readonly.saved2000",
      500,
      fresh(() =>
        permission.assert(
          assertion({ resources: ["git status"], metadata: command("git status"), id: Permission.ID.create() }),
        ),
      ),
    ),
  )

  // Approval churn: each prompt is answered, so nothing should stay pending afterwards.
  Bun.gc(true)
  const heapBefore = process.memoryUsage().heapUsed
  const churn = yield* run(
    "approval.reject",
    churnCount,
    fresh(() =>
      Effect.gen(function* () {
        const asked = yield* permission.ask(assertion({ id: Permission.ID.create() }))
        yield* permission.reply({ requestID: asked.id, reply: "reject" })
      }),
    ),
  )
  results.push(churn)
  const heapAfter = process.memoryUsage().heapUsed
  const pending = yield* permission.list()

  console.log(
    JSON.stringify(
      { heapBefore, heapAfter, heapDelta: heapAfter - heapBefore, pending: pending.length, results },
      null,
      2,
    ),
  )
}).pipe(Effect.scoped, Effect.provide(layer))

await Effect.runPromise(program)
