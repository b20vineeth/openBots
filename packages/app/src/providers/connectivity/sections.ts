/**
 * AI provider connectivity is grouped by how a provider is reached, because that decides the
 * connection flow: an API key, a CLI login, a local server, or a remote gateway.
 *
 * Nothing here invents a provider the build cannot reach: the API and local groups come from the
 * server's catalog, the CLI group from real detection, and remote entries are always reported as
 * setup-required.
 */

export type ConnectivityApiProvider = { id: string; name: string }

export type ConnectivityKind = "api" | "local" | "legacy"

/** OpenCode-hosted sign-in (`opencode`, `opencode-go`, `console-*`): retired from this surface. */
const LEGACY_HOSTED = new Set(["opencode", "opencode-go"])

const LEGACY_PREFIX = "console-"

/** Local inference servers speak an OpenAI-compatible API and need no credential. */
const LOCAL = new Set(["ollama", "lmstudio"])

/** Remote transports the build has no gateway for yet; shown so the gap is explicit. */
export const REMOTE_PROVIDERS = ["ssh", "gateway", "tunnel", "custom"] as const

export function classifyApiProvider(id: string): ConnectivityKind {
  if (LEGACY_HOSTED.has(id) || id.startsWith(LEGACY_PREFIX)) return "legacy"

  if (LOCAL.has(id)) return "local"

  return "api"
}

export function groupConnectivity(input: { api: readonly ConnectivityApiProvider[] }) {
  const visible = input.api.filter((provider) => classifyApiProvider(provider.id) !== "legacy")
  const local = visible.filter((provider) => classifyApiProvider(provider.id) === "local")

  return {
    api: visible.filter((provider) => classifyApiProvider(provider.id) === "api"),
    local,
    remote: REMOTE_PROVIDERS,
  }
}
