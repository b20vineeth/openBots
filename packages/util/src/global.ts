import path from "path"
import fs from "fs"
import os from "os"
import { Context, Effect, Layer } from "effect"
// XDG on runtimes with a home directory; one tmp-rooted directory on workerd.
// The variants resolve through the `workerd` bundle condition, like the
// native-module stubs, so no runtime sniffing happens here.
import { roots } from "#global-roots"
import { Flock } from "./flock.js"
import { makeGlobalNode } from "./effect/app-node.js"

const current = roots("openbots")
const legacy = roots("opencode")
// Every write goes to the canonical namespace. A legacy tree is only ever read, by the migration that
// copies it, because adopting it would keep a new installation writing where the old one left off.
const config = current.config
// The service registration lives in the application's own state directory, and launchers resolve it
// the same way. A legacy `opencode` directory is never adopted here: letting an existing one move the
// registration is what leaves a launcher polling a path the CLI did not write.
const state = current.state
const tmp = current.tmp

const paths = {
  get home() {
    return (
      process.env.OPENBOTS_TEST_HOME ?? process.env.openbots_TEST_HOME ?? process.env.OPENCODE_TEST_HOME ?? os.homedir()
    )
  },
  data: current.data,
  bin: path.join(current.cache, "bin"),
  log: path.join(current.data, "log"),
  repos: path.join(current.data, "repos"),
  cache: current.cache,
  config,
  legacyConfig: legacy.config,
  legacyData: legacy.data,
  legacyCache: legacy.cache,
  state,
  tmp,
}

export const Path = paths

Flock.setGlobal({ state })

export class Service extends Context.Service<Service, Interface>()("@openbots/Global") {}

export interface Interface {
  readonly home: string
  readonly data: string
  readonly cache: string
  readonly config: string
  readonly legacyConfig: string
  readonly legacyData: string
  readonly legacyCache: string
  readonly state: string
  readonly tmp: string
  readonly bin: string
  readonly log: string
  readonly repos: string
}

export function make(input: Partial<Interface> = {}): Interface {
  // The acquired service canonicalizes default tmp; use it instead of Path.tmp for path comparisons.
  return {
    home: Path.home,
    data: Path.data,
    cache: Path.cache,
    config: Path.config,
    legacyConfig: Path.legacyConfig,
    legacyData: Path.legacyData,
    legacyCache: Path.legacyCache,
    state: Path.state,
    tmp: input.tmp ?? Path.tmp,
    bin: Path.bin,
    log: Path.log,
    repos: Path.repos,
    ...input,
  }
}

const acquire = (input: Partial<Interface>) =>
  Effect.gen(function* () {
    const service = Service.of(make(input))
    yield* Effect.promise(() =>
      Promise.all(
        [service.data, service.config, service.state, service.log, service.bin, service.repos, service.tmp].map(
          (directory) => fs.promises.mkdir(directory, { recursive: true }),
        ),
      ),
    )
    const canonicalTmp = yield* Effect.promise(() => fs.promises.realpath(service.tmp))
    return Service.of({ ...service, tmp: input.tmp ?? canonicalTmp })
  })

const layer = Layer.effect(
  Service,
  Effect.suspend(() => acquire({ config: configDirectory() })),
)

export function configDirectory(env: NodeJS.ProcessEnv = process.env) {
  return env.OPENBOTS_CONFIG_DIR ?? env.openbots_CONFIG_DIR ?? env.OPENCODE_CONFIG_DIR ?? Path.config
}

export const node = makeGlobalNode({ service: Service, layer: layer, deps: [] })

export const layerWith = (input: Partial<Interface>) => Layer.effect(Service, acquire(input))

export * as Global from "./global.js"
