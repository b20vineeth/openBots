import { describe, expect, it } from "bun:test"
import {
  codeCollapsible,
  codeGutterText,
  codeLineCount,
  codeToggleLabel,
  collapsibleCodeLines,
} from "./markdown-code-chrome"

describe("code line counting", () => {
  it("counts the lines a reader sees", () => {
    expect(codeLineCount("one")).toBe(1)
    expect(codeLineCount("one\ntwo\nthree")).toBe(3)
  })

  it("treats a trailing newline as the end of the last line", () => {
    expect(codeLineCount("one\ntwo\n")).toBe(2)
  })

  it("reports nothing for an empty block", () => {
    expect(codeLineCount("")).toBe(0)
    expect(codeGutterText(0)).toBe("")
    expect(codeGutterText(1)).toBe("")
  })
})

describe("code gutter", () => {
  it("numbers every line from one", () => {
    expect(codeGutterText(3)).toBe("1\n2\n3")
    expect(codeGutterText(2).split("\n")).toEqual(["1", "2"])
  })
})

describe("code collapse", () => {
  it("only offers collapsing above the reading limit", () => {
    expect(codeCollapsible(collapsibleCodeLines)).toBe(false)
    expect(codeCollapsible(collapsibleCodeLines + 1)).toBe(true)
  })

  it("says how much a collapsed block hides", () => {
    expect(codeToggleLabel(48, true)).toBe("Show all 48 lines")
    expect(codeToggleLabel(48, false)).toBe("Show less")
  })
})
