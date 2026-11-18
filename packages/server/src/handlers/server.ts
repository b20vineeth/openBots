import { Effect, Option } from "effect"
import { HttpServerRequest, HttpServerResponse } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { PersistentPty } from "@openbots/core/persistent-pty"
import { CredentialKeyStore } from "@openbots/core/credential/keystore"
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
          // Optional: an embedding without a key store still answers, and simply says nothing about
          // how it protects credentials.
          const keys = yield* Effect.serviceOption(CredentialKeyStore.Service)
          const storage = Option.isSome(keys) ? yield* keys.value.status() : undefined
          return {
            version: info.app.version ?? "unknown",
            pid: process.pid ?? 0,
            urls: info.urls(),
            paths: info.paths,
            capabilities: { persistentPty: PersistentPty.available },
            // Only an operating-system store counts as protection. A fallback carries the reason the
            // store gave, and the app shows it once at startup instead of only writing a log line.
            ...(storage === undefined
              ? {}
              : {
                  credentials: {
                    protected: storage.driver === "dpapi" || storage.driver === "keychain",
                    ...(storage.reason === undefined ? {} : { reason: storage.reason }),
                  },
                }),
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
