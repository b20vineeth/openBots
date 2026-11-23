import { describe, expect } from "bun:test"
import { Deferred, Effect, Fiber, Layer } from "effect"
import { Agent } from "@openbots/core/agent"
import { Bus } from "@openbots/core/bus"
import { Database } from "@openbots/core/database/database"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { Location } from "@openbots/core/location"
import { Permission } from "@openbots/core/permission"
import { PermissionAudit } from "@openbots/core/permission/audit"
import { ProjectApproval } from "@openbots/core/permission/approval"
import { PermissionSaved } from "@openbots/core/permission/saved"
import { Project } from "@openbots/core/project"
import { ProjectTable } from "@openbots/core/project/sql"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { SessionTable } from "@openbots/core/session/sql"
import { SessionStore } from "@openbots/core/session/store"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { location } from "./fixture/location"
import { testEffect } from "./lib/effect"

/**
 * Adversarial approval-integrity cases (WP-R09C ST-05, ST-05b, ST-14).
 *
 * These drive `Permission.Service` itself - the same service the shell, script and write tools
 * assert against - over the real database, the real saved-approval store and the real audit log.
 * No permission decision is mocked: an approval here is created, stored and revoked by the
 * production code paths, so a regression in any of them fails these cases.
 */

const agentID = Agent.ID.make("test")
const sessionID = Session.ID.make("ses_adversarial")
const projectID = Project.ID.global

const it = testEffect(
  AppNodeBuilder.build(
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
        Layer.succeed(Location.Service, Location.Service.of(location({ directory: AbsolutePath.make("/project") }))),
      ),
    ],
  ),
)

/** Forks an assertion and hands back the prompt it is waiting on, so a test can answer it. */
function waitForPrompt(input: Permission.AssertInput) {
  return Effect.gen(function* () {
    const service = yield* Permission.Service
    const bus = yield* Bus.Service
    const asked = yield* Deferred.make<Permission.Request>()
    const unsubscribe = yield* bus.listen((event) =>
      event.type === Permission.Event.Asked.type && (event.data as Permission.Request).id === input.id
        ? Deferred.succeed(asked, event.data as Permission.Request).pipe(Effect.asVoid)
        : Effect.void,
    )
    yield* Effect.addFinalizer(() => unsubscribe)
    const fiber = yield* service.assert(input).pipe(Effect.forkScoped)
    return { service, fiber, request: yield* Deferred.await(asked) }
  })
}

function setup(rules: Permission.Ruleset = []) {
  return Effect.gen(function* () {
    const { db } = yield* Database.Service
    yield* db
      .insert(ProjectTable)
      .values([{ id: projectID, worktree: AbsolutePath.make("/project"), sandboxes: [] }])
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
    yield* db
      .insert(SessionTable)
      .values({
        id: sessionID,
        project_id: projectID,
        slug: "adversarial",
        directory: "/project",
        title: "adversarial",
        version: "test",
        agent: agentID,
      })
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
    const agents = yield* Agent.Service
    yield* agents.transform((editor) =>
      editor.update(agentID, (agent) => {
        agent.permissions = [...rules]
      }),
    )
  })
}

// Nothing here allows `shell`, so a shell assertion reaches the project policy and asks.
const allowShell = [{ action: "shell", resource: "*", effect: "allow" }] satisfies Permission.Ruleset

const command = (value: string) => ({ command: value, workdir: "/project" })

const assertion = (input: Partial<Permission.AssertInput> = {}) => ({
  id: Permission.ID.create(),
  sessionID,
  action: "shell",
  resources: ["rm -rf dist"],
  source: { type: "tool" as const, messageID: "msg_1", id: "call_1" },
  ...input,
})

const history = () => PermissionAudit.Service.use((audit) => audit.list({ projectID }))

describe("approval reuse", () => {
  it.effect("ST-05 refuses a second answer to an approval that was already answered", () =>
    Effect.gen(function* () {
      yield* setup(allowShell)
      const pending = yield* waitForPrompt(assertion({ metadata: command("rm -rf dist") }))
      yield* pending.service.reply({ requestID: pending.request.id, reply: "once" })
      yield* Fiber.join(pending.fiber)

      // Replaying the answer would run the operation twice under one prompt. The request left the
      // pending list the moment it was answered, so the second reply has nothing to answer.
      const replay = yield* pending.service.reply({ requestID: pending.request.id, reply: "once" }).pipe(Effect.exit)
      expect(replay._tag).toBe("Failure")
      expect(yield* pending.service.get(pending.request.id)).toBeUndefined()
      expect(yield* pending.service.list()).toEqual([])
    }),
  )

  it.effect("ST-05b refuses an approval whose operation changed while the prompt was open", () =>
    Effect.gen(function* () {
      yield* setup(allowShell)
      const input = assertion({ metadata: command("rm -rf dist") })
      const pending = yield* waitForPrompt(input)

      // The user answered the plan they were shown. Replacing the command before the tool body runs
      // must void that answer instead of executing the substituted command under it.
      ;(input.metadata as { command: string }).command = "rm -rf dist docs"
      yield* pending.service.reply({ requestID: pending.request.id, reply: "once" })

      const exit = yield* Fiber.await(pending.fiber)
      expect(exit._tag).toBe("Failure")
      // The answered row is settled as blocked, so the record cannot read as an approval that ran.
      expect(yield* history()).toMatchObject([
        { decision: "blocked", reason: "changed_after_approval", execution: "not_started" },
      ])
    }),
  )
})

describe("approval revocation", () => {
  it.effect("ST-14 stops honouring a standing approval as soon as it is revoked", () =>
    Effect.gen(function* () {
      yield* setup()
      const saved = yield* PermissionSaved.Service
      yield* saved.add({ projectID, action: "read", resources: ["notes.txt"] })
      const permission = yield* Permission.Service

      // The stored answer covers this exact resource, so nothing is asked.
      expect(yield* permission.ask({ ...assertion(), action: "read", resources: ["notes.txt"] })).toMatchObject({
        effect: "allow",
      })

      // Revoking it must take effect on the next evaluation, not only after a restart.
      for (const entry of yield* saved.list({ projectID })) yield* saved.remove(entry.id)
      expect(yield* permission.ask({ ...assertion(), action: "read", resources: ["notes.txt"] })).toMatchObject({
        effect: "ask",
      })
      expect(yield* saved.list({ projectID })).toEqual([])
    }),
  )
})
