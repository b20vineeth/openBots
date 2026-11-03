import { describe, expect, test } from "bun:test"
import { EventEmitter } from "node:events"
import path from "node:path"
import { MessageChannel } from "node:worker_threads"
import type { MessagePortMain, WebContents } from "electron"
import { Effect, Layer, ManagedRuntime, Predicate, Schema, Stream } from "effect"
import { Rpc, RpcGroup, RpcMessage, RpcServer } from "effect/rpc"
import { Transferable } from "effect/workers"
import { windowDataFile } from "../shared/ipc-transport"
import { IpcPortHandoff, IpcServerProtocolLive } from "./ipc-transport"

let handlerCalls = 0

const SecurityRpcs = RpcGroup.make(
  Rpc.make("security.echo", { payload: { value: Schema.String }, success: Schema.String }),
  Rpc.make("security.bytes", { payload: { data: Transferable.Uint8Array }, success: Schema.String }),
  Rpc.make("security.events", { success: Schema.String, stream: true }),
)

const securityHandlers = SecurityRpcs.toLayer({
  "security.echo": ({ value }) =>
    Effect.sync(() => {
      handlerCalls += 1

      return value
    }),
  "security.bytes": ({ data }) =>
    Effect.sync(() => {
      handlerCalls += 1

      return [...data].join(",")
    }),
  "security.events": () =>
    Stream.map(Stream.make("one"), (value) => {
      handlerCalls += 1

      return value
    }),
})

const live = RpcServer.layer(SecurityRpcs, { disableFatalDefects: true }).pipe(
  Layer.provide(securityHandlers),
  Layer.provideMerge(IpcServerProtocolLive),
)

async function withTransport(body: (handoff: { bind: typeof bind; sender: (id: number) => WebContents | undefined }) => Promise<void>) {
  const runtime = ManagedRuntime.make(live)
  const handoff = await runtime.runPromise(IpcPortHandoff)
  handlerCalls = 0

  try {
    await body({ bind: handoff.bind, sender: (id) => handoff.sender(id) })
  } finally {
    await runtime.dispose()
  }
}

const bind = (handoff: { bind: (sender: WebContents, port: MessagePortMain) => void }, id: number, port: MessagePortMain) =>
  handoff.bind(sender(id), serverPort(port))

describe("desktop IPC hardening", () => {
  test("rejects an unknown RPC tag without running a handler and keeps the port usable", async () => {
    await withTransport(async (handoff) => {
      const channel = new MessageChannel()
      bind(handoff, 1, channel.port1)
      const unknown = await call(channel.port2, 0, "security.missing", { value: "x" })
      expect(unknown.exit._tag).toBe("Failure")
      expect(handlerCalls).toBe(0)
      // The renderer can recover: the binding survives a bad tag.
      expect((await call(channel.port2, 1, "security.echo", { value: "ok" })).exit).toEqual(success("ok"))
      expect(handlerCalls).toBe(1)
      channel.port2.close()
    })
  })

  test("rejects a malformed payload before the handler runs", async () => {
    await withTransport(async (handoff) => {
      const channel = new MessageChannel()
      bind(handoff, 1, channel.port1)
      const malformed = await call(channel.port2, 0, "security.bytes", { data: "not-bytes" })
      expect(malformed.exit._tag).toBe("Failure")
      expect(handlerCalls).toBe(0)
      const missing = await call(channel.port2, 1, "security.echo", {})
      expect(missing.exit._tag).toBe("Failure")
      expect(handlerCalls).toBe(0)
      channel.port2.close()
    })
  })

  test("drops the sender binding when the renderer port closes", async () => {
    await withTransport(async (handoff) => {
      const channel = new MessageChannel()
      bind(handoff, 7, channel.port1)

      for (let attempt = 0; attempt < 100 && !handoff.sender(0); attempt++) await Bun.sleep(5)
      expect(handoff.sender(0)?.id).toBe(7)
      const pending = call(channel.port2, 0, "security.echo", { value: "first" })
      expect((await pending).exit).toEqual(success("first"))
      channel.port2.close()

      for (let attempt = 0; attempt < 100 && handoff.sender(0); attempt++) await Bun.sleep(5)
      // A closed renderer is forgotten, so its id cannot be addressed afterwards.
      expect(handoff.sender(0)).toBeUndefined()
      const before = handlerCalls
      post(channel.port2, 9, "security.echo", { value: "late" })
      await Bun.sleep(20)
      expect(handlerCalls).toBe(before)
    })
  })

  test("keeps two renderer ports independent under concurrent traffic", async () => {
    await withTransport(async (handoff) => {
      const first = new MessageChannel()
      const second = new MessageChannel()
      bind(handoff, 1, first.port1)
      bind(handoff, 2, second.port1)

      const [left, right] = await Promise.all([
        call(first.port2, 0, "security.echo", { value: "left" }),
        call(second.port2, 0, "security.echo", { value: "right" }),
      ])

      expect(left.exit).toEqual(success("left"))
      expect(right.exit).toEqual(success("right"))
      expect(handlerCalls).toBe(2)
      first.port2.close()
      second.port2.close()
    })
  })
})

