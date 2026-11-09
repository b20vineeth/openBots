import { expect, test } from "bun:test"
import { render } from "solid-js/web"
import type { PermissionCardModel } from "@/session/requests/permission-card-model"
import {
  InlinePermissionCardView,
  type InlinePermissionStatus,
} from "@/session/requests/inline-permission-card"

const copy: Record<string, string> = {
  "session.permission.card.title.file_delete": "Delete Folder",
  "session.permission.card.title.terminal": "Terminal execution",
  "session.permission.card.description.file_delete": "OpenBots is requesting permission to delete a file or folder.",
  "session.permission.card.description.terminal": "OpenBots is requesting permission to run a terminal command.",
  "session.permission.card.label.operation": "Operation",
  "session.permission.card.label.delete": "Delete",
  "session.permission.card.label.target": "Target",
  "session.permission.card.label.command": "Command",
  "session.permission.card.label.path": "Path",
  "session.permission.card.label.project": "Project",
  "session.permission.card.hint": "OpenBots will continue only after you decide.",
  "session.permission.card.warning.file_delete":
    "This permanently deletes the file and its contents. This action cannot be undone.",
  "session.permission.card.status.pending": "Approval needed",
  "session.permission.card.status.approved": "Approved",
  "session.permission.card.status.rejected": "Rejected",
  "session.permission.card.status.cancelled": "Cancelled",
  "session.permission.card.status.expired": "Expired",
  "session.permission.card.status.processing": "Processing",
  "session.permission.card.status.failed": "Failed",
  "session.permission.card.reject": "Reject",
  "session.permission.card.allowAlways": "Always allow",
  "session.permission.card.allowOnce": "Allow once",
}

const t = (key: string) => copy[key] ?? key

const model = (overrides: Partial<PermissionCardModel> = {}): PermissionCardModel => ({
  category: "file_delete",
  icon: "trash",
  tone: "danger",
  titleKey: "session.permission.card.title.file_delete",
  descriptionKey: "session.permission.card.description.file_delete",
  details: [
    { labelKey: "session.permission.card.label.target", value: "./test-data" },
    { labelKey: "session.permission.card.label.command", value: "rm -rf ./test-data", code: true },
    { labelKey: "session.permission.card.label.project", value: "Project A" },
  ],
  notes: [],
  hintKey: "session.permission.card.hint",
  warningKey: "session.permission.card.warning.file_delete",
  destructive: true,
  allowAlways: false,
  ...overrides,
})

type Decisions = Array<"allow" | "always" | "deny" | "cancel">

function show(
  props: Partial<Parameters<typeof InlinePermissionCardView>[0]> & {
    status?: InlinePermissionStatus
    decisions?: Decisions
  } = {},
) {
  const container = document.createElement("div")
  document.body.append(container)
  const decisions = props.decisions ?? []

  // Call the component directly: the test JSX runtime treats function props as dynamic values.
  const dispose = render(
    () =>
      InlinePermissionCardView({
        model: props.model ?? model(),
        status: props.status ?? "pending",
        deciding: props.deciding,
        t,
        onDecide: (decision) => decisions.push(decision),
      }),
    container,
  )

  return { container, decisions, dispose }
}

const button = (container: HTMLElement, label: string) =>
  Array.from(container.querySelectorAll("button")).find((element) => element.textContent?.trim() === label)

test("a pending request names the operation, details and status", () => {
  const { container, dispose } = show()

  expect(container.textContent).toContain("Delete Folder")
  expect(container.textContent).toContain("OpenBots is requesting permission to delete a file or folder.")
  expect(container.textContent).toContain("./test-data")
  expect(container.textContent).toContain("rm -rf ./test-data")
  expect(container.textContent).toContain("Project A")
  expect(container.textContent).toContain("Approval needed")

  const card = container.querySelector('[data-component="inline-permission-card"]')
  expect(card?.getAttribute("data-category")).toBe("file_delete")
  expect(card?.getAttribute("data-state")).toBe("pending")
  expect(card?.getAttribute("aria-busy")).toBe("true")

  dispose()
  container.remove()
})

