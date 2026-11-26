import { describe, expect, test } from "bun:test"
import type { SandboxStream } from "../src/process/sandbox-stream.js"
import { SandboxChannel } from "../src/sandbox/channel.js"

/**
 * Unit evidence for the worker channel contract: correlation, bounds, timeouts and protocol
 * violations. These cases drive a synthetic session, so they say nothing about operating-system
 * confinement; `test/sandbox-stream.test.ts` carries that evidence against the real launcher.
 */

const fake = () => {
  const handlers = new Set<(channel: "stdout" | "stderr", data: Uint8Array) => void>()
  const writes: string[] = []
  let cancelled: string | undefined
  let settle: (exit: SandboxStream.Exit) => void = () => {}
  const exited = new Promise<SandboxStream.Exit>((resolve) => {
    settle = resolve
  })
  const session: SandboxStream.Session = {
    pid: 1,
    ready: Promise.resolve(),
    exited,
    subscribe: (handler) => {
      handlers.add(handler)
      return () => handlers.delete(handler)
    },
    write: (data) => {
      writes.push(Buffer.from(data).toString("utf8"))
      return true
    },
    end: () => {},
    cancel: (reason) => {
      cancelled = reason
    },
    stop: () => exited,
    outputBytes: () => 0,
  }
  return {
    session,
    writes,
    cancelled: () => cancelled,
    emit: (text: string) => {
      for (const handler of handlers) handler("stdout", Buffer.from(text, "utf8"))
    },
    exit: (status: SandboxStream.Exit["status"]) => settle({ status }),
    subscribers: () => handlers.size,
  }
}

/** The request the channel actually wrote, so a test can answer with its real id. */
const requestOf = (written: string) => JSON.parse(written.trim()) as { id: string; type: string }

describe("sandbox channel", () => {
  test("correlates a reply with the request that carried its id", async () => {
    const peer = fake()
    const channel = SandboxChannel.make(peer.session)
    const pending = channel.request("ping", { value: 1 })
    const request = requestOf(peer.writes[0]!)
    expect(request).toMatchObject({ type: "ping", payload: { value: 1 } })
    peer.emit(JSON.stringify({ id: request.id, ok: true, result: { echoed: 1 } }) + "\n")
    expect(await pending).toEqual({ ok: true, result: { echoed: 1 } })
    expect(channel.pending()).toBe(0)
  })

  test("drops a reply whose id was never issued", async () => {
    const peer = fake()
    const channel = SandboxChannel.make(peer.session)
    const pending = channel.request("ping")
    const request = requestOf(peer.writes[0]!)
    peer.emit(JSON.stringify({ id: "not-a-request", ok: true, result: "spoofed" }) + "\n")
    expect(channel.pending()).toBe(1)
    peer.emit(JSON.stringify({ id: request.id, ok: true, result: "real" }) + "\n")
    expect(await pending).toEqual({ ok: true, result: "real" })
  })

  test("fails a request that is never answered, without leaving it pending", async () => {
    const peer = fake()
    const channel = SandboxChannel.make(peer.session, { timeoutMs: 20 })
    const result = await channel.request("slow")
    expect(result).toMatchObject({ ok: false, error: { reason: "timeout" } })
    expect(channel.pending()).toBe(0)
  })

  test("refuses a malformed reply and stops the session instead of skipping it", async () => {
    const peer = fake()
    const channel = SandboxChannel.make(peer.session)
    const pending = channel.request("ping")
    peer.emit("this is not json\n")
    expect(await pending).toMatchObject({ ok: false, error: { reason: "malformed" } })
    expect(peer.cancelled()).toBe("CHANNEL_PROTOCOL_VIOLATION")
    expect(peer.subscribers()).toBe(0)
  })

  test("refuses a reply that does not match the schema", async () => {
    const peer = fake()
    const channel = SandboxChannel.make(peer.session)
    const pending = channel.request("ping")
    const request = requestOf(peer.writes[0]!)
    peer.emit(JSON.stringify({ id: request.id, ok: "maybe" }) + "\n")
    expect(await pending).toMatchObject({ ok: false, error: { reason: "malformed" } })
    expect(peer.cancelled()).toBe("CHANNEL_PROTOCOL_VIOLATION")
  })

  test("refuses an unterminated reply larger than the message bound", async () => {
    const peer = fake()
    const channel = SandboxChannel.make(peer.session, { maxMessageBytes: 128 })
    const pending = channel.request("ping")
    peer.emit("x".repeat(4096))
    expect(await pending).toMatchObject({ ok: false, error: { reason: "malformed" } })
    expect(peer.cancelled()).toBe("CHANNEL_PROTOCOL_VIOLATION")
  })

  test("refuses a request larger than the message bound", async () => {
    const peer = fake()
    const channel = SandboxChannel.make(peer.session, { maxMessageBytes: 64 })
    const result = await channel.request("big", "x".repeat(512))
    expect(result).toMatchObject({ ok: false, error: { reason: "oversized" } })
    expect(peer.writes).toHaveLength(0)
  })

  test("bounds the number of outstanding requests", async () => {
    const peer = fake()
    const channel = SandboxChannel.make(peer.session, { maxConcurrentRequests: 2, timeoutMs: 5 })
    const first = channel.request("a")
    const second = channel.request("b")
    const third = await channel.request("c")
    expect(third).toMatchObject({ ok: false, error: { reason: "busy" } })
    await Promise.all([first, second])
  })

  test("fails every pending request when the worker exits", async () => {
    const peer = fake()
    const channel = SandboxChannel.make(peer.session)
    const pending = channel.request("ping")
    peer.exit("failed")
    expect(await pending).toMatchObject({ ok: false, error: { reason: "disconnected" } })
    expect(channel.pending()).toBe(0)
  })

  test("surfaces a worker-reported error as a remote failure", async () => {
    const peer = fake()
    const channel = SandboxChannel.make(peer.session)
    const pending = channel.request("ping")
    const request = requestOf(peer.writes[0]!)
    peer.emit(JSON.stringify({ id: request.id, ok: false, error: { code: "DENIED", message: "no" } }) + "\n")
    expect(await pending).toEqual({ ok: false, error: { reason: "remote", code: "DENIED", message: "no" } })
  })
})
