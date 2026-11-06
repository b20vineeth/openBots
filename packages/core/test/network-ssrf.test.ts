import { afterEach, describe, expect, test } from "bun:test"
import { NetworkAddress } from "@openbots/core/network/address"
import { NetworkPolicy } from "@openbots/core/network/policy"
import { Blocked, NetworkTransport } from "@openbots/core/network/transport"

const servers: Array<{ stop: (force?: boolean) => void }> = []
afterEach(() => {
  for (const server of servers.splice(0)) server.stop(true)
})

const serve = (handler: (request: Request) => Response | Promise<Response>) => {
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: handler })
  servers.push(server)
  return `http://127.0.0.1:${server.port}`
}

const local: NetworkPolicy.Settings = {
  mode: "private",
  allow: ["127.0.0.1"],
  private: ["127.0.0.1"],
  revision: 1,
}

const request = (input: Omit<Partial<NetworkTransport.RequestInput>, "url"> & { url: string }) =>
  NetworkTransport.request({
    url: new URL(input.url),
    settings: input.settings ?? NetworkPolicy.DEFAULT,
    maxBytes: input.maxBytes ?? 64 * 1024,
    timeoutMs: input.timeoutMs ?? 5_000,
    maxRedirects: input.maxRedirects,
    headers: input.headers,
    method: input.method,
    resolve: input.resolve,
  })

describe("address classification", () => {
  test.each([
    ["127.0.0.1", "loopback"],
    ["10.1.2.3", "private"],
    ["172.16.0.1", "private"],
    ["172.31.255.254", "private"],
    ["172.32.0.1", "public"],
    ["192.168.1.1", "private"],
    ["169.254.1.1", "link-local"],
    ["100.64.0.1", "carrier-grade-nat"],
    ["0.0.0.0", "unspecified"],
    ["224.0.0.1", "multicast"],
    ["240.0.0.1", "reserved"],
    ["198.18.0.1", "reserved"],
    ["8.8.8.8", "public"],
    ["::1", "loopback"],
    ["::", "unspecified"],
    ["fe80::1", "link-local"],
    ["fd00::1", "unique-local"],
    ["ff02::1", "multicast"],
    ["2606:4700:4700::1111", "public"],
  ] as const)("classifies %s as %s", (address, expected) => {
    expect(NetworkAddress.classifyAddress(address)).toBe(expected)
  })

  test.each([
    ["::ffff:127.0.0.1", "loopback"],
    ["::ffff:10.0.0.1", "private"],
    ["::ffff:7f00:1", "loopback"],
    ["::ffff:a9fe:a9fe", "metadata"],
  ] as const)("unwraps IPv4-mapped %s to %s", (address, expected) => {
    expect(NetworkAddress.classifyAddress(address)).toBe(expected)
  })

  test("treats every provider metadata address as metadata", () => {
    for (const address of ["169.254.169.254", "169.254.170.2", "100.100.100.200", "192.0.0.192"])
      expect(NetworkAddress.classifyAddress(address)).toBe("metadata")
    expect(NetworkAddress.classifyAddress("fd00:ec2::254")).toBe("metadata")
  })

  test("normalizes trailing dots, case, and alternative IPv4 forms", () => {
    expect(NetworkAddress.normalizeHost("EXAMPLE.com.")).toBe("example.com")
    expect(new URL("http://2130706433/").hostname).toBe("127.0.0.1")
    expect(new URL("http://0x7f.1/").hostname).toBe("127.0.0.1")
    expect(new URL("http://0177.0.0.1/").hostname).toBe("127.0.0.1")
    expect(new URL("http://[::ffff:127.0.0.1]/").hostname).toBe("[::ffff:7f00:1]")
    expect(NetworkAddress.classifyAddress("::ffff:7f00:1")).toBe("loopback")
  })

  test("resolves IDN hostnames to their ASCII form", () => {
    expect(NetworkAddress.normalizeHost(new URL("http://bücher.example./").hostname)).toBe("xn--bcher-kva.example")
  })
})

