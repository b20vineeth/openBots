import { describe, expect, test } from "bun:test"
import { createRoot, createSignal, type Accessor } from "solid-js"
import { Live, type IpcClient } from "../sdk"
import { MemorySnapshot } from "./contract"
import { createMemoryReader, type MemoryReader } from "./memory-page"
import { deferred, MIB, reading, row, settle, twoProcesses } from "./memory.testkit"

type Client = IpcClient<typeof MemorySnapshot.spec>

describe("memory page reader", () => {
  test("measures once when the provider is active, and not again on its own", async () => {
    let calls = 0

    const reader = start(() => {
      calls++

      return Promise.resolve(twoProcesses())
    })

    expect(reader.current.state().status).toBe("loading")

    await settle()
    expect(calls).toBe(1)
    expect(reader.current.state().reading?.totals.totalAccountedBytes).toBe(200 * MIB)

    await new Promise((resolve) => setTimeout(resolve, 25))
    expect(calls).toBe(1)

    reader.dispose()
  })

  test("Refresh measures again", async () => {
    let calls = 0

    const reader = start(() => {
      calls++

      return Promise.resolve(twoProcesses({ electron: calls === 1 ? 120 * MIB : 300 * MIB }))
    })

    await settle()
    expect(reader.current.state().reading?.totals.totalAccountedBytes).toBe(200 * MIB)

    reader.current.refresh()
    await settle()

    expect(calls).toBe(2)
    expect(reader.current.state().reading?.totals.totalAccountedBytes).toBe(380 * MIB)

    reader.dispose()
  })

  test("keeps the last reading on screen while a refresh runs", async () => {
    const second = deferred<ReturnType<typeof twoProcesses>>()
    let calls = 0

    const reader = start(() => {
      calls++

      return calls === 1 ? Promise.resolve(twoProcesses()) : second.promise
    })

    await settle()
    const first = reader.current.state().reading
    expect(first?.totals.totalAccountedBytes).toBe(200 * MIB)

    reader.current.refresh()

    expect(reader.current.state()).toEqual({ status: "loading", reading: first })

    second.resolve(twoProcesses({ electron: 300 * MIB }))
    await settle()

    expect(reader.current.state().status).toBe("ready")
    expect(reader.current.state().reading?.totals.totalAccountedBytes).toBe(380 * MIB)

    reader.dispose()
  })

  test("reports a failed measurement without dropping the last reading", async () => {
    let calls = 0

    const reader = start(() => {
      calls++

      return calls === 1 ? Promise.resolve(twoProcesses()) : Promise.reject(new Error("the sidecar is gone"))
    })

    await settle()
    reader.current.refresh()
    await settle()

    const state = reader.current.state()
    expect(state.status).toBe("failed")
    expect(state.error).toBe("the sidecar is gone")
    expect(state.reading?.totals.totalAccountedBytes).toBe(200 * MIB)

    reader.dispose()
  })

  test("reports an inactive provider as unavailable and asks it for nothing", async () => {
    let calls = 0
    const live = Live.accessor((): Live<Client> => ({ status: "inactive", reason: "disabled" }))

    const dispose = createRoot((dispose) => {
      const reader = createMemoryReader(live)

      expect(reader.state()).toEqual({ status: "unavailable" })
      reader.refresh()
      expect(reader.state()).toEqual({ status: "unavailable" })

      return dispose
    })

    await settle()
    expect(calls).toBe(0)

    dispose()
  })

  test("measures again when the provider comes back as a new generation", async () => {
    const first = twoProcesses()
    const second = reading([row({ id: "server.bun", category: "server.bun", pid: 200, bytes: 8 * MIB })])
    let firstCalls = 0
    let secondCalls = 0

    const [source, setSource] = createSignal<Live<Client>>(
      activeLive(() => {
        firstCalls++

        return Promise.resolve(first)
      }),
    )

    const live = Live.accessor(source)
    const reader = startLive(live)

    await settle()
    expect(firstCalls).toBe(1)

    setSource(
      activeLive(() => {
        secondCalls++

        return Promise.resolve(second)
      }, 2),
    )

    await settle()
    expect(secondCalls).toBe(1)
    expect(reader.current.state().reading?.totals.totalAccountedBytes).toBe(8 * MIB)

    reader.dispose()
  })

  test("aborts an in-flight measurement and ignores its reply once the page is gone", async () => {
    const pending = deferred<ReturnType<typeof twoProcesses>>()
    let signal: AbortSignal | undefined

    const reader = start((options) => {
      signal = options?.signal

      return pending.promise
    })

    await settle()
    expect(signal?.aborted).toBe(false)

    reader.dispose()
    expect(signal?.aborted).toBe(true)

    pending.resolve(twoProcesses())
    await settle()

    expect(reader.current.state()).toEqual({ status: "loading" })
  })

  test("a newer request wins over an older reply", async () => {
    const first = deferred<ReturnType<typeof twoProcesses>>()
    const second = deferred<ReturnType<typeof twoProcesses>>()
    let calls = 0

    const reader = start(() => {
      calls++

      return calls === 1 ? first.promise : second.promise
    })

    await settle()
    reader.current.refresh()

    second.resolve(twoProcesses({ electron: 300 * MIB }))
    await settle()
    first.resolve(twoProcesses())
    await settle()

    expect(reader.current.state().reading?.totals.totalAccountedBytes).toBe(380 * MIB)

    reader.dispose()
  })
})

/** The production reader over one active provider, under a root so its cleanup runs as it does in a page. */
function start(read: Client["read"], generation = 1) {
  return startLive(active(read, generation))
}

function startLive(live: Accessor<Live<Client>>) {
  let current: MemoryReader | undefined

  const dispose = createRoot((dispose) => {
    current = createMemoryReader(live)

    return dispose
  })

  if (current === undefined) throw new Error("the reader was not created")

  return { current, dispose }
}

function active(read: Client["read"], generation = 1): Accessor<Live<Client>> {
  const live = activeLive(read, generation)

  return Live.accessor(() => live)
}

function activeLive(read: Client["read"], generation = 1): Live<Client> {
  const client: Client = { read, state: () => undefined, on: () => () => {} }

  return { status: "active", value: client, generation }
}
