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

const agentID = Agent.ID.make("test")
const sessionID = Session.ID.make("ses_audit")
const otherProjectID = Project.ID.make("prj_other")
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

/** Forks an assertion and returns it with the prompt it is waiting on. */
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

/** The rules a test starts from: nothing allows `shell`, so the project policy is the only voice. */
function setup(rules: Permission.Ruleset = []) {
  return Effect.gen(function* () {
    const { db } = yield* Database.Service
    yield* db
      .insert(ProjectTable)
      .values([
        { id: projectID, worktree: AbsolutePath.make("/project"), sandboxes: [] },
        { id: otherProjectID, worktree: AbsolutePath.make("/other"), sandboxes: [] },
      ])
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
    yield* db
      .insert(SessionTable)
      .values({
        id: sessionID,
        project_id: projectID,
        slug: "audit",
        directory: "/project",
        title: "audit",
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

describe("audit of a critical action", () => {
  it.effect("records what the prompt asked for, before anyone answers", () =>
    Effect.gen(function* () {
      yield* setup(allowShell)
      const permission = yield* Permission.Service
      const asked = yield* permission.ask(assertion({ metadata: command("rm -rf dist") }))
      expect(asked.effect).toBe("ask")
      expect(yield* history()).toMatchObject([
        {
          decision: "approval_required",
          execution: "not_started",
          reason: "approval_requested",
          action: "shell",
          category: "folder_delete",
          mode: "ask",
          // A project with no stored policy is revision 1, so the decision names the policy it saw.
          policyRevision: 1,
          toolCallID: "call_1",
        },
      ])
    }),
  )

  it.effect("separates an approval from the execution that follows it", () =>
    Effect.gen(function* () {
      yield* setup(allowShell)
      const permission = yield* Permission.Service
      const asked = yield* permission.ask(assertion({ metadata: command("rm -rf dist") }))
      yield* permission.reply({ requestID: asked.id, reply: "once" })
      // Answering the prompt is not a success: nothing has run yet.
      expect(yield* history()).toMatchObject([
        { decision: "allowed", execution: "not_started", reason: "user_approved", policyRevision: 1 },
      ])
    }),
  )

  it.effect("records how the allowed call actually ended", () =>
    Effect.gen(function* () {
      yield* setup(allowShell)
      const audit = yield* PermissionAudit.Service
      yield* audit.record({
        projectID,
        sessionID,
        requestID: "per_x",
        toolCallID: "call_1",
        action: "shell",
        category: "folder_delete",
        mode: "ask",
        decision: "allowed",
        execution: "running",
        reason: "user_approved",
      })
      yield* audit.execution({ sessionID, toolCallID: "call_1", status: "failed" })
      expect(yield* history()).toMatchObject([{ decision: "allowed", execution: "failed" }])
    }),
  )

  it.effect("keeps a declined call as denied instead of failed", () =>
    Effect.gen(function* () {
      yield* setup(allowShell)
      const permission = yield* Permission.Service
      const asked = yield* permission.ask(assertion({ metadata: command("rm -rf dist") }))
      yield* permission.reply({ requestID: asked.id, reply: "reject" })
      yield* (yield* PermissionAudit.Service).execution({ sessionID, toolCallID: "call_1", status: "failed" })
      expect(yield* history()).toMatchObject([{ decision: "denied", execution: "not_started", reason: "user_denied" }])
    }),
  )

  it.effect("records a cancellation with its own reason", () =>
    Effect.gen(function* () {
      yield* setup(allowShell)
      const first = yield* Permission.Service
      yield* first.ask(assertion({ id: Permission.ID.create("per_cancel"), metadata: command("rm -rf dist") }))
      yield* first.close
      expect(yield* history()).toMatchObject([{ decision: "cancelled", reason: "approval_cancelled" }])
    }),
  )
})

describe("audit of a policy decision", () => {
  it.effect("records a project allowance without calling it a user approval", () =>
    Effect.gen(function* () {
      yield* setup(allowShell)
      const approvals = yield* ProjectApproval.Service
      yield* approvals.set({ projectID, settings: { mode: "allow", categories: {} } })
      const permission = yield* Permission.Service
      yield* permission.assert(assertion({ metadata: command("rm -rf dist") })).pipe(Effect.exit)
      expect(yield* history()).toMatchObject([
        {
          decision: "allowed",
          execution: "running",
          reason: "policy_allowed",
          mode: "allow",
          // The first stored change moves the project from its implied revision 1 to 2.
          policyRevision: 2,
          category: "folder_delete",
        },
      ])
    }),
  )

  it.effect("records a custom deny as blocked, with nothing started", () =>
    Effect.gen(function* () {
      yield* setup(allowShell)
      const approvals = yield* ProjectApproval.Service
      yield* approvals.set({ projectID, settings: { mode: "custom", categories: { folder_delete: "deny" } } })
      const permission = yield* Permission.Service
      expect((yield* permission.assert(assertion({ metadata: command("rm -rf dist") })).pipe(Effect.exit))._tag).toBe(
        "Failure",
      )
      expect(yield* history()).toMatchObject([
        {
          decision: "blocked",
          execution: "not_started",
          reason: "policy_denied",
          mode: "custom",
          policyRevision: 2,
        },
      ])
    }),
  )

  it.effect("records an explicit deny rule as such", () =>
    Effect.gen(function* () {
      yield* setup([{ action: "shell", resource: "*", effect: "deny" }])
      const permission = yield* Permission.Service
      yield* permission.assert(assertion({ metadata: command("rm -rf dist") })).pipe(Effect.exit)
      expect(yield* history()).toMatchObject([{ decision: "blocked", reason: "explicit_deny" }])
      // No project policy answered, so the record does not claim one did.
      expect((yield* history())[0]?.mode).toBeUndefined()
    }),
  )

  it.effect("records an approval that the policy turned against before it ran", () =>
    Effect.gen(function* () {
      yield* setup(allowShell)
      const pending = yield* waitForPrompt(assertion({ metadata: command("rm -rf dist") }))
      const approvals = yield* ProjectApproval.Service
      // The user answers while the project is changing its mind; the call must not run, and the
      // record has to say the policy refused it rather than that the user denied it.
      yield* approvals.set({ projectID, settings: { mode: "custom", categories: { folder_delete: "deny" } } })
      yield* pending.service.reply({ requestID: pending.request.id, reply: "once" })
      expect((yield* Fiber.await(pending.fiber))._tag).toBe("Failure")
      // The prompt was asked under revision 1 and refused by revision 2, and the record says so.
      expect(yield* history()).toMatchObject([
        {
          decision: "blocked",
          reason: "policy_changed",
          execution: "not_started",
          policyRevision: 2,
        },
      ])
    }),
  )
})

describe("audit storage", () => {
  it.effect("keeps one project's history out of another's", () =>
    Effect.gen(function* () {
      yield* setup(allowShell)
      const audit = yield* PermissionAudit.Service
      yield* audit.record({
        projectID: otherProjectID,
        sessionID,
        action: "shell",
        decision: "blocked",
        execution: "not_started",
        reason: "policy_denied",
      })
      expect(yield* history()).toEqual([])
      expect(yield* audit.list({ projectID: otherProjectID })).toHaveLength(1)
    }),
  )

  it.effect("bounds what one project keeps", () =>
    Effect.gen(function* () {
      yield* setup(allowShell)
      const audit = yield* PermissionAudit.Service
      for (let index = 0; index < PermissionAudit.retentionPerProject + 25; index++)
        yield* audit.record({
          projectID,
          sessionID,
          action: "shell",
          toolCallID: `call_${index}`,
          decision: "blocked",
          execution: "not_started",
          reason: "policy_denied",
        })
      const kept = yield* audit.list({ projectID, limit: 1 })
      expect((yield* audit.list({ projectID, limit: PermissionAudit.pageMax })).length).toBe(
        PermissionAudit.pageMax,
      )
      // The oldest rows are gone, so the newest call is still here and history stops growing.
      expect(kept[0]?.toolCallID).toBe(`call_${PermissionAudit.retentionPerProject + 24}`)
    }),
  )

  it.effect("pages backwards without repeating a record", () =>
    Effect.gen(function* () {
      yield* setup(allowShell)
      const audit = yield* PermissionAudit.Service
      for (let index = 0; index < 3; index++)
        yield* audit.record({
          projectID,
          sessionID,
          action: "shell",
          toolCallID: `call_${index}`,
          decision: "blocked",
          execution: "not_started",
          reason: "policy_denied",
        })
      const first = yield* audit.list({ projectID, limit: 2 })
      expect(first).toHaveLength(2)
      // Every row here is written in the same millisecond, so a timestamp alone would lose the third.
      const next = yield* audit.list({
        projectID,
        limit: 2,
        cursor: { time: first[1]!.time.created.epochMilliseconds, id: first[1]!.id },
      })
      expect(next).toHaveLength(1)
      expect(next[0]?.toolCallID).toBe("call_0")
    }),
  )

  it.effect("stores no command, path, or argument", () =>
    Effect.gen(function* () {
      yield* setup(allowShell)
      const secret = "rm -rf /home/user/private/secret-project"
      const permission = yield* Permission.Service
      yield* permission.ask(assertion({ resources: [secret], metadata: command(secret) }))
      const items = yield* history()
      expect(items).toHaveLength(1)
      const stored = JSON.stringify(items)
      expect(stored).not.toContain("private")
      expect(stored).not.toContain("secret-project")
      expect(stored).toContain("folder_delete")
    }),
  )

  it.effect("never turns a started call without a recorded outcome into a success", () =>
    Effect.gen(function* () {
      yield* setup(allowShell)
      const audit = yield* PermissionAudit.Service
      yield* audit.record({
        projectID,
        sessionID,
        toolCallID: "call_1",
        action: "shell",
        category: "folder_delete",
        mode: "allow",
        decision: "allowed",
        execution: "running",
        reason: "policy_allowed",
      })
      // A process that dies mid-call leaves the row here, where it reads as started-and-unrecorded
      // rather than as a completion nobody observed.
      expect(yield* history()).toMatchObject([{ decision: "allowed", execution: "running" }])
    }),
  )
})
