import { describe, expect, it } from "bun:test"
import { resolveEmbed } from "./pane-embed"

function owner(input: {
  readonly window?: number
  readonly session: string
  readonly tabs: readonly string[]
  readonly focused?: string
  readonly pages?: Readonly<Record<string, string>>
}) {
  return {
    window: input.window ?? 1,
    sessionID: input.session,
    focusedTabID: input.focused ?? input.tabs[0] ?? null,
    tabs: new Map(input.tabs.map((tabID) => [tabID, {}])),
    pages: new Map(Object.entries(input.pages ?? {}).map(([tabID, embed]) => [tabID, { embed }])),
  }
}

describe("browser pane embed lookup", () => {
  it("returns the page's own host embed with the tab it belongs to", () => {
    const pane = owner({ session: "ses_a", tabs: ["tab_1", "tab_2"], pages: { tab_1: "embed-1", tab_2: "embed-2" } })

    expect(resolveEmbed([pane], 1, "ses_a", "tab_1")).toEqual({ tabID: "tab_1", embed: "embed-1" })
    expect(resolveEmbed([pane], 1, "ses_a", "tab_2")).toEqual({ tabID: "tab_2", embed: "embed-2" })
  })

  it("answers with the page it already has, so no second view is created", () => {
    const pane = owner({ session: "ses_a", tabs: ["tab_1"], pages: { tab_1: "embed-1" } })

    const first = resolveEmbed([pane], 1, "ses_a", "tab_1")
    const again = resolveEmbed([pane], 1, "ses_a", "tab_1")

    expect(again).toEqual(first)
    expect(pane.pages.size).toBe(1)
  })

  it("names the tab but no embed until the pane creates its page", () => {
    const pane = owner({ session: "ses_a", tabs: ["tab_1"] })

    expect(resolveEmbed([pane], 1, "ses_a", "tab_1")).toEqual({ tabID: "tab_1", embed: null })
  })

  it("rejects another chat's session", () => {
    const pane = owner({ session: "ses_a", tabs: ["tab_1"], pages: { tab_1: "embed-1" } })

    expect(() => resolveEmbed([pane], 1, "ses_b", "tab_1")).toThrow("browser.pane.unavailable")
  })

  it("rejects another window's pane", () => {
    const pane = owner({ session: "ses_a", tabs: ["tab_1"], pages: { tab_1: "embed-1" } })

    expect(() => resolveEmbed([pane], 2, "ses_a", "tab_1")).toThrow("browser.pane.unavailable")
  })

  it("rejects a tab the session's own inventory does not list", () => {
    const pane = owner({ session: "ses_a", tabs: ["tab_1"], pages: { tab_1: "embed-1" } })

    expect(() => resolveEmbed([pane], 1, "ses_a", "tab_other")).toThrow("browser.pane.unavailable")
  })

  it("falls back to the tab the pane focused, such as a just-opened page", () => {
    const pane = owner({
      session: "ses_a",
      tabs: ["tab_1", "tab_2"],
      focused: "tab_2",
      pages: { tab_1: "embed-1", tab_2: "embed-2" },
    })

    expect(resolveEmbed([pane], 1, "ses_a")).toEqual({ tabID: "tab_2", embed: "embed-2" })
  })

  it("answers for a tab whose page the pane has not created yet", () => {
    const pane = owner({ session: "ses_a", tabs: ["tab_1", "tab_2"], focused: "tab_2" })

    expect(resolveEmbed([pane], 1, "ses_a")).toEqual({ tabID: "tab_2", embed: null })
  })

  it("rejects a session with no focused tab and no tab named", () => {
    const pane = { ...owner({ session: "ses_a", tabs: ["tab_1"] }), focusedTabID: null }

    expect(() => resolveEmbed([pane], 1, "ses_a")).toThrow("browser.pane.unavailable")
  })
})
