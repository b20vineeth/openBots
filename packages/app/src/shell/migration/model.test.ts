import { describe, expect, test } from "bun:test"
import {
  detectedCategories,
  needsAttention,
  restoreOutcome,
  startOnce,
  type MigrationStatus,
} from "./model"

const base: MigrationStatus = {
  phase: "none",
  required: false,
  legacy: { config: false, data: false },
  counts: { config: 0, skills: 0, plans: 0, databases: 0, projects: 0 },
  copies: [],
  conflicts: [],
}

const status = (patch: Partial<MigrationStatus>): MigrationStatus => ({ ...base, ...patch })

describe("migration offer", () => {
  test("a fresh installation is never offered a restore", () => {
    expect(needsAttention(base)).toBe(false)
    expect(needsAttention(status({ phase: "completed" }))).toBe(false)
  })

  test("available and conflicting legacy data both need a decision", () => {
    expect(needsAttention(status({ phase: "available", legacy: { config: true, data: false } }))).toBe(true)
    expect(needsAttention(status({ phase: "conflict", legacy: { config: true, data: true } }))).toBe(true)
  })

  test("a failed migration is offered again only while legacy data still exists", () => {
    expect(needsAttention(status({ phase: "failed", legacy: { config: true, data: false } }))).toBe(true)
    expect(needsAttention(status({ phase: "failed" }))).toBe(false)
  })

  test("a running migration is reported, not restarted", () => {
    expect(needsAttention(status({ phase: "running", required: true }))).toBe(true)
  })
})

describe("displayed categories", () => {
  test("only categories the endpoint counted are shown", () => {
    expect(
      detectedCategories(
        status({
          counts: { config: 2, skills: 0, plans: 1, databases: 1, projects: 3 },
        }),
      ),
    ).toEqual(["projects", "conversations", "settings", "providers", "plans"])
  })

  test("an empty count hides the category", () => {
    expect(detectedCategories(status({ counts: { ...base.counts, databases: 0 } }))).toEqual([])
  })
})

describe("restore outcome", () => {
  test("completed with no conflicts is a successful restore", () => {
    expect(restoreOutcome(status({ phase: "completed" }))).toBe("completed")
  })

  test("leftover conflicts prevent a success report", () => {
    expect(
      restoreOutcome(
        status({
          phase: "completed",
          conflicts: [{ from: "a", to: "b", reason: "exists" }],
        }),
      ),
    ).toBe("conflict")
  })

  test("any other phase is an incomplete restore", () => {
    expect(restoreOutcome(status({ phase: "available" }))).toBe("failed")
    expect(restoreOutcome(status({ phase: "failed" }))).toBe("failed")
  })
})

describe("duplicate submission guard", () => {
  test("the second call joins the first instead of starting a copy", async () => {
    let runs = 0
    let release: () => void = () => {}

    const gate = new Promise<void>((resolve) => (release = resolve))

    const first = startOnce("server", async () => {
      runs += 1
      await gate

      return "done"
    })

    const second = startOnce("server", async () => {
      runs += 1

      return "other"
    })

    expect(first.started).toBe(true)
    expect(second.started).toBe(false)
    release()

    expect(await first.promise).toBe("done")
    expect(await second.promise).toBe("done")
    expect(runs).toBe(1)

    const third = startOnce("server", async () => "again")
    expect(third.started).toBe(true)
    expect(await third.promise).toBe("again")
  })
})
