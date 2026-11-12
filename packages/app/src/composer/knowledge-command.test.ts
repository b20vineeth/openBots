import { describe, expect, test } from "bun:test"
import { KNOWLEDGE_SLASH, knowledgeCommands, parseKnowledgeArguments } from "./knowledge-command"

describe("/knowledge command", () => {
  test("registers one argument-bearing slash so the composer lists it", () => {
    const opened: (string | undefined)[] = []

    const options = knowledgeCommands({
      title: "Knowledge",
      description: "Search and attach knowledge to your prompt",
      category: "Knowledge",
      open: (input) => void opened.push(input),
    })

    expect(options).toHaveLength(1)
    expect(options[0]).toMatchObject({
      id: "knowledge.open",
      title: "Knowledge",
      description: "Search and attach knowledge to your prompt",
      category: "Knowledge",
      slash: KNOWLEDGE_SLASH,
      slashArguments: true,
    })
    expect(KNOWLEDGE_SLASH).toBe("knowledge")

    void options[0]!.onSelect?.("slash", "search retry policy")
    expect(opened).toEqual(["search retry policy"])
  })

  test("parses the subcommands the composer delegates to the picker", () => {
    expect(parseKnowledgeArguments(undefined)).toEqual({ mode: "browse", query: "" })
    expect(parseKnowledgeArguments("  ")).toEqual({ mode: "browse", query: "" })
    expect(parseKnowledgeArguments("search retry policy")).toEqual({ mode: "search", query: "retry policy" })
    expect(parseKnowledgeArguments("add")).toEqual({ mode: "add", query: "" })
    expect(parseKnowledgeArguments("list")).toEqual({ mode: "list", query: "" })
    // A bare term searches, matching how a command with a stray argument behaves elsewhere.
    expect(parseKnowledgeArguments("onboarding")).toEqual({ mode: "search", query: "onboarding" })
  })
})
