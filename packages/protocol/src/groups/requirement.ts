import { Requirement } from "@openbots/schema/requirement"
import { Location } from "@openbots/schema/location"
import { NonNegativeInt } from "@openbots/schema/schema"
import { Session } from "@openbots/schema/session"
import { Context, Schema, Struct } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware, OpenApi } from "effect/http-api"
import { InvalidRequestError, SessionNotFoundError } from "../errors.js"

/**
 * The clarification surface of one conversation.
 *
 * Answers are recorded against the requirement version the caller read, so a stale panel cannot
 * overwrite a newer decision, and nothing here grants execution: answering only satisfies the
 * readiness gate that planning already consults.
 */
const AnswerInput = Schema.Struct({
  questionID: Schema.String,
  values: Schema.Array(Schema.String),
  skipped: Schema.Boolean,
}).annotate({ identifier: "Requirement.AnswerInput" })

const RespondPayload = Schema.Struct({
  // Plain string on the wire: the generated client cannot carry a brand, and the handler brands it.
  specID: Schema.String,
  expectedVersion: NonNegativeInt,
  answers: Schema.Array(AnswerInput),
}).annotate({ identifier: "Requirement.RespondPayload" })

const CancelPayload = Schema.Struct({
  specID: Schema.String,
}).annotate({ identifier: "Requirement.CancelPayload" })

/**
 * The clarification as it crosses the wire.
 *
 * Identifiers are branded in the schema so the server cannot confuse them at compile time, but the
 * wire carries plain strings: the generated client cannot reproduce a brand, and widening here keeps
 * that limitation out of every consumer.
 */
const PublicClarification = Schema.Struct({
  ...Struct.omit(Requirement.Clarification.fields, ["specID", "sessionID", "projectID"]),
  specID: Schema.String,
  sessionID: Schema.String,
  projectID: Schema.String.pipe(Schema.optional),
}).annotate({ identifier: "Requirement.Clarification" })

export const makeRequirementGroup = <LocationId extends HttpApiMiddleware.AnyId, LocationService>(
  locationMiddleware: Context.Key<LocationId, LocationService>,
) =>
  HttpApiGroup.make("server.requirement")
    .add(
      HttpApiEndpoint.get("requirement.get", "/api/session/:sessionID/requirement", {
        params: { sessionID: Session.ID },
        success: Location.response(Schema.NullOr(PublicClarification)),
        error: [SessionNotFoundError, InvalidRequestError],
      })
        .middleware(locationMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "requirement.get",
            summary: "Get requirement clarification",
            description:
              "Retrieve the newest requirement specification and its readiness for a conversation. Returns null when nothing has been analysed.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("requirement.answer", "/api/session/:sessionID/requirement/answer", {
        params: { sessionID: Session.ID },
        payload: RespondPayload,
        success: Location.response(PublicClarification),
        error: [SessionNotFoundError, InvalidRequestError],
      })
        .middleware(locationMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "requirement.answer",
            summary: "Answer clarification questions",
            description:
              "Record answers against the requirement version the client read. A stale version is refused rather than overwriting a newer decision.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("requirement.cancel", "/api/session/:sessionID/requirement/cancel", {
        params: { sessionID: Session.ID },
        payload: CancelPayload,
        success: Location.response(PublicClarification),
        error: [SessionNotFoundError, InvalidRequestError],
      })
        .middleware(locationMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "requirement.cancel",
            summary: "Cancel clarification",
            description:
              "Cancel an unresolved requirement. The questions and decisions stay readable, and no affected work runs.",
          }),
        ),
    )
    .middleware(locationMiddleware)
    .annotateMerge(
      OpenApi.annotations({ title: "requirement", description: "Requirement clarification routes." }),
    )
