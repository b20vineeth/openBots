import { Effect } from "effect"
import { HttpServerRequest, HttpServerResponse } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { PersistentPty } from "@openbots/core/persistent-pty"
import { UnauthorizedError } from "@openbots/protocol/errors"
import { Api } from "../api"
import { ServerInfo } from "../server-info"
import { ServerPairing } from "../pairing"

export const ServerHandler = HttpApiBuilder.group(Api, "server.server", (handlers) =>
  Effect.gen(function* () {
    const pairing = yield* ServerPairing.Service

    return handlers
      .handle("server.info", () =>
        Effect.gen(function* () {
          const info = yield* ServerInfo.Service
          return {
            version: info.app.version ?? "unknown",
            pid: process.pid ?? 0,
            urls: info.urls(),
            paths: info.paths,
            capabilities: { persistentPty: PersistentPty.available },
          }
        }),
      )
      .handle("server.pair", () => pairing.issue())
      .handle(
        "server.connect",
        Effect.fn(function* (ctx) {
          const request = yield* HttpServerRequest.HttpServerRequest
          // A paired credential cannot be revoked on its own until per-credential revocation is approved (Q-1), so
          // this path issues nothing. The code is still consumed so a redeemed link cannot be retried later.
          yield* pairing.consume(ctx.params.code)
          const message = "Pairing is disabled until per-device credential revocation is approved."
          // Browser navigations ask for HTML; everything else is an API client that wants the token.
          if (request.headers.accept?.includes("text/html") !== true)
            return yield* new UnauthorizedError({ message })
          return HttpServerResponse.text(message, { status: 401 })
        }),
      )
  }),
)
