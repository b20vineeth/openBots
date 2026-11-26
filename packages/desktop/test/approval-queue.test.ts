import { describe, expect, test } from "bun:test"
import { create } from "../src/main/extension/approval-queue"

/**
 * The confirmation queue bounds what a caller can put on the person's screen. These cases are the
 * production module: two requests for one approval share a single dialog, one dialog runs at a time,
 * and a burst beyond the window or the queue is refused instead of stacking windows.
 */

const policy = { windowMs: 30_000, maxPerWindow: 6, maxQueued: 2 }

describe("confirmation queue", () => {
  test("answers a duplicate request from the dialog already showing", async () => {
    let dialogs = 0
    let release = () => undefined
    const queue = create<string>(policy)

    const dialog = () =>
      new Promise<string>((resolve) => {
        dialogs += 1
        release = () => resolve("signed")
      })

    const first = queue.ask("eax_one", dialog)
    const second = queue.ask("eax_one", dialog)
    await Bun.sleep(1)
    release()

    expect(await first).toEqual({ kind: "answered", value: "signed" })
    expect(await second).toEqual({ kind: "answered", value: "signed" })
    expect(dialogs).toBe(1)
  })

  test("shows one confirmation at a time and keeps the rest queued", async () => {
    const order: string[] = []
    const queue = create<string>(policy)

    const task = (name: string) => async () => {
      order.push(`start:${name}`)
      await Bun.sleep(5)
      order.push(`end:${name}`)

      return name
    }

    const results = await Promise.all([
      queue.ask("eax_a", task("a")),
      queue.ask("eax_b", task("b")),
      queue.ask("eax_c", task("c")),
    ])

    expect(results.every((result) => result.kind === "answered")).toBe(true)
    expect(order).toEqual(["start:a", "end:a", "start:b", "end:b", "start:c", "end:c"])
  })

  test("refuses a burst beyond the queue instead of opening more windows", async () => {
    const queue = create<string>(policy)
    const blocked = () => new Promise<string>(() => undefined)
    const queued = [queue.ask("eax_a", blocked), queue.ask("eax_b", blocked), queue.ask("eax_c", blocked)]
    const overflow = await queue.ask("eax_d", blocked)

    expect(overflow).toMatchObject({ kind: "limited" })
    expect(await Promise.race([queued[0]!, Bun.sleep(5).then(() => "still waiting")])).toBe("still waiting")
  })

  test("refuses more confirmations than the window allows", async () => {
    const queue = create<string>({ ...policy, maxPerWindow: 2, maxQueued: 8 })
    const done = async () => "signed"

    expect(await queue.ask("eax_a", done)).toMatchObject({ kind: "answered" })
    expect(await queue.ask("eax_b", done)).toMatchObject({ kind: "answered" })
    expect(await queue.ask("eax_c", done)).toMatchObject({ kind: "limited" })
  })

  test("releases the slot when a confirmation throws", async () => {
    const queue = create<string>(policy)

    await expect(
      queue.ask("eax_a", async () => {
        throw new Error("refused")
      }),
    ).rejects.toThrow("refused")
    expect(await queue.ask("eax_b", async () => "signed")).toMatchObject({ kind: "answered" })
  })
})
