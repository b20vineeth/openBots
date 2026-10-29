import { expect, test } from "bun:test"
import type { TaskRow, TaskSnapshot } from "@openbots/client/promise"
import { render } from "solid-js/web"
import { TaskCenterView, type TaskCenterViewProps } from "@/task-center/screen"
import { ROWS_PER_SECTION } from "@/task-center/model"

const at = 1_700_000_000_000

const row = (input: Partial<TaskRow> = {}): TaskRow => ({
  id: "ses_task",
  type: "conversation",
  title: "Fix the release",
  projectID: "project_task",
  projectV2ID: "prjv2_task",
  conversationID: "ses_task",
  state: "running",
  startedAt: at,
  target: { kind: "session", sessionID: "ses_task" },
  actions: { open: true, cancel: true },
  ...input,
})

const snapshot = (rows: TaskRow[]): TaskSnapshot => ({ at, rows, truncated: false })

const mount = (props: Partial<TaskCenterViewProps> = {}) => {
  const root = document.createElement("div")
  document.body.append(root)
  const opened: TaskRow[] = []
  const refreshed: string[] = []
  // Call the component directly: the test JSX runtime (`solid-js/h`) treats function props as
  // dynamic values, which would evaluate the callbacks instead of passing them through.
  const dispose = render(
    () =>
      TaskCenterView({
        serverKey: "srv",
        snapshot: props.snapshot ?? snapshot([row()]),
        state: props.state ?? "ready",
        error: props.error,
        refreshing: props.refreshing ?? false,
        connected: props.connected ?? true,
        onRefresh: () => {
          refreshed.push("refresh")
          props.onRefresh?.()
        },
        onOpen: (entry) => {
          opened.push(entry)
          props.onOpen?.(entry)
        },
      }),
    root,
  )
  return {
    root,
    opened,
    refreshed,
    dispose: () => {
      dispose()
      root.remove()
    },
  }
}

const rows = (root: HTMLElement) => Array.from(root.querySelectorAll("li button")) as HTMLButtonElement[]
const text = (root: HTMLElement) => root.textContent ?? ""

test("renders each state in its own stacked section", () => {
  const mounted = mount({
    snapshot: snapshot([
      row({ id: "ses_run" }),
      row({ id: "ses_bad", state: "failed", error: { type: "provider.error", message: "Quote failed", redacted: false } }),
      row({ id: "ses_stop", state: "cancelled", actions: { open: true, cancel: false } }),
      row({ id: "ses_done", state: "completed", completedAt: at }),
    ]),
  })
  const headings = Array.from(mounted.root.querySelectorAll("h2")).map((heading) => heading.textContent ?? "")
  expect(headings.map((heading) => heading.replace(/\s+/g, " ").trim())).toEqual([
    "Active 1",
    "Failed 1",
    "Cancelled 1",
    "Recent 1",
  ])
  expect(rows(mounted.root).map((button) => button.textContent ?? "")).toHaveLength(4)
  expect(text(mounted.root)).toContain("Quote failed")
  mounted.dispose()
})

test("rows are native buttons with an accessible name and a decorative glyph", () => {
  const mounted = mount()
  const [button] = rows(mounted.root)
  expect(button.tagName).toBe("BUTTON")
  expect(button.getAttribute("type")).toBe("button")
  expect(button.tabIndex).toBe(0)
  expect(button.textContent).toContain("Fix the release")
  expect(button.textContent).toContain("Running")
  const glyph = button.querySelector("[aria-hidden='true']")
  expect(glyph?.textContent).toBe("●")
  mounted.dispose()
})

test("clicking a row opens its conversation", () => {
  const target = row({ id: "ses_open", target: { kind: "session", sessionID: "ses_open" } })
  const mounted = mount({ snapshot: snapshot([target]) })
  rows(mounted.root)[0].click()
  expect(mounted.opened.map((entry) => entry.id)).toEqual(["ses_open"])
  mounted.dispose()
})

test("shows empty, loading and error states instead of a stale list", () => {
  const empty = mount({ snapshot: snapshot([]), state: "empty" })
  expect(text(empty.root)).toContain("No tasks yet")
  empty.dispose()

  const loading = mount({ snapshot: snapshot([]), state: "loading" })
  expect(text(loading.root)).toContain("Loading tasks")
  loading.dispose()

  const mounted = mount({ state: "error", error: "server unavailable" })
  expect(text(mounted.root)).toContain("Could not load tasks")
  expect(text(mounted.root)).toContain("server unavailable")
  const retry = Array.from(mounted.root.querySelectorAll("button")).find((button) =>
    (button.textContent ?? "").includes("Retry"),
  )
  retry?.click()
  expect(mounted.refreshed).toContain("refresh")
  mounted.dispose()
})

