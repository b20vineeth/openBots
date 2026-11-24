import { describe, expect } from "bun:test"
import { Cause, Deferred, Effect, Exit, Schema, Stream } from "effect"
import { Desktop } from "@openbots/schema/desktop"
import { Location } from "@openbots/core/location"
import { Project } from "@openbots/core/project"
import { Rpc } from "@openbots/core/rpc"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { Tool } from "@openbots/core/tool"
import { ScreenshotTool } from "@openbots/core/tool/plugin/screenshot"
import { load } from "../src/image/photon-loader.js"
import { executeTool, registerToolPlugin, toolIdentity } from "./lib/tool"
import { testEffect } from "./lib/effect"
import { PluginTestLayer } from "./plugin/fixture"

const it = testEffect(PluginTestLayer)

const solid = async (width: number, height: number) => {
  const loaded = await Effect.runPromise(Effect.flatMap(load, (photon) => photon))
  const pixels = new Uint8Array(width * height * 4)
  for (let index = 0; index < width * height; index++) pixels.set([12, 120, 220, 255], index * 4)
  const image = new loaded.PhotonImage(pixels, width, height)
  try {
    return new Uint8Array(image.get_bytes())
  } finally {
    image.free()
  }
}

const call = (sessionID: Session.ID, name: string, input: Record<string, unknown>) => ({
  sessionID,
  ...toolIdentity,
  call: { type: "tool-call" as const, id: `call-${name}`, name, input },
})

/** Registers the screenshot plugin against a live registry, RPC and session store. */
const setup = Effect.fn("desktopCaptureTest.setup")(function* () {
  const location = yield* Location.Service
  const sessions = yield* Session.Service
  const rpc = yield* Rpc.Service
  const directory = AbsolutePath.make(location.directory)
  const info = new Location.Info({
    directory,
    project: { id: Project.ID.global, directory, canonical: directory },
  })

  yield* registerToolPlugin(ScreenshotTool.Plugin, {
    location: info,
    session: { get: (input) => sessions.get(input.sessionID) },
    rpc: Object.assign(rpc.client, { register: rpc.register }),
  })

  const session = yield* sessions.create({ location: Location.Ref.make({ directory: location.directory }) })

  return { directory: location.directory, registry: yield* Tool.Service, session, sessions }
})

/**
 * The desktop half of the bridge: it attaches to one session, answers the capture requests the
 * server publishes, and reports exactly the outcome the test supplies. This is the sequence the
 * Electron main process runs, without a window behind it.
 */
const desktop = (
  sessionID: Session.ID,
  respond: (capture: Desktop.Capture) => Desktop.Outcome,
) =>
  Effect.gen(function* () {
    const rpc = yield* Rpc.Service
    const client = rpc.client(Desktop.Definition)
    const attachment = { sessionID, connectionID: crypto.randomUUID() }
    const attached = yield* Deferred.make<void>()
    const seen: Desktop.Capture[] = []

    yield* client.events.subscribe("control").pipe(
      Stream.runForEach((event) => {
        if (event.data.connectionID !== attachment.connectionID) return Effect.void
        if (event.data.type === "attached") return Deferred.succeed(attached, undefined).pipe(Effect.asVoid)
        if (event.data.type !== "request") return Effect.void

        const requestID = event.data.requestID

        return client.request({ ...attachment, requestID }).pipe(
          Effect.flatMap((capture) => {
            seen.push(capture)

            return client.result({
              ...attachment,
              requestID,
              outcome: Schema.encodeSync(Desktop.Outcome)(respond(capture)),
            })
          }),
          // A failed reply is this test's own defect, not a transport condition to swallow.
          Effect.orDie,
        )
      }),
      Effect.forkScoped,
    )
    yield* Effect.forkScoped(client.attach({ ...attachment, version: 1 }))
    yield* Deferred.await(attached)

    return { attachment, client, seen }
  })

