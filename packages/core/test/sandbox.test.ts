import { describe, expect } from "bun:test"
import { sql } from "drizzle-orm"
import { Effect, Layer } from "effect"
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
import { Sandbox } from "@openbots/core/sandbox"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { SessionTable } from "@openbots/core/session/sql"
import { SessionStore } from "@openbots/core/session/store"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { location } from "./fixture/location"
import { testEffect } from "./lib/effect"

const agentID = Agent.ID.make("test")
const sessionID = Session.ID.make("ses_test")
const projectID = Project.ID.global
const otherProjectID = Project.ID.make("prj_other")

const build = (directory: string) =>
  AppNodeBuilder.build(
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
        Layer.succeed(Location.Service, Location.Service.of(location({ directory: AbsolutePath.make(directory) }))),
      ),
    ],
  )

const it = testEffect(build("/project"))

/** A project and session that permission assertions can resolve, plus the agent's own rules. */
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
        id: sessionID,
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
    const agents = yield* Agent.Service
    yield* agents.transform((editor) =>
      editor.update(agentID, (agent) => {
        agent.permissions = [...rules]
      }),
    )
  })
}

const allowWrite = [
  { action: "write", resource: "*", effect: "allow" },
  { action: "edit", resource: "*", effect: "allow" },
  { action: "read", resource: "*", effect: "allow" },
  { action: "shell", resource: "*", effect: "allow" },
] satisfies Permission.Ruleset

/** Runs one scenario with its project, session and agent rules prepared first. */
function scenario<A, E, R>(rules: Permission.Ruleset, body: Effect.Effect<A, E, R>) {
  return setup(rules).pipe(Effect.andThen(body))
}

const evaluate = (input: Partial<Sandbox.Request> = {}) =>
  Effect.gen(function* () {
    const sandbox = yield* Sandbox.Service
    return yield* sandbox.evaluate({
      projectID,
      sessionID,
      action: "write",
      resources: ["src/index.ts"],
      ...input,
    })
  })

const policy = (input: Partial<Sandbox.Settings> = {}) =>
  Effect.gen(function* () {
    const sandbox = yield* Sandbox.Service
    return yield* sandbox.set({ projectID, settings: { mode: "standard", capabilities: {}, ...input } })
  })

const assertWrite = (resource = "src/index.ts") =>
  Effect.gen(function* () {
    const permission = yield* Permission.Service
    return yield* permission.ask({
      sessionID,
      agent: agentID,
      action: "write",
      resources: [resource],
    })
  })

describe("sandbox policy", () => {
  it.effect("keeps the ordinary behavior of a project that never stored a policy", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        const sandbox = yield* Sandbox.Service
        const stored = yield* sandbox.get(projectID)
        expect(stored.mode).toBe("standard")
        expect(stored.revision).toBe(1)
        expect(stored.capabilities).toEqual({})
        expect((yield* evaluate()).effect).toBe("allow")
      }),
    ),
  )

  it.effect("stores a policy at a new revision and bumps it only when the policy changes", () =>
    scenario(
      [],
      Effect.gen(function* () {
        const sandbox = yield* Sandbox.Service
        const first = yield* sandbox.set({ projectID, settings: { mode: "read-only", capabilities: {} } })
        expect(first.revision).toBe(2)
        const same = yield* sandbox.set({ projectID, settings: { mode: "read-only", capabilities: {} } })
        expect(same.revision).toBe(2)
        const changed = yield* sandbox.set({
          projectID,
          settings: { mode: "read-only", capabilities: { "filesystem.read": "deny" } },
          expectedRevision: 2,
        })
        expect(changed.revision).toBe(3)
      }),
    ),
  )

  it.effect("refuses a write based on a policy revision the project has moved past", () =>
    scenario(
      [],
      Effect.gen(function* () {
        const sandbox = yield* Sandbox.Service
        // A no-op save keeps revision 1, so the stored change is what moves the project to 2.
        expect((yield* sandbox.set({ projectID, settings: { mode: "standard", capabilities: {} } })).revision).toBe(1)
        yield* sandbox.set({ projectID, settings: { mode: "read-only", capabilities: {} } })
        const result = yield* Effect.exit(
          sandbox.set({ projectID, settings: { mode: "standard", capabilities: {} }, expectedRevision: 1 }),
        )
        expect(result._tag).toBe("Failure")
      }),
    ),
  )

  it.effect("refuses a policy that names a capability this build does not have", () =>
    scenario(
      [],
      Effect.gen(function* () {
        const sandbox = yield* Sandbox.Service
        const capabilities = { "network.teleport": "allow" } as unknown as Sandbox.Settings["capabilities"]
        const result = yield* Effect.exit(
          sandbox.set({ projectID, settings: { mode: "standard", capabilities } }),
        )
        expect(result._tag).toBe("Failure")
      }),
    ),
  )

  it.effect("falls back to the restrictive mode when a stored mode cannot be read", () =>
    scenario(
      [],
      Effect.gen(function* () {
        const { db } = yield* Database.Service
        const sandbox = yield* Sandbox.Service
        yield* db
          .run(
            sql`INSERT INTO sandbox_policy (project_id, mode, capabilities, revision, time_created, time_updated)
                VALUES (${otherProjectID}, 'bogus', '{}', 9, ${Date.now()}, ${Date.now()})`,
          )
          .pipe(Effect.orDie)
        const stored = yield* sandbox.get(otherProjectID)
        expect(stored.mode).toBe("read-only")
        expect(stored.revision).toBe(9)
      }),
    ),
  )

  it.effect("refuses a capability whose policy is unreadable and says why", () =>
    scenario(
      [],
      Effect.gen(function* () {
        const { db } = yield* Database.Service
        yield* db
          .run(
            sql`INSERT INTO sandbox_policy (project_id, mode, capabilities, revision, time_created, time_updated)
                VALUES (${otherProjectID}, 'standard', '{"not":"an answer"}', 9, ${Date.now()}, ${Date.now()})`,
          )
          .pipe(Effect.orDie)
        const decision = yield* evaluate({ projectID: otherProjectID })
        expect(decision).toMatchObject({ effect: "deny", reason: "invalid_policy", enforcement: "policy" })
      }),
    ),
  )
})

