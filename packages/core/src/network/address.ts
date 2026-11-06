export * as NetworkAddress from "./address.js"

import { isIP } from "node:net"

/**
 * Why a destination is not reachable from the agent network boundary. The categories mirror the
 * address blocks applications must never treat as public, so a denial names the reason rather than
 * just saying "blocked".
 */
export type AddressClass =
  | "public"
  | "loopback"
  | "private"
  | "link-local"
  | "carrier-grade-nat"
  | "unique-local"
  | "multicast"
  | "unspecified"
  | "reserved"
  | "metadata"

/** Hostnames that resolve to cloud metadata services on providers that use a name. */
const METADATA_HOSTS = new Set([
  "metadata.google.internal",
  "metadata.goog",
  "metadata",
  "instance-data",
  "instance-data.ec2.internal",
])

/** Addresses that belong to a cloud metadata service rather than a normal host. */
const METADATA_V4 = new Set([
  "169.254.169.254", // AWS, Azure, GCP, OpenStack
  "169.254.170.2", // ECS task metadata
  "100.100.100.200", // Alibaba Cloud
  "192.0.0.192", // Oracle Cloud
])

const METADATA_V6 = new Set([
  "fd00:ec2::254", // AWS IPv6 metadata
  "fe80::a9fe:a9fe", // 169.254.169.254 as seen through some stacks
])

const ipv4ToInt = (address: string) => {
  const [a, b, c, d] = address.split(".")
  return (((Number(a) << 24) | (Number(b) << 16) | (Number(c) << 8) | Number(d)) >>> 0) >>> 0
}

/** Block list computed once: the per-request path must not rebuild it for every address. */
const V4_RANGES = (
  [
    ["0.0.0.0", 8, "unspecified"],
    ["10.0.0.0", 8, "private"],
    ["100.64.0.0", 10, "carrier-grade-nat"],
    ["127.0.0.0", 8, "loopback"],
    ["169.254.0.0", 16, "link-local"],
    ["172.16.0.0", 12, "private"],
    ["192.0.0.0", 24, "reserved"],
    ["192.0.2.0", 24, "reserved"],
    ["192.88.99.0", 24, "reserved"],
    ["192.168.0.0", 16, "private"],
    ["198.18.0.0", 15, "reserved"],
    ["198.51.100.0", 24, "reserved"],
    ["203.0.113.0", 24, "reserved"],
    ["224.0.0.0", 4, "multicast"],
    ["240.0.0.0", 4, "reserved"],
  ] as ReadonlyArray<readonly [string, number, AddressClass]>
).map(([base, bits, category]) => {
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
  return { network: (ipv4ToInt(base) & mask) >>> 0, mask, category }
})

/** Whether a hostname names a metadata service directly, without resolution. */
export function isMetadataHost(hostname: string) {
  return METADATA_HOSTS.has(normalizeHost(hostname))
}

/**
 * Lowercases a host and drops the trailing dot, so `Example.COM.` and `example.com` classify the
 * same way. The URL parser already canonicalizes numeric IPv4 forms and IDNs; this handles the rest.
 */
export function normalizeHost(hostname: string) {
  return hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "")
}

/**
 * Maps an IPv4-mapped IPv6 address to the IPv4 address it carries, so `::ffff:127.0.0.1` cannot be
 * classified as a harmless IPv6 address.
 */
export function embeddedV4(address: string) {
  const match = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address)
  if (match) return match[1]!
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(address)
  if (!hex) return undefined
  const high = Number.parseInt(hex[1]!, 16)
  const low = Number.parseInt(hex[2]!, 16)
  return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`
}

export function classifyAddress(address: string): AddressClass {
  // Only an IPv6 text form can carry a mapped IPv4 address; skipping the regexes for IPv4 keeps the
  // common path allocation-free.
  const mapped = address.includes(":") ? embeddedV4(address) : undefined
  if (mapped) return classifyAddress(mapped)
  const family = isIP(address)
  if (family === 4) return classifyV4(address)
  if (family === 6) return classifyV6(address.toLowerCase())
  // Not an address at all: treat it as unreachable rather than as a hostname.
  return "reserved"
}

function classifyV4(address: string): AddressClass {
  if (METADATA_V4.has(address)) return "metadata"
  const value = ipv4ToInt(address)
  for (const range of V4_RANGES) {
    if (((value & range.mask) >>> 0) !== range.network) continue
    return range.category
  }
  return "public"
}

function classifyV6(address: string): AddressClass {
  if (METADATA_V6.has(address)) return "metadata"
  if (address === "::") return "unspecified"
  if (address === "::1") return "loopback"
  // `::ffff:a.b.c.d` was normalized to IPv4 above; any other low range is unspecified space.
  if (/^::[0-9a-f]{0,4}$/.test(address)) return "unspecified"
  if (/^f[cd][0-9a-f]{2}:/.test(address)) {
    // fd00:ec2::254 is matched above; the rest of fc00::/7 is local to the host or site.
    return "unique-local"
  }
  if (/^fe[89ab][0-9a-f]:/.test(address)) return "link-local"
  if (/^ff[0-9a-f]{2}:/.test(address)) return "multicast"
  if (/^2001:db8:/.test(address)) return "reserved"
  return "public"
}

/** Addresses an ordinary public-internet request may reach. */
export function isPublic(address: string) {
  return classifyAddress(address) === "public"
}

/**
 * Addresses a private-network grant may reach. Metadata is deliberately absent: no project or user
 * grant turns a metadata endpoint into a normal destination.
 */
export function isPrivateUse(address: string) {
  const category = classifyAddress(address)
  return category === "private" || category === "loopback" || category === "unique-local" || category === "link-local" || category === "carrier-grade-nat"
}
