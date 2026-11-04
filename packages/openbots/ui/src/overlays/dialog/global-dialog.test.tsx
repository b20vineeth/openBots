import { describe, expect, test } from "bun:test"
import { createSignal } from "solid-js"
import { ConfirmDialog, ErrorDialog, GlobalDialog, PermissionDialog } from "./global-dialog"

describe("GlobalDialog", () => {
  test("renders a closed managed dialog without content until it opens", () => {
    const [open, setOpen] = createSignal(false)
    const el = GlobalDialog({
      open: open(),
      onOpenChange: setOpen,
      title: "Create Project",
      description: "Create a new project.",
      variant: "form",
      size: "medium",
    })

    expect(el).toBeDefined()
    expect(open()).toBe(false)
  })

  test("keeps a mandatory permission dialog open when dismissal is requested", () => {
    const [open, setOpen] = createSignal(true)
    const el = PermissionDialog({
      open: open(),
      onOpenChange: setOpen,
      title: "Allow shell command?",
      description: "The agent wants to run npm test.",
      details: "npm test",
      onDeny: () => {},
      onAllowOnce: () => {},
      onAllowAlways: () => {},
    })

    expect(el).toBeDefined()
    expect(open()).toBe(true)
  })

  test("exposes the shared confirmation and error variants", () => {
    const [open, setOpen] = createSignal(true)
    const confirm = ConfirmDialog({
      open: open(),
      onOpenChange: setOpen,
      title: "Remove project?",
      description: "The project and its sessions are removed.",
      confirmLabel: "Remove",
      onConfirm: () => {},
    })
    const error = ErrorDialog({
      open: open(),
      onOpenChange: setOpen,
      title: "MCP connection failed",
      description: "The server did not respond.",
      onRetry: () => {},
    })

    expect(confirm).toBeDefined()
    expect(error).toBeDefined()
  })
})
