export * as DesktopBridge from "./bridge.js"

import type { Context } from "@openbots/plugin/effect/plugin"
import type { RpcRegistration } from "@openbots/plugin/effect/rpc"
import { Desktop } from "@openbots/schema/desktop"
import { Session } from "@openbots/schema/session"
import { Tool } from "@openbots/schema/tool"
import { Deferred, Effect } from "effect"

/**
 * The server half of the desktop bridge.
 *
 * A desktop attaches to exactly one session, and the server — not the desktop — resolves which
 * project that session belongs to. A capture is only dispatched to an attachment for the calling
 * tool's own session, so a tool cannot name another session, another project or another window and
 * be believed: every identifier it supplies is checked against the session store first.
 *
 * The bridge fails closed. With no attachment, a replaced attachment, a closed connection or an
 * answer that never arrives, the caller gets a refusal instead of a guess.
 */

/** How long the desktop has to answer one capture before the request is abandoned. */
export const TIMEOUT = "20 seconds"

type Pending = {
  readonly capture: Desktop.Capture
  readonly result: Deferred.Deferred<Desktop.Outcome>
}

type Attachment = {
  readonly sessionID: Session.ID
  readonly projectID: string
  connectionID: string
  readonly closed: Deferred.Deferred<"closed" | "replaced">
  /** Requests this desktop has been told about and has not answered yet. */
  readonly pending: Map<string, Pending>
}

export type Connection = Effect.Success<ReturnType<typeof make>>

