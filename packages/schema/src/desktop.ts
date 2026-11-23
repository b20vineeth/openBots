export * as Desktop from "./desktop.js"

import { Schema } from "effect"
import { Rpc } from "./rpc.js"
import { Session } from "./session.js"
import { optional } from "./schema.js"

/**
 * The narrow desktop bridge: an authenticated request/response channel between the server that runs
 * the agent's tools and the Electron main process that owns the application windows.
 *
 * It is deliberately small. A request names one allowlisted operation and no Electron API, callers
 * are bound to a session and the connection it attached with, and the desktop answers once with the
 * bytes it captured. There is no channel for arbitrary evaluation, navigation or file access.
 */

/** Largest PNG the bridge will carry, matching the tool's own artifact cap. */
export const MAX_CAPTURE_BYTES = 20 * 1024 * 1024

const short = Schema.String.check(Schema.isMaxLength(2_048))

/**
 * The surfaces an application capture can name. Every one of them is the same application window
 * observed at a different moment; the desktop captures the window it owns and reports which surface
 * the caller asked about, so a mismatch is visible in the evidence rather than implied.
 */
export const Surface = Schema.Literals([
  "window",
  "settings",
  "project",
  "modal",
  "todo",
  "file-activity",
  "replay",
  "error",
]).annotate({ identifier: "Desktop.Surface" })

export type Surface = typeof Surface.Type

/** What the tool asks the desktop to capture. `windowID` is resolved and checked by the desktop. */
export const Capture = Schema.Struct({
  surface: Surface,
  windowID: optional(Schema.Int.check(Schema.isGreaterThan(0))),
}).annotate({ identifier: "Desktop.Capture" })

export type Capture = typeof Capture.Type

/** The desktop's answer: the PNG and what it actually observed. */
export const Outcome = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("success"),
    png: Schema.Uint8ArrayFromBase64.check(Schema.isMaxLength(MAX_CAPTURE_BYTES)),
    width: Schema.Int.check(Schema.isGreaterThan(0)),
    height: Schema.Int.check(Schema.isGreaterThan(0)),
    capturedAt: Schema.Int.check(Schema.isGreaterThan(0)),
    /**
     * False when the window could not be captured as presented (hidden, minimized or occluded past
     * the point Electron can draw). The bytes are still returned, but the tool reports that the
     * image may not show what the person sees.
     */
    presented: Schema.Boolean,
  }),
  Schema.Struct({ type: Schema.Literal("failure"), code: short, message: short }),
])
  .pipe(Schema.toTaggedUnion("type"))
  .annotate({ identifier: "Desktop.Outcome" })

export type Outcome = typeof Outcome.Type

/** What the server tells one attached desktop. */
export const Control = Schema.Union([
  Schema.Struct({ type: Schema.Literal("attached"), connectionID: Schema.String }),
  Schema.Struct({ type: Schema.Literal("request"), connectionID: Schema.String, requestID: Schema.String }),
  Schema.Struct({ type: Schema.Literal("cancel"), connectionID: Schema.String, requestID: Schema.String }),
])
  .pipe(Schema.toTaggedUnion("type"))
  .annotate({ identifier: "Desktop.Control" })

export type Control = typeof Control.Type

const attachment = { sessionID: Session.ID, connectionID: Schema.String }
const request = { ...attachment, requestID: Schema.String }
const errors = { unavailable: Schema.Struct({}) }

export const Definition = Rpc.define({
  id: "experimental.desktop",
  methods: {
    /** Binds this desktop connection to one session. Resolves when the attachment ends. */
    attach: { input: Schema.Struct({ ...attachment, version: Schema.Literal(1) }), output: Schema.Literals(["closed", "replaced"]), errors },
    /** Fetches the capture this request names. The server refuses unknown, expired or foreign requests. */
    request: { input: Schema.Struct(request), output: Capture, errors },
    /** Reports the capture, or why it failed, exactly once. */
    result: { input: Schema.Struct({ ...request, outcome: Outcome }), output: Schema.Void, errors },
  },
  events: { control: { schema: Control } },
})