describe("policy decisions", () => {
  const decide = (url: string, settings: NetworkPolicy.Settings = NetworkPolicy.DEFAULT) =>
    NetworkPolicy.checkDestination({ url: new URL(url), settings })

  test("allows a public HTTPS destination by default", () => {
    expect(decide("https://example.com/page")).toBeUndefined()
  })

  test.each([
    ["ftp://example.com/file", "unsupported_scheme"],
    ["file:///etc/passwd", "unsupported_scheme"],
  ])("rejects %s", (url, reason) => {
    expect(decide(url)).toMatchObject({ effect: "deny", reason })
  })

  test("rejects metadata hostnames in every mode", () => {
    for (const mode of ["none", "public", "restricted", "private"] as const)
      expect(decide("http://metadata.google.internal/computeMetadata/v1/", { mode, allow: [], private: [], revision: 1 })).toMatchObject({
        effect: "deny",
        reason: "metadata_destination",
      })
  })

  test("honors no-network mode", () => {
    expect(decide("https://example.com", { mode: "none", allow: [], private: [], revision: 1 })).toMatchObject({
      effect: "deny",
      reason: "network_disabled",
    })
  })

  test("matches allowlisted hosts without matching suffixes that merely end in the name", () => {
    const settings: NetworkPolicy.Settings = { mode: "restricted", allow: ["example.com"], private: [], revision: 1 }
    expect(decide("https://api.example.com", settings)).toBeUndefined()
    expect(decide("https://example.com", settings)).toBeUndefined()
    expect(decide("https://evil-example.com", settings)).toMatchObject({ effect: "deny", reason: "host_not_allowed" })
    expect(decide("https://example.com.evil.test", settings)).toMatchObject({ effect: "deny", reason: "host_not_allowed" })
  })

  test("does not let a restricted project reach a listed host at a private address", () => {
    const settings: NetworkPolicy.Settings = { mode: "restricted", allow: ["internal.example"], private: ["internal.example"], revision: 1 }
    expect(NetworkPolicy.checkAddresses({ hostname: "internal.example", addresses: ["10.0.0.5"], settings })).toMatchObject({
      effect: "deny",
      reason: "private_destination",
    })
  })

  test("grants a listed private destination only in private mode", () => {
    expect(
      NetworkPolicy.checkAddresses({
        hostname: "internal.example",
        addresses: ["10.0.0.5"],
        settings: { mode: "private", allow: [], private: ["internal.example"], revision: 1 },
      }),
    ).toMatchObject({ effect: "allow", reason: "private_destination_approved", private: true })
    expect(
      NetworkPolicy.checkAddresses({
        hostname: "other.example",
        addresses: ["10.0.0.5"],
        settings: { mode: "private", allow: [], private: ["internal.example"], revision: 1 },
      }),
    ).toMatchObject({ effect: "deny", reason: "private_destination" })
  })

  test("denies a destination that mixes public and private addresses", () => {
    expect(
      NetworkPolicy.checkAddresses({
        hostname: "example.com",
        addresses: ["93.184.216.34", "10.0.0.5"],
        settings: NetworkPolicy.DEFAULT,
      }),
    ).toMatchObject({ effect: "deny", reason: "private_destination" })
  })

  test("denies metadata addresses even for a private-mode project", () => {
    expect(
      NetworkPolicy.checkAddresses({
        hostname: "internal.example",
        addresses: ["169.254.169.254"],
        settings: { mode: "private", allow: [], private: ["internal.example"], revision: 1 },
      }),
    ).toMatchObject({ effect: "deny", reason: "metadata_destination" })
  })

  test("denies an unresolvable destination", () => {
    expect(NetworkPolicy.checkAddresses({ hostname: "example.com", addresses: [], settings: NetworkPolicy.DEFAULT })).toMatchObject({
      effect: "deny",
      reason: "unresolvable",
    })
  })
})

