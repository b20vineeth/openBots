import { describe, expect, test } from "bun:test"
import { Document } from "@openbots/core/document/report"
import { KnowledgeText } from "@openbots/core/knowledge-text"

const report: Document.Spec = {
  title: "Release readiness report",
  subtitle: "Version 2.1.4",
  author: "OpenBots",
  subject: "Release verification",
  keywords: ["release", "verification"],
  header: "OpenBots · Release readiness",
  footer: "Confidential",
  pageNumbers: true,
  created: "2026-01-01T00:00:00.000Z",
  sections: [
    {
      heading: "Summary",
      headingLevel: 1,
      paragraphs: ["The release passes the automated checks that were executed on Windows."],
      bullets: ["Unit tests passed", "Desktop build was not run"],
      numbered: ["Collect the evidence", "Record the remaining blocker"],
      table: {
        columns: ["Check", "Result"],
        rows: [
          ["Core tests", "Pass"],
          ["macOS", "Not tested"],
        ],
      },
    },
    {
      heading: "Evidence",
      headingLevel: 2,
      pageBreakBefore: true,
      paragraphs: [
        {
          runs: [
            { text: "The command output is attached to " },
            { text: "the pull request", bold: true, href: "https://github.com/b20vineeth/openBots/pull/179" },
            { text: "." },
          ],
        },
      ],
    },
  ],
}

describe("document generation", () => {
  test("writes a real DOCX package and reads its structure back", () => {
    const bytes = Document.build(report, "docx")
    expect(new TextDecoder().decode(bytes.subarray(0, 2))).toBe("PK")

    const inspected = Document.inspect(bytes, "docx")
    expect(inspected.format).toBe("docx")
    if (inspected.format !== "docx") throw new Error("expected a DOCX inspection")
    expect(inspected.title).toBe(report.title)
    expect(inspected.headings).toEqual([
      { level: 1, text: "Summary" },
      { level: 2, text: "Evidence" },
    ])
    expect(inspected.paragraphs).toContain("The release passes the automated checks that were executed on Windows.")
    expect(inspected.lists).toEqual([
      { text: "Unit tests passed", ordered: false },
      { text: "Desktop build was not run", ordered: false },
      { text: "Collect the evidence", ordered: true },
      { text: "Record the remaining blocker", ordered: true },
    ])
    expect(inspected.tables[0]?.rows).toEqual([
      ["Check", "Result"],
      ["Core tests", "Pass"],
      ["macOS", "Not tested"],
    ])
    expect(inspected.hyperlinks).toEqual([
      { text: "the pull request", href: "https://github.com/b20vineeth/openBots/pull/179" },
    ])
    expect(inspected.headers).toContain("OpenBots · Release readiness")
    expect(inspected.footers.join(" ")).toContain("Confidential")
    expect(inspected.metadata.author).toBe("OpenBots")
    expect(inspected.unsupported).toEqual([])

    const extracted = KnowledgeText.extract("docx", bytes)
    expect(extracted.ok).toBe(true)
    if (extracted.ok) {
      expect(extracted.text).toContain("Release readiness report")
      expect(extracted.text).toContain("Core tests")
    }

    expect(Document.verify(report, inspected)).toMatchObject({ ok: true })
  })

  test("writes a multi-page PDF that reopens through the knowledge reader", () => {
    const paragraphs = Array.from(
      { length: 90 },
      (_, index) =>
        `Finding ${index + 1}: the verification record contains a reproducible command, its exit status and the name of the host that executed it.`,
    )
    const spec: Document.Spec = {
      ...report,
      sections: [{ heading: "Findings", paragraphs }],
    }
    const bytes = Document.build(spec, "pdf")
    expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe("%PDF-")

    const inspected = Document.inspect(bytes, "pdf")
    expect(inspected.format).toBe("pdf")
    if (inspected.format !== "pdf") throw new Error("expected a PDF inspection")
    expect(inspected.pageCount).toBeGreaterThan(1)
    expect(inspected.text).toContain("Release readiness report")
    expect(inspected.text).toContain("Finding 90")
    expect(inspected.text).toContain("Page 1 of")
    expect(Document.verify(spec, inspected)).toMatchObject({ ok: true })
  })

  test("escapes document text instead of treating it as XML", () => {
    const title = '<script>alert("x")</script> & release'
    const bytes = Document.build({ ...report, title, sections: [{ paragraphs: [title] }] }, "docx")
    const inspected = Document.inspect(bytes, "docx")
    expect(inspected.title).toBe(title)
    expect(inspected.paragraphs).toContain(title)
  })

  test("refuses content it cannot write faithfully", () => {
    expect(() => Document.build({ ...report, title: " " }, "docx")).toThrow("needs a title")
    expect(() =>
      Document.build(
        {
          ...report,
          sections: [{ paragraphs: [{ runs: [{ text: "bad", href: "javascript:alert(1)" }] }] }],
        },
        "docx",
      ),
    ).toThrow("not http, https or mailto")
    expect(() => Document.inspect(new TextEncoder().encode("not a document"), "docx")).toThrow("not a DOCX package")
  })
})
