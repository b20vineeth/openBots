import type { Platform } from "@/runtime/platform/platform"

export type ApprovalProof = { readonly signature: string; readonly signedAt: number }

/**
 * The answer to an approval the backend just issued.
 *
 * The desktop shell shows the protected confirmation and signs the answer with the key only its
 * main process holds. A window without that surface - a browser session - has nothing to sign with,
 * so it answers `"unsigned"` and the server applies its own policy: a server with an approval
 * authority configured refuses the answer, and one without records who decided and that it was not
 * verified.
 *
 * Dismissing the confirmation is not a failure: the record is cancelled so no approval is left
 * pending, and the caller is told the person did not approve.
 */
export async function answerApproval(
  platform: Platform,
  input: { readonly approvalID: string; readonly fingerprint: string; readonly target: string },
  cancel: () => Promise<unknown>,
): Promise<ApprovalProof | "unsigned" | undefined> {
  const confirm = platform.confirmExtensionApproval

  if (!confirm) return "unsigned"

  const answer = await confirm({ ...input, decision: "approve" }).catch((cause: unknown) => {
    if (!dismissed(cause)) throw carried(cause)
    return undefined
  })

  if (answer === undefined) {
    await cancel()
    return undefined
  }

  return answer
}

/** The protected surface reports a dismissed confirmation with this code; anything else is a fault. */
const dismissed = (cause: unknown) => field(cause, "code") === "cancelled"

/** A refusal from the shell arrives as a plain `{ code, message }`, which reads badly in a dialog. */
function carried(cause: unknown) {
  if (cause instanceof Error) return cause
  const message = field(cause, "message")

  return new Error(message === undefined ? String(cause) : String(message))
}

function field(cause: unknown, key: "code" | "message") {
  if (!(cause instanceof Object) || !(key in cause)) return undefined

  return (cause as Record<string, unknown>)[key]
}
