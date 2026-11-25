import { expect } from "bun:test"
import { Deferred, Effect, Fiber, Ref } from "effect"
import { Plugin } from "@openbots/core/plugin"
import { PluginManagement } from "@openbots/core/plugin/management"
import { testEffect } from "./lib/effect"
import { PluginTestLayer } from "./plugin/fixture"

const it = testEffect(PluginTestLayer)

// A plugin whose setup does not finish until the test opens the gate, so activation stays in flight
// exactly as long as the test needs. No timing or sleeping is involved.
const gated = (id: string, gate: Deferred.Deferred<boolean>, outcome: "settle" | "die" = "settle"): Plugin.Generation => ({
  id,
  revision: "1",
  effect: () =>
    Deferred.await(gate).pipe(Effect.andThen(outcome === "die" ? Effect.die(new Error("Setup failed")) : Effect.void)),
})

const ids = (rows: readonly Plugin.Info[]) => rows.map((row) => row.id)

it.effect("reports the inventory only after activation settles", () =>
  Effect.gen(function* () {
    const plugins = yield* Plugin.Service
    const management = yield* PluginManagement.Service
    const gate = yield* Deferred.make<boolean>()
    const answered = yield* Ref.make(false)

    yield* Effect.forkScoped(plugins.activate([gated("slow", gate)]))
    yield* Effect.yieldNow

    // The read starts while the plugin is still being activated. It must not answer with the empty
    // inventory the registry held before this batch.
    const pending = yield* Effect.forkScoped(
      management.list().pipe(Effect.tap(() => Ref.set(answered, true))),
    )
    yield* Effect.yieldNow
    expect(yield* Ref.get(answered)).toBe(false)

    yield* Deferred.succeed(gate, true)
    expect(ids(yield* Fiber.join(pending))).toEqual([Plugin.ID.make("slow")])
  }),
)

it.effect("turns a failed activation into an inventory entry instead of blocking the read", () =>
  Effect.gen(function* () {
    const plugins = yield* Plugin.Service
    const management = yield* PluginManagement.Service
    const gate = yield* Deferred.make<boolean>()

    yield* Effect.forkScoped(plugins.activate([gated("broken", gate, "die")]))
    yield* Effect.yieldNow

    const pending = yield* Effect.forkScoped(management.list())
    yield* Deferred.succeed(gate, true)

    expect((yield* Fiber.join(pending)).map((row) => `${row.id}:${row.state.status}`)).toEqual(["broken:failed"])
  }),
)

it.effect("interrupting a waiting read leaves activation and later reads intact", () =>
  Effect.gen(function* () {
    const plugins = yield* Plugin.Service
    const management = yield* PluginManagement.Service
    const gate = yield* Deferred.make<boolean>()

    yield* Effect.forkScoped(plugins.activate([gated("gated", gate)]))
    yield* Effect.yieldNow

    const pending = yield* Effect.forkScoped(management.list())
    yield* Effect.yieldNow
    yield* Fiber.interrupt(pending)

    yield* Deferred.succeed(gate, true)
    yield* plugins.awaitActivation

    expect(ids(yield* management.list())).toEqual([Plugin.ID.make("gated")])
  }),
)

it.effect("reports an empty inventory when no plugin is installed", () =>
  Effect.gen(function* () {
    const management = yield* PluginManagement.Service
    expect(yield* management.list()).toEqual([])
  }),
)
