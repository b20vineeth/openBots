import { describe, expect, test } from "bun:test"
import {
  aggregateAvailability,
  capabilityFilterOptions,
  modelAvailabilityLabelKey,
  modelSourceLabelKey,
  visibleModelEntries,
  type ModelSelectionEntry,
} from "./selection-dialog.data"

const entry = (overrides: Partial<ModelSelectionEntry>): ModelSelectionEntry => ({
  key: "openai:gpt-5",
  id: "gpt-5",
  name: "GPT-5",
  providerID: "openai",
  providerName: "OpenAI",
  source: "account",
  availability: "unverified",
  ...overrides,
})

const models = [
  entry({ key: "openai:gpt-5", id: "gpt-5", name: "GPT-5", capabilities: ["text", "vision", "tools"] }),
  entry({
    key: "openai:gpt-5-mini",
    id: "gpt-5-mini",
    name: "GPT-5 Mini",
    capabilities: ["text", "reasoning"],
    availability: "verified",
  }),
  entry({
    key: "openai:unreported",
    id: "unreported-model",
    name: "Unreported",
    capabilities: undefined,
    availability: "unknown",
  }),
]

describe("visibleModelEntries", () => {
  test("matches display names and identifiers case-insensitively", () => {
    expect(visibleModelEntries(models, "MINI", []).map((model) => model.id)).toEqual(["gpt-5-mini"])
    expect(visibleModelEntries(models, "UNREPORTED", []).map((model) => model.id)).toEqual(["unreported-model"])
    expect(visibleModelEntries(models, "missing", [])).toEqual([])
  })

  test("matches identifiers with different punctuation and casing", () => {
    expect(visibleModelEntries(models, "GPT_5 MINI", []).map((model) => model.id)).toEqual(["gpt-5-mini"])
  })

  test("requires every selected capability and excludes unreported capabilities", () => {
    expect(visibleModelEntries(models, "", ["vision"]).map((model) => model.id)).toEqual(["gpt-5"])
    expect(visibleModelEntries(models, "", ["text", "tools"]).map((model) => model.id)).toEqual(["gpt-5"])
    expect(visibleModelEntries(models, "", ["reasoning"]).map((model) => model.id)).toEqual(["gpt-5-mini"])
  })

  test("combines search with capability filters", () => {
    expect(visibleModelEntries(models, "mini", ["vision"])).toEqual([])
    expect(visibleModelEntries(models, "mini", ["reasoning"]).map((model) => model.id)).toEqual(["gpt-5-mini"])
  })
})

describe("capabilityFilterOptions", () => {
  test("offers only capabilities at least one model reports", () => {
    expect(capabilityFilterOptions(models)).toEqual(["text", "vision", "tools", "reasoning"])
    expect(capabilityFilterOptions([])).toEqual([])
    expect(capabilityFilterOptions([entry({ capabilities: undefined })])).toEqual([])
  })
})

describe("aggregateAvailability", () => {
  test("reports a uniform catalog status and flags mixed rows", () => {
    expect(aggregateAvailability([entry({}), entry({ key: "openai:other" })])).toBe("unverified")
    expect(aggregateAvailability(models)).toBe("mixed")
    expect(aggregateAvailability([])).toBeUndefined()
  })
})

describe("label keys", () => {
  test("map every source and availability value", () => {
    expect(modelSourceLabelKey("account")).toBe("model.dialog.source.account")
    expect(modelSourceLabelKey("cli")).toBe("model.dialog.source.cli")
    expect(modelSourceLabelKey("local")).toBe("model.dialog.source.local")
    expect(modelAvailabilityLabelKey("verified")).toBe("model.dialog.availability.verified")
    expect(modelAvailabilityLabelKey("unverified")).toBe("model.dialog.availability.unverified")
    expect(modelAvailabilityLabelKey("unknown")).toBe("model.dialog.availability.unknown")
  })
})
