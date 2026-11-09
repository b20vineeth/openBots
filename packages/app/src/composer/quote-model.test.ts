import { expect, test } from "bun:test"
import { appendQuote, quoteKey, removeQuote } from "./quote-model"
import type { Prompt } from "./state"

const text = (content: string): Prompt => [{ type: "text", content, start: 0, end: content.length }]

const candidate = (value: string, messageID = "msg_1", role: "user" | "assistant" = "assistant") => ({
  sessionID: "ses_1",
  messageID,
  role,
  text: value,
})

const options = { limit: 8, chars: 6_000 }

test("keeps the selected text exactly, including line breaks and Unicode", () => {
  const selected = "Review scope and evidence requirements are underspecified.\n  第二项：説明の範囲 · café"
  const result = appendQuote(text("draft"), candidate(selected), options)

  expect(result.outcome).toBe("appended")
  if (result.outcome !== "appended") return
  const quote = result.prompt.find((part) => part.type === "quote")
  expect(quote?.type === "quote" ? quote.text : "").toBe(selected)
})

test("a quote carries source metadata and no file reference", () => {
  const result = appendQuote(text(""), candidate("A passage"), options)

  expect(result.outcome).toBe("appended")
  if (result.outcome !== "appended") return
  const quote = result.prompt.find((part) => part.type === "quote")

  expect(quote).toMatchObject({
    type: "quote",
    sessionID: "ses_1",
    messageID: "msg_1",
    role: "assistant",
    text: "A passage",
  })
  expect(Object.keys(quote ?? {})).not.toContain("path")
  expect(Object.keys(quote ?? {})).not.toContain("blob")
})

test("an empty or whitespace-only selection creates no quote", () => {
  expect(appendQuote(text("draft"), candidate(""), options).outcome).toBe("empty")
  expect(appendQuote(text("draft"), candidate("   \n\t "), options).outcome).toBe("empty")
})

test("the same source and excerpt is one quote, but a different excerpt is another", () => {
  const first = appendQuote(text(""), candidate("First sentence."), options)
  expect(first.outcome).toBe("appended")
  if (first.outcome !== "appended") return

  expect(appendQuote(first.prompt, candidate("First sentence."), options).outcome).toBe("duplicate")

  const second = appendQuote(first.prompt, candidate("Second sentence."), options)
  expect(second.outcome).toBe("appended")
  if (second.outcome !== "appended") return
  expect(second.prompt.filter((part) => part.type === "quote")).toHaveLength(2)
})

test("the same excerpt from another message is its own quote", () => {
  const first = appendQuote(text(""), candidate("Shared line", "msg_1"), options)
  if (first.outcome !== "appended") throw new Error("expected an append")

  const second = appendQuote(first.prompt, candidate("Shared line", "msg_2"), options)

  expect(second.outcome).toBe("appended")
})

test("quotes keep insertion order and preserve the typed draft", () => {
  const first = appendQuote(text("Keep this text."), candidate("One"), options)
  if (first.outcome !== "appended") throw new Error("expected an append")
  const second = appendQuote(first.prompt, candidate("Two"), options)
  if (second.outcome !== "appended") throw new Error("expected an append")

  expect(second.prompt.filter((part) => part.type === "quote").map((part) => (part.type === "quote" ? part.text : ""))).toEqual([
    "One",
    "Two",
  ])
  expect(second.prompt.some((part) => part.type === "text" && part.content === "Keep this text.")).toBe(true)
})

test("removing one quote keeps the draft and the other quotes", () => {
  const first = appendQuote(text("Draft"), candidate("One"), options)
  if (first.outcome !== "appended") throw new Error("expected an append")
  const second = appendQuote(first.prompt, candidate("Two", "msg_2"), options)
  if (second.outcome !== "appended") throw new Error("expected an append")

  const target = second.prompt.find((part) => part.type === "quote" && part.text === "One")
  if (target?.type !== "quote") throw new Error("expected the first quote")
  const remaining = removeQuote(second.prompt, target)

  expect(remaining.some((part) => part.type === "text" && part.content === "Draft")).toBe(true)
  expect(remaining.filter((part) => part.type === "quote").map((part) => (part.type === "quote" ? part.text : ""))).toEqual([
    "Two",
  ])
})

test("the limit refuses a new quote without touching the existing ones", () => {
  const first = appendQuote(text(""), candidate("One"), { limit: 1, chars: 100 })
  if (first.outcome !== "appended") throw new Error("expected an append")

  expect(appendQuote(first.prompt, candidate("Two"), { limit: 1, chars: 100 }).outcome).toBe("limit")
})

test("long selections are clipped once and marked truncated", () => {
  const long = "x".repeat(50)
  const result = appendQuote(text(""), candidate(long), { limit: 8, chars: 20 })

  expect(result.outcome).toBe("appended")
  if (result.outcome !== "appended") return
  expect(result.truncated).toBe(true)
  const quote = result.prompt.find((part) => part.type === "quote")

  expect(quote).toMatchObject({ text: "x".repeat(20), truncated: true })
})

test("the key distinguishes excerpts from one message", () => {
  expect(quoteKey(candidate("One"))).not.toBe(quoteKey(candidate("Two")))
})
