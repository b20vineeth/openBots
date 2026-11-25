import { CatalogService } from "@openbots/core/catalog"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { ServerInfo } from "../server-info"

/**
 * The catalog is untrusted metadata. A refresh failure is reported inside the returned view instead
 * of discarding the snapshot the user can still browse.
 */
export const CatalogHandler = HttpApiBuilder.group(Api, "server.catalog", (handlers) =>
  handlers
    .handle("catalog.read", () =>
      Effect.gen(function* () {
        const catalog = yield* CatalogService.Service
        const info = yield* ServerInfo.Service
        return yield* catalog.read({ ...(info.app.version ? { version: info.app.version } : {}) })
      }),
    )
    .handle("catalog.refresh", () =>
      Effect.gen(function* () {
        const catalog = yield* CatalogService.Service
        const info = yield* ServerInfo.Service
        return yield* catalog.refresh({ ...(info.app.version ? { version: info.app.version } : {}) })
      }),
    ),
)
