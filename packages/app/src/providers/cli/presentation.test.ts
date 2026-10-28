import { describe, expect, test } from "bun:test"
import type { CliModel } from "./presentation"
import {
  filterModels,
  formatContextWindow,
  statusIconName,
  statusLabelKey,
  statusTone,
} from "./presentation"

const model = (
  id: string,
  capabilities: CliModel["capabilities"],
  contextWindow?: number,
): CliModel => ({
  id,
  name: id,
  providerID: "anthropic",
  connection: "cli",
  cliID: "claude",
  availability: "unverified",
  capabilities,
  default: false,
  source: "catalog",
  ...(contextWindow === undefined ? {} : { contextWindow }),
})

const models = [
  model("sonnet", ["text", "tools"], 200_000),
  model("opus", ["text", "reasoning", "vision"]),
  model("haiku", ["text"]),
]

describe("filterModels", () => {
  test("matches name, id, and provider text", () => {
    expect(filterModels(models, "son", []).map((item) => item.id)).toEqual(["sonnet"])
    expect(filterModels(models, "ANTHROPIC", [])).toHaveLength(3)
    expect(filterModels(models, "missing", [])).toEqual([])
  })

  test("requires every selected capability", () => {
    expect(filterModels(models, "", ["vision"]).map((item) => item.id)).toEqual(["opus"])
    expect(filterModels(models, "", ["text", "tools"]).map((item) => item.id)).toEqual(["sonnet"])
    expect(filterModels(models, "", ["text", "vision"]).map((item) => item.id)).toEqual(["opus"])
  })
})

describe("CLI status presentation", () => {
  test("keeps verified and unverified states visually distinct", () => {
    expect(statusLabelKey("connected")).toBe("cli.status.connected")
    expect(statusLabelKey("unverified")).toBe("cli.status.unverified")
    expect(statusTone("connected")).toBe("success")
    expect(statusTone("unverified")).toBe("warning")
    expect(statusTone("expired")).toBe("danger")
    expect(statusIconName("connected")).toBe("check-circle-2")
    expect(statusIconName("error")).toBe("alert-circle")
  })
})

describe("formatContextWindow", () => {
  test("leaves unreported context undefined", () => {
    expect(formatContextWindow(undefined)).toBeUndefined()
    expect(formatContextWindow(128_000)).toBe("128K")
    expect(formatContextWindow(1_000_000)).toBe("1M")
  })
})
