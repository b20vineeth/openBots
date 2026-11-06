export * as NetworkPolicy from "./policy.js"

import { isIP } from "node:net"
import { NetworkAddress } from "./address.js"

/**
 * - `none`: no agent-controlled external request is permitted.
 * - `public`: public destinations only; private, link-local, and metadata are refused.
 * - `restricted`: only listed hosts, and only at public addresses unless also listed as private.
 * - `private`: listed hosts may resolve to private addresses (local models, internal services).
 */
export type Mode = "none" | "public" | "restricted" | "private"

export interface Settings {
  readonly mode: Mode
  /** Public hosts the project may reach. `example.com` also matches `api.example.com`. */
  readonly allow: ReadonlyArray<string>
  /** Hosts allowed to resolve to private, loopback, or unique-local addresses. */
  readonly private: ReadonlyArray<string>
  readonly revision: number
}

export const DEFAULT: Settings = { mode: "public", allow: [], private: [], revision: 1 }

export type ReasonCode =
  | "public_destination"
  | "private_destination_approved"
  | "network_disabled"
  | "private_destination"
  | "metadata_destination"
  | "host_not_allowed"
  | "unsupported_scheme"
  | "invalid_url"
  | "mixed_resolution"
  | "unresolvable"
  | "sandbox_denied"

export interface Decision {
  readonly effect: "allow" | "deny"
  readonly reason: ReasonCode
  readonly message: string
  /** True when the destination needs a `network.private` capability rather than `network.public`. */
  readonly private: boolean
}

const deny = (reason: ReasonCode, message: string, privateDestination = false): Decision => ({
  effect: "deny",
  reason,
  message,
  private: privateDestination,
})

const allow = (reason: ReasonCode, privateDestination: boolean): Decision => ({
  effect: "allow",
  reason,
  message: privateDestination ? "private destination approved by project policy" : "public destination",
  private: privateDestination,
})

/** Exact host or a subdomain of a listed host; `evil-example.com` never matches `example.com`. */
export function hostListed(hostname: string, list: ReadonlyArray<string>) {
  const host = NetworkAddress.normalizeHost(hostname)
  return list.some((entry) => {
    const normalized = NetworkAddress.normalizeHost(entry.trim())
    if (!normalized) return false
    return host === normalized || host.endsWith(`.${normalized}`)
  })
}

/** Validates the destination before any resolution: scheme, host shape, and metadata names. */
export function checkDestination(input: { url: URL; settings: Settings }): Decision | undefined {
  if (input.url.protocol !== "http:" && input.url.protocol !== "https:") {
    return deny("unsupported_scheme", `unsupported scheme ${input.url.protocol}`)
  }
  if (!input.url.hostname) return deny("invalid_url", "destination has no host")
  const host = NetworkAddress.normalizeHost(input.url.hostname)
  if (NetworkAddress.isMetadataHost(host)) return deny("metadata_destination", `cloud metadata destination ${host}`)
  // A literal address needs no resolution, so its class is decided here and outranks an allowlist:
  // listing a host must never turn a metadata address into a permitted destination.
  if (isIP(host) !== 0) {
    const category = NetworkAddress.classifyAddress(host)
    if (category === "metadata") return deny("metadata_destination", `${host} is a cloud metadata address`)
    if (category !== "public" && input.settings.mode !== "private")
      return deny("private_destination", `${host} is a ${category.replaceAll("-", " ")} address`)
    if (category !== "public" && !hostListed(host, input.settings.private))
      return deny("private_destination", `${host} is a ${category.replaceAll("-", " ")} address`)
  }
  if (input.settings.mode === "none") return deny("network_disabled", "network access is disabled for this project")
  if ((input.settings.mode === "restricted" || input.settings.mode === "private") && !hostListed(host, [...input.settings.allow, ...input.settings.private])) {
    return deny("host_not_allowed", `${host} is not in the project's allowed destinations`)
  }
  return undefined
}

/**
 * Classifies every resolved address and decides whether the connection may be made. Requiring all
 * addresses to agree is what stops a name that resolves to one public and one private address from
 * being reached through whichever address the operating system prefers.
 */
export function checkAddresses(input: { hostname: string; addresses: ReadonlyArray<string>; settings: Settings }): Decision {
  if (input.addresses.length === 0)
    return deny("unresolvable", `${input.hostname} did not resolve to an address`)
  const classes = input.addresses.map((address) => NetworkAddress.classifyAddress(address))
  if (classes.includes("metadata"))
    return deny("metadata_destination", `${input.hostname} resolves to a cloud metadata address`)
  const privateClasses = classes.filter((category) => category !== "public")
  if (privateClasses.length === 0) return allow("public_destination", false)
  if (input.settings.mode === "private" && hostListed(input.hostname, input.settings.private) && privateClasses.every((category) => category !== "metadata"))
    return allow("private_destination_approved", true)
  // A restricted project that lists the host may still only reach it at a public address.
  if (input.settings.mode === "restricted" && hostListed(input.hostname, input.settings.private))
    return deny("private_destination", `${input.hostname} resolves to a ${privateClasses[0]} address, which this project may not reach`)
  return deny("private_destination", `${input.hostname} resolves to a ${privateClasses[0]} address, which is not a public destination`)
}

export function resolve(settings: Settings | undefined): Settings {
  return settings ?? DEFAULT
}