describe("read-only mode", () => {
  it.effect("allows reads and refuses writes", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        yield* policy({ mode: "read-only" })
        expect((yield* evaluate({ action: "read", resources: ["README.md"] })).effect).toBe("allow")
        expect(yield* evaluate()).toMatchObject({
          effect: "deny",
          reason: "mode_denied",
          capability: "filesystem.write",
        })
      }),
    ),
  )

  it.effect("refuses a shell that deletes files, naming the missing confinement", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        yield* policy({ mode: "read-only" })
        const decision = yield* evaluate({
          action: "shell",
          resources: ["rm -rf dist"],
          metadata: { command: "rm -rf dist", workdir: "/project" },
        })
        expect(decision).toMatchObject({
          effect: "deny",
          reason: "isolation_unsupported",
          enforcement: "unavailable",
        })
      }),
    ),
  )

  it.effect("keeps public network access available", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        yield* policy({ mode: "read-only" })
        expect((yield* evaluate({ action: "webfetch", resources: ["https://example.com"] })).effect).toBe("allow")
      }),
    ),
  )

  it.effect("cannot be lifted by an allow-all project approval mode", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        const approvals = yield* ProjectApproval.Service
        yield* approvals.set({ projectID, settings: { mode: "allow", categories: {} } })
        yield* policy({ mode: "read-only" })
        expect((yield* assertWrite()).effect).toBe("deny")
      }),
    ),
  )

  it.effect("cannot be lifted by a saved always-allow rule", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        const saved = yield* PermissionSaved.Service
        yield* saved.add({ projectID, action: "write", resources: ["*"] })
        yield* policy({ mode: "read-only" })
        expect((yield* assertWrite()).effect).toBe("deny")
        expect((yield* assertWrite("src/other.ts")).effect).toBe("deny")
      }),
    ),
  )

  it.effect("records a blocked decision with its capability and no command text", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        const audit = yield* PermissionAudit.Service
        const permission = yield* Permission.Service
        yield* policy({ mode: "read-only" })
        yield* permission
          .assert({
            sessionID,
            agent: agentID,
            action: "shell",
            resources: ["rm -rf secret-dir"],
            metadata: { command: "rm -rf secret-dir", workdir: "/project" },
          })
          .pipe(Effect.exit)
        const rows = yield* audit.list({ projectID })
        const blocked = rows.find((row) => row.decision === "blocked")
        expect(blocked).toBeDefined()
        expect(blocked?.capability).toBe("shell.execute")
        expect(JSON.stringify(rows)).not.toContain("secret-dir")
      }),
    ),
  )
})

