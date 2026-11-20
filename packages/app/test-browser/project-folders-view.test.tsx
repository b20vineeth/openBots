import { expect, test } from "bun:test"
import { render } from "solid-js/web"
import {
  ProjectFoldersView,
  type ProjectFoldersLabels,
  type ProjectFoldersViewProps,
} from "@/settings/workspaces/project-folders-view"
import { folderRows } from "@/settings/workspaces/project-folders"

const labels: ProjectFoldersLabels = {
  title: "Source folders",
  description: "Group folders with this project.",
  count: (count) => (count === 1 ? "1 folder" : `${count} folders`),
  empty: "No source folders yet.",
  loading: "Loading source folders…",
  unavailable: "This workspace is not linked to a project record.",
  primary: "Primary",
  makePrimary: "Make primary",
  reveal: "Reveal in file manager",
  revealUnsaved: "Save changes before revealing this folder.",
  folderUnavailable: "Folder unavailable",
  reconnect: "Reconnect",
  remove: (name) => `Remove ${name}`,
  add: "Add folder",
  saving: "Saving…",
  retry: "Try again",
  error: {
    duplicate: "That folder is already part of this project.",
    invalid: "Choose an absolute folder path.",
    primary: "Make another folder primary before removing this one.",
    name: "Project name cannot be empty.",
    load: "Could not load this project's folders.",
    save: "Could not save the project folders.",
  },
}

type Calls = {
  added: number
  removed: string[]
  primary: string[]
  revealed: string[]
  reconnected: string[]
  retried: number
}

