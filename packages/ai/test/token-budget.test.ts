import { describe, expect, test } from "bun:test"
import { budgetFor, estimate, plan, targets, type Section } from "../src/token-budget"

const text = (tokens: number) => "x".repeat(tokens * 4)

const section = (id: string, priority: number, tokens: number, overrides: Partial<Section> = {}): Section => ({
  id,
  priority,
  text: text(tokens),
  ...overrides,
})

describe("token budget", () => {
  test("estimates prose and code differently, because code tokenizes denser", () => {
    expect(estimate(text(10))).toBe(10)
    expect(estimate("x".repeat(30), "code")).toBe(10)
    expect(estimate("x".repeat(30), "prose")).toBe(8)
    expect(estimate("")).toBe(0)
  })

  test("a mode target is used unless the model window is smaller", () => {
    expect(budgetFor("balanced")).toBe(targets.balanced)
    expect(budgetFor("economy")).toBe(8_000)
    expect(budgetFor("deep", 32_000)).toBe(24_000)
    // A window smaller than the target wins; the target never raises it.
    expect(budgetFor("deep", 8_000)).toBe(6_000)
    expect(budgetFor("balanced", 0)).toBe(targets.balanced)
  })

  test("keeps what fits, drops the least important first, and never reorders the rest", () => {
    const result = plan({
      budget: 4_000,
      sections: [
        section("history", 5, 400),
        section("request", 1, 400, { mandatory: true }),
        section("code", 3, 500),
        section("security", 1, 200, { mandatory: true }),
      ],
    })

    // 4000 budget reserves 1000, leaving 3000: the two mandatory blocks (600) plus code (500) and
    // history (400) fit with room to spare, and declaration order is preserved in `kept`.
    expect(result.kept).toEqual(["history", "request", "code", "security"])
    expect(result.dropped).toEqual([])
    expect(result.usable).toBe(3_000)
    expect(result.estimated).toBe(1_500)
    expect(result.expanded).toBe(false)
  })

  test("drops optional context instead of exceeding the budget", () => {
    const result = plan({
      budget: 4_000,
      sections: [
        section("request", 1, 200, { mandatory: true }),
        section("code", 2, 2_000),
        section("logs", 6, 2_000),
      ],
    })

    expect(result.kept).toEqual(["request", "code"])
    expect(result.dropped).toEqual(["logs"])
    expect(result.estimated).toBe(2_200)
  })

  test("a dropped block is never truncated, so the caller can retrieve it later", () => {
    const result = plan({ budget: 4_000, sections: [section("huge", 1, 5_000)] })

    expect(result.kept).toEqual([])
    expect(result.dropped).toEqual(["huge"])
    expect(result.estimated).toBe(0)
  })

  test("mandatory context is kept even when it alone exceeds the budget, and says why", () => {
    const result = plan({
      budget: 4_000,
      // Usable is 3000 here, so 3500 of mandatory security policy no longer fits.
      sections: [section("security", 1, 3_500, { mandatory: true }), section("logs", 9, 1_000)],
    })

    expect(result.kept).toEqual(["security"])
    expect(result.dropped).toEqual(["logs"])
    expect(result.expanded).toBe(true)
    expect(result.reason).toContain("3500")
    expect(result.reason).toContain("3000")
  })

  test("mandatory context that exactly fills the budget is not reported as an expansion", () => {
    const result = plan({
      budget: 4_000,
      sections: [section("security", 1, 3_000, { mandatory: true }), section("logs", 9, 1_000)],
    })

    expect(result.kept).toEqual(["security"])
    expect(result.dropped).toEqual(["logs"])
    expect(result.expanded).toBe(false)
    expect(result.reason).toBeUndefined()
  })

  test("equal priorities keep declaration order, so two runs produce the same plan", () => {
    const sections = [section("first", 2, 100), section("second", 2, 100), section("third", 2, 100)]
    const once = plan({ budget: 8_000, sections })
    const twice = plan({ budget: 8_000, sections })

    expect(once.kept).toEqual(["first", "second", "third"])
    expect(twice).toEqual(once)
  })

  test("a zero budget keeps only what is mandatory", () => {
    const result = plan({
      budget: 0,
      sections: [section("request", 1, 10, { mandatory: true }), section("logs", 2, 10)],
    })

    expect(result.kept).toEqual(["request"])
    expect(result.usable).toBe(0)
    expect(result.expanded).toBe(true)
  })
})
