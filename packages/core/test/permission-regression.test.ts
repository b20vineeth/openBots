import { describe, expect } from "bun:test"
import { Deferred, Effect, Fiber, Layer, type Exit } from "effect"
import { Agent } from "@openbots/core/agent"
import { Database } from "@openbots/core/database/database"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Bus } from "@openbots/core/bus"
import { Location } from "@openbots/core/location"
import { Permission } from "@openbots/core/permission"
import { PermissionAudit } from "@openbots/core/permission/audit"
import { PermissionSaved } from "@openbots/core/permission/saved"
import { Project } from "@openbots/core/project"
import { ProjectTable } from "@openbots/core/project/sql"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { SessionTable } from "@openbots/core/session/sql"
import { SessionStore } from "@openbots/core/session/store"
import { Global } from "@openbots/util/global"
import { location } from "./fixture/location"
import { testEffect } from "./lib/effect"

const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([
      Database.node,
      Bus.node,
      SessionStore.node,
      PermissionSaved.node,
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

const projectID = Project.ID.global
const agentID = Agent.ID.make("test")

function setup(rules: Permission.Ruleset = []) {
  return Effect.gen(function* () {
    const { db } = yield* Database.Service
    yield* db
      .insert(ProjectTable)
      .values({ id: projectID, worktree: AbsolutePath.make("/project"), sandboxes: [] })
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
    yield* db
      .insert(SessionTable)
      .values({
        id: Session.ID.make("ses_test"),
        project_id: projectID,
        slug: "test",
        directory: "/project",
        title: "test",
        version: "test",
        agent: agentID,
      })
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
    yield* setAgentRules(rules)
  })
}

function addSession(input: { id: string; permission?: Permission.Ruleset; agent?: Agent.ID }) {
  return Effect.gen(function* () {
    const { db } = yield* Database.Service
    yield* db
      .insert(SessionTable)
      .values({
        id: Session.ID.make(input.id),
        project_id: projectID,
        slug: input.id,
        directory: "/project",
        title: input.id,
        version: "test",
        agent: input.agent ?? agentID,
        permission: input.permission,
      })
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
  })
}

function setAgentRules(rules: Permission.Ruleset) {
  return Effect.gen(function* () {
    const agents = yield* Agent.Service
    yield* agents.transform((editor) =>
      editor.update(agentID, (agent) => {
        agent.permissions = [...rules]
      }),
    )
  })
}

function setAgent(id: Agent.ID, rules: Permission.Ruleset) {
  return Effect.gen(function* () {
    const agents = yield* Agent.Service
    yield* agents.transform((editor) =>
      editor.update(id, (agent) => {
        agent.permissions = [...rules]
      }),
    )
  })
}

function assertion(input: Partial<Permission.AssertInput> = {}) {
  return {
    id: Permission.ID.create("per_test"),
    sessionID: Session.ID.make("ses_test"),
    action: "read",
    resources: ["src/index.ts"],
    ...input,
  } satisfies Permission.AssertInput
}

function waitForRequest(input: Partial<Permission.AssertInput> = {}) {
  return Effect.gen(function* () {
    const value = assertion(input)
    const service = yield* Permission.Service
    const bus = yield* Bus.Service
    const asked = yield* Deferred.make<Permission.Request>()
    const unsubscribe = yield* bus.listen((event) => {
      if (event.type !== Permission.Event.Asked.type) return Effect.void
      const request = event.data as Permission.Request
      return request.id === value.id ? Deferred.succeed(asked, request).pipe(Effect.asVoid) : Effect.void
    })
    yield* Effect.addFinalizer(() => unsubscribe)
    const fiber = yield* service.assert(value).pipe(Effect.forkScoped)
    const request = yield* Deferred.await(asked)
    return { service, fiber, request }
  })
}

/** Asserts a specific error reached the caller, whether typed (Fail) or tunnelled (Die). */
const failsWith = (exit: Exit.Exit<unknown, unknown>, predicate: (error: unknown) => boolean) =>
  exit._tag === "Failure" &&
  exit.cause.reasons.some((reason) =>
    reason._tag === "Die" ? predicate(reason.defect) : reason._tag === "Fail" ? predicate(reason.error) : false,
  )

describe("permission decisions", () => {
  it.effect("does not treat a read approval as authorization to edit", () =>
    Effect.gen(function* () {
      yield* setup([{ action: "read", resource: "src/*", effect: "allow" }])
      const service = yield* Permission.Service
      expect(yield* service.ask(assertion())).toEqual({ id: Permission.ID.create("per_test"), effect: "allow" })
      expect(yield* service.ask(assertion({ id: Permission.ID.create("per_edit"), action: "edit" }))).toEqual({
        id: Permission.ID.create("per_edit"),
        effect: "ask",
      })
      expect((yield* service.list()).map((request) => request.action)).toEqual(["edit"])
    }),
  )

  it.effect("keeps saved approvals out of projects they were not granted to", () =>
    Effect.gen(function* () {
      yield* setup()
      const saved = yield* PermissionSaved.Service
      const service = yield* Permission.Service
      const { db } = yield* Database.Service
      yield* db
        .insert(ProjectTable)
        .values({ id: Project.ID.make("prj_other"), worktree: AbsolutePath.make("/other"), sandboxes: [] })
        .onConflictDoNothing()
        .run()
        .pipe(Effect.orDie)
      yield* saved.add({ projectID: Project.ID.make("prj_other"), action: "read", resources: ["src/*"] })
      expect(yield* service.ask(assertion())).toEqual({ id: Permission.ID.create("per_test"), effect: "ask" })
      yield* saved.add({ projectID, action: "read", resources: ["src/*"] })
      expect(yield* service.ask(assertion({ id: Permission.ID.create("per_project") }))).toEqual({
        id: Permission.ID.create("per_project"),
        effect: "allow",
      })
    }),
  )

  it.effect("does not leak session rules into another session", () =>
    Effect.gen(function* () {
      yield* setup()
      yield* addSession({ id: "ses_restricted", permission: [{ action: "read", resource: "secret/*", effect: "deny" }] })
      const service = yield* Permission.Service
      yield* setAgentRules([{ action: "read", resource: "*", effect: "allow" }])
      expect(yield* service.ask(assertion({ resources: ["secret/key"] }))).toEqual({
        id: Permission.ID.create("per_test"),
        effect: "allow",
      })
      expect(
        yield* service.ask(
          assertion({
            id: Permission.ID.create("per_restricted"),
            sessionID: Session.ID.make("ses_restricted"),
            resources: ["secret/key"],
          }),
        ),
      ).toEqual({ id: Permission.ID.create("per_restricted"), effect: "deny" })
      expect(yield* service.list()).toEqual([])
    }),
  )

  it.effect("fails closed for a session that does not exist", () =>
    Effect.gen(function* () {
      yield* setup([{ action: "read", resource: "*", effect: "allow" }])
      const service = yield* Permission.Service
      expect(
        yield* service.ask(assertion({ sessionID: Session.ID.make("ses_missing") })).pipe(Effect.flip),
      ).toMatchObject({ _tag: "Session.NotFoundError" })
      expect(yield* service.list()).toEqual([])
    }),
  )

  it.effect("declines and denies every request after shutdown", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      yield* service.close
      expect(yield* service.ask(assertion())).toMatchObject({ effect: "deny" })
      expect(yield* service.list()).toEqual([])
      const exit = yield* Effect.exit(service.assert(assertion({ id: Permission.ID.create("per_after") })))
      expect(failsWith(exit, (error) => error instanceof Permission.DeclinedError)).toBe(true)
    }),
  )

  it.effect("dies instead of approving a duplicate pending request id", () =>
    Effect.gen(function* () {
      yield* setup()
      const pending = yield* waitForRequest()
      const exit = yield* Effect.exit(pending.service.ask(assertion()))
      expect(exit._tag).toBe("Failure")
      expect(failsWith(exit, (error) => String(error).includes("Duplicate pending permission ID"))).toBe(true)
      // The first request still owns the id and nothing was granted implicitly.
      expect((yield* pending.service.list()).map((request) => request.id)).toEqual([Permission.ID.create("per_test")])
      yield* pending.service.reply({ requestID: pending.request.id, reply: "once" })
      yield* Fiber.join(pending.fiber)
      expect(yield* pending.service.list()).toEqual([])
    }),
  )

  it.effect("does not carry a pending approval across a rule change", () =>
    Effect.gen(function* () {
      yield* setup()
      const pending = yield* waitForRequest()
      // The rules changed while the prompt was on screen, so the answer approves a decision the project
      // no longer makes: the operation is re-evaluated after the reply and blocked, not executed.
      yield* setAgentRules([{ action: "read", resource: "src/*", effect: "deny" }])
      yield* pending.service.reply({ requestID: pending.request.id, reply: "once" })
      const exit = yield* Fiber.await(pending.fiber)
      expect(failsWith(exit, (error) => error instanceof Permission.BlockedError)).toBe(true)
      expect(yield* pending.service.ask(assertion({ id: Permission.ID.create("per_next") }))).toEqual({
        id: Permission.ID.create("per_next"),
        effect: "deny",
      })
      expect(yield* pending.service.list()).toEqual([])
    }),
  )

  it.effect("does not reuse a saved approval for another spelling or prefix (R-2)", () =>
    Effect.gen(function* () {
      yield* setup()
      const saved = yield* PermissionSaved.Service
      const service = yield* Permission.Service
      yield* saved.add({ projectID, action: "read", resources: ["src/index.ts"] })
      expect(yield* service.ask(assertion({ id: Permission.ID.create("per_exact") }))).toEqual({
        id: Permission.ID.create("per_exact"),
        effect: "allow",
      })
      for (const [index, resource] of ["src/index.tsx", "src/./index.ts", "src/sub/../index.ts"].entries()) {
        expect(yield* service.ask(assertion({ id: Permission.ID.create(`per_spelling_${index}`), resources: [resource] }))).toEqual(
          { id: Permission.ID.create(`per_spelling_${index}`), effect: "ask" },
        )
      }
      expect((yield* service.list()).map((request) => request.resources)).toEqual([
        ["src/index.tsx"],
        ["src/./index.ts"],
        ["src/sub/../index.ts"],
      ])
    }),
  )

  // P0-1: approvals saved before this fix record the checkout above the requested directory, which
  // is usually the home directory. Such a row cannot widen access even though it is still stored.
  it.effect("ignores a stored whole-home external grant (P0-1)", () =>
    Effect.gen(function* () {
      yield* setup()
      const saved = yield* PermissionSaved.Service
      const service = yield* Permission.Service
      const home = String(Global.Path.home).replaceAll("\\", "/")
      yield* saved.add({ projectID, action: "external_directory", resources: [`${home}/*`] })

      const result = yield* service.ask(
        assertion({
          id: Permission.ID.create("per_overbroad"),
          action: "external_directory",
          resources: [`${home}/secret.txt`],
          save: [`${home}/*`],
        }),
      )

      expect(result).toEqual({ id: Permission.ID.create("per_overbroad"), effect: "ask" })
    }),
  )

  // OB-40B closes DEF-WP17-02-1: an assertion that named no resources used to be vacuously
  // allowed, so a protected operation with an empty scope reached everything. The sandbox refuses
  // it now, and an operation that genuinely takes no resource has to say so with `scope:
  // "resource-free"` instead of relying on an empty list.
  it.effect("refuses an assertion that names no resources (DEF-WP17-02-1)", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      expect(yield* service.ask(assertion({ resources: [] }))).toEqual({
        id: Permission.ID.create("per_test"),
        effect: "deny",
      })
      expect(yield* service.list()).toEqual([])
    }),
  )
})

