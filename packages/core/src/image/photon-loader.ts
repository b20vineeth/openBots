import photonWasm from "#photon-wasm"
import { Effect } from "effect"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { ResizerUnavailableError } from "../image.js"

/**
 * Loads the Photon image runtime once per process.
 *
 * A runtime without a photon wasm artifact (#photon-wasm resolves to the empty string on workerd)
 * has no image runtime, by declaration: it fails typed before touching URLs or module loading. The
 * path resolution and import for runtimes that DO have an artifact stay inside the guard too,
 * because a throw outside it is a defect that escapes typed handling.
 */
export const load = Effect.cached(
  photonWasm === ""
    ? Effect.fail(new ResizerUnavailableError())
    : Effect.tryPromise({
        try: async () => {
          ;(globalThis as typeof globalThis & { __OPENBOTS_PHOTON_WASM_PATH?: string }).__OPENBOTS_PHOTON_WASM_PATH =
            path.isAbsolute(photonWasm) ? photonWasm : fileURLToPath(new URL(photonWasm, import.meta.url))
          return await import("@silvia-odwyer/photon-node")
        },
        catch: () => new ResizerUnavailableError(),
      }),
)
