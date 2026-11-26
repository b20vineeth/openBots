import { SandboxDriver } from "@openbots/core/sandbox/driver"
import { Effect, Layer } from "effect"

/**
 * What this host can enforce, as plugin activation sees it.
 *
 * Tests about *how* plugins activate describe a host whose confinement can host a long-running
 * process, because no shipped driver reports that; the fail-closed behaviour itself is covered by
 * `test/plugin/activation-authorization.test.ts`, which flips this flag.
 *
 * `open` always fails: these tests describe admission, not a launch. A real session needs the
 * Windows launcher, and `test/sandbox-stream.test.ts` exercises that against the actual artifact.
 */
export const isolation = { streaming: true }

export const streaming = Layer.succeed(
  SandboxDriver.Service,
  SandboxDriver.Service.of({
    probe: (): Effect.Effect<SandboxDriver.Probe> =>
      Effect.succeed({
        platform: "win32",
        filesystem: "supported",
        process: "supported",
        network: "unavailable",
        streaming: isolation.streaming ? "supported" : "unavailable",
      }),
    open: () => Effect.fail(new SandboxDriver.Unavailable({ reason: "the test fixture has no confined launcher" })),
  }),
)