export const make = Effect.fn("DesktopBridge.make")(function* (
  ctx: Pick<Context, "rpc" | "session" | "location">,
) {
  const attachments = new Map<Session.ID, Attachment>()

  const close = (sessionID: Session.ID, reason: "closed" | "replaced" = "closed") =>
    Effect.gen(function* () {
      const attachment = attachments.get(sessionID)
      if (!attachment) return
      attachments.delete(sessionID)
      yield* settleAll(attachment, { type: "failure", code: "desktop.disconnected", message: "The desktop connection closed before answering." })
      yield* Deferred.succeed(attachment.closed, reason)
    })

  yield* Effect.addFinalizer(() => Effect.forEach(attachments.keys(), (id) => close(id), { discard: true }))

  const session = (sessionID: Session.ID) =>
    ctx.session.get({ sessionID }).pipe(
      Effect.mapError(
        () =>
          new Tool.Error({
            message:
              "[desktop.unavailable] That session is not available, so no desktop can be authorized for it. Reopen the session in the desktop app and try again.",
          }),
      ),
    )

  const rpc: RpcRegistration<typeof Desktop.Definition> = yield* ctx.rpc.register(Desktop.Definition, {
    attach: (input, call) =>
      Effect.gen(function* () {
        const current = yield* session(input.sessionID).pipe(
          Effect.mapError(() => call.error("unavailable", "Session not found.", {})),
        )
        if (current.location.directory !== ctx.location.directory)
          return yield* Effect.fail(call.error("unavailable", "Session belongs to another location.", {}))

        const attachment = yield* Effect.acquireRelease(
          Effect.gen(function* () {
            yield* close(input.sessionID, "replaced")
            const attachment: Attachment = {
              sessionID: input.sessionID,
              // The project comes from the stored session, never from the request.
              projectID: current.projectID,
              connectionID: input.connectionID,
              closed: yield* Deferred.make<"closed" | "replaced">(),
              pending: new Map(),
            }
            attachments.set(input.sessionID, attachment)
            return attachment
          }),
          (attachment) => (attachments.get(input.sessionID) === attachment ? close(input.sessionID) : Effect.void),
        )
        yield* rpc.events
          .emit("control", { type: "attached", connectionID: attachment.connectionID })
          .pipe(Effect.orDie)

        return yield* Deferred.await(attachment.closed)
      }).pipe(Effect.scoped),
    request: (input, call) =>
      Effect.gen(function* () {
        const attachment = attachments.get(input.sessionID)
        if (!attachment || attachment.connectionID !== input.connectionID)
          return yield* Effect.fail(call.error("unavailable", "Desktop attachment is unavailable.", {}))
        const pending = attachment.pending.get(input.requestID)
        if (!pending)
          return yield* Effect.fail(
            call.error("unavailable", "Desktop request is unknown, expired or already answered.", {}),
          )

        return pending.capture
      }),
    result: (input, call) =>
      Effect.gen(function* () {
        const attachment = attachments.get(input.sessionID)
        if (!attachment || attachment.connectionID !== input.connectionID)
          return yield* Effect.fail(call.error("unavailable", "Desktop attachment is unavailable.", {}))
        const pending = attachment.pending.get(input.requestID)
        // An answer to a request the server already abandoned is accepted as a no-op: the timeout
        // came first, and the caller was already told so.
        if (!pending) return
        attachment.pending.delete(input.requestID)
        yield* Deferred.succeed(pending.result, input.outcome)
      }).pipe(Effect.asVoid),
  }).pipe(Effect.orDie)

  return {
    /**
     * Captures the desktop's application window for one session. The attachment must exist for that
     * session, still name the session's current project, and answer within {@link TIMEOUT}.
     */
    capture: Effect.fn("DesktopBridge.capture")(function* (
      sessionID: Session.ID,
      capture: Desktop.Capture,
    ) {
      const attachment = attachments.get(sessionID)
      if (!attachment)
        return yield* new Tool.Error({
          message:
            "[desktop.unavailable] No desktop is attached to this session, so the application window cannot be captured. Open this conversation in the desktop app, wait for it to connect, and try again. Repeating the capture while disconnected will not help.",
        })
      const current = yield* session(sessionID)
      // A chat cannot be moved to another project while its desktop stays attached: the attachment
      // was authorized against one project, and it does not follow the session into another.
      if (current.projectID !== attachment.projectID)
        return yield* new Tool.Error({
          message:
            "[desktop.project_changed] This session now belongs to another project, so the desktop attachment is no longer authorized. Reopen the session and capture again.",
        })

      const requestID = crypto.randomUUID()
      const pending: Pending = {
        capture,
        result: yield* Deferred.make<Desktop.Outcome>(),
      }
      attachment.pending.set(requestID, pending)
      const settle = Effect.sync(() => {
        if (attachment.pending.get(requestID) === pending) attachment.pending.delete(requestID)
      })

      return yield* rpc.events
        .emit("control", { type: "request", connectionID: attachment.connectionID, requestID })
        .pipe(
          Effect.mapError(
            () =>
              new Tool.Error({
                message:
                  "[desktop.unavailable] The capture request could not reach the desktop app; it may have quit or lost its connection. Reopen the desktop app and try again.",
              }),
          ),
          Effect.andThen(Deferred.await(pending.result)),
          Effect.raceFirst(
            Deferred.await(attachment.closed).pipe(
              Effect.andThen(
                new Tool.Error({
                  message:
                    "[desktop.disconnected] The desktop connection closed while capturing, so the window may no longer exist. Reopen the conversation and try again.",
                }),
              ),
            ),
          ),
          Effect.timeoutOrElse({
            duration: TIMEOUT,
            orElse: () =>
              new Tool.Error({
                message: `[desktop.timeout] The desktop did not answer the capture within ${TIMEOUT}. It may be busy, unresponsive or showing a system dialog. Check the app and try again.`,
              }),
          }),
          Effect.onInterrupt(() =>
            rpc.events
              .emit("control", { type: "cancel", connectionID: attachment.connectionID, requestID })
              .pipe(Effect.ignore),
          ),
          Effect.ensuring(settle),
        )
    }),
  }
})

function settleAll(attachment: Attachment, outcome: Desktop.Outcome) {
  return Effect.forEach(
    Array.from(attachment.pending.values()),
    (pending) => Deferred.succeed(pending.result, outcome),
    { discard: true },
  ).pipe(Effect.andThen(Effect.sync(() => attachment.pending.clear())))
}
