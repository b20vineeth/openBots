import { describe, expect } from "bun:test"
import { Session } from "@openbots/core/session"
import { WorkspaceGate } from "@openbots/core/session/workspace-gate"
import { Effect } from "effect"
import { testEffect } from "./lib/effect"

const it = testEffect(WorkspaceGate.layer)

const sid = (value: string) => Session.ID.make(value)

describe("WorkspaceGate session coverage", () => {
  it.effect("covers a child session inside its owner's hold and forgets it on release", () =>
    Effect.gen(function* () {
      const gate = yield* WorkspaceGate.Service
      const workspace = "/tmp/gate-coverage"
      yield* gate.acquire({ workspace, owner: "plan-1:task-1", exclusive: true })
      yield* gate.attach({ workspace, owner: "plan-1:task-1", sessionID: sid("ses_child") })
      expect(yield* gate.covered({ workspace, sessionID: sid("ses_child") })).toBe(true)
      // A session covered for one workspace is not covered for another.
      expect(yield* gate.covered({ workspace: "/tmp/other", sessionID: sid("ses_child") })).toBe(false)
      yield* gate.release({ workspace, owner: "plan-1:task-1" })
      expect(yield* gate.covered({ workspace, sessionID: sid("ses_child") })).toBe(false)
    }),
  )

  it.effect("does not attach a session to an owner that holds nothing", () =>
    Effect.gen(function* () {
      const gate = yield* WorkspaceGate.Service
      const workspace = "/tmp/gate-stale"
      yield* gate.attach({ workspace, owner: "stale-owner", sessionID: sid("ses_stale") })
      expect(yield* gate.covered({ workspace, sessionID: sid("ses_stale") })).toBe(false)
    }),
  )

  it.effect("covers a child of a reader hold too", () =>
    Effect.gen(function* () {
      const gate = yield* WorkspaceGate.Service
      const workspace = "/tmp/gate-reader"
      yield* gate.acquire({ workspace, owner: "plan-2:task-1" })
      yield* gate.attach({ workspace, owner: "plan-2:task-1", sessionID: sid("ses_reader") })
      expect(yield* gate.covered({ workspace, sessionID: sid("ses_reader") })).toBe(true)
    }),
  )
})
