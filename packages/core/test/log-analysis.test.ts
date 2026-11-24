import { describe, expect, test } from "bun:test"
import { LogDiagnostics } from "@openbots/core/log-analysis"

const sample = `2026-11-24T10:00:00Z ERROR [checkout] [trace=abc123] Payment failed: card_declined token=sk-abcdefghijklmnopqrstuvwx
    at com.shop.PaymentService.charge(PaymentService.java:42)
    at org.springframework.web.servlet.DispatcherServlet.doDispatch(DispatcherServlet.java:1)
2026-11-24T10:00:01Z INFO [checkout] [trace=abc123] retrying payment
2026-11-24T10:00:02Z ERROR [checkout] [trace=abc123] Payment failed: card_declined token=sk-abcdefghijklmnopqrstuvwx
`

describe("log analysis", () => {
  test("parses text entries, keeps the stack with its error and redacts credential-shaped values", () => {
    const result = LogDiagnostics.analyze({ text: sample, source: "logs/app.log" })
    expect(result.counts).toMatchObject({ total: 3, errors: 2, warnings: 0, groups: 1, stacks: 1 })
    expect(result.entries[0]).toMatchObject({
      line: 1,
      level: "error",
      timestamp: Date.parse("2026-11-24T10:00:00Z"),
      service: "checkout",
      traceID: "abc123",
    })
    expect(result.entries[0]?.message).not.toContain("sk-abcdefghijklmnopqrstuvwx")
    expect(result.files).toEqual(["logs/app.log"])
    expect(result.truncated).toBe(false)
  })

  test("uses a stable signature to group duplicate errors and correlate related lines", () => {
    const result = LogDiagnostics.analyze({ text: sample })
    const group = result.groups[0]!
    expect(group.count).toBe(2)
    expect(group.correlationIDs).toEqual(["abc123"])
    expect(group.relatedLines).toEqual([4])
    expect(group.firstAt).toBe(Date.parse("2026-11-24T10:00:00Z"))
    expect(group.lastAt).toBe(Date.parse("2026-11-24T10:00:02Z"))
    expect(group.lines).toEqual([1, 5])
  })

  test("parses Java frames and marks framework frames as non-application", () => {
    const stack = LogDiagnostics.parseStack(
      [
        "java.lang.NullPointerException: shipment is missing",
        "\tat com.shop.ShipmentService.load(ShipmentService.java:42)",
        "\tat org.springframework.web.servlet.DispatcherServlet.doDispatch(DispatcherServlet.java:1)",
        "Caused by: java.lang.IllegalStateException: repository returned null",
      ].join("\n"),
    )
    expect(stack).toMatchObject({
      exception: "java.lang.NullPointerException",
      message: "shipment is missing",
      rootCause: "java.lang.IllegalStateException: repository returned null",
      language: "java",
    })
    expect(stack.frames[0]).toMatchObject({
      file: "ShipmentService.java",
      line: 42,
      className: "com.shop.ShipmentService",
      method: "load",
      application: true,
    })
    expect(stack.frames[1]).toMatchObject({ application: false })
  })

  test("parses Python tracebacks and JSON log entries", () => {
    const stack = LogDiagnostics.parseStack(
      ['Traceback (most recent call last):', '  File "worker.py", line 12, in handle', "ValueError: invalid payload"].join(
        "\n",
      ),
    )
    expect(stack).toMatchObject({ exception: "ValueError", message: "invalid payload", language: "python" })
    expect(stack.frames[0]).toMatchObject({ file: "worker.py", line: 12, method: "handle", application: true })

    const result = LogDiagnostics.analyze({
      text: JSON.stringify({
        timestamp: "2026-11-24T10:00:00Z",
        level: "ERROR",
        message: "handler crashed",
        service: "worker",
        traceId: "trace-1",
        error: { type: "TypeError", stack: "TypeError: handler crashed\n    at handle (src/worker.ts:10:5)" },
      }),
    })
    expect(result.entries[0]).toMatchObject({ level: "error", service: "worker", traceID: "trace-1", exception: "TypeError" })
    expect(result.stacks[0]?.frames[0]).toMatchObject({ language: "typescript", application: true })
  })

  test("honours a time range and entry bound", () => {
    const ranged = LogDiagnostics.analyze({
      text: sample,
      since: Date.parse("2026-11-24T10:00:01Z"),
      until: Date.parse("2026-11-24T10:00:02Z"),
    })
    expect(ranged.counts.total).toBe(2)
    expect(ranged.entries.map((entry) => entry.line)).toEqual([4, 5])
    expect(ranged.limitations).toContain("Entries without a parseable timestamp were excluded by the requested time range.")

    const bounded = LogDiagnostics.analyze({ text: sample, maxEntries: 1 })
    expect(bounded.counts.total).toBe(1)
    expect(bounded.entries[0]?.line).toBe(1)
    expect(bounded.truncated).toBe(true)
  })

  test("reports confirmed facts separately from a hypothesis", () => {
    const result = LogDiagnostics.analyze({ text: sample })
    const rca = result.rca!
    expect(rca.summary).toContain("Payment failed")
    expect(rca.confirmed.some((fact) => fact.includes("log entries share"))).toBe(true)
    expect(rca.confirmed.some((fact) => fact.includes("PaymentService.java:42"))).toBe(true)
    expect(rca.hypotheses).toHaveLength(1)
    expect(rca.hypotheses[0]?.confidence).toBe("high")
    expect(rca.remaining.join(" ")).toContain("not confirmed")
    expect(rca.sourceReferences).toContain("PaymentService.java:42")
  })
})