describe("preload and window surface", () => {
  test("the preload bridge exposes only the documented keys", async () => {
    const source = await Bun.file(path.join(import.meta.dir, "../preload/index.ts")).text()
    const start = source.indexOf('contextBridge.exposeInMainWorld("electron", {')
    expect(start).toBeGreaterThan(-1)
    const block = source.slice(start)
    const end = block.indexOf("\n})")
    expect(end).toBeGreaterThan(-1)

    const keys = block
      .slice(0, end)
      .split("\n")
      .map((line) => /^ {2}([A-Za-z_][A-Za-z0-9_]*)\s*[,:]/.exec(line)?.[1])
      .filter((key): key is string => key !== undefined)

    // Every key is a deliberate capability; adding one is a security decision, not a refactor.
    expect(keys.sort()).toEqual(["bootstrap", "extensions", "getPathForFile", "storageSnapshot", "windowID"])
    expect(block.slice(0, end)).not.toMatch(/\b(ipcRenderer|require|process|webUtils)\s*[,:]/)
  })

  test("a window id cannot escape the window data file name", async () => {
    expect(windowDataFile("win-1")).toBe("openbots.window.win-1.dat")
    const traversal = windowDataFile("../../etc/passwd")
    expect(traversal).toBe("openbots.window...-..-etc-passwd.dat")
    expect(traversal).not.toMatch(/[\/]/)
    expect(windowDataFile("a/b\\c:d")).toBe("openbots.window.a-b-c-d.dat")
  })
})

// SAFETY: these are the RPC wire format's plain encoded messages and exits, which the tests post and expect as is.
/* oxlint-disable anti-slop-effect/no-manual-tagged-construction -- see SAFETY above */
function success<A>(value: A) {
  return { _tag: "Success", value } as const
}

function post(port: MessageChannel["port2"], id: number, tag: string, payload: RpcMessage.RequestEncoded["payload"]) {
  port.postMessage({ _tag: "Request", id, tag, payload, headers: [] })
}

function call(port: MessageChannel["port2"], id: number, tag: string, payload: RpcMessage.RequestEncoded["payload"]) {
  const chunks: unknown[] = []

  return new Promise<{ chunks: unknown[]; exit: RpcMessage.ResponseExitEncoded["exit"] }>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${tag}`)), 5_000)

    const onMessage = (message: RpcMessage.FromServerEncoded) => {
      if (!("requestId" in message) || Number(message.requestId) !== id) return

      if (Predicate.isTagged(message, "Chunk")) {
        chunks.push(...message.values)
        port.postMessage({ _tag: "Ack", requestId: message.requestId } satisfies RpcMessage.AckEncoded)

        return
      }

      clearTimeout(timer)
      port.off("message", onMessage)
      resolve({ chunks, exit: message.exit })
    }

    port.on("message", onMessage)
    port.postMessage({ _tag: "Request", id, tag, payload, headers: [] })
  })
}
/* oxlint-enable anti-slop-effect/no-manual-tagged-construction */

function sender(id: number) {
  const events = new EventEmitter()

  // SAFETY: the transport reads only a sender's `id` and `isDestroyed`, and its `destroyed` event.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  return {
    id,
    isDestroyed: () => false,
    once: events.once.bind(events),
    off: events.off.bind(events),
  } as unknown as WebContents
}

function serverPort(port: MessageChannel["port1"]) {
  const listeners = new Map<(event: Electron.MessageEvent) => void, (data: Electron.MessageEvent["data"]) => void>()

  const fake = {
    on(event: string, listener: (event: Electron.MessageEvent) => void) {
      if (event !== "message") {
        port.on(event, listener)

        return
      }

      // SAFETY: the transport reads only the `data` of a message event.
      const wrapped = (data: Electron.MessageEvent["data"]) => listener({ data } as Electron.MessageEvent)
      listeners.set(listener, wrapped)
      port.on("message", wrapped)
    },
    off(event: string, listener: (event: Electron.MessageEvent) => void) {
      if (event !== "message") {
        port.off(event, listener)

        return
      }

      const wrapped = listeners.get(listener)

      if (wrapped) port.off("message", wrapped)
    },
    postMessage: port.postMessage.bind(port),
    start: port.start.bind(port),
    close: port.close.bind(port),
  }

  // SAFETY: the transport uses only these methods of a port.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  return fake as unknown as MessagePortMain
}