describe("desktop capture bridge", () => {
  it.live("captures the application window and records a project-scoped artifact", () =>
    Effect.gen(function* () {
      const app = yield* setup()
      const png = yield* Effect.promise(() => solid(8, 6))
      const pane = yield* desktop(app.session.id, () => ({
        type: "success",
        png,
        width: 8,
        height: 6,
        capturedAt: 1_700_000_000_000,
        presented: true,
      }))

      const result = yield* executeTool(
        app.registry,
        call(app.session.id, "screenshot_capture", { surface: "settings", taskID: "task_capture" }),
      )

      expect(result.status).toBe("completed")
      expect(result.output).toMatchObject({
        surface: "settings",
        captureType: "settings",
        width: 8,
        height: 6,
        bytes: png.byteLength,
        taskID: "task_capture",
        tabID: null,
        verificationStatus: "not_run",
      })
      expect(result.output.sessionID).toBe(app.session.id)
      expect(result.output.projectID).toBeTruthy()
      expect(result.output.id).toMatch(/^shot_/u)
      expect(result.output.path).toContain(".openbots")
      // The conversation receives the terminal event's metadata, not the typed output, so the
      // evidence record is repeated there with its storage path and screenshot ID.
      expect(result.metadata).toMatchObject({
        ...result.output,
        screenshot: result.output.path,
        screenshotID: result.output.id,
      })
      expect(result.content).toContainEqual({
        type: "file",
        uri: expect.stringMatching(/^data:image\/png;base64,/u),
        mime: "image/png",
        name: expect.stringMatching(/\.png$/u),
      })
      // The desktop was asked for the surface the person named, and nothing broader.
      expect(pane.seen).toEqual([{ surface: "settings" }])

      const file = `${app.directory}/${result.output.path}`
      expect(yield* Effect.promise(() => Bun.file(file).exists())).toBe(true)
      const written = new Uint8Array(yield* Effect.promise(() => Bun.file(file).arrayBuffer()))
      expect([...written.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      expect(result.content?.some((part) => part.type === "text" && part.text.includes("Saved:"))).toBe(true)
    }),
  )

  it.live("fails closed when no desktop is attached to the session", () =>
    Effect.gen(function* () {
      const app = yield* setup()

      const result = yield* executeTool(app.registry, call(app.session.id, "screenshot_capture", {}))

      expect(result.status).toBe("error")
      expect(result.error?.message).toContain("[desktop.unavailable]")
    }),
  )

  it.live("does not let one session's desktop answer another session's capture", () =>
    Effect.gen(function* () {
      const app = yield* setup()
      const other = yield* app.sessions.create({ location: Location.Ref.make({ directory: app.directory }) })
      const png = yield* Effect.promise(() => solid(4, 4))
      const pane = yield* desktop(other.id, () => ({
        type: "success",
        png,
        width: 4,
        height: 4,
        capturedAt: 1,
        presented: true,
      }))

      const result = yield* executeTool(app.registry, call(app.session.id, "screenshot_capture", {}))

      expect(result.status).toBe("error")
      expect(result.error?.message).toContain("[desktop.unavailable]")
      // The other session's desktop was never told to capture anything.
      expect(pane.seen).toEqual([])
    }),
  )

  it.live("refuses a request id the server never issued", () =>
    Effect.gen(function* () {
      const app = yield* setup()
      const pane = yield* desktop(app.session.id, () => ({
        type: "failure",
        code: "unused",
        message: "unused",
      }))

      const refused = yield* pane.client
        .request({ ...pane.attachment, requestID: "req_never_issued" })
        .pipe(Effect.exit)

      expect(Exit.isFailure(refused)).toBe(true)
      expect(Cause.squash((refused as Exit.Failure<never, unknown>).cause)).toMatchObject({ type: "unavailable" })
    }),
  )

  it.live("discards bytes that are not a PNG instead of writing an artifact", () =>
    Effect.gen(function* () {
      const app = yield* setup()
      yield* desktop(app.session.id, () => ({
        type: "success",
        png: new Uint8Array(64),
        width: 4,
        height: 4,
        capturedAt: 1,
        presented: true,
      }))

      const result = yield* executeTool(app.registry, call(app.session.id, "screenshot_capture", {}))

      expect(result.status).toBe("error")
      expect(result.error?.message).toContain("not a PNG image")
      expect(
        yield* Effect.promise(() => Bun.file(`${app.directory}/.openbots/screenshots/capture-1-window.png`).exists()),
      ).toBe(false)
    }),
  )

  it.live("reports a desktop failure instead of returning an image", () =>
    Effect.gen(function* () {
      const app = yield* setup()
      yield* desktop(app.session.id, () => ({
        type: "failure",
        code: "window.destroyed",
        message: "The window was closed.",
      }))

      const result = yield* executeTool(app.registry, call(app.session.id, "screenshot_capture", {}))

      expect(result.status).toBe("error")
      expect(result.error?.message).toContain("[window.destroyed]")
      expect(result.error?.message).toContain("The window was closed.")
    }),
  )
})
