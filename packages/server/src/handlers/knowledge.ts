import { KnowledgeBase } from "@openbots/core/knowledge-base"
import { InvalidRequestError } from "@openbots/protocol/errors"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"

const invalid = (error: { readonly message: string; readonly field?: string }) =>
  new InvalidRequestError({ message: error.message, field: error.field })

const missing = (id: string) => new InvalidRequestError({ message: `No knowledge item with id ${id}`, field: "id" })

const parseLimit = (value: string | undefined) => {
  if (value === undefined) return undefined
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined
}

export const KnowledgeHandler = HttpApiBuilder.group(Api, "server.knowledge", (handlers) =>
  handlers
    .handle(
      "knowledge.list",
      Effect.fn("KnowledgeHandler.list")(function* (ctx) {
        const knowledge = yield* KnowledgeBase.Service
        return { data: yield* knowledge.notes({ projectID: ctx.query.projectID, text: ctx.query.search }) }
      }),
    )
    .handle(
      "knowledge.create",
      Effect.fn("KnowledgeHandler.create")(function* (ctx) {
        const knowledge = yield* KnowledgeBase.Service
        return { data: yield* knowledge.createNote(ctx.payload).pipe(Effect.mapError(invalid)) }
      }),
    )
    .handle(
      "knowledge.update",
      Effect.fn("KnowledgeHandler.update")(function* (ctx) {
        const knowledge = yield* KnowledgeBase.Service
        return {
          data: yield* knowledge
            .updateNote({ ...ctx.payload, id: ctx.params.entryID })
            .pipe(Effect.mapError(invalid)),
        }
      }),
    )
    .handle(
      "knowledge.remove",
      Effect.fn("KnowledgeHandler.remove")(function* (ctx) {
        const knowledge = yield* KnowledgeBase.Service
        yield* knowledge
          .removeNote(ctx.params.entryID, ctx.query.projectID)
          .pipe(Effect.mapError(invalid))
        return HttpApiSchema.NoContent.make()
      }),
    )
    .handle(
      "knowledge.search",
      Effect.fn("KnowledgeHandler.search")(function* (ctx) {
        const knowledge = yield* KnowledgeBase.Service
        return {
          data: yield* knowledge.search({
            query: ctx.query.q,
            projectID: ctx.query.projectID,
            limit: parseLimit(ctx.query.limit),
          }),
        }
      }),
    )
    .handle(
      "knowledge.stats",
      Effect.fn("KnowledgeHandler.stats")(function* (ctx) {
        const knowledge = yield* KnowledgeBase.Service
        return { data: yield* knowledge.stats(ctx.query.projectID) }
      }),
    )
    .handle(
      "knowledge.files",
      Effect.fn("KnowledgeHandler.files")(function* (ctx) {
        const knowledge = yield* KnowledgeBase.Service
        return { data: yield* knowledge.files({ projectID: ctx.query.projectID }) }
      }),
    )
    .handle(
      "knowledge.upload",
      Effect.fn("KnowledgeHandler.upload")(function* (ctx) {
        const knowledge = yield* KnowledgeBase.Service
        return { data: yield* knowledge.upload(ctx.payload).pipe(Effect.mapError(invalid)) }
      }),
    )
    .handle(
      "knowledge.reindex",
      Effect.fn("KnowledgeHandler.reindex")(function* (ctx) {
        const knowledge = yield* KnowledgeBase.Service
        return {
          data: yield* knowledge.reindex(ctx.params.fileID, ctx.query.projectID).pipe(
            Effect.catchTag("KnowledgeBase.NotFoundError", () => Effect.fail(missing(ctx.params.fileID))),
            Effect.catchTag("KnowledgeBase.RejectedError", (error) => Effect.fail(invalid(error))),
          ),
        }
      }),
    )
    .handle(
      "knowledge.removeFile",
      Effect.fn("KnowledgeHandler.removeFile")(function* (ctx) {
        const knowledge = yield* KnowledgeBase.Service
        yield* knowledge.removeFile(ctx.params.fileID, ctx.query.projectID).pipe(
          Effect.catchTag("KnowledgeBase.NotFoundError", () => Effect.fail(missing(ctx.params.fileID))),
          Effect.catchTag("KnowledgeBase.RejectedError", (error) => Effect.fail(invalid(error))),
        )
        return HttpApiSchema.NoContent.make()
      }),
    ),
)
