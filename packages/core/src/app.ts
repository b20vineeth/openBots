export * as App from "./app.js"

import { Context, Layer } from "effect"
import { makeGlobalNode } from "@openbots/util/effect/app-node"

export interface Info {
  readonly name: string
  readonly version: string
  readonly channel: string
}

export const Metadata = Context.Reference<Info>("@openbots/App", {
  defaultValue: () => make(),
})

/**
 * Every application-owned identifier is OpenBots. The defaults are what an unconfigured caller
 * sends, so they must not name another product: a request from this codebase has to be identifiable
 * as OpenBots even when it is the SDK or a test that never set its own metadata.
 */
export function make(input: Partial<Info> = {}): Info {
  return {
    name: input.name ?? "openbots",
    version: input.version ?? "unknown",
    channel: input.channel ?? "unknown",
  }
}

export function useragent(app: Info) {
  return `openbots/${app.channel}/${app.version}/${app.name}`
}

export const layer = (input?: Partial<Info>) => Layer.succeed(Metadata, make(input))

export const configured = (input?: Partial<Info>) =>
  makeGlobalNode({ service: Metadata, layer: layer(input), deps: [] })

export const node = configured()
