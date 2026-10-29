import { describe, expect } from "bun:test"
import { Effect, Layer } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Bus } from "@openbots/core/bus"
import { redact } from "@openbots/core/cli"
import { Database } from "@openbots/core/database/database"
import { Location } from "@openbots/core/location"
import { Project } from "@openbots/core/project"
import { ProjectTable } from "@openbots/core/project/sql"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { SessionTable } from "@openbots/core/session/sql"
import { SessionStore } from "@openbots/core/session/store"
import { ErrorSummary } from "@openbots/core/util/error-summary"
import { location } from "./fixture/location"
import { testEffect } from "./lib/effect"

const it = testEffect(
  AppNodeBuilder.build(LayerNode.group([Database.node, Bus.node, SessionStore.node]), [
    Location.node.replace(
      Layer.succeed(Location.Service, Location.Service.of(location({ directory: AbsolutePath.make("/project") }))),
    ),
  ]),
)

const projectA = Project.ID.make("prj_alpha")
const projectB = Project.ID.make("prj_beta")

function seed() {
  return Effect.gen(function* () {
    const { db } = yield* Database.Service
    yield* Effect.forEach(
      [
        { id: projectA, worktree: "/project/alpha" },
        { id: projectB, worktree: "/project/beta" },
      ],
      (project) =>
        db
          .insert(ProjectTable)
          .values({ id: project.id, worktree: AbsolutePath.make(project.worktree), sandboxes: [] })
          .onConflictDoNothing()
          .run()
          .pipe(Effect.orDie),
    )
    yield* Effect.forEach(
      [
        { id: "ses_alpha_1", project: projectA },
        { id: "ses_alpha_2", project: projectA },
        { id: "ses_beta_1", project: projectB },
      ],
      (session) =>
        db
          .insert(SessionTable)
          .values({
            id: Session.ID.make(session.id),
            project_id: session.project,
            slug: session.id,
            directory: session.project === projectA ? "/project/alpha" : "/project/beta",
            title: session.id,
            version: "test",
          })
          .onConflictDoNothing()
          .run()
          .pipe(Effect.orDie),
    )
  })
}

describe("secret redaction", () => {
  it.effect("masks provider key shapes", () =>
    Effect.gen(function* () {
      const cases = [
        ["failed with sk-abcdefghijklmnop", "failed with [redacted]"],
        ["failed with rk-abcdefghijklmnop", "failed with [redacted]"],
        ["token ghp_abcdefghijklmnopqrst", "token [redacted]"],
        ["slack xoxb-1234567890-abcdef", "slack [redacted]"],
        ["jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghij", "jwt [redacted]"],
      ] as const
      for (const [input, expected] of cases) expect(redact(input)).toBe(expected)
    }),
  )

  it.effect("masks key-value secrets while keeping the key name", () =>
    Effect.gen(function* () {
      expect(redact("request failed token=abc123 status=500")).toBe("request failed token=[redacted] status=500")
      expect(redact("password=hunter2")).toBe("password=[redacted]")
      expect(redact("api_key=plain-value")).toBe("api_key=[redacted]")
      expect(redact("API-KEY=plain-value")).toBe("API-KEY=[redacted]")
    }),
  )

  it.effect("strips terminal escapes and control characters", () =>
    Effect.gen(function* () {
      expect(redact("\u001b[31merror\u001b[0m")).toBe("error")
      // A control-character payload cannot survive into a log line or a model-visible summary.
      expect(redact("a\u0000b\u0007c")).toBe("abc")
      // An OSC title sequence loses its escape and bell bytes; only printable junk remains (W-2).
      const osc = redact("x\u001b]0;title\u0007y")
      expect(osc).not.toMatch(/[\u0000-\u001f\u007f]/)
      expect(osc).toBe("x]0;titley")
    }),
  )

  it.effect("leaves ordinary text intact and collapses whitespace", () =>
    Effect.gen(function* () {
      expect(redact("  connection    refused\n at 127.0.0.1:443 ")).toBe("connection refused at 127.0.0.1:443")
      expect(redact("no secrets here")).toBe("no secrets here")
    }),
  )

  it.effect("a summary keeps provider text, so the reporting boundary must redact it", () =>
    Effect.gen(function* () {
      const summary = ErrorSummary.from(new Error("401 unauthorized for key sk-abcdefghijklmnop"))
      expect(summary).toEqual([{ type: "Error", message: "401 unauthorized for key sk-abcdefghijklmnop" }])
      // C-2: ErrorSummary preserves the message by contract; redaction is the caller's job.
      expect(redact(summary[0]!.message!)).toBe("401 unauthorized for key [redacted]")
    }),
  )
})

describe("project isolation", () => {
  it.effect("lists only the sessions of the requested project", () =>
    Effect.gen(function* () {
      yield* seed()
      const store = yield* SessionStore.Service
      const alpha = yield* store.list({ project: projectA })
      const beta = yield* store.list({ project: projectB })
      expect(alpha.map((session) => String(session.id)).sort()).toEqual(["ses_alpha_1", "ses_alpha_2"])
      expect(beta.map((session) => String(session.id))).toEqual(["ses_beta_1"])
      expect(alpha.some((session) => String(session.id) === "ses_beta_1")).toBe(false)
    }),
  )

  it.effect("counts only the sessions of the requested project", () =>
    Effect.gen(function* () {
      yield* seed()
      const store = yield* SessionStore.Service
      expect(yield* store.count({ project: projectA })).toBe(2)
      expect(yield* store.count({ project: projectB })).toBe(1)
    }),
  )

  it.effect("returns nothing for a project that does not exist", () =>
    Effect.gen(function* () {
      yield* seed()
      const store = yield* SessionStore.Service
      expect(yield* store.list({ project: Project.ID.make("prj_missing") })).toEqual([])
      expect(yield* store.count({ project: Project.ID.make("prj_missing") })).toBe(0)
    }),
  )

  it.effect("looks a session up by id only, so the protocol boundary owns authorization", () =>
    Effect.gen(function* () {
      yield* seed()
      const store = yield* SessionStore.Service
      // The store is deliberately not location-gated: `Session.get` is what the API layer calls after
      // its location middleware. Recorded so the isolation claim is not attributed to this layer.
      expect((yield* store.get(Session.ID.make("ses_beta_1")))?.id).toBe(Session.ID.make("ses_beta_1"))
      expect(yield* store.get(Session.ID.make("ses_missing"))).toBeUndefined()
    }),
  )
})
