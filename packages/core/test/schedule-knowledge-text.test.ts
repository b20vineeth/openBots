import { describe, expect, test } from "bun:test"
import { KnowledgeText } from "../src/knowledge-text"
import { ScheduleCron } from "../src/schedule/cron"

const at = (iso: string) => Date.parse(iso)

describe("ScheduleCron", () => {
  test("parses ranges, lists, steps and aliases", () => {
    const parsed = ScheduleCron.parse("*/15 9-17 * * 1-5")
    expect([...parsed.minute.values]).toEqual([0, 15, 30, 45])
    expect([...parsed.hour.values]).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17])
    expect([...parsed.dayOfWeek.values]).toEqual([1, 2, 3, 4, 5])
    expect([...ScheduleCron.parse("@daily").hour.values]).toEqual([0])
  })

  test("rejects malformed expressions", () => {
    expect(() => ScheduleCron.parse("0 9 * *")).toThrow()
    expect(() => ScheduleCron.parse("60 * * * *")).toThrow()
    expect(() => ScheduleCron.parse("0 9 * * 1-9")).toThrow()
    expect(() => ScheduleCron.parse("*/0 * * * *")).toThrow()
  })

  test("finds the next minute in a named zone", () => {
    // 2026-03-02T08:59:00Z is 09:59 in Berlin (CET); 09:00 there is not the next 09:00.
    const next = ScheduleCron.next("0 9 * * *", at("2026-03-02T08:59:00Z"), "Europe/Berlin")
    expect(next).toBe(at("2026-03-03T08:00:00Z"))

    const same = ScheduleCron.next("0 9 * * *", at("2026-03-02T07:00:00Z"), "Europe/Berlin")
    expect(same).toBe(at("2026-03-02T08:00:00Z"))
  })

  test("keeps a New York schedule on local wall time across the DST change", () => {
    // 2026-03-08 is the US spring-forward date: 09:00 EST (14:00Z) becomes 09:00 EDT (13:00Z).
    const before = ScheduleCron.next("0 9 * * *", at("2026-03-07T15:00:00Z"), "America/New_York")
    expect(before).toBe(at("2026-03-08T13:00:00Z"))
  })

  test("honours day-of-week and day-of-month as alternatives when both are set", () => {
    const parsed = ScheduleCron.parse("0 0 1 * 1")
    // 2026-04-01 is a Wednesday and the 1st: either field matches.
    expect(ScheduleCron.next(parsed, at("2026-03-31T12:00:00Z"), "UTC")).toBe(at("2026-04-01T00:00:00Z"))
  })

  test("returns undefined for an impossible date", () => {
    expect(ScheduleCron.next("0 0 31 2 *", at("2026-01-01T00:00:00Z"), "UTC")).toBeUndefined()
  })

  test("validates IANA zone names", () => {
    expect(ScheduleCron.isTimezone("UTC")).toBe(true)
    expect(ScheduleCron.isTimezone("Europe/Berlin")).toBe(true)
    expect(ScheduleCron.isTimezone("Mars/Olympus")).toBe(false)
  })
})

