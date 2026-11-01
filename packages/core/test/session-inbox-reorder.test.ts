import { describe, expect } from "bun:test"
import { Effect, Stream } from "effect"
import { Bus } from "@openbots/core/bus"
import { Database } from "@openbots/core/database/database"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LocationServiceMap } from "@openbots/core/location-service-map"
import { Project } from "@openbots/core/project"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { SessionEvent } from "@openbots/core/session/event"
import { SessionExecution } from "@openbots/core/session/execution"
import { SessionInbox } from "@openbots/core/session/inbox"
import { SessionMessage } from "@openbots/core/session/message"
import { SessionProjector } from "@openbots/core/session/projector"
import { SessionStore } from "@openbots/core/session/store"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { promptLocationNode } from "./fixture/prompt-location"
import { testEffect } from "./lib/effect"
import { globalProjectNode } from "./lib/project"

const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([Database.node, Bus.node, Project.node, SessionProjector.node, SessionStore.node, Session.node]),
    [
      Bus.node.replace(Bus.configured({ persist: true })),
      Project.node.replace(globalProjectNode),
      LocationServiceMap.node.replace(promptLocationNode),
      SessionExecution.node.replace(SessionExecution.noopLayer),
    ],
  ),
)

/** A session holding `texts` as queued prompts, in admission order. */
const sessionWith = (texts: readonly string[]) =>
  Effect.gen(function* () {
    const sessions = yield* Session.Service
    const created = yield* sessions.create({ location: { directory: AbsolutePath.make("/project") } })
    const admitted = yield* Effect.forEach(texts, (text) =>
      sessions.prompt({ sessionID: created.id, text, delivery: "queue", resume: false }),
    )
    return { sessionID: created.id, ids: admitted.map((item) => item.id), sessions }
  })

const order = (sessions: Session.Interface, sessionID: Session.ID) =>
  sessions.inbox(sessionID).pipe(Effect.map((items) => items.map((item) => item.id)))

const refusal = (effect: Effect.Effect<unknown, { message: string }>) =>
  effect.pipe(Effect.flip, Effect.map((error) => error.message))

describe("SessionInbox.reorder", () => {
  it.effect("runs the prompts in the order the user set", () =>
    Effect.gen(function* () {
      const { sessionID, ids, sessions } = yield* sessionWith(["first", "second", "third"])
      const { db } = yield* Database.Service
      const bus = yield* Bus.Service

      yield* sessions.reorderInbox({ sessionID, ids: [ids[2]!, ids[0]!, ids[1]!] })

      expect(yield* order(sessions, sessionID)).toEqual([ids[2]!, ids[0]!, ids[1]!])
      // The order is what the runner promotes from, not only what the queue lists.
      expect(yield* SessionInbox.promote(db, bus, sessionID, "input")).toBeGreaterThan(0)
      expect(yield* sessions.messages({ sessionID })).toMatchObject([{ type: "user", text: "third" }])
    }),
  )

  it.effect("keeps a prompt admitted after a reorder at the end of the queue", () =>
    Effect.gen(function* () {
      const { sessionID, ids, sessions } = yield* sessionWith(["first", "second"])
      yield* sessions.reorderInbox({ sessionID, ids: [ids[1]!, ids[0]!] })
      const late = yield* sessions.prompt({ sessionID, text: "late", delivery: "queue", resume: false })

      expect(yield* order(sessions, sessionID)).toEqual([ids[1]!, ids[0]!, late.id])
    }),
  )

  it.effect("writes nothing when the order is already the one asked for", () =>
    Effect.gen(function* () {
      const { sessionID, ids, sessions } = yield* sessionWith(["first", "second"])

      yield* sessions.reorderInbox({ sessionID, ids: [...ids] })

      const types = Array.from(
        yield* sessions.log({ sessionID }).pipe(
          Stream.filter((item): item is SessionEvent.DurableEvent => !Bus.isSynced(item)),
          Stream.map((item) => item.type),
          Stream.runCollect,
        ),
      )
      expect(types).not.toContain("session.inbox.reordered")
    }),
  )

  it.effect("refuses an order that no longer names the pending prompts", () =>
    Effect.gen(function* () {
      const { sessionID, ids, sessions } = yield* sessionWith(["first", "second"])
      const late = yield* sessions.prompt({ sessionID, text: "arrived later", delivery: "queue", resume: false })

      // The queue moved after the order was built, so applying it would silently drop the new prompt.
      expect(yield* refusal(sessions.reorderInbox({ sessionID, ids: [ids[1]!, ids[0]!] }))).toContain("changed")
      expect(yield* order(sessions, sessionID)).toEqual([ids[0]!, ids[1]!, late.id])
    }),
  )

  it.effect("refuses duplicates and prompts it has never seen", () =>
    Effect.gen(function* () {
      const { sessionID, ids, sessions } = yield* sessionWith(["first", "second"])

      expect(yield* refusal(sessions.reorderInbox({ sessionID, ids: [ids[0]!, ids[0]!] }))).toBe("Duplicate inbox IDs")
      expect(
        yield* refusal(
          sessions.reorderInbox({ sessionID, ids: [ids[0]!, SessionMessage.ID.make("msg_missing")] }),
        ),
      ).toContain("changed")
      expect(yield* order(sessions, sessionID)).toEqual(ids)
    }),
  )

  it.effect("refuses a prompt that belongs to another conversation", () =>
    Effect.gen(function* () {
      const first = yield* sessionWith(["first", "second"])
      const second = yield* sessionWith(["elsewhere"])

      expect(
        yield* refusal(
          first.sessions.reorderInbox({ sessionID: first.sessionID, ids: [second.ids[0]!, first.ids[0]!] }),
        ),
      ).toContain("changed")
      expect(yield* order(first.sessions, first.sessionID)).toEqual(first.ids)
      expect(yield* order(second.sessions, second.sessionID)).toEqual(second.ids)
    }),
  )

  it.effect("refuses to reorder across a queued control item", () =>
    Effect.gen(function* () {
      const { sessionID, ids, sessions } = yield* sessionWith(["first", "second"])
      // A queued compaction is a barrier the user cannot see, so no order over the prompts describes it.
      yield* sessions.compact({ sessionID, id: SessionMessage.ID.make("msg_compact"), delivery: "queue" })

      expect(yield* refusal(sessions.reorderInbox({ sessionID, ids: [ids[1]!, ids[0]!] }))).toContain("control")
      const prompts = (yield* sessions.inbox(sessionID)).filter((item) => item.type === "user")
      expect(prompts.map((item) => item.id)).toEqual([ids[0]!, ids[1]!])
    }),
  )

  it.effect("refuses an order that still names a cancelled prompt", () =>
    Effect.gen(function* () {
      const { sessionID, ids, sessions } = yield* sessionWith(["first", "second", "third"])
      yield* sessions.cancelInbox({ sessionID, inboxID: ids[1]! })

      expect(
        yield* refusal(sessions.reorderInbox({ sessionID, ids: [ids[2]!, ids[1]!, ids[0]!] })),
      ).toContain("changed")
      expect(yield* order(sessions, sessionID)).toEqual([ids[0]!, ids[2]!])
    }),
  )
})