const mount = (props: Partial<ProjectFoldersViewProps> = {}) => {
  const root = document.createElement("div")
  document.body.append(root)
  const calls: Calls = { added: 0, removed: [], primary: [], revealed: [], reconnected: [], retried: 0 }
  // Call the component directly: the test JSX runtime (`solid-js/h`) treats function props as
  // dynamic values, which would evaluate the callbacks instead of passing them through.
  const dispose = render(
    () =>
      ProjectFoldersView({
        status: props.status ?? "ready",
        rows: props.rows ?? folderRows(["/w/app", "/w/shared"], "/w/app"),
        saving: props.saving ?? false,
        error: props.error,
        labels,
        onAdd: () => {
          calls.added += 1
          props.onAdd?.()
        },
        onRemove: (directory) => {
          calls.removed.push(directory)
          props.onRemove?.(directory)
        },
        onMakePrimary: (directory) => {
          calls.primary.push(directory)
          props.onMakePrimary?.(directory)
        },
        onReveal: (directory) => {
          calls.revealed.push(directory)
          props.onReveal?.(directory)
        },
        canReveal: props.canReveal,
        folderState: props.folderState,
        onReconnect: (directory) => {
          calls.reconnected.push(directory)
          props.onReconnect?.(directory)
        },
        onRetry: props.onRetry
          ? () => {
              calls.retried += 1
              props.onRetry?.()
            }
          : undefined,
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

const button = (root: HTMLElement, action: string) => root.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)
const rows = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>(".project-folders-row"))
const text = (root: HTMLElement) => root.textContent ?? ""

test("lists a folder row per source folder with its full path and primary marker", () => {
  const mounted = mount()

  expect(rows(mounted.root)).toHaveLength(2)
  expect(rows(mounted.root).map((row) => row.dataset.primary)).toEqual(["true", "false"])
  expect(rows(mounted.root)[0]?.querySelector(".project-folders-name")?.textContent).toBe("app")
  expect(rows(mounted.root)[1]?.querySelector(".project-folders-path")?.textContent).toBe("/w/shared")
  expect(rows(mounted.root)[1]?.querySelector(".project-folders-path")?.getAttribute("title")).toBe("/w/shared")
  expect(text(mounted.root)).toContain("Primary")
  expect(text(mounted.root)).toContain("2 folders")
  mounted.dispose()
})

test("counts one folder in the singular", () => {
  const mounted = mount({ rows: folderRows(["/w/app"], "/w/app") })

  expect(text(mounted.root)).toContain("1 folder")
  expect(text(mounted.root)).not.toContain("1 folders")
  mounted.dispose()
})

test("only additional folders can be removed or promoted", () => {
  const mounted = mount()
  const [primary, additional] = rows(mounted.root)

  expect(primary?.querySelector('[data-action="project-folder-remove"]')).toBeNull()
  expect(primary?.querySelector('[data-action="project-folder-primary"]')).toBeNull()
  expect(additional?.querySelector('[data-action="project-folder-remove"]')).not.toBeNull()

  additional?.querySelector<HTMLButtonElement>('[data-action="project-folder-primary"]')?.click()
  additional?.querySelector<HTMLButtonElement>('[data-action="project-folder-remove"]')?.click()

  expect(mounted.calls.primary).toEqual(["/w/shared"])
  expect(mounted.calls.removed).toEqual(["/w/shared"])
  mounted.dispose()
})

test("an unreachable folder is labelled and offers reconnect, while a reachable one stays quiet", () => {
  const mounted = mount({
    rows: folderRows(["/w/app", "/w/gone"], "/w/app"),
    folderState: (directory) => (directory === "/w/gone" ? "missing" : "available"),
  })
  const [reachable, unreachable] = rows(mounted.root)

  expect(reachable?.dataset.availability).toBe("available")
  expect(reachable?.textContent).not.toContain(labels.folderUnavailable)
  expect(reachable?.querySelector('[data-action="project-folder-reconnect"]')).toBeNull()

  expect(unreachable?.dataset.availability).toBe("missing")
  expect(unreachable?.textContent).toContain(labels.folderUnavailable)

  button(mounted.root, "project-folder-reconnect")?.click()
  expect(mounted.calls.reconnected).toEqual(["/w/gone"])
  mounted.dispose()
})

test("the section stores changes itself instead of offering save and cancel", () => {
  const mounted = mount()

  button(mounted.root, "project-folder-add")?.click()

  expect(mounted.calls.added).toBe(1)
  expect(button(mounted.root, "project-folders-save")).toBeNull()
  expect(button(mounted.root, "project-folders-cancel")).toBeNull()
  mounted.dispose()
})

test("a write in flight shows progress and blocks another one", () => {
  const mounted = mount({ saving: true })
  const status = mounted.root.querySelector('[role="status"]')

  expect(status?.textContent).toBe(labels.saving)
  expect(button(mounted.root, "project-folder-add")?.disabled).toBe(true)
  expect(rows(mounted.root)[0]?.getAttribute("aria-busy")).toBe("true")

  const [primaryRow, additional] = rows(mounted.root)
  expect(additional?.querySelector<HTMLButtonElement>('[data-action="project-folder-remove"]')?.disabled).toBe(true)
  expect(additional?.querySelector<HTMLButtonElement>('[data-action="project-folder-primary"]')?.disabled).toBe(true)
  expect(primaryRow?.querySelector<HTMLButtonElement>('[data-action="project-folder-reveal"]')?.disabled).toBe(true)
  mounted.dispose()
})

test("reports the current draft error without a retry for a rejected pick", () => {
  const mounted = mount({ error: { code: "duplicate" }, onRetry: () => {} })

  expect(mounted.root.querySelector('[role="alert"]')?.textContent).toContain(labels.error.duplicate)
  expect(button(mounted.root, "project-folders-retry")).toBeNull()
  mounted.dispose()
})

test("offers retry for a write the server refused, and keeps the cause visible", () => {
  const mounted = mount({ error: { code: "save", detail: "Transport: Failed to fetch" }, onRetry: () => {} })

  expect(mounted.root.querySelector('[role="alert"]')?.textContent).toContain(
    `${labels.error.save} Transport: Failed to fetch`,
  )

  button(mounted.root, "project-folders-retry")?.click()
  expect(mounted.calls.retried).toBe(1)
  mounted.dispose()
})

test("a workspace without a project record is shown read-only", () => {
  const mounted = mount({ status: "missing", rows: folderRows(["/w/app"], null) })

  expect(text(mounted.root)).toContain(labels.unavailable)
  expect(button(mounted.root, "project-folder-add")).toBeNull()
  mounted.dispose()
})

test("shows the loading state until the folders resolve", () => {
  const mounted = mount({ status: "loading", rows: [] })

  expect(text(mounted.root)).toContain(labels.loading)
  expect(rows(mounted.root)).toHaveLength(0)
  expect(button(mounted.root, "project-folder-add")).toBeNull()
  mounted.dispose()
})

test("a folder that is not saved yet cannot be revealed", () => {
  const mounted = mount({ canReveal: (directory) => directory === "/w/app" })
  const [primary, pending] = rows(mounted.root)
  const reveal = (row: HTMLElement | undefined) =>
    row?.querySelector<HTMLButtonElement>('[data-action="project-folder-reveal"]')

  expect(reveal(primary)?.disabled).toBe(false)
  expect(reveal(pending)?.disabled).toBe(true)
  expect(reveal(pending)?.dataset.revealPending).toBe("true")
  expect(reveal(pending)?.getAttribute("aria-label")).toBe(labels.revealUnsaved)

  reveal(pending)?.click()
  reveal(primary)?.click()

  // The disabled control must not reach the platform bridge, or revealing would act on an unsaved association.
  expect(mounted.calls.revealed).toEqual(["/w/app"])
  mounted.dispose()
})