describe("subagent authorization", () => {
  it.effect("blocks dispatch for an agent that forbids the subagent action", () =>
    Effect.gen(function* () {
      yield* setup([
        { action: "subagent", resource: "general", effect: "allow" },
        { action: "subagent", resource: "*", effect: "deny" },
      ])
      yield* setAgent(Agent.ID.make("general"), [{ action: "read", resource: "*", effect: "allow" }])
      yield* addSession({ id: "ses_child", agent: Agent.ID.make("general") })
      const service = yield* Permission.Service
      // The subagent tool asserts the requesting agent's own rules before creating a child session.
      const exit = yield* Effect.exit(
        service.assert(assertion({ action: "subagent", resources: ["general"], save: ["general"] })),
      )
      expect(failsWith(exit, (error) => error instanceof Permission.BlockedError)).toBe(true)
      // The child agent's own rules still govern the child session; nothing is inherited.
      yield* setAgentRules([{ action: "edit", resource: "*", effect: "allow" }])
      yield* setAgent(Agent.ID.make("general"), [
        { action: "read", resource: "*", effect: "allow" },
        { action: "edit", resource: "*", effect: "deny" },
      ])
      const childExit = yield* Effect.exit(
        service.assert(
          assertion({
            action: "edit",
            resources: ["src/index.ts"],
            sessionID: Session.ID.make("ses_child"),
            agent: Agent.ID.make("general"),
          }),
        ),
      )
      expect(failsWith(childExit, (error) => error instanceof Permission.BlockedError)).toBe(true)
      expect(yield* service.list()).toEqual([])
    }),
  )
})

