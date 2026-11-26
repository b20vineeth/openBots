export * as ExtensionApprovalConfirmation from "./approval-confirmation"

import { BrowserWindow, dialog } from "electron"
import { ExtensionApprovalAuthority } from "./approval-authority"

export type Request = {
  readonly approvalID: string
  readonly decision: "approve" | "deny"
  readonly fingerprint: string
  /** The package spec, folder or skill the operation acts on, shown to the person. */
  readonly target: string
}

export type Answer = { readonly signature: string; readonly signedAt: number }

export type Outcome = { readonly answer: Answer } | { readonly cancelled: true }

/**
 * The protected interaction itself: a person reads what will change and signs the answer with the key
 * only this process holds. Every transport - the renderer asking for its own window, or the server
 * asking through the loopback surface - ends here, so there is one confirmation and one signing path.
 */
export async function confirm(request: Request, parent?: BrowserWindow): Promise<Outcome> {
  const window = parent ?? BrowserWindow.getFocusedWindow() ?? undefined

  const options = {
    type: "warning" as const,
    buttons: ["Approve", "Cancel"],
    // Cancel is the default and the escape key, so a stray Enter approves nothing.
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    title: "Approve extension change",
    message: `${request.decision === "approve" ? "Approve" : "Deny"}: ${request.target}`,
    detail:
      "This change runs code inside the OpenBots server and receives the same access as the app. " +
      `Only continue for a source you trust.\n\nFingerprint ${request.fingerprint.slice(0, 24)}…`,
  }

  const choice = window ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options)

  if (choice.response !== 0) return { cancelled: true }
  const signedAt = Date.now()

  return {
    answer: {
      signature: ExtensionApprovalAuthority.ensure().sign({ ...request, signedAt }),
      signedAt,
    },
  }
}
