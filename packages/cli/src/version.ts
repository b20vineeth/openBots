import { Option, Schema } from "effect"

declare const openbots_VERSION: string
declare const openbots_CHANNEL: string
declare const openbots_ARTIFACT: string
declare const openbots_RELEASE_HIGHLIGHTS: string

const version = typeof openbots_VERSION === "string" ? openbots_VERSION : "local"
const channel = typeof openbots_CHANNEL === "string" ? openbots_CHANNEL : "local"
const artifact = typeof openbots_ARTIFACT === "string" ? openbots_ARTIFACT : "cli"
// Stable release builds embed the release notes' Highlights; every other build has none.
const highlights =
  typeof openbots_RELEASE_HIGHLIGHTS === "string"
    ? Option.getOrElse(
        Schema.decodeUnknownOption(
          Schema.fromJsonString(Schema.Array(Schema.Struct({ title: Schema.String, body: Schema.String }))),
        )(openbots_RELEASE_HIGHLIGHTS),
        () => [],
      )
    : []

export {
  version as openbots_VERSION,
  channel as openbots_CHANNEL,
  artifact as openbots_ARTIFACT,
  highlights as openbots_HIGHLIGHTS,
}
export const openbots_LOCAL = channel === "local"