describe("elevated mode", () => {
  const shell = {
    action: "shell",
    resources: ["npm run build"],
    metadata: { command: "npm run build", workdir: "/project" },
  } as const

  it.effect("asks for a denied capability instead of refusing it outright", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        yield* policy({ mode: "elevated", capabilities: { "shell.execute": "deny" } })
        expect(yield* evaluate(shell)).toMatchObject({
          effect: "ask",
          elevation: true,
          reason: "elevation_required",
        })
      }),
    ),
  )

  it.effect("runs the capability while the grant is held and refuses it once it expires", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        const sandbox = yield* Sandbox.Service
        yield* policy({ mode: "elevated", capabilities: { "shell.execute": "deny" } })
        yield* sandbox.grant({ projectID, sessionID, capability: "shell.execute" })
        expect((yield* evaluate(shell)).effect).toBe("allow")
        yield* sandbox.grant({ projectID, sessionID, capability: "shell.execute", ttlMs: 0 })
        expect((yield* evaluate(shell)).effect).toBe("ask")
      }),
    ),
  )

  it.effect("does not hand a granted capability to another session", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        const sandbox = yield* Sandbox.Service
        yield* policy({ mode: "elevated", capabilities: { "shell.execute": "deny" } })
        yield* sandbox.grant({ projectID, sessionID, capability: "shell.execute" })
        const child = yield* evaluate({ ...shell, sessionID: Session.ID.make("ses_child") })
        expect(child.effect).toBe("ask")
        expect(yield* sandbox.elevations({ projectID, sessionID: Session.ID.make("ses_child") })).toEqual([])
      }),
    ),
  )

  it.effect("drops every grant when the grant is revoked or the policy changes", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        const sandbox = yield* Sandbox.Service
        yield* policy({ mode: "elevated", capabilities: { "shell.execute": "deny" } })
        yield* sandbox.grant({ projectID, sessionID, capability: "shell.execute" })
        expect((yield* sandbox.elevations({ projectID, sessionID })).length).toBe(1)
        yield* sandbox.revoke({ projectID, sessionID, capability: "shell.execute" })
        expect((yield* evaluate(shell)).effect).toBe("ask")
        yield* sandbox.grant({ projectID, sessionID, capability: "shell.execute" })
        yield* policy({ mode: "elevated", capabilities: { "shell.execute": "ask" } })
        expect((yield* sandbox.elevations({ projectID, sessionID })).length).toBe(0)
      }),
    ),
  )

  it.effect("keeps a project's policy away from another project", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        yield* policy({ mode: "read-only" })
        expect((yield* evaluate({ projectID: otherProjectID })).effect).toBe("allow")
      }),
    ),
  )
})

describe("scope and fail-closed behavior", () => {
  it.effect("refuses a protected operation that names no resource", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        expect(yield* evaluate({ resources: [] })).toMatchObject({ effect: "deny", reason: "missing_scope" })
      }),
    ),
  )

  it.effect("accepts an operation that declares itself scope-free", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        expect((yield* evaluate({ action: "webfetch", resources: [], resourceFree: true })).effect).toBe("allow")
      }),
    ),
  )

  it.effect("leaves operations it cannot classify to the permission rules", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        expect((yield* evaluate({ action: "todowrite", resources: [] })).effect).toBe("allow")
      }),
    ),
  )

  it.effect("reports the platform driver as having no operating-system isolation", () =>
    scenario(
      [],
      Effect.gen(function* () {
        const sandbox = yield* Sandbox.Service
        const probe = yield* sandbox.probe()
        expect(probe.filesystem).toBe("unavailable")
        expect(probe.process).toBe("unavailable")
        expect(probe.network).toBe("unavailable")
      }),
    ),
  )
})

describe("agent and concurrency", () => {
  // The floor is project-scoped, so no agent identity carries its own permission to reach past it.
  // A nested agent runs with its own ruleset and its own session; neither is consulted here beyond
  // naming the request, which is what keeps a subagent from widening what its parent could do.
  it.effect("keeps a nested agent from using its own identity to reach a denied capability", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        yield* policy({ mode: "read-only" })
        expect(yield* evaluate({ agent: Agent.ID.make("sub"), action: "write", resources: ["src/index.ts"] })).toMatchObject(
          { effect: "deny", reason: "mode_denied" },
        )
      }),
    ),
  )

  it.effect("judges concurrent agents independently", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        yield* policy({ mode: "read-only" })
        const results = yield* Effect.forEach(
          [
            { action: "read", resources: ["src/index.ts"], agent: Agent.ID.make("first") },
            { action: "write", resources: ["src/index.ts"], agent: Agent.ID.make("second") },
            { action: "read", resources: ["src/other.ts"], agent: Agent.ID.make("third") },
            { action: "write", resources: ["src/other.ts"], agent: Agent.ID.make("fourth") },
          ],
          (input) => evaluate(input),
          { concurrency: "unbounded" },
        )
        expect(results.map((result) => result.effect)).toEqual(["allow", "deny", "allow", "deny"])
      }),
    ),
  )
})

describe("permission integration", () => {
  it.effect("still runs an allowed operation under the default policy", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        expect((yield* assertWrite()).effect).toBe("allow")
      }),
    ),
  )

  it.effect("asks before a capability the stored policy asks about, even when a rule allows it", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        yield* policy({ capabilities: { "filesystem.write": "ask" } })
        expect((yield* assertWrite()).effect).toBe("ask")
      }),
    ),
  )

  it.effect("offers an elevation prompt in elevated mode and records the request", () =>
    scenario(
      allowWrite,
      Effect.gen(function* () {
        const audit = yield* PermissionAudit.Service
        const permission = yield* Permission.Service
        yield* policy({ mode: "elevated", capabilities: { "shell.execute": "deny" } })
        const result = yield* permission.ask({
          sessionID,
          agent: agentID,
          action: "shell",
          resources: ["npm run build"],
          metadata: { command: "npm run build", workdir: "/project" },
        })
        expect(result.effect).toBe("ask")
        const rows = yield* audit.list({ projectID })
        expect(
          rows.some((row) => row.decision === "approval_required" && row.capability === "shell.execute"),
        ).toBe(true)
      }),
    ),
  )
})
