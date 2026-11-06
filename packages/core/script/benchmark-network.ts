/**
 * Measures the cost the network boundary adds to a request, so the 4 GB RAM target stays honest.
 * Run from `packages/core`: `bun script/benchmark-network.ts`.
 */
import { NetworkAddress } from "../src/network/address.js"
import { NetworkPolicy } from "../src/network/policy.js"
import { NetworkTransport } from "../src/network/transport.js"

const SAMPLES = 5

/** Best-of-samples keeps the report about the boundary rather than about garbage collection. */
const measure = (label: string, iterations: number, run: () => void) => {
  let best = Number.POSITIVE_INFINITY
  for (let sample = 0; sample < SAMPLES; sample++) {
    const start = Bun.nanoseconds()
    for (let index = 0; index < iterations; index++) run()
    best = Math.min(best, (Bun.nanoseconds() - start) / iterations)
  }
  console.log(`${label.padEnd(38)} ${best.toFixed(0)} ns/op`)
}

console.log("Network boundary cost")
measure("classify public IPv4", 20_000, () => NetworkAddress.classifyAddress("93.184.216.34"))
measure("classify metadata IPv4", 20_000, () => NetworkAddress.classifyAddress("169.254.169.254"))
measure("classify IPv4-mapped IPv6", 20_000, () => NetworkAddress.classifyAddress("::ffff:127.0.0.1"))

const url = new URL("https://api.example.com/v1/resource?q=1")
const restricted: NetworkPolicy.Settings = { mode: "restricted", allow: ["example.com"], private: [], revision: 3 }
measure("policy check (default public mode)", 20_000, () => NetworkPolicy.checkDestination({ url, settings: NetworkPolicy.DEFAULT }))
measure("policy check (restricted allowlist)", 20_000, () => NetworkPolicy.checkDestination({ url, settings: restricted }))
measure("address check (one public address)", 20_000, () =>
  NetworkPolicy.checkAddresses({ hostname: "api.example.com", addresses: ["93.184.216.34"], settings: restricted }),
)

const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: (incoming) =>
    new URL(incoming.url).pathname === "/start" ? new Response("", { status: 302, headers: { location: "/end" } }) : new Response("ok"),
})
const local: NetworkPolicy.Settings = { mode: "private", allow: ["127.0.0.1"], private: ["127.0.0.1"], revision: 1 }
const base = `http://127.0.0.1:${server.port}`

const timeRequests = async (path: string) => {
  let best = Number.POSITIVE_INFINITY
  for (let sample = 0; sample < SAMPLES; sample++) {
    const start = Bun.nanoseconds()
    for (let index = 0; index < 20; index++)
      await NetworkTransport.request({ url: new URL(`${base}${path}`), settings: local, maxBytes: 1024, timeoutMs: 5_000 })
    best = Math.min(best, (Bun.nanoseconds() - start) / 20)
  }
  return best / 1_000
}

console.log(`${"one local request (no redirect)".padEnd(38)} ${(await timeRequests("/end")).toFixed(0)} µs/op`)
console.log(`${"two-hop local request".padEnd(38)} ${(await timeRequests("/start")).toFixed(0)} µs/op`)
server.stop(true)

const memory = process.memoryUsage()
console.log(`resident set size                         ${(memory.rss / 1024 / 1024).toFixed(1)} MiB`)
console.log(`heap used                                 ${(memory.heapUsed / 1024 / 1024).toFixed(1)} MiB`)
