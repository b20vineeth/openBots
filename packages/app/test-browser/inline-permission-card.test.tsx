import { expect, test } from "bun:test"
import { render } from "solid-js/web"
import {
  InlinePermissionCardView,
  type InlinePermissionLabels,
  type InlinePermissionStatus,
} from "@/session/requests/inline-permission-card"

const labels: InlinePermissionLabels = {
  heading: "Permission Required",
  awaiting: "Awaiting Your Response",
  request: ({ provider, project }) => `${provider} is requesting to run a critical action in ${project}.`,
  target: "Target",
  command: "Command",
  allowOnce: "Allow Once",
  deny: "Deny",
  cancel: "Cancel",
  status: (status) =>
    ({
      approved: "Approved",
      denied: "Denied",
      cancelled: "Cancelled",
      expired: "Approval Expired",
      executing: "Executing",
      completed: "Completed",
      failed: "Execution Failed",
    })[status],
}

const details = {
  title: "Delete Folder",
  target: "./test-data",
  command: "rm -rf ./test-data",
  warning: "This will permanently delete the folder and all of its contents. This action cannot be undone.",
  permanent: true,
}

type Decisions = Array<"allow" | "deny" | "cancel">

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
        labels,
        provider: props.provider ?? "DeepSeek",
        project: props.project ?? "Project A",
        details: props.details ?? details,
        status: props.status ?? "pending",
        deciding: props.deciding,
        onDecide: (decision) => decisions.push(decision),
      }),
    container,
  )

  return { container, decisions, dispose }
}

const button = (container: HTMLElement, label: string) =>
  Array.from(container.querySelectorAll("button")).find((element) => element.textContent?.trim() === label)

test("a pending request names the provider, project and operation it stops", () => {
  const { container, dispose } = show()

  expect(container.textContent).toContain("Permission Required")
  expect(container.textContent).toContain("Awaiting Your Response")
  expect(container.textContent).toContain("DeepSeek is requesting to run a critical action in Project A.")
  expect(container.textContent).toContain("Delete Folder")
  expect(container.textContent).toContain("./test-data")
  expect(container.textContent).toContain("rm -rf ./test-data")
  expect(container.textContent).toContain("This action cannot be undone.")

  const card = container.querySelector('[data-component="inline-permission-card"]')
  expect(card?.getAttribute("data-state")).toBe("pending")
  expect(card?.getAttribute("aria-busy")).toBe("true")

  dispose()
  container.remove()
})

test("the buttons ask for one decision from the backend", () => {
  const { container, decisions, dispose } = show()

  button(container, "Allow Once")!.click()
  button(container, "Deny")!.click()
  button(container, "Cancel")!.click()

  expect(decisions).toEqual(["allow", "deny", "cancel"])

  dispose()
  container.remove()
})

test("a decision in flight cannot be sent twice", () => {
  const { container, decisions, dispose } = show({ deciding: true })

  const allow = button(container, "Allow Once")!
  expect(allow.disabled).toBe(true)
  allow.click()
  expect(decisions).toEqual([])

  dispose()
  container.remove()
})

test("settled states report themselves and drop the buttons", () => {
  for (const [status, text] of [
    ["approved", "Approved"],
    ["denied", "Denied"],
    ["cancelled", "Cancelled"],
    ["expired", "Approval Expired"],
    ["executing", "Executing"],
    ["completed", "Completed"],
    ["failed", "Execution Failed"],
  ] as const) {
    const { container, dispose } = show({ status })

    expect(container.querySelector('[data-component="inline-permission-card"]')?.getAttribute("data-state")).toBe(status)
    expect(container.textContent).toContain(text)
    expect(container.querySelectorAll("button")).toHaveLength(0)

    dispose()
    container.remove()
  }
})

test("an approval the backend has not confirmed is not reported as completed", () => {
  const approved = show({ status: "approved" })
  expect(approved.container.textContent).not.toContain("Completed")

  const executing = show({ status: "executing" })
  expect(executing.container.textContent).toContain("Executing")
  expect(executing.container.textContent).not.toContain("Completed")

  approved.dispose()
  approved.container.remove()
  executing.dispose()
  executing.container.remove()
})

test("one card's decision leaves its neighbours alone", () => {
  const first = show({ provider: "DeepSeek", project: "Project A" })
  const second = show({ provider: "Claude", project: "Project B" })

  button(first.container, "Allow Once")!.click()

  expect(first.decisions).toEqual(["allow"])
  expect(second.decisions).toEqual([])
  expect(second.container.textContent).toContain("Claude is requesting to run a critical action in Project B.")

  first.dispose()
  first.container.remove()
  second.dispose()
  second.container.remove()
})

test("a long command wraps inside its own area instead of widening the card", () => {
  const command = `rm -rf ${Array.from({ length: 40 }, (_, index) => `./packages/example-${index}`).join(" ")}`
  const { container, dispose } = show({ details: { ...details, command } })

  const code = container.querySelector("code")
  expect(code?.textContent).toBe(command)
  expect(code?.className).toContain("break-all")
  expect(code?.className).toContain("whitespace-pre-wrap")
  expect(code?.getAttribute("title")).toBe(command)
  // The panels wrap rather than pin two columns, so a narrow chat keeps every detail readable.
  expect(container.querySelector(".flex-wrap")).not.toBeNull()

  dispose()
  container.remove()
})

test("an operation with no target or command keeps only what it has", () => {
  const { container, dispose } = show({
    details: { title: "Browser Action", warning: "This changes the page.", permanent: false },
  })

  expect(container.textContent).toContain("Browser Action")
  expect(container.textContent).not.toContain("Target:")
  expect(container.textContent).not.toContain("Command:")

  dispose()
  container.remove()
})