describe("KnowledgeText", () => {
  test("detects supported formats and rejects others", () => {
    expect(KnowledgeText.detect("notes.md")).toBe("markdown")
    expect(KnowledgeText.detect("spec.PDF")).toBe("pdf")
    expect(KnowledgeText.detect("report.docx")).toBe("docx")
    expect(KnowledgeText.detect("readme.txt")).toBe("txt")
    expect(KnowledgeText.detect("photo.png")).toBeUndefined()
  })

  test("extracts plain text and rejects binary content", () => {
    const text = new TextEncoder().encode("Retry budgets live in config.\n\nUse 3 attempts.")
    expect(KnowledgeText.extract("txt", text)).toEqual({ ok: true, text: "Retry budgets live in config.\n\nUse 3 attempts." })
    expect(KnowledgeText.extract("txt", new Uint8Array([0, 1, 2])).ok).toBe(false)
  })

  test("extracts DOCX text from a deflated document part", () => {
    const document = `<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:t>Deployment runbook</w:t></w:r></w:p><w:p><w:r><w:t>Restart the worker first.</w:t></w:r></w:p></w:body></w:document>`
    const archive = zip({ "word/document.xml": document })
    const result = KnowledgeText.extract("docx", archive)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.text).toContain("Deployment runbook")
      expect(result.text).toContain("Restart the worker first.")
    }
  })

  test("extracts PDF text from a Flate-compressed content stream", () => {
    const content = "BT /F1 12 Tf 72 720 Td (Quarterly revenue grew 12 percent.) Tj ET"
    const pdf = pdfWithStream(content)
    const result = KnowledgeText.extract("pdf", pdf)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.text).toContain("Quarterly revenue grew 12 percent.")
  })

  test("reports an empty PDF instead of indexing nothing", () => {
    const result = KnowledgeText.extract("pdf", pdfWithStream("BT ET"))
    expect(result.ok).toBe(false)
  })

  test("chunks long text into overlapping, bounded pieces", () => {
    const paragraph = "Sentence about deployment. ".repeat(200)
    const chunks = KnowledgeText.chunk(paragraph, { size: 200, overlap: 40 })
    expect(chunks.length).toBeGreaterThan(1)
    for (const chunk of chunks) expect(chunk.text.length).toBeLessThanOrEqual(240)
    expect(chunks[1]!.offset).toBeLessThan(chunks[0]!.offset + 200)
  })

  test("scores a title match above a passing mention", () => {
    const query = KnowledgeText.tokens("deployment runbook")
    expect(KnowledgeText.score(query, "Deployment runbook", "steps")).toBeGreaterThan(
      KnowledgeText.score(query, "Notes", "we mentioned deployment once"),
    )
  })
})

/** Builds a minimal zip archive with deflated entries. */
function zip(entries: Record<string, string>) {
  const encoder = new TextEncoder()
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0
  for (const [name, value] of Object.entries(entries)) {
    const nameBytes = encoder.encode(name)
    const raw = encoder.encode(value)
    const data = new Uint8Array(Bun.deflateSync(raw, { windowBits: -15 }))
    const crc = crc32(raw)
    const local = new Uint8Array(30 + nameBytes.length + data.length)
    const localView = new DataView(local.buffer)
    localView.setUint32(0, 0x04034b50, true)
    localView.setUint16(4, 20, true)
    localView.setUint16(8, 8, true)
    localView.setUint32(14, crc, true)
    localView.setUint32(18, data.length, true)
    localView.setUint32(22, raw.length, true)
    localView.setUint16(26, nameBytes.length, true)
    local.set(nameBytes, 30)
    local.set(data, 30 + nameBytes.length)

    const central = new Uint8Array(46 + nameBytes.length)
    const centralView = new DataView(central.buffer)
    centralView.setUint32(0, 0x02014b50, true)
    centralView.setUint16(4, 20, true)
    centralView.setUint16(6, 20, true)
    centralView.setUint16(10, 8, true)
    centralView.setUint32(16, crc, true)
    centralView.setUint32(20, data.length, true)
    centralView.setUint32(24, raw.length, true)
    centralView.setUint16(28, nameBytes.length, true)
    centralView.setUint32(42, offset, true)
    central.set(nameBytes, 46)

    locals.push(local)
    centrals.push(central)
    offset += local.length
  }
  const centralSize = centrals.reduce((size, part) => size + part.length, 0)
  const end = new Uint8Array(22)
  const endView = new DataView(end.buffer)
  endView.setUint32(0, 0x06054b50, true)
  endView.setUint16(8, centrals.length, true)
  endView.setUint16(10, centrals.length, true)
  endView.setUint32(12, centralSize, true)
  endView.setUint32(16, offset, true)
  return concat([...locals, ...centrals, end])
}

function pdfWithStream(content: string) {
  const stream = new Uint8Array(Bun.deflateSync(new TextEncoder().encode(content)))
  const head = new TextEncoder().encode(
    "%PDF-1.4\n1 0 obj\n<< /Length " + stream.length + " /Filter /FlateDecode >>\nstream\n",
  )
  const tail = new TextEncoder().encode("\nendstream\nendobj\ntrailer\n<<>>\n%%EOF\n")
  return concat([head, stream, tail])
}

function concat(parts: Uint8Array[]) {
  const total = parts.reduce((size, part) => size + part.length, 0)
  const result = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
  }
  return (crc ^ 0xffffffff) >>> 0
}
