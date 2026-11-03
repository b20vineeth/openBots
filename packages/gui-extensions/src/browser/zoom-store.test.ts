import { describe, expect, it } from "bun:test"
import { Option, Schema } from "effect"
import type { Storage } from "../sdk/main"
import { createBrowserZoomStore } from "./zoom-store"

/** The extension's main-process storage, with the schema-decoding and write behaviour it documents. */
function storage() {
  const values = new Map<string, unknown>()
  const writes: { key: string; value: unknown }[] = []
  const backing: Storage = {
    values,
    writes,
    store(key: string, options: { readonly schema: Schema.ConstraintCodec<unknown, unknown>; readonly initial: unknown }) {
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
      values.delete(key)
    },
  } as unknown as Storage // SAFETY: only the store surface the pane uses is exercised here.

  return { backing, values, writes }
}

const site = "https://example.com"
const other = "https://other.example"

describe("browser zoom store", () => {
  it("remembers a zoom per website", () => {
    const store = createBrowserZoomStore(storage().backing)

    expect(store.get("persistent", site)).toBeUndefined()
    store.set("persistent", site, 0.8)
    expect(store.get("persistent", site)).toBe(0.8)
    expect(store.get("persistent", other)).toBeUndefined()
  })

  it("keeps each website's choice when another changes", () => {
    const store = createBrowserZoomStore(storage().backing)

    store.set("persistent", site, 0.8)
    store.set("persistent", other, 1.3)

    expect(store.get("persistent", site)).toBe(0.8)
    expect(store.get("persistent", other)).toBe(1.3)
  })

  it("forgets a website's zoom", () => {
    const store = createBrowserZoomStore(storage().backing)

    store.set("persistent", site, 0.7)
    store.set("persistent", other, 1.2)
    store.remove("persistent", site)

    expect(store.get("persistent", site)).toBeUndefined()
    expect(store.get("persistent", other)).toBe(1.2)
  })

  it("keeps profiles apart, so signing out does not inherit a choice", () => {
    const store = createBrowserZoomStore(storage().backing)

    store.set("persistent", site, 0.8)

    expect(store.get("ephemeral", site)).toBeUndefined()
  })

  it("writes under the profile's own key and reads it back", () => {
    const { backing, writes } = storage()

    const store = createBrowserZoomStore(backing)
    store.set("persistent", site, 0.9)

    expect(writes.map((write) => write.key)).toEqual(["zoom:persistent"])
    expect(createBrowserZoomStore(backing).get("persistent", site)).toBe(0.9)
  })

  it("drops a stored value it cannot decode", () => {
    const { backing, values } = storage()
    values.set("zoom:persistent", { sites: { [site]: "wide" } })

    expect(createBrowserZoomStore(backing).get("persistent", site)).toBeUndefined()
  })
})
