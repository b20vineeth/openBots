import { describe, expect, test } from "bun:test"
import { createSignal } from "solid-js"
import { OpenBotsDialog } from "./openbots-dialog"

describe("OpenBotsDialog component", () => {
  test("renders delete dialog properties correctly", () => {
    let confirmed = false
    let cancelled = false

    const [loading] = createSignal(false)

    const el = OpenBotsDialog({
      type: "delete",
      title: "Delete conversation?",
      description: "This will permanently delete this conversation and its entire history. This action cannot be undone.",
      details: "All messages, attachments, and related data will be permanently removed.",
      confirmLabel: "Delete conversation",
      cancelLabel: "Cancel",
      isLoading: loading(),
      onConfirm: () => {
        confirmed = true
      },
      onCancel: () => {
        cancelled = true
      },
    })

    expect(el).toBeDefined()
    expect(confirmed).toBe(false)
    expect(cancelled).toBe(false)
  })

  test("renders error, warning, info, and success variants", () => {
    const errorDialog = OpenBotsDialog({
      type: "error",
      title: "Unable to complete operation",
      description: "Something went wrong while processing your request. Please try again.",
      confirmLabel: "Retry",
      cancelLabel: "Cancel",
    })
    expect(errorDialog).toBeDefined()

    const warningDialog = OpenBotsDialog({
      type: "warning",
      title: "Close without saving?",
      description: "You have unsaved changes in this conversation. If you continue, your changes will be lost.",
      details: "Make sure to save your work before closing.",
      confirmLabel: "Close anyway",
      cancelLabel: "Cancel",
    })
    expect(warningDialog).toBeDefined()

    const infoDialog = OpenBotsDialog({
      type: "info",
      title: "Information",
      description: "Your session has been logged out on this device. You can log in again to continue.",
      confirmLabel: "Got it",
    })
    expect(infoDialog).toBeDefined()

    const successDialog = OpenBotsDialog({
      type: "success",
      title: "Deleted successfully",
      description: "The conversation and its history have been permanently deleted.",
      confirmLabel: "OK",
    })
    expect(successDialog).toBeDefined()
  })
})
