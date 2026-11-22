import { describe, expect, test } from "bun:test"
import { Deferred, Effect, Fiber, Layer } from "effect"
import { Agent } from "@openbots/core/agent"
import { Bus } from "@openbots/core/bus"
import { Database } from "@openbots/core/database/database"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { Location } from "@openbots/core/location"
import { Permission } from "@openbots/core/permission"
import { RiskAssessment } from "@openbots/core/permission/risk"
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

const shell = (command: string) =>
  RiskAssessment.assess({
    action: "shell",
    resources: ["shell"],
    metadata: { command },
    directory: "/project",
  })

const script = (source: string) =>
  RiskAssessment.assess({
    action: "shell",
    resources: ["script:abc"],
    metadata: {
      kind: "script_execute",
      command: source,
      script: { language: "python", scriptHash: "abc", runtime: "python.exe" },
    },
    directory: "/project",
  })

describe("RiskAssessment", () => {
  test("rates git commands by what they do, not by the tool name", () => {
    expect(shell("git status").level).toBe("low")
    expect(shell("git diff --stat").level).toBe("low")
    expect(shell("git fetch origin").level).toBe("medium")
    expect(shell("git commit -m 'work'").level).toBe("medium")
    expect(shell("git push origin main").level).toBe("high")
    expect(shell("git reset --hard HEAD~1").level).toBe("high")
  })

  test("rates the irreversible spellings as critical", () => {
    expect(shell("git push --force origin main").level).toBe("critical")
    expect(shell("git push -f origin main").level).toBe("critical")
    expect(shell("git clean -fdx").level).toBe("critical")
    expect(shell("rm -rf build").level).toBe("critical")
  })

  test("takes the worst operation in a chained command", () =>
    expect(shell("git status && git push --force origin main").level).toBe("critical"))

  test("treats deployment as high and destroying a deployment as critical", () => {
    expect(shell("kubectl apply -f deploy.yaml").level).toBe("high")
    expect(shell("terraform apply -auto-approve").level).toBe("high")
    expect(shell("kubectl delete deployment api").level).toBe("critical")
    expect(shell("terraform destroy -auto-approve").level).toBe("critical")
  })

  test("escalates work that reaches outside the project", () => {
    const outside = RiskAssessment.assess({
      action: "edit",
      resources: ["/elsewhere/other-project/.env"],
      directory: "/project",
    })
    expect(outside.level).toBe("critical")
    expect(outside.reasons.join(" ")).toContain("outside this project")
  })

  test("rates an operation it cannot inspect as high instead of trusting it", () => {
    const blind = RiskAssessment.assess({ action: "shell", resources: ["shell"], directory: "/project" })
    expect(blind.level).toBe("high")
    expect(blind.reasons.join(" ")).toContain("cannot be inspected")
  })

  test("treats script source as code, never as a low-risk command beginning with import", () => {
    // A first word of `import` must not turn a deletion into an ordinary shell line.
    expect(script("import csv\nprint(len(rows))").level).toBe("high")
    expect(script("import shutil; shutil.rmtree('build')").level).not.toBe("low")
    expect(script("import shutil; shutil.rmtree('build')").level).toBe("high")
    expect(script("from pathlib import Path\nPath.home().joinpath('.ssh/id_rsa').read_text()").level).toBe("critical")
  })

  test("never permits a standing approval for a script", () => {
    expect(RiskAssessment.permitsPermanent(script("print('hello')").level)).toBe(false)
  })

  test("keeps an ordinary operation low", () =>
    expect(RiskAssessment.assess({ action: "read", resources: ["src/index.ts"] }).level).toBe("low"))

  test("only permits a standing approval below high", () => {
    expect(RiskAssessment.permitsPermanent("low")).toBe(true)
    expect(RiskAssessment.permitsPermanent("medium")).toBe(true)
    expect(RiskAssessment.permitsPermanent("high")).toBe(false)
    expect(RiskAssessment.permitsPermanent("critical")).toBe(false)
  })

  test("fails closed when a request carries no readable risk", () => {
    expect(RiskAssessment.ofRequest({})).toBe("critical")
    expect(RiskAssessment.ofRequest({ metadata: { risk: "severe" } })).toBe("critical")
    expect(RiskAssessment.ofRequest({ metadata: { risk: "medium" } })).toBe("medium")
  })
})

const current = Layer.succeed(
  Location.Service,
  Location.Service.of(location({ directory: AbsolutePath.make("/project") })),
)
const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([Database.node, Bus.node, SessionStore.node, PermissionSaved.node, Agent.node, Permission.node]),
    [Location.node.replace(current)],
  ),
)

function setup(rules: Permission.Ruleset) {
  return Effect.gen(function* () {
    const { db } = yield* Database.Service
    yield* db
      .insert(ProjectTable)
      .values({ id: Project.ID.global, worktree: AbsolutePath.make("/project"), sandboxes: [] })
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
    yield* db
      .insert(SessionTable)
      .values({
        id: Session.ID.make("ses_risk"),
        project_id: Project.ID.global,
        slug: "risk",
        directory: "/project",
        title: "risk",
        version: "test",
        agent: Agent.ID.make("test"),
      })
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
    const agents = yield* Agent.Service
    yield* agents.transform((editor) =>
      editor.update(Agent.ID.make("test"), (agent) => {
        agent.permissions = [...rules]
      }),
    )
  })
}

const input = (command: string) =>
  ({
    id: Permission.ID.create("per_risk"),
    sessionID: Session.ID.make("ses_risk"),
    action: "shell",
    resources: ["shell"],
    save: ["shell"],
    metadata: { command },
  }) satisfies Permission.AssertInput

/** Asks, waits for the prompt the backend published, and returns it with the blocked assertion. */
function prompt(command: string) {
  return Effect.gen(function* () {
    const value = input(command)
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
    return { service, fiber, request, value }
  })
}

describe("Risk enforcement", () => {
  it.effect("answers a high-risk operation once and stores no rule", () =>
    Effect.gen(function* () {
      yield* setup([{ action: "shell", resource: "*", effect: "ask" }])
      const saved = yield* PermissionSaved.Service
      const first = yield* prompt("git push origin main")
      expect(first.request.metadata?.risk).toBe("high")

      yield* first.service.reply({ requestID: first.request.id, reply: "always", sessionID: first.value.sessionID })
      yield* Fiber.join(first.fiber)

      // "Always" was downgraded to this one request: nothing standing was written.
      expect(yield* saved.list({ projectID: Project.ID.global })).toEqual([])
      expect((yield* first.service.ask(first.value)).effect).toBe("ask")
    }),
  )

  it.effect("stores a rule for a routine operation the user approved", () =>
    Effect.gen(function* () {
      yield* setup([{ action: "shell", resource: "*", effect: "ask" }])
      const saved = yield* PermissionSaved.Service
      const first = yield* prompt("git status")
      expect(first.request.metadata?.risk).toBe("low")

      yield* first.service.reply({ requestID: first.request.id, reply: "always", sessionID: first.value.sessionID })
      yield* Fiber.join(first.fiber)

      expect(yield* saved.list({ projectID: Project.ID.global })).not.toEqual([])
      // The stored rule covers the identical request, so it no longer prompts.
      expect((yield* first.service.ask(first.value)).effect).toBe("allow")
    }),
  )
})
