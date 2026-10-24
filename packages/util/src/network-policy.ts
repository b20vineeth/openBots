export class BlockedNetworkRequestError extends Error {
  readonly _tag = "BlockedNetworkRequestError"
  readonly url: string
  readonly hostname: string

  constructor(url: string, hostname: string) {
    super(
      `OpenBots network policy violation: blocked request to OpenCode-owned destination '${hostname}' (${url}). Direct independent providers or local models must be used instead.`,
    )
    this.name = "BlockedNetworkRequestError"
    this.url = url
    this.hostname = hostname
  }
}

/**
 * List of verified OpenCode-owned root domains.
 * All requests to these domains or their subdomains are strictly denied.
 */
const BLOCKED_OPENCODE_DOMAINS = [
  "opencode.ai",
  "opncd.ai",
] as const

/**
 * Evaluates whether a given hostname is an OpenCode-owned domain or subdomain.
 * Matches exact domain or *.domain (e.g., models.opencode.ai, dev.opncd.ai).
 * Does NOT block similar-looking unrelated domains such as opencode.ai.example.org or notopencode.ai.
 */
export function isOpenCodeDomain(hostname: string): boolean {
  if (!hostname) return false
  const clean = hostname.toLowerCase().trim().replace(/^\.+/, "").replace(/\.+$/, "")
  // Handle IPv6 brackets if present
  const unbracketed = clean.startsWith("[") && clean.endsWith("]") ? clean.slice(1, -1) : clean

  for (const domain of BLOCKED_OPENCODE_DOMAINS) {
    if (unbracketed === domain) return true
    if (unbracketed.endsWith(`.${domain}`)) return true
  }
  return false
}

/**
 * Validates a target URL against the OpenBots Zero OpenCode network policy.
 * Throws a BlockedNetworkRequestError immediately if the URL targets an OpenCode-owned domain.
 * This check runs before any socket connection, handshake, headers, credentials, or payload data are transmitted.
 */
export function assertAllowedUrl(input: string | URL): URL {
  let parsed: URL
  if (input instanceof URL) {
    parsed = input
  } else {
    try {
      parsed = new URL(input)
    } catch (cause) {
      // If unparseable as a full URL, do not allow it if it contains blocked host strings
      const raw = String(input).toLowerCase()
      for (const domain of BLOCKED_OPENCODE_DOMAINS) {
        if (raw.includes(domain)) {
          throw new BlockedNetworkRequestError(String(input), domain)
        }
      }
      throw cause
    }
  }

  if (isOpenCodeDomain(parsed.hostname)) {
    throw new BlockedNetworkRequestError(parsed.href, parsed.hostname)
  }

  return parsed
}

/**
 * Checks whether a URL is permitted under the network policy without throwing.
 */
export function isAllowedUrl(input: string | URL): boolean {
  try {
    assertAllowedUrl(input)
    return true
  } catch {
    return false
  }
}