describe("approval lifecycle", () => {
  it.effect("resolves only the request named in the reply", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      const target = yield* waitForRequest({ id: Permission.ID.create("per_target") })
      const other = yield* waitForRequest({ id: Permission.ID.create("per_other"), resources: ["src/other.ts"] })
      yield* target.service.reply({ requestID: target.request.id, reply: "once" })
      yield* Fiber.join(target.fiber)
      expect(yield* service.get(Permission.ID.create("per_other"))).toBeDefined()
      expect((yield* service.list()).map((request) => request.id)).toEqual([Permission.ID.create("per_other")])
      yield* service.reply({ requestID: other.request.id, reply: "once" })
      yield* Fiber.join(other.fiber)
      expect(yield* service.list()).toEqual([])
    }),
  )

  it.effect("does not replay a once approval for a later call", () =>
    Effect.gen(function* () {
      yield* setup()
      const first = yield* waitForRequest()
      yield* first.service.reply({ requestID: first.request.id, reply: "once" })
      yield* Fiber.join(first.fiber)
      expect(yield* first.service.ask(assertion({ id: Permission.ID.create("per_second") }))).toEqual({
        id: Permission.ID.create("per_second"),
        effect: "ask",
      })
      expect((yield* first.service.list()).map((request) => request.id)).toEqual([Permission.ID.create("per_second")])
    }),
  )

  it.effect("does not approve a new request by replaying a stale id (R-12)", () =>
    Effect.gen(function* () {
      yield* setup()
      const first = yield* waitForRequest()
      yield* first.service.reply({ requestID: first.request.id, reply: "once" })
      yield* Fiber.join(first.fiber)
      const next = yield* first.service.ask(assertion({ id: Permission.ID.create("per_next") }))
      expect(next).toEqual({ id: Permission.ID.create("per_next"), effect: "ask" })
      expect(
        yield* first.service.reply({ requestID: Permission.ID.create("per_test"), reply: "always" }).pipe(Effect.flip),
      ).toMatchObject({ _tag: "Permission.NotFoundError" })
      const saved = yield* PermissionSaved.Service
      expect(yield* saved.list({ projectID })).toEqual([])
      expect(yield* first.service.get(Permission.ID.create("per_next"))).toBeDefined()
      yield* first.service.reply({ requestID: Permission.ID.create("per_next"), reply: "reject" })
    }),
  )

  it.effect("rejects a reply for an unknown request without granting anything", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      const pending = yield* waitForRequest()
      expect(
        yield* service.reply({ requestID: Permission.ID.create("per_forged"), reply: "once" }).pipe(Effect.flip),
      ).toMatchObject({ _tag: "Permission.NotFoundError", requestID: Permission.ID.create("per_forged") })
      expect(yield* service.get(Permission.ID.create("per_test"))).toBeDefined()
      expect((yield* service.list()).map((request) => request.id)).toEqual([Permission.ID.create("per_test")])
      yield* service.reply({ requestID: pending.request.id, reply: "reject" })
      expect((yield* Effect.exit(Fiber.join(pending.fiber)))._tag).toBe("Failure")
    }),
  )

  it.effect("saves exactly the approved resources and no other target", () =>
    Effect.gen(function* () {
      yield* setup()
      const approved = yield* waitForRequest({ save: ["src/index.ts"] })
      yield* approved.service.reply({ requestID: approved.request.id, reply: "always" })
      yield* Fiber.join(approved.fiber)
      const saved = yield* PermissionSaved.Service
      expect((yield* saved.list({ projectID })).map((item) => [item.action, item.resource])).toEqual([
        ["read", "src/index.ts"],
      ])
      expect(yield* approved.service.ask(assertion({ id: Permission.ID.create("per_same") }))).toEqual({
        id: Permission.ID.create("per_same"),
        effect: "allow",
      })
      expect(
        yield* approved.service.ask(assertion({ id: Permission.ID.create("per_other"), resources: ["src/other.ts"] })),
      ).toEqual({ id: Permission.ID.create("per_other"), effect: "ask" })
    }),
  )

  it.effect("keeps concurrent session requests isolated", () =>
    Effect.gen(function* () {
      yield* setup()
      yield* addSession({ id: "ses_second" })
      const first = yield* waitForRequest({ id: Permission.ID.create("per_first") })
      const second = yield* waitForRequest({
        id: Permission.ID.create("per_second"),
        sessionID: Session.ID.make("ses_second"),
      })
      yield* first.service.reply({ requestID: first.request.id, reply: "reject" })
      expect((yield* Effect.exit(Fiber.join(first.fiber)))._tag).toBe("Failure")
      expect(yield* second.service.get(Permission.ID.create("per_second"))).toBeDefined()
      expect((yield* second.service.list()).map((request) => request.id)).toEqual([Permission.ID.create("per_second")])
      yield* second.service.reply({ requestID: second.request.id, reply: "once" })
      yield* Fiber.join(second.fiber)
    }),
  )

  it.effect("declines with feedback without saving an approval", () =>
    Effect.gen(function* () {
      yield* setup()
      const pending = yield* waitForRequest({ save: ["src/*"] })
      yield* pending.service.reply({ requestID: pending.request.id, reply: "reject", message: "use the config file" })
      const exit = yield* Effect.exit(Fiber.join(pending.fiber))
      expect(failsWith(exit, (error) => error instanceof Permission.CorrectedError)).toBe(true)
      const saved = yield* PermissionSaved.Service
      expect(yield* saved.list({ projectID })).toEqual([])
      expect(yield* pending.service.list()).toEqual([])
      expect(yield* pending.service.ask(assertion({ id: Permission.ID.create("per_again") }))).toEqual({
        id: Permission.ID.create("per_again"),
        effect: "ask",
      })
    }),
  )

  it.effect("rejects every pending request in the session when one is rejected", () =>
    Effect.gen(function* () {
      yield* setup()
      const first = yield* waitForRequest({ id: Permission.ID.create("per_first") })
      const second = yield* waitForRequest({ id: Permission.ID.create("per_second"), resources: ["src/second.ts"] })
      yield* first.service.reply({ requestID: second.request.id, reply: "reject" })
      expect((yield* Effect.exit(Fiber.join(first.fiber)))._tag).toBe("Failure")
      expect((yield* Effect.exit(Fiber.join(second.fiber)))._tag).toBe("Failure")
      expect(yield* second.service.list()).toEqual([])
    }),
  )

  it.effect("terminalizes a pending approval when its execution is cancelled", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      const bus = yield* Bus.Service
      const answered: string[] = []
      const unsubscribe = yield* bus.listen((event) =>
        event.type === Permission.Event.Replied.type
          ? Effect.sync(() => answered.push((event.data as { requestID: string }).requestID))
          : Effect.void,
      )
      yield* Effect.addFinalizer(() => unsubscribe)
      const pending = yield* waitForRequest()
      expect(yield* service.list()).toEqual([pending.request])

      yield* Fiber.interrupt(pending.fiber)

      // Every client removes a prompt when the backend reports it answered. A request that is only
      // dropped from the pending list leaves the card visible and keeps the conversation blocked,
      // so the next execution in that session cannot start.
      expect(answered).toEqual([pending.request.id])
      expect(yield* service.list()).toEqual([])
      expect(yield* service.forSession(pending.request.sessionID)).toEqual([])
      // The audit trail ends the decision it recorded when it asked, instead of leaving the row at
      // `approval_required` for a prompt nobody can answer any more.
      const audit = yield* PermissionAudit.Service
      expect(yield* audit.list({ projectID })).toMatchObject([
        { requestID: pending.request.id, decision: "cancelled", reason: "approval_cancelled" },
      ])
    }),
  )

  it.effect("refuses an approval that arrives after its execution was cancelled", () =>
    Effect.gen(function* () {
      yield* setup()
      const pending = yield* waitForRequest({ save: ["src/index.ts"] })
      yield* Fiber.interrupt(pending.fiber)

      // The cancelled execution is gone, so its approval has nothing left to launch and can never
      // become a standing rule.
      expect(
        yield* pending.service.reply({ requestID: pending.request.id, reply: "always" }).pipe(Effect.flip),
      ).toMatchObject({ _tag: "Permission.NotFoundError" })
      const saved = yield* PermissionSaved.Service
      expect(yield* saved.list({ projectID })).toEqual([])
    }),
  )

  it.effect("answers one approval submission only once", () =>
    Effect.gen(function* () {
      yield* setup()
      const pending = yield* waitForRequest()
      yield* pending.service.reply({ requestID: pending.request.id, reply: "once" })
      // The approved operation runs exactly once, which this join proves.
      yield* Fiber.join(pending.fiber)
      // A duplicated submission is the same answer twice: the second finds nothing to answer and
      // reports it, instead of resolving a second execution.
      expect(
        yield* pending.service.reply({ requestID: pending.request.id, reply: "once" }).pipe(Effect.flip),
      ).toMatchObject({ _tag: "Permission.NotFoundError" })
      expect(yield* pending.service.list()).toEqual([])
    }),
  )

  it.effect("asks and answers a new approval after a cancellation", () =>
    Effect.gen(function* () {
      yield* setup()
      const first = yield* waitForRequest()
      yield* Fiber.interrupt(first.fiber)

      // The next execution in the same session asks on its own, is answerable, and leaves nothing
      // pending behind: a cancellation cannot poison the session's approval state.
      const second = yield* waitForRequest({
        id: Permission.ID.create("per_next"),
        resources: ["src/next.ts"],
      })
      expect((yield* first.service.list()).map((request) => request.id)).toEqual([Permission.ID.create("per_next")])
      yield* second.service.reply({ requestID: second.request.id, reply: "once" })
      yield* Fiber.join(second.fiber)
      expect(yield* first.service.list()).toEqual([])
    }),
  )
})
