import { describe, expect, test } from "bun:test"
import type { SessionInboxInfo } from "@openbots/client/promise"
import { queuedPromptAttachments, queuedPromptRows, runningPromptRow, withReplacement } from "./queue"

const queued = [
  {
    id: "msg_original",
    sessionID: "ses_1",
    time: { created: 1 },
    type: "user",
    delivery: "queue",
    payload: { text: "original" },
  },
  {
    id: "msg_replacement",
    sessionID: "ses_1",
    time: { created: 2 },
    type: "user",
    delivery: "queue",
    payload: { text: "edited" },
  },
] satisfies SessionInboxInfo[]

const other = { ...queued[0], id: "msg_other", payload: { text: "other" } }

const edit = { original: "msg_original", replacement: "msg_replacement" }

describe("queuedPromptRows", () => {
  test.each([
    ["keeps the edited prompt to one row while its replacement is admitted", queued, edit, [queued[1]]],
    ["keeps the original visible until its replacement appears", [queued[0]], edit, [queued[0]]],
    ["retains unrelated queue entries", queued, undefined, queued],
    [
      "keeps other prompts visible while a mutation replaces the edited prompt",
      [queued[0], other, queued[1]],
      edit,
      [other, queued[1]],
    ],
  ])("%s", (_name, items, replacement, visible) => {
    expect(queuedPromptRows(items, replacement)).toEqual(
      visible.map((item) => ({ id: item.id, text: item.payload.text, attachments: 0 })),
    )
  })
})

describe("withReplacement", () => {
  test("puts the edited prompt where its original was, keeping the original until it is withdrawn", () => {
    expect(withReplacement(["a", "b", "c"], "b", "b2")).toEqual(["a", "b2", "b", "c"])
  })

  test("leaves the order alone when the original is not queued any more", () => {
    expect(withReplacement(["a", "c"], "b", "b2")).toEqual(["a", "c"])
  })
})

describe("runningPromptRow", () => {
  test("reads the display text and counts stored files and presentation attachments", () => {
    expect(
      runningPromptRow({
        id: "msg_running",
        text: "raw prompt with review notes",
        metadata: {
          displayText: "Review the Java Code Reviewer skill",
          comments: [],
          attachments: [{ name: "notes.md", mime: "text/markdown", path: "notes.md" }],
        },
        files: [{ data: "aGk=", mime: "image/png", source: { type: "inline" } }],
      }),
    ).toEqual({ id: "msg_running", text: "Review the Java Code Reviewer skill", attachments: 2 })
  })

  test("falls back to the stored text when the prompt has no presentation metadata", () => {
    expect(runningPromptRow({ id: "msg_running", text: "Plain prompt" })).toEqual({
      id: "msg_running",
      text: "Plain prompt",
      attachments: 0,
    })
  })
})

describe("queuedPromptAttachments", () => {
  test("returns inline attachments as composer image parts", () => {
    const item = {
      ...queued[0],
      payload: {
        text: "",
        files: [
          { data: "aGk=", mime: "image/png", source: { type: "inline" as const }, name: "shot.png" },
          { data: "aGk=", mime: "application/pdf", source: { type: "inline" as const } },
        ],
      },
    } satisfies SessionInboxInfo

    expect(queuedPromptAttachments(item)).toEqual([
      {
        type: "image",
        id: "msg_original:file:0",
        filename: "shot.png",
        mime: "image/png",
        blob: { id: "data:image/png;base64,aGk=", url: "data:image/png;base64,aGk=" },
      },
      {
        type: "image",
        id: "msg_original:file:1",
        filename: "attachment",
        mime: "application/pdf",
        blob: { id: "data:application/pdf;base64,aGk=", url: "data:application/pdf;base64,aGk=" },
      },
    ])
  })
})
