import { describe, expect, test } from "bun:test"
import {
  activeQuestionIndex,
  questionPreview,
  questionTitle,
  type QuestionItem,
} from "../src/components/question-rail-model"

const question = (id: string): QuestionItem => ({ id, text: id })

describe("questionTitle", () => {
  test("uses the first meaningful line without markup", () => {
    expect(questionTitle("## Create Employee REST API\n\nwith CRUD")).toBe("Create Employee REST API")
    expect(questionTitle("- Add validation\n- Add tests")).toBe("Add validation")
  })

  test("collapses whitespace and truncates long titles", () => {
    expect(questionTitle("Fix   the   Maven\nerror")).toBe("Fix the Maven")
    expect(questionTitle("a".repeat(100), 12)).toBe(`${"a".repeat(11)}…`)
  })

  test("returns an empty title for empty text", () => {
    expect(questionTitle("   \n\n ")).toBe("")
  })
})

describe("questionPreview", () => {
  test("flattens multi-line questions and strips code fences", () => {
    expect(questionPreview("Review security\n```ts\nconst x = 1\n```\nand report")).toBe(
      "Review security and report",
    )
  })

  test("truncates to the preview limit", () => {
    expect(questionPreview("b".repeat(50), 10)).toBe(`${"b".repeat(9)}…`)
  })
})

describe("activeQuestionIndex", () => {
  const questions = [question("q1"), question("q2"), question("q3")]

  test("selects the last question above the reading threshold", () => {
    expect(
      activeQuestionIndex(
        questions,
        [
          { id: "q1", top: -400 },
          { id: "q2", top: 40 },
          { id: "q3", top: 300 },
        ],
        56,
      ),
    ).toBe(1)
  })

  test("keeps the first visible question before any question reaches the threshold", () => {
    expect(activeQuestionIndex(questions, [{ id: "q2", top: 120 }], 56)).toBe(1)
  })

  test("ignores unmounted turns and empty conversations", () => {
    expect(activeQuestionIndex(questions, [], 56)).toBe(-1)
    expect(activeQuestionIndex([], [{ id: "q1", top: 0 }], 56)).toBe(-1)
  })
})
