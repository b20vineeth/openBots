import type { ExtensionApproval } from "@openbots/schema/extension-approval"
import type { Platform } from "@/runtime/platform/platform"

type Approval = { readonly id: string; readonly fingerprint: string; readonly request: ExtensionApproval.Request }

type Proof = { readonly signature: string; readonly signedAt: number }

/**
 * Answers an approval the backend just issued, and records the decision.
 *
 * The desktop shell shows the protected confirmation and signs the answer with the key only its main
 * process holds. A window without that surface - a browser session - has nothing to sign with, so it
 * sends the decision unsigned and the server asks the local approval surface for the person's answer.
 * With no surface reachable the server refuses and names the desktop app as the place to approve.
 *
 * Dismissing the confirmation is not a failure: the record is cancelled so no approval is left
 * pending, and the caller is told the person did not approve.
 */
export async function decideExtensionApproval(options: {
  readonly platform: Platform
  readonly approval: Approval
  readonly decide: (input: { approvalID: string; decision: "approve"; proof?: Proof }) => Promise<object>
  readonly cancel: () => Promise<object>
}): Promise<boolean> {
  const confirm = options.platform.confirmExtensionApproval

  const proof =
    confirm === undefined
      ? undefined
      : await confirm({
          approvalID: options.approval.id,
          decision: "approve",
          fingerprint: options.approval.fingerprint,
          request: options.approval.request,
        }).catch((cause: unknown) => {
          if (!dismissed(cause)) throw readable(cause)

          return undefined
        })

  if (confirm !== undefined && proof === undefined) {
    await options.cancel()

    return false
  }

  await options.decide(
    proof === undefined
      ? { approvalID: options.approval.id, decision: "approve" }
      : { approvalID: options.approval.id, decision: "approve", proof },
  )

  return true
}

/** The protected surface reports a dismissed confirmation with this code; anything else is a fault. */
const dismissed = (cause: unknown) => cause instanceof Object && "code" in cause && cause.code === "cancelled"

/** A refusal from the shell arrives as a plain `{ code, message }`, which reads badly in a dialog. */
function readable(cause: unknown) {
  if (cause instanceof Error) return cause

  return new Error(cause instanceof Object && "message" in cause ? String(cause.message) : String(cause))
}
