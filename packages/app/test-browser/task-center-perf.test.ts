import { expect, test } from "bun:test"
import type { TaskRow, TaskSnapshot } from "@openbots/client/promise"
import { render } from "solid-js/web"
import { ROWS_PER_SECTION } from "@/task-center/model"
import { groups } from "@/task-center/model"
import { TaskCenterView } from "@/task-center/screen"
import { createRefreshQueue } from "@/task-center/subscription"

const at = 1_700_000_000_000

/**
 * Synthetic history with a realistic mix: active work is always retained, settled work is the bulk.
 * The projection keeps active rows and bounds each settled outcome, so the fixture mirrors that.
 */
const history = (count: number): TaskRow[] =>
  Array.from({ length: count }, (_, index) => {
    const state = index % 10 === 0 ? "running" : index % 37 === 0 ? "failed" : index % 53 === 0 ? "cancelled" : "completed"
    return {
      id: `ses_${index}`,
      type: "conversation",
      title: `Task ${index}`,
      projectID: "project_perf",
      projectV2ID: "prjv2_perf",
      conversationID: `ses_${index}`,
      state,
      startedAt: at - index * 1_000,
      completedAt: state === "running" ? undefined : at - index * 1_000 + 500,
      target: { kind: "session", sessionID: `ses_${index}` },
      actions: { open: true, cancel: state === "running" },
    } as TaskRow
  })

const snapshot = (rows: TaskRow[]): TaskSnapshot => ({ at, rows, truncated: false })

const measure = <T,>(run: () => T): { readonly value: T; readonly ms: number } => {
  const start = performance.now()
  const value = run()
  return { value, ms: performance.now() - start }
}

const rendered = (root: HTMLElement) => root.querySelectorAll("li button").length

test("grouping stays bounded and fast at 100, 500 and 1,000 tasks", () => {
  const measurements: string[] = []
  for (const count of [100, 500, 1_000]) {
    const rows = history(count)
    const grouped = measure(() => groups(rows))
    const visible = grouped.value.reduce((total, section) => total + section.rows.length, 0)
    measurements.push(`${count} tasks: ${grouped.ms.toFixed(1)} ms, ${visible} rows rendered`)
    expect(visible).toBeLessThanOrEqual(ROWS_PER_SECTION * 4)
    expect(grouped.value.flatMap((section) => section.rows).every((row) => rows.includes(row))).toBe(true)
    // A regression guard, not a budget: grouping is a filter and a slice per section.
    expect(grouped.ms).toBeLessThan(500)
  }
  console.log(`task center grouping — ${measurements.join(" · ")}`)
})

test("mounting 1,000 tasks renders the render bound, not the history", () => {
  const rows = history(1_000)
  const root = document.createElement("div")
  document.body.append(root)
  const mounted = measure(() =>
    render(
      () =>
        TaskCenterView({
          serverKey: "srv",
          snapshot: snapshot(rows),
          state: "ready",
          error: undefined,
          refreshing: false,
          connected: true,
          onRefresh: () => undefined,
          onOpen: () => undefined,
        }),
      root,
    ),
  )
  const visible = rendered(root)
  console.log(`task center mount — 1,000 tasks in ${mounted.ms.toFixed(1)} ms, ${visible} rows`)
  expect(visible).toBeLessThanOrEqual(ROWS_PER_SECTION * 4)
  expect(visible).toBeGreaterThan(0)
  expect(mounted.ms).toBeLessThan(3_000)
  mounted.value()
  root.remove()
  expect(rendered(root)).toBe(0)
})

test("repeated mount and unmount leaves nothing behind", () => {
  const rows = history(100)
  const started = performance.now()
  for (let cycle = 0; cycle < 25; cycle++) {
    const root = document.createElement("div")
    document.body.append(root)
    const dispose = render(
      () =>
        TaskCenterView({
          serverKey: "srv",
          snapshot: snapshot(rows),
          state: "ready",
          error: undefined,
          refreshing: false,
          connected: cycle % 2 === 0,
          onRefresh: () => undefined,
          onOpen: () => undefined,
        }),
      root,
    )
    expect(rendered(root)).toBeGreaterThan(0)
    dispose()
    root.remove()
  }
  console.log(`task center cycles — 25 mounts of 100 tasks in ${(performance.now() - started).toFixed(1)} ms`)
  expect(document.querySelectorAll("li button")).toHaveLength(0)
})

test("a 1,000-event burst costs one request and one follow-up", async () => {
  let calls = 0
  let release = () => undefined
  const pending = () =>
    new Promise<void>((resolve) => {
      calls += 1
      release = () => resolve()
    })
  const queue = createRefreshQueue(pending)
  for (let event = 0; event < 1_000; event++) queue.request()
  expect(calls).toBe(1)
  release()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(calls).toBe(2)
  queue.dispose()
})