test("buttons use the existing decisions in the required order", () => {
  const { container, decisions, dispose } = show({ model: model({ allowAlways: true }) })
  const buttons = Array.from(container.querySelectorAll("button")).map((element) => element.textContent?.trim())

  expect(buttons).toEqual(["Reject", "Always allow", "Allow once"])

  button(container, "Reject")!.click()
  button(container, "Always allow")!.click()
  button(container, "Allow once")!.click()

  expect(decisions).toEqual(["deny", "always", "allow"])

  dispose()
  container.remove()
})

test("Always allow is absent when the backend cannot store a standing rule", () => {
  const { container, dispose } = show()

  expect(button(container, "Reject")).toBeDefined()
  expect(button(container, "Allow once")).toBeDefined()
  expect(button(container, "Always allow")).toBeUndefined()

  dispose()
  container.remove()
})

test("a decision in flight cannot be sent twice", () => {
  const { container, decisions, dispose } = show({ deciding: true })

  const allow = button(container, "Allow once")!
  expect(allow.disabled).toBe(true)
  allow.click()
  expect(decisions).toEqual([])

  dispose()
  container.remove()
})

test("settled states report themselves and drop the buttons", () => {
  for (const [status, text] of [
    ["approved", "Approved"],
    ["denied", "Rejected"],
    ["cancelled", "Cancelled"],
    ["expired", "Expired"],
    ["executing", "Processing"],
    ["completed", "Approved"],
    ["failed", "Failed"],
  ] as const) {
    const { container, dispose } = show({ status })

    expect(container.querySelector('[data-component="inline-permission-card"]')?.getAttribute("data-state")).toBe(
      status,
    )
    expect(container.textContent).toContain(text)
    expect(container.querySelectorAll("button")).toHaveLength(0)
    expect(container.querySelector("dl")).toBeNull()

    dispose()
    container.remove()
  }
})

test("an approval is not reported as a completed tool execution", () => {
  const approved = show({ status: "approved" })
  expect(approved.container.textContent).not.toContain("Completed")

  const executing = show({ status: "executing" })
  expect(executing.container.textContent).toContain("Processing")
  expect(executing.container.textContent).not.toContain("Completed")

  approved.dispose()
  approved.container.remove()
  executing.dispose()
  executing.container.remove()
})

test("a long command wraps inside its own area instead of widening the card", () => {
  const command = `rm -rf ${Array.from({ length: 40 }, (_, index) => `./packages/example-${index}`).join(" ")}`
  const { container, dispose } = show({
    model: model({
      details: [{ labelKey: "session.permission.card.label.command", value: command, code: true }],
    }),
  })

  const code = container.querySelector("code")
  expect(code?.textContent).toBe(command)
  expect(code?.className).toContain("break-all")
  expect(code?.className).toContain("whitespace-pre-wrap")
  expect(code?.getAttribute("title")).toBe(command)
  expect(container.querySelector("dl")?.className).toContain("@2xl:grid-cols-2")

  dispose()
  container.remove()
})

test("a request with no details keeps only what it has", () => {
  const { container, dispose } = show({
    model: model({
      category: "generic",
      titleKey: "session.permission.card.title.file_delete",
      descriptionKey: "OpenBots is requesting permission to delete a file or folder.",
      details: [],
      warningKey: undefined,
      destructive: false,
    }),
  })

  expect(container.querySelector("dl")).toBeNull()
  expect(container.textContent).not.toContain("Target")
  expect(container.textContent).not.toContain("Command")

  dispose()
  container.remove()
})

test("notes render separately from action details", () => {
  const { container, dispose } = show({
    model: model({ notes: ["Protected path: .env", "The tool reported a stale file."] }),
  })

  expect(container.textContent).toContain("Protected path: .env")
  expect(container.textContent).toContain("The tool reported a stale file.")

  dispose()
  container.remove()
})
