// The CLI names its registration after the channel it was built for (`filename()` in the CLI's
// services/service-config): release channels share `service.json`, and every other channel registers
// `service-<channel>.json`, sanitized the same way the build sanitizes a branch name and with its
// case preserved (`fix/OB-packaged-startup` builds channel `fix-OB-packaged-startup`).
// The desktop has only the version to go on, so it recovers that same channel from it: everything
// between the `0.0.0-` prefix and the trailing build stamp. Reading it with a lower-case-only pattern
// silently turned `fix-OB-…` into `fix`, naming `service-fix.json` — a file no CLI writes — so the
// packaged app never found the backend it had just started and started another one every 30 s.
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

  // The build stamp is the final run of digits, so a channel keeps any `-` or `.` of its own.
  return /^0\.0\.0-(.+)-[0-9]+$/.exec(version)?.[1]
}
