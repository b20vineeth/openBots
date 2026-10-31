import { describe, expect, it } from "bun:test"
import { Browser } from "@openbots/plugin-browser/rpc"
import { Option, Schema } from "effect"
import type { Storage } from "../sdk/main"
import { createBrowserRestoreStore } from "./restore"

const session = "ses_00000000000000000000000001"
const other = "ses_00000000000000000000000002"
const key = (id: string) => `http://server.example\n${id}`
/** The extension namespace the store writes under, which is what storage sees. */
const storedKey = (id: string) => `restore:${key(id)}`
const tabA = Browser.TabID.make(`tab_${crypto.randomUUID()}`)
const tabB = Browser.TabID.make(`tab_${crypto.randomUUID()}`)

/** The extension's main-process storage, with the schema-decoding and write behaviour it documents. */
function storage(stored: Record<string, unknown> = {}) {
  const values = new Map(Object.entries(stored))
  const writes: { key: string; value: unknown }[] = []
  const removed: string[] = []

  return {
    values,
    writes,
    removed,
    store(
      key: string,
      options: { readonly schema: Schema.ConstraintCodec<unknown, unknown>; readonly initial: unknown },
    ) {
      return {
        get value() {
          const raw = values.get(key)
          if (raw === undefined) return options.initial
          const decoded = Schema.decodeUnknownOption(options.schema)(raw)

          return Option.isSome(decoded) ? decoded.value : options.initial
        },
        set(value: unknown) {
          values.set(key, value)
          writes.push({ key, value })
        },
      }
    },
    remove(key: string) {
      removed.push(key)
      values.delete(key)
    },
  }
}

const store = (fake: ReturnType<typeof storage>) =>
  createBrowserRestoreStore(fake as unknown as Storage)

describe("browser restore store", () => {
  it("keeps the tabs and focus a session had", () => {
    const fake = storage()
    const restore = store(fake)

    restore.save(key(session), { tabs: [{ id: tabA, url: "https://example.com/docs" }], focusedTabID: tabA })

    expect(restore.load(key(session))).toEqual({
      tabs: [{ id: tabA, url: "https://example.com/docs" }],
      focusedTabID: tabA,
    })
  })

  // Recovery metadata is what a new view needs to be built: who the tab is, where it was, and which
  // one was showing. Nothing from the page, the session's cookies, or who controlled the browser.
  it("persists only identity, address and focus", () => {
    const fake = storage()
    const restore = store(fake)

    restore.save(key(session), {
      tabs: [{ id: tabA, url: "https://example.com/login", title: "Sign in", generation: 7 }],
      focusedTabID: tabB,
      ownership: "USER_CONTROL",
      cookies: [{ name: "sid", value: "secret" }],
    } as never)

    expect(fake.writes).toEqual([
      { key: storedKey(session), value: { tabs: [{ id: tabA, url: "https://example.com/login" }], focusedTabID: tabB } },
    ])
    expect(JSON.stringify(fake.values.get(key(session)) ?? fake.writes[0]?.value)).not.toContain("secret")
    expect(JSON.stringify(fake.writes[0]?.value)).not.toContain("USER_CONTROL")
  })

  // Only the decoded fields reach the pane: a row that grew a title, a cookie or an owner keeps no
  // way to bring them back, so recovery can rebuild a view but never re-grant what the row describes.
  it("drops anything in a stored row that is not tab identity or address", () => {
    const fake = storage({
      [storedKey(session)]: {
        tabs: [{ id: tabA, url: "https://example.com/", title: "Example", cookies: "secret" }],
        focusedTabID: tabA,
        ownership: "USER_CONTROL",
      },
    })

    const loaded = store(fake).load(key(session))

    expect(loaded).toEqual({ tabs: [{ id: tabA, url: "https://example.com/" }], focusedTabID: tabA })
    expect(loaded.tabs[0]).not.toHaveProperty("cookies")
    expect(loaded).not.toHaveProperty("ownership")
  })

  it("reads corrupt or half-written rows as no tabs instead of failing", () => {
    for (const row of [
      { tabs: [{ id: "tab-not-a-uuid", url: "https://example.com" }], focusedTabID: null },
      { tabs: "not a list" },
      { tabs: [{ id: tabA, url: 42 }] },
      null,
      [],
    ])
      expect(store(storage({ [storedKey(session)]: row })).load(key(session))).toEqual({
        tabs: [],
        focusedTabID: null,
      })
  })

  it("does not rewrite a row that did not change", () => {
    const fake = storage()
    const restore = store(fake)
    const state = { tabs: [{ id: tabA, url: "https://example.com/" }], focusedTabID: tabA }

    restore.save(key(session), state)
    restore.save(key(session), state)

    expect(fake.writes).toHaveLength(1)
  })

  it("keeps each session's tabs apart", () => {
    const fake = storage()
    const restore = store(fake)

    restore.save(key(session), { tabs: [{ id: tabA, url: "https://a.example/" }], focusedTabID: tabA })
    restore.save(key(other), { tabs: [{ id: tabB, url: "https://b.example/" }], focusedTabID: tabB })

    expect(restore.load(key(session)).tabs.map((tab) => tab.id)).toEqual([tabA])
    expect(restore.load(key(other)).tabs.map((tab) => tab.id)).toEqual([tabB])
  })

  it("forgets a session's tabs when its browser is closed", () => {
    const fake = storage()
    const restore = store(fake)

    restore.save(key(session), { tabs: [{ id: tabA, url: "https://example.com/" }], focusedTabID: tabA })
    restore.remove(key(session))

    expect(restore.load(key(session))).toEqual({ tabs: [], focusedTabID: null })
    expect(fake.removed).toContain(storedKey(session))
  })
})
