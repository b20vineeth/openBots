import { Schema } from "effect"
import type { Storage } from "../sdk/main"

const Stored = Schema.Struct({
  /** The user's chosen zoom per website, by origin, 1 at 100%. */
  sites: Schema.Record(Schema.String, Schema.Finite.check(Schema.isGreaterThan(0))),
})

type Stored = typeof Stored.Type

const empty: Stored = { sites: {} }

/**
 * The zoom the user chose for a website, kept per browser profile so a persistent login and a
 * signed-out session do not share settings.
 *
 * Only a zoom the user picked is remembered; the automatic fit is recomputed every time and never
 * stored, so resizing the panel does not turn one panel width into a permanent choice.
 */
export function createBrowserZoomStore(storage: Storage) {
  const stores = new Map<string, ReturnType<typeof open>>()

  const open = (profile: string) =>
    storage.store(`zoom:${profile}`, {
      schema: Stored,
      initial: empty,
    })

  const store = (profile: string) => {
    const existing = stores.get(profile)

    if (existing) return existing
    const created = open(profile)
    stores.set(profile, created)

    return created
  }

  const sites = (profile: string) => store(profile).value.sites

  return {
    get(profile: string, site: string) {
      return sites(profile)[site]
    },
    set(profile: string, site: string, zoom: number) {
      store(profile).set({ sites: { ...sites(profile), [site]: zoom } })
    },
    /** Forgets the website's zoom, which hands it back to the automatic fit. */
    remove(profile: string, site: string) {
      const { [site]: _removed, ...rest } = sites(profile)

      store(profile).set({ sites: rest })
    },
  }
}
