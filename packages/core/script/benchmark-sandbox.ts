#!/usr/bin/env bun

import { Effect, Layer } from "effect"
import { Agent } from "../src/agent.js"
import { Bus } from "../src/bus.js"
import { Database } from "../src/database/database.js"
import { AppNodeBuilder } from "../src/effect/app-node-builder.js"
import { Location } from "../src/location.js"
import { Permission } from "../src/permission.js"
import { PermissionAudit } from "../src/permission/audit.js"
import { ProjectApproval } from "../src/permission/approval.js"
import { PermissionSaved } from "../src/permission/saved.js"
import { Project } from "../src/project.js"
import { ProjectTable } from "../src/project/sql.js"
import { Sandbox } from "../src/sandbox.js"
import { SandboxCapability } from "../src/sandbox/capability.js"
import { SandboxPolicy } from "../src/sandbox/policy.js"
import { AbsolutePath } from "../src/schema.js"
import { Session } from "../src/session.js"
import { SessionTable } from "../src/session/sql.js"
import { SessionStore } from "../src/session/store.js"
import { LayerNode } from "@openbots/util/effect/layer-node"

const iterations = Number(process.env.ITERATIONS ?? 20_000)
const projectID = Project.ID.global
const sessionID = Session.ID.make("ses_bench")
const agentID = Agent.ID.make("bench")
const directory = AbsolutePath.make("/bench")

const graph = AppNodeBuilder.build(
  LayerNode.group([
    Database.node,
    Bus.node,
    SessionStore.node,
    PermissionSaved.node,
    ProjectApproval.node,
    PermissionAudit.node,
    Sandbox.node,
    Agent.node,
    Permission.node,
  ]),
  [
    Location.node.replace(
      Layer.succeed(
        Location.Service,
        Location.Service.of({
          directory,
          workspaceID: undefined,
          project: { id: projectID, directory, canonical: directory },
          vcs: undefined,
        }),
      ),
    ),
  ],
)

const program = Effect.gen(function* () {
  const { db } = yield* Database.Service
  yield* db
    .insert(ProjectTable)
    .values({ id: projectID, worktree: directory, sandboxes: [] })
    .onConflictDoNothing()
    .run()
    .pipe(Effect.orDie)
  yield* db
    .insert(SessionTable)
    .values({
      id: sessionID,
      project_id: projectID,
      slug: "bench",
      directory: "/bench",
      title: "bench",
      version: "test",
      agent: agentID,
    })
    .onConflictDoNothing()
    .run()
    .pipe(Effect.orDie)
  const sandbox = yield* Sandbox.Service
  const permission = yield* Permission.Service
  const agents = yield* Agent.Service
  yield* agents.transform((editor) =>
    editor.update(agentID, (agent) => {
      agent.permissions = [
        { action: "read", resource: "*", effect: "allow" },
        { action: "write", resource: "*", effect: "allow" },
      ]
    }),
  )

  const requests = Array.from({ length: iterations }, () => ({
    projectID,
    sessionID,
    action: "write",
    resources: ["src/index.ts"],
  }))

  // Prime the policy cache so the loop measures evaluation, not the first read.
  yield* sandbox.evaluate(requests[0]!)

  const before = process.memoryUsage().heapUsed
  const started = Bun.nanoseconds()
  yield* Effect.forEach(requests, (request) => sandbox.evaluate(request), { concurrency: "unbounded", discard: true })
  const elapsed = Bun.nanoseconds() - started
  const heap = process.memoryUsage().heapUsed - before

  // The same operation through the whole permission path, which is what a tool call pays.
  const permissionStarted = Bun.nanoseconds()
  yield* Effect.forEach(requests, (request) => permission.assert({ ...request, agent: agentID }), {
    concurrency: "unbounded",
    discard: true,
  })
  const permissionElapsed = Bun.nanoseconds() - permissionStarted

  // The decision itself, without Effect scheduling, so this number describes the work OB-40B added
  // rather than the cost of the fiber that carries it.
  const probe = yield* sandbox.probe()
  const stored = yield* sandbox.get(projectID)
  const pureStarted = Bun.nanoseconds()
  for (let index = 0; index < iterations; index++) {
    const capabilities = SandboxCapability.classify({ action: "write", resources: ["src/index.ts"] })
    for (const capability of capabilities)
      SandboxPolicy.resolve({ policy: stored, capability, granted: false, probe })
  }
  const pureElapsed = Bun.nanoseconds() - pureStarted

  console.log(`iterations            ${iterations}`)
  console.log(`policy decision       ${(pureElapsed / iterations).toFixed(1)} ns/op (no scheduling)`)
  console.log(`sandbox evaluate      ${(elapsed / iterations).toFixed(1)} ns/op`)
  console.log(`permission.assert     ${(permissionElapsed / iterations).toFixed(1)} ns/op`)
  console.log(`retained heap delta   ${(heap / 1024 / 1024).toFixed(1)} MiB`)
  console.log(`rss                   ${(process.memoryUsage().rss / 1024 / 1024).toFixed(1)} MiB`)
})

await Effect.runPromise(program.pipe(Effect.scoped, Effect.provide(graph)))
