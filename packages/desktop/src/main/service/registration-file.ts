// The CLI names its registration after the channel it was built for (`filename()` in the CLI's
// service-config): release channels share `service.json`, and every other channel registers
// `service-<channel>.json` — the dev desktop's bundled CLI registers `service-main.json`.
// The desktop has to ask the client for that same file. Looking only at `service.json` misses a
// healthy service on every build whose CLI is not a release channel, so each launch starts a second
// CLI alongside the running one instead of reusing it.
const shared = new Set(["latest", "dev", "beta", "next"])

/** Version of a CLI built from a channel: `0.0.0-<channel>-<build>`, or `local` for a source run. */
export function registrationName(version: string | undefined) {
  const channel = channelOf(version)

  if (channel === undefined || shared.has(channel)) return "service.json"

  return `service-${channel.replace(/[^a-zA-Z0-9._-]/g, "-")}.json`
}

function channelOf(version: string | undefined) {
  if (version === undefined) return undefined
  if (version === "local") return "local"

  return /^0\.0\.0-([a-z][a-z0-9-]*)-/.exec(version)?.[1]
}
