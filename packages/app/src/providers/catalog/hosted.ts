/**
 * OpenBots connects model providers directly. The OpenCode-hosted sign-in and subscription
 * providers (`opencode`, `opencode-go`, and the `console-*` workspace providers) are retired, so
 * they never reach a connection flow: their sign-in also carried the Console device login, which
 * would reach a hosted endpoint this build no longer offers.
 */
const RETIRED_HOSTED = new Set(["opencode", "opencode-go"])

const RETIRED_PREFIX = "console-"

export function isRetiredHostedProvider(id: string) {
  return RETIRED_HOSTED.has(id) || id.startsWith(RETIRED_PREFIX)
}
