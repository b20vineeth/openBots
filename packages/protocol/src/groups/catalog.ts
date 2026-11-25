import { Catalog } from "@openbots/schema/catalog"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"

/**
 * Read-only catalog access. Installation, update and rollback belong to a later work package and are
 * deliberately absent: these routes only report what the catalog contains and how fresh it is.
 */
export const CatalogGroup = HttpApiGroup.make("server.catalog")
  .add(
    HttpApiEndpoint.get("catalog.read", "/api/catalog", {
      success: Catalog.View,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "catalog.read",
        summary: "Read the marketplace catalog",
        description:
          "Return the last validated catalog snapshot with per-entry compatibility and freshness. Never refreshes, installs or executes anything.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("catalog.refresh", "/api/catalog/refresh", {
      payload: Schema.Struct({}),
      success: Catalog.View,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "catalog.refresh",
        summary: "Refresh the marketplace catalog",
        description:
          "Fetch the configured catalog with a conditional request, validate it strictly, and replace the stored snapshot only when it is valid. A failed attempt keeps the previous snapshot and reports the error in `state.error`.",
      }),
    ),
  )
  .annotateMerge(
    OpenApi.annotations({
      title: "catalog",
      description: "Read-only Marketplace catalog metadata.",
    }),
  )
