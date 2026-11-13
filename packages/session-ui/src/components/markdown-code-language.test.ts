import { describe, expect, it } from "bun:test"
import { codeLanguageLabel } from "./markdown-code-language.js"

describe("Markdown code language label", () => {
  it("names the languages the product supports", () => {
    expect(codeLanguageLabel("java")).toBe("Java")
    expect(codeLanguageLabel("sql")).toBe("SQL")
    expect(codeLanguageLabel("py")).toBe("Python")
    expect(codeLanguageLabel("typescript")).toBe("TypeScript")
    expect(codeLanguageLabel("tsx")).toBe("TSX")
    expect(codeLanguageLabel("json")).toBe("JSON")
    expect(codeLanguageLabel("xml")).toBe("XML")
    expect(codeLanguageLabel("yaml")).toBe("YAML")
    expect(codeLanguageLabel("powershell")).toBe("PowerShell")
    expect(codeLanguageLabel("dockerfile")).toBe("Dockerfile")
  })

  it("ignores case and surrounding whitespace in a fence", () => {
    expect(codeLanguageLabel("  JAVA ")).toBe("Java")
    expect(codeLanguageLabel("SQL")).toBe("SQL")
  })

  it("never presents unfenced or plain text as a language", () => {
    expect(codeLanguageLabel(undefined)).toBe("Text")
    expect(codeLanguageLabel("")).toBe("Text")
    expect(codeLanguageLabel("   ")).toBe("Text")
    expect(codeLanguageLabel("text")).toBe("Text")
    expect(codeLanguageLabel("plaintext")).toBe("Text")
    expect(codeLanguageLabel("txt")).toBe("Text")
  })

  it("keeps an unknown fence recognisable instead of guessing a language", () => {
    expect(codeLanguageLabel("cobol")).toBe("Cobol")
    expect(codeLanguageLabel("nim")).toBe("Nim")
  })
})