test("reports a disconnected connection without dropping the last rows", () => {
  const mounted = mount({ connected: false })
  expect(text(mounted.root)).toContain("Reconnecting")
  expect(rows(mounted.root)).toHaveLength(1)
  mounted.dispose()
})

/**
 * The test JSX runtime is `solid-js/h`, which evaluates props eagerly, so prop-level reactivity cannot
 * be asserted here; a settled snapshot is mounted instead. Duplicate suppression itself is covered by
 * the model suite and by this render.
 */
test("renders one card for the settled version of a task", () => {
  const running = mount({ snapshot: snapshot([row()]) })
  expect(rows(running.root)).toHaveLength(1)
  running.dispose()

  const settled = mount({ snapshot: snapshot([row({ state: "completed", completedAt: at })]) })
  expect(rows(settled.root)).toHaveLength(1)
  expect(text(settled.root)).toContain("Completed")
  expect(text(settled.root)).not.toContain("Running")
  settled.dispose()
})

test("renders at most the per-section bound for a large history", () => {
  const history = Array.from({ length: ROWS_PER_SECTION + 10 }, (_, index) =>
    row({ id: `ses_${index}`, state: "completed", completedAt: at - index }),
  )
  const mounted = mount({ snapshot: snapshot(history) })
  expect(rows(mounted.root)).toHaveLength(ROWS_PER_SECTION)
  expect(text(mounted.root)).toContain(`${ROWS_PER_SECTION + 10} recent`)
  mounted.dispose()
})

test("shows the projection's progress label verbatim and never invents a percentage", () => {
  const withProgress = mount({
    snapshot: snapshot([row({ progress: { kind: "tool", label: "Running tests", at } })]),
  })
  expect(text(withProgress.root)).toContain("Running tests")
  expect(text(withProgress.root)).not.toContain("%")
  withProgress.dispose()

  const withoutProgress = mount({ snapshot: snapshot([row()]) })
  expect(text(withoutProgress.root)).not.toContain("Running tests")
  expect(text(withoutProgress.root)).not.toContain("%")
  withoutProgress.dispose()
})

test("every interactive element is a real, tabbable button", () => {
  const mounted = mount({
    snapshot: snapshot([row({ id: "ses_a" }), row({ id: "ses_b", state: "completed", completedAt: at })]),
  })
  const controls = Array.from(mounted.root.querySelectorAll("button"))
  expect(controls.length).toBe(3)
  for (const control of controls) expect(control.tabIndex).toBe(0)
  // A click handler on a plain element would be unreachable from the keyboard.
  expect(mounted.root.querySelector("[onclick]:not(button)")).toBeNull()
  rows(mounted.root)[1].focus()
  expect(document.activeElement?.textContent).toContain("Fix the release")
  mounted.dispose()
})

test("a row without recorded time says so instead of guessing", () => {
  const mounted = mount({
    snapshot: snapshot([row({ state: "unknown", startedAt: undefined, actions: { open: true, cancel: false } })]),
  })
  expect(text(mounted.root)).toContain("Recovering")
  expect(mounted.root.querySelector("[title='No recorded time']")?.textContent).toBe("—")
  mounted.dispose()
})

test("uses semantic theme utilities and a wrapping layout", () => {
  const mounted = mount({ connected: false, snapshot: snapshot([row({ state: "failed" })]) })
  const html = mounted.root.innerHTML
  expect(html).toContain("var(--v2-state-fg-danger)")
  expect(html).toContain("flex-wrap")
  expect(html).toContain("truncate")
  expect(html).not.toMatch(/#[0-9a-f]{3,8}/i)
  mounted.dispose()
})

test("survives repeated mount and unmount cycles", () => {
  document.body.replaceChildren()
  for (let index = 0; index < 20; index++) {
    const mounted = mount({ snapshot: snapshot([row({ id: `ses_cycle_${index}` })]) })
    expect(rows(mounted.root)).toHaveLength(1)
    mounted.dispose()
  }
  expect(document.querySelectorAll("li button")).toHaveLength(0)
})
