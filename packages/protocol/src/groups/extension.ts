import { ExtensionApproval } from "@openbots/schema/extension-approval"
import { Location } from "@openbots/schema/location"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import { ConflictError, ForbiddenError, InvalidRequestError } from "../errors.js"
import { LocationQuery, locationQueryOpenApi } from "./location.js"

const ApprovalParams = Schema.Struct({ approvalID: Schema.String }).annotate({
  identifier: "ExtensionApproval.Params",
})

/**
 * The decision endpoints are the only way an approval is answered. They are separate from the
 * operation they authorize, so a request payload can never assert that a person approved it.
 */
export const ExtensionGroup = HttpApiGroup.make("server.extension")
  .add(
    HttpApiEndpoint.get("extension.approval.list", "/api/extension/approval", {
      query: LocationQuery,
      success: Location.response(Schema.Array(ExtensionApproval.View)),
      error: [InvalidRequestError, ForbiddenError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "extension.approval.list",
          summary: "List extension approvals",
          description:
            "Return the approvals this server issued, newest first, including their status and expiry.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("extension.approval.decide", "/api/extension/approval/:approvalID/decide", {
      params: ApprovalParams,
      query: LocationQuery,
      payload: ExtensionApproval.DecideInput,
      success: Location.response(ExtensionApproval.View),
      error: [InvalidRequestError, ConflictError, ForbiddenError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "extension.approval.decide",
          summary: "Approve or deny an extension operation",
          description:
            "Answer a pending approval exactly once. The decision is recorded against the authenticated caller; an expired, already answered or consumed approval is refused.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("extension.approval.cancel", "/api/extension/approval/:approvalID/cancel", {
      params: ApprovalParams,
      query: LocationQuery,
      payload: Schema.Struct({}),
      success: Location.response(ExtensionApproval.View),
      error: [InvalidRequestError, ConflictError, ForbiddenError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "extension.approval.cancel",
          summary: "Cancel a pending extension approval",
          description: "Withdraw a pending approval so it can no longer authorize anything.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.get("extension.audit", "/api/extension/audit", {
      query: LocationQuery,
      success: Location.response(Schema.Array(ExtensionApproval.AuditEvent)),
      error: [InvalidRequestError, ForbiddenError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "extension.audit",
          summary: "Read the extension audit trail",
          description:
            "Return durable, credential-free evidence of extension approvals and installations, newest first.",
        }),
      ),
  )
  .annotateMerge(
    OpenApi.annotations({
      title: "extension",
      description: "Backend approval lifecycle and durable audit for extension installation.",
    }),
  )
