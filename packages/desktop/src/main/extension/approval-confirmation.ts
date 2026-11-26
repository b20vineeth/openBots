export * as ExtensionApprovalConfirmation from "./approval-confirmation"

import { BrowserWindow, dialog } from "electron"
import { ExtensionApprovalAuthority } from "./approval-authority"
import { ExtensionApprovalRequest, type Ask } from "./approval-request"

export type Answer = { readonly signature: string; readonly signedAt: number }

export type Outcome = { readonly answer: Answer } | { readonly cancelled: true }

/**
 * The protected interaction itself: a person reads what will change and signs the answer with the key
 * only this process holds. Every transport - the renderer asking for its own window, or the server
 * asking through the loopback surface - ends here, so there is one confirmation and one signing path.
 *
 * The dialog shows the record whose fingerprint it verified, never a description the requester chose,
 * so the text on screen and the bytes the signature covers are the same operation.
 */
export async function confirm(ask: Ask, parent?: BrowserWindow): Promise<Outcome> {
  const refused = ExtensionApprovalRequest.verify(ask)

  if (refused) throw new Error(refused)

  const window = parent ?? BrowserWindow.getFocusedWindow() ?? undefined

  const options = {
    type: "warning" as const,
    buttons: ["Approve", "Cancel"],
    // Cancel is the default and the escape key, so a stray Enter approves nothing.
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    title: "Approve extension change",
    message: `${ask.decision === "approve" ? "Approve" : "Deny"}: ${ask.request.target}`,
    detail:
      "This change runs code inside the OpenBots server and receives the same access as the app. " +
      `Only continue for a source you trust.\n\n${ExtensionApprovalRequest.details(ask).join("\n")}`,
  }

  const choice = window ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options)

  if (choice.response !== 0) return { cancelled: true }
  const signedAt = Date.now()

  return {
    answer: {
      signature: ExtensionApprovalAuthority.ensure().sign({
        approvalID: ask.approvalID,
        decision: ask.decision,
        fingerprint: ask.fingerprint,
        signedAt,
      }),
      signedAt,
    },
  }
}
