import { expect, test } from "bun:test"
import { Tool } from "@openbots/schema/tool"
import { SessionID } from "@openbots/schema/session-id"
import { SessionMessage } from "@openbots/schema/session-message"
import { Effect, Exit } from "effect"
import { Browser } from "../src/rpc.js"
import { approveSensitive, SensitiveAction, sensitiveResource } from "../src/permissions.js"

const sessionID = SessionID.make("ses_00000000000000000000000001")
const tabID = Browser.TabID.make(`tab_${crypto.randomUUID()}`)
const ref = Browser.Ref.make("e1")
const context = {
  sessionID,
  agent: "main" as Tool.Context["agent"],
  messageID: SessionMessage.ID.make("msg_00000000000000000000000001"),
  id: Tool.CallID.make("call-1"),
  progress: () => Effect.void,
}

/** The plugin host's approval call; `assert` decides whether the user allowed the action. */
const permission = (assert: (input: unknown) => Effect.Effect<void, Tool.Error>) => assert

test("ordinary page work does not ask for approval", () => {
  for (const action of [
    { type: "navigate", tabID, url: "https://example.com" },
    { type: "click", tabID, ref },
    { type: "fill", tabID, ref, text: "hello" },
    { type: "scroll", tabID, deltaY: 200 },
    { type: "snapshot", tabID },
    { type: "tabs.open" },
    // Reading a dialog only reports it; nothing on the page runs.
    { type: "dialog", tabID, action: "get" },
    { type: "dialog", tabID, action: "dismiss" },
  ] as Browser.Action[])
    expect(sensitiveResource(action)).toBeUndefined()
})

test("operations that leave the page ask under their own action", () => {
  const sensitive: [Browser.Action, string][] = [
    [{ type: "files.upload", tabID, ref, paths: ["report.html"] }, "files.upload"],
    [{ type: "files.drop", tabID, ref, paths: ["report.html"] }, "files.upload"],
    [{ type: "files.get", tabID, fileID: "file_1" as Browser.FileID }, "files.get"],
    [{ type: "evaluate", tabID, script: "fetch('/api', { method: 'POST' })" }, "evaluate"],
    [{ type: "dialog", tabID, action: "accept" }, "dialog.accept"],
  ]

  for (const [action, resource] of sensitive) {
    expect(sensitiveResource(action)).toBe(resource)

    const asked: unknown[] = []
    Effect.runSync(
      approveSensitive(
        permission((input) => Effect.sync(() => void asked.push(input))),
        action,
        context,
      ),
    )
    expect(asked).toEqual([
      {
        sessionID,
        agent: "main",
        action: SensitiveAction,
        resources: [resource],
        save: [resource],
        metadata: { operation: action.type, ...("tabID" in action ? { tabID } : {}) },
        source: { type: "tool", messageID: context.messageID, id: context.id },
      },
    ])
  }
})

test("a declined approval stops the operation before it runs", () => {
  const denied = Effect.runSyncExit(
    approveSensitive(
      permission(() => Effect.fail(new Tool.Error({ message: "The user declined to upload files." }))),
      { type: "files.upload", tabID, ref, paths: ["secret.txt"] },
      context,
    ),
  )

  expect(Exit.isFailure(denied)).toBe(true)
  if (Exit.isFailure(denied)) expect(denied.cause.toString()).toContain("declined")
})

test("an allowed approval runs once and does not ask again for ordinary work", () => {
  let asks = 0
  const assert = permission(() => Effect.sync(() => void (asks += 1)))

  Effect.runSync(approveSensitive(assert, { type: "evaluate", tabID, script: "1 + 1" }, context))
  Effect.runSync(approveSensitive(assert, { type: "click", tabID, ref }, context))

  expect(asks).toBe(1)
})