describe("transport enforcement", () => {
  test("refuses a loopback destination before connecting", async () => {
    const error = await request({ url: "http://127.0.0.1:9/secret" }).catch((cause: unknown) => cause)
    expect(error).toBeInstanceOf(Blocked)
    expect((error as Blocked).reason).toBe("private_destination")
  })

  test("refuses IPv6 loopback, link-local, and IPv4-mapped destinations", async () => {
    for (const url of ["http://[::1]/", "http://[fe80::1]/", "http://[::ffff:127.0.0.1]/"])
      expect((await request({ url }).catch((cause: unknown) => cause)) as Blocked).toMatchObject({
        reason: "private_destination",
      })
  })

  test("refuses the cloud metadata address directly", async () => {
    expect((await request({ url: "http://169.254.169.254/latest/meta-data/" }).catch((cause: unknown) => cause)) as Blocked).toMatchObject({
      reason: "metadata_destination",
    })
  })

  test("connects to the authorized project's private endpoint", async () => {
    const base = serve(() => new Response("internal", { headers: { "content-type": "text/plain" } }))
    const response = await request({ url: `${base}/api`, settings: local })
    expect(response.status).toBe(200)
    expect(new TextDecoder().decode(response.body)).toBe("internal")
  })

  test("binds the connection to the address that was validated, not to a later lookup", async () => {
    let calls = 0
    const base = serve(() => new Response("bound", { headers: { "content-type": "text/plain" } }))
    const port = new URL(base).port
    // The name is not resolvable at all; only the resolver's answer can make this connect.
    const response = await request({
      url: `http://model.internal:${port}/v1/models`,
      settings: { mode: "private", allow: [], private: ["model.internal"], revision: 1 },
      resolve: async () => {
        calls++
        return calls === 1 ? [{ address: "127.0.0.1", family: 4 }] : [{ address: "10.0.0.9", family: 4 }]
      },
    })
    expect(new TextDecoder().decode(response.body)).toBe("bound")
    expect(calls).toBe(1)
  })

  test("refuses a name whose resolution is private", async () => {
    let calls = 0
    const error = await request({
      url: "http://rebind.example/",
      resolve: async () => {
        calls++
        return [{ address: "127.0.0.1", family: 4 }]
      },
    }).catch((cause: unknown) => cause)
    expect(error).toBeInstanceOf(Blocked)
    expect((error as Blocked).reason).toBe("private_destination")
    expect(calls).toBe(1)
  })

  const redirectTo = async (location: string) => {
    const base = serve(() => new Response("", { status: 302, headers: { location } }))
    return request({
      url: `http://allowed.internal:${new URL(base).port}/go`,
      settings: { mode: "private", allow: [], private: ["allowed.internal"], revision: 1 },
      resolve: async () => [{ address: "127.0.0.1", family: 4 }],
    }).catch((cause: unknown) => cause)
  }

  test("refuses a redirect to the cloud metadata service", async () => {
    expect((await redirectTo("http://169.254.169.254/latest/meta-data/")) as Blocked).toMatchObject({
      reason: "metadata_destination",
    })
  })

  test.each(["http://127.0.0.1:9/", "http://[::1]/", "http://10.0.0.1/", "http://localhost:9/", "http://[::ffff:127.0.0.1]/"])(
    "refuses a redirect to %s",
    async (location) => {
      const error = await redirectTo(location)
      expect(error).toBeInstanceOf(Blocked)
      expect(["host_not_allowed", "private_destination", "metadata_destination"]).toContain((error as Blocked).reason)
    },
  )

  test("follows a multi-hop redirect, revalidating each hop", async () => {
    const base = serve((incoming) => {
      const path = new URL(incoming.url).pathname
      if (path === "/one") return new Response("", { status: 301, headers: { location: "/two" } })
      if (path === "/two") return new Response("", { status: 307, headers: { location: "/three" } })
      return new Response("done", { headers: { "content-type": "text/plain" } })
    })
    const response = await request({ url: `${base}/one`, settings: local })
    expect(new TextDecoder().decode(response.body)).toBe("done")
  })

  test("stops a redirect loop at the configured limit", async () => {
    const base = serve((request) => new Response("", { status: 302, headers: { location: new URL(request.url).pathname === "/a" ? "/b" : "/a" } }))
    expect((await request({ url: `${base}/a`, settings: local, maxRedirects: 3 }).catch((cause: unknown) => cause)) as Blocked).toMatchObject({
      reason: "unresolvable",
    })
  })

  test("strips authorization and cookie headers on a cross-origin redirect", async () => {
    const seen: Array<string | null> = []
    const target = serve((request) => {
      seen.push(request.headers.get("authorization"), request.headers.get("cookie"))
      return new Response("ok", { headers: { "content-type": "text/plain" } })
    })
    const origin = serve(() => new Response("", { status: 302, headers: { location: target } }))
    await request({
      url: `${origin}/start`,
      settings: local,
      headers: { authorization: "Bearer secret", cookie: "session=1", "x-trace": "keep" },
    })
    expect(seen).toEqual([null, null])
  })

  test("keeps authorization on a same-origin redirect", async () => {
    const seen: Array<string | null> = []
    const base = serve((request) => {
      if (new URL(request.url).pathname === "/login") return new Response("", { status: 302, headers: { location: "/me" } })
      seen.push(request.headers.get("authorization"))
      return new Response("ok")
    })
    await request({ url: `${base}/login`, settings: local, headers: { authorization: "Bearer token" } })
    expect(seen).toEqual(["Bearer token"])
  })

  test("enforces the response size limit", async () => {
    const base = serve(() => new Response("x".repeat(4096)))
    expect((await request({ url: `${base}/big`, settings: local, maxBytes: 128 }).catch((cause: unknown) => cause)) as Blocked).toMatchObject({
      reason: "unresolvable",
    })
  })

  test("enforces the request timeout", async () => {
    const base = serve(async () => {
      await Bun.sleep(500)
      return new Response("late")
    })
    expect(await request({ url: `${base}/slow`, settings: local, timeoutMs: 50 }).catch((cause: unknown) => cause)).toBeInstanceOf(Error)
  })

  test("refuses a non-HTTP scheme", async () => {
    expect((await request({ url: "ftp://example.com/file" }).catch((cause: unknown) => cause)) as Blocked).toMatchObject({
      reason: "unsupported_scheme",
    })
  })
})
