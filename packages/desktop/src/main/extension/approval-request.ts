export * as ExtensionApprovalRequest from "./approval-request"

import { createHash } from "node:crypto"
import { ExtensionApproval } from "@openbots/schema/extension-approval"

/**
 * What the server asks the protected surface to show and sign.
 *
 * The surface never displays an operation it was merely told about. It recomputes the fingerprint
 * over the record it receives and refuses unless that is the fingerprint the answer will cover, so a
 * requester inside the server — a plugin, an integration — cannot show a friendlier description than
 * the record the person is actually approving.
 */
export type Ask = {
  readonly approvalID: string
  readonly decision: ExtensionApproval.Decision
  readonly fingerprint: string
  readonly request: ExtensionApproval.Request
}

/** Why this ask cannot be shown, when the record and the fingerprint disagree. */
export function verify(ask: Ask) {
  const expected = createHash("sha256").update(ExtensionApproval.canonical(ask.request)).digest("hex")

  if (expected !== ask.fingerprint) return "The approval record does not describe the operation being approved."

  return undefined
}

/** Every line the person reads, derived only from the record whose hash was verified. */
export function details(ask: Ask) {
  const request = ask.request

  return [
    `${ask.decision === "approve" ? "Approve" : "Deny"} ${request.operation} of ${request.kind} “${request.target}”`,
    `Source: ${request.source}`,
    request.version === undefined ? undefined : `Version: ${request.version}`,
    request.commit === undefined ? undefined : `Commit: ${request.commit}`,
    request.scope.type === "project" ? "Scope: this project" : "Scope: every project",
    `Permissions: ${request.permissions.join(", ") || "none"}`,
    request.dependencies.length === 0 ? undefined : `Dependencies: ${request.dependencies.join(", ")}`,
    request.scripts.length === 0 ? undefined : `Install scripts: ${request.scripts.join(", ")}`,
    request.credentials.length === 0 ? undefined : `Credentials: ${request.credentials.join(", ")}`,
    `Approval ${ask.approvalID}`,
  ].filter((line): line is string => line !== undefined)
}
