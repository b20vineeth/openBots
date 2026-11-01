import { expect, test } from "bun:test"
import type { PermissionAuditInfo } from "@openbots/client/promise"
import { render } from "solid-js/web"
import {
  ProjectActivityView,
  activityRows,
  nextCursor,
  pageSize,
  type ProjectActivityLabels,
  type ProjectActivityRow,
} from "@/settings/workspaces/project-activity"

const labels: ProjectActivityLabels = {
  title: "Permission activity",
  description: "What AI agents asked to do in this project.",
  empty: "No permission decisions recorded in this project yet.",
  loading: "Loading permission activity…",
  failed: "Could not load this project's permission activity.",
  loadMore: "Load older activity",
  loadingMore: "Loading…",
  decision: (decision) => `decision:${decision}`,
  execution: (execution) => `execution:${execution}`,
  reason: (reason) => `reason:${reason}`,
  category: (category, action) => `category:${category ?? `unclassified:${action}`}`,
}

const row = (overrides: Partial<ProjectActivityRow> = {}): ProjectActivityRow => ({
  id: "pau_1",
  time: "Nov 1, 10:42 AM",
  category: "folder_delete",
  action: "shell",
  decision: "denied",
  execution: "not_started",
  reason: "user_denied",
  ...overrides,
})

const mount = (props: Partial<Parameters<typeof ProjectActivityView>[0]> = {}) => {
  const root = document.createElement("div")
  document.body.append(root)
  const calls = { loadMore: 0 }
  // Call the component directly: the test JSX runtime (`solid-js/h`) treats function props as
  // dynamic values, which would evaluate the callback instead of passing it through.
  const dispose = render(
    () =>
      ProjectActivityView({
        labels,
        rows: props.rows ?? [row()],
        loading: props.loading ?? false,
        loadingMore: props.loadingMore,
        error: props.error,
        hasMore: props.hasMore,
        onLoadMore: () => {
          calls.loadMore += 1
        },
      }),
    root,
  )
  return {
    root,
    calls,
    dispose: () => {
      dispose()
      root.remove()
    },
  }
}

const rows = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>(".project-activity-row"))
const loadMore = (root: HTMLElement) =>
  root.querySelector<HTMLButtonElement>('[data-action="project-activity-load-more"]')

test("one row per decision, naming its category, reason, decision and outcome", () => {
  const mounted = mount({
    rows: [
      row(),
      row({
        id: "pau_2",
        category: "destructive_git",
        decision: "allowed",
        execution: "completed",
        reason: "policy_allowed",
      }),
    ],
  })
  const [denied, allowed] = rows(mounted.root)

  expect(rows(mounted.root)).toHaveLength(2)
  expect(denied?.querySelector(".project-activity-time")?.textContent).toBe("Nov 1, 10:42 AM")
  expect(denied?.querySelector(".project-activity-category")?.textContent).toBe("category:folder_delete")
  expect(denied?.querySelector(".project-activity-reason")?.textContent).toBe("reason:user_denied")
  expect(denied?.querySelector(".project-activity-decision")?.textContent).toBe("decision:denied")
  expect(denied?.querySelector(".project-activity-execution")?.textContent).toBe("execution:not_started")
  expect(denied?.dataset.decision).toBe("denied")
  expect(denied?.dataset.execution).toBe("not_started")

  // An approval is not a result: the row shows the outcome it actually had.
  expect(allowed?.dataset.decision).toBe("allowed")
  expect(allowed?.dataset.execution).toBe("completed")
  expect(allowed?.querySelector(".project-activity-category")?.textContent).toBe("category:destructive_git")
  mounted.dispose()
})

test("a decision with no classified category still names the tool it came from", () => {
  const mounted = mount({ rows: [row({ category: undefined, action: "mcp.project_delete" })] })

  expect(rows(mounted.root)[0]?.querySelector(".project-activity-category")?.textContent).toBe(
    "category:unclassified:mcp.project_delete",
  )
  mounted.dispose()
})

test("an empty history explains itself instead of showing a blank list", () => {
  const mounted = mount({ rows: [] })

  expect(rows(mounted.root)).toHaveLength(0)
  expect(mounted.root.textContent).toContain(labels.empty)
  mounted.dispose()
})

test("the loading state does not claim the project has no history", () => {
  const mounted = mount({ rows: [], loading: true })

  expect(mounted.root.textContent).toContain(labels.loading)
  expect(mounted.root.textContent).not.toContain(labels.empty)
  expect(mounted.root.querySelector("[aria-busy]")?.getAttribute("aria-busy")).toBe("true")
  mounted.dispose()
})

test("older activity is fetched one page at a time", () => {
  const mounted = mount({ hasMore: true })
  loadMore(mounted.root)?.click()

  expect(mounted.calls.loadMore).toBe(1)
  mounted.dispose()

  // Without a further page there is nothing to request, so the control is not offered at all.
  const complete = mount()
  expect(loadMore(complete.root)).toBeNull()
  complete.dispose()
})

test("a page in flight cannot be requested twice", () => {
  const mounted = mount({ hasMore: true, loadingMore: true })

  expect(loadMore(mounted.root)?.disabled).toBe(true)
  expect(loadMore(mounted.root)?.textContent).toBe(labels.loadingMore)
  mounted.dispose()
})

test("a failed load is reported as an error", () => {
  const mounted = mount({ rows: [], error: labels.failed })

  expect(mounted.root.querySelector('[role="alert"]')?.textContent).toBe(labels.failed)
  mounted.dispose()
})

test("the next page starts after the last row shown, by time and then by ID", () => {
  const items: PermissionAuditInfo[] = [
    { id: "pau_b", time: { created: 2_000, updated: 2_000 } } as PermissionAuditInfo,
    { id: "pau_a", time: { created: 1_000, updated: 1_000 } } as PermissionAuditInfo,
  ]

  expect(nextCursor(items)).toEqual({ before: 1_000, beforeID: "pau_a" })
  expect(nextCursor([])).toBeUndefined()
  // Two decisions in the same millisecond would otherwise repeat or skip a row across pages.
  expect(activityRows(items, (milliseconds) => `t${milliseconds}`).map((item) => item.time)).toEqual([
    "t2000",
    "t1000",
  ])
  expect(pageSize).toBeGreaterThan(0)
})
