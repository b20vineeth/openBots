import { describe, expect, test } from "bun:test"
import type { ProjectV2Info } from "@openbots/client/promise"
import { createRoot } from "solid-js"
import {
  createProjectFolders,
  folderRows,
  isAbsolutePath,
  revealable,
  type FolderAvailability,
  type FolderSaveInput,
} from "./project-folders"

const project = (overrides: Partial<ProjectV2Info> = {}): ProjectV2Info => ({
  id: "prj_app",
  name: "OpenBots",
  roots: ["/w/app"],
  defaultRoot: "/w/app",
  isPinned: false,
  time: { created: 1, updated: 1, active: 1 },
  ...overrides,
})

type Harness = {
  model: ReturnType<typeof createProjectFolders>
  saves: FolderSaveInput[]
  mirrored: string[]
  warns: string[]
  saved: number
  dispose: () => void
}

type MountOptions = {
  /** Addresses the stored project directly, for a project no directory can find. */
  projectID?: string
  stored?: ProjectV2Info[]
  loadError?: Error
  saveError?: Error
  /** How many leading writes are refused; later writes succeed. Defaults to one when an error is set. */
  failSaves?: number
  mirrorError?: Error
  canonical?: (input: FolderSaveInput) => ProjectV2Info
  directory?: string
  probe?: (directory: string) => Promise<FolderAvailability>
}

const mount = (options: MountOptions = {}): Harness => {
  const saves: FolderSaveInput[] = []
  const mirrored: string[] = []
  const warns: string[] = []
  const refusals = options.failSaves ?? (options.saveError ? 1 : 0)
  let savedCalls = 0
  let dispose = () => {}
  const model = createRoot((root) => {
    dispose = root
    return createProjectFolders({
      projectID: options.projectID,
      directory: options.directory ?? "/w/app",
      fallbackName: "app",
      deps: {
        load: async () => {
          if (options.loadError) throw options.loadError
          return options.stored ?? [project()]
        },
        save: async (input) => {
          saves.push({ ...input, roots: [...input.roots] })
          if (options.saveError && saves.length <= refusals) throw options.saveError
          return options.canonical?.(input) ?? project(input)
        },
        probe: options.probe,
        mirror: (name) => {
          if (options.mirrorError) throw options.mirrorError
          mirrored.push(name)
        },
        saved: () => {
          savedCalls += 1
        },
        warn: (message) => {
          warns.push(message)
        },
      },
    })
  })
  return {
    model,
    saves,
    mirrored,
    warns,
    get saved() {
      return savedCalls
    },
    dispose,
  }
}

const loaded = async (harness: Harness) => {
  await harness.model.load()
  return harness.model
}

describe("folder draft model", () => {
  test("loads the stored project name and folders", async () => {
    const harness = mount({ stored: [project({ roots: ["/w/app", "/w/shared"], defaultRoot: "/w/shared" })] })
    const model = await loaded(harness)

    expect(model.state.status).toBe("ready")
    expect(model.state.projectID).toBe("prj_app")
    expect(model.state.name).toBe("OpenBots")
    expect(model.rows().map((row) => row.directory)).toEqual(["/w/app", "/w/shared"])
    expect(model.rows().map((row) => row.primary)).toEqual([false, true])
    expect(harness.saves).toEqual([])
    harness.dispose()
  })

  test("adding a folder stores it immediately", async () => {
    const harness = mount()
    const model = await loaded(harness)

    expect(await model.add("/w/shared")).toBe(true)

    expect(model.rows().map((row) => row.name)).toEqual(["app", "shared"])
    expect(harness.saves).toEqual([{ projectID: "prj_app", name: "OpenBots", roots: ["/w/app", "/w/shared"], defaultRoot: "/w/app" }])
    harness.dispose()
  })

  test("adds several additional folders in one association write", async () => {
    const harness = mount()
    const model = await loaded(harness)

    await model.add(["/w/one", "/w/two"])

    expect(model.state.roots).toEqual(["/w/app", "/w/one", "/w/two"])
    expect(harness.saves).toHaveLength(1)
    harness.dispose()
  })

  test("the first folder added to a folderless project becomes its primary root", async () => {
    const harness = mount({ projectID: "prj_app", stored: [project({ name: "proj1", roots: [], defaultRoot: null })] })
    const model = await loaded(harness)

    await model.add("D:\\project\\proj1")

    expect(model.state.roots).toEqual(["D:\\project\\proj1"])
    expect(model.state.defaultRoot).toBe("D:\\project\\proj1")
    expect(model.rows().map((row) => row.primary)).toEqual([true])
    expect(harness.saves[0]).toMatchObject({ roots: ["D:\\project\\proj1"], defaultRoot: "D:\\project\\proj1" })
    harness.dispose()
  })

  test("an existing primary is preserved when another folder is added", async () => {
    const harness = mount({ stored: [project({ roots: ["/w/app", "/w/shared"], defaultRoot: "/w/shared" })] })
    const model = await loaded(harness)

    await model.add("/w/extra")

    expect(model.state.defaultRoot).toBe("/w/shared")
    expect(model.rows().map((row) => row.primary)).toEqual([false, true, false])
    harness.dispose()
  })

  test("drops a stored primary that is no longer one of the project folders", async () => {
    const harness = mount({ stored: [project({ roots: ["/w/app"], defaultRoot: "/w/gone" })] })
    const model = await loaded(harness)

    expect(model.state.defaultRoot).toBeNull()
    expect(model.rows().map((row) => row.primary)).toEqual([false])
    harness.dispose()
  })

  test("rejects a duplicate folder instead of storing it twice", async () => {
    const harness = mount()
    const model = await loaded(harness)

    expect(await model.add("/w/app/")).toBe(false)

    expect(model.state.error?.code).toBe("duplicate")
    expect(model.state.roots).toEqual(["/w/app"])
    expect(harness.saves).toEqual([])
    harness.dispose()
  })

  test("treats Windows paths that differ only in case and separators as duplicates", async () => {
    const harness = mount({
      directory: "C:\\w\\app",
      stored: [project({ roots: ["C:\\w\\app"], defaultRoot: "C:\\w\\app" })],
    })
    const model = await loaded(harness)

    await model.add("c:/w/APP")

    expect(model.state.error?.code).toBe("duplicate")
    expect(model.state.roots).toEqual(["C:\\w\\app"])
    expect(harness.saves).toEqual([])
    harness.dispose()
  })

  test("rejects a relative folder path", async () => {
    const harness = mount()
    const model = await loaded(harness)

    await model.add("relative/folder")

    expect(model.state.error?.code).toBe("invalid")
    expect(model.state.roots).toEqual(["/w/app"])
    expect(harness.saves).toEqual([])
    harness.dispose()
  })

  test("cancelling the picker writes nothing", async () => {
    const harness = mount()
    const model = await loaded(harness)

    expect(await model.add(null)).toBe(false)

    expect(model.state.roots).toEqual(["/w/app"])
    expect(model.state.error).toBeUndefined()
    expect(harness.saves).toEqual([])
    harness.dispose()
  })

  test("removes an additional folder but protects the primary one", async () => {
    const harness = mount({ stored: [project({ roots: ["/w/app", "/w/shared"], defaultRoot: "/w/app" })] })
    const model = await loaded(harness)

    expect(await model.remove("/w/app")).toBe(false)
    expect(model.state.error?.code).toBe("primary")
    expect(model.state.roots).toEqual(["/w/app", "/w/shared"])
    expect(harness.saves).toEqual([])

    expect(await model.remove("/w/shared")).toBe(true)
    expect(model.state.roots).toEqual(["/w/app"])
    expect(harness.saves).toHaveLength(1)
    harness.dispose()
  })

  test("makes another folder primary before removing the old one", async () => {
    const harness = mount({ stored: [project({ roots: ["/w/app", "/w/shared"], defaultRoot: "/w/app" })] })
    const model = await loaded(harness)

    await model.makePrimary("/w/shared")
    await model.remove("/w/app")

    expect(model.state.defaultRoot).toBe("/w/shared")
    expect(model.state.roots).toEqual(["/w/shared"])
    expect(model.state.error).toBeUndefined()
    expect(harness.saves.map((input) => input.defaultRoot)).toEqual(["/w/shared", "/w/shared"])
    harness.dispose()
  })

  test("a refused change keeps the folders the server last confirmed", async () => {
    const harness = mount({ saveError: new Error("Transport: Failed to fetch") })
    const model = await loaded(harness)

    expect(await model.add("/w/shared")).toBe(false)

    expect(model.state.error).toEqual({ code: "save", detail: "Transport: Failed to fetch" })
    // The folder is not shown as registered, because the server never accepted it.
    expect(model.state.roots).toEqual(["/w/app"])
    expect(model.state.saving).toBe(false)
    harness.dispose()
  })

  test("retry re-applies the refused change without picking the folder again", async () => {
    const harness = mount({ saveError: new Error("Transport: Failed to fetch") })
    const model = await loaded(harness)
    await model.add("/w/shared")

    expect(await model.retry()).toBe(true)

    expect(harness.saves.map((input) => input.roots)).toEqual([["/w/app", "/w/shared"], ["/w/app", "/w/shared"]])
    expect(model.state.roots).toEqual(["/w/app", "/w/shared"])
    expect(model.state.error).toBeUndefined()
    harness.dispose()
  })

  test("retry does nothing when no change was refused", async () => {
    const harness = mount()
    const model = await loaded(harness)

    expect(await model.retry()).toBe(false)
    expect(harness.saves).toEqual([])
    harness.dispose()
  })

  test("reports a successful save so the surface can acknowledge it", async () => {
    const harness = mount()
    const model = await loaded(harness)

    await model.add("/w/shared")

    expect(harness.saved).toBe(1)
    harness.dispose()
  })

  test("save sends the name, folders and primary, then adopts the canonical result", async () => {
    const harness = mount({
      canonical: (input) => project({ ...input, roots: ["/w/app", "/w/shared"], defaultRoot: "/w/shared" }),
    })
    const model = await loaded(harness)

    model.setName("  Renamed Project  ")

    expect(await model.save()).toBe(true)
    expect(harness.saves).toEqual([
      { projectID: "prj_app", name: "Renamed Project", roots: ["/w/app"], defaultRoot: "/w/app" },
    ])
    expect(harness.mirrored).toEqual(["Renamed Project"])
    expect(model.state.roots).toEqual(["/w/app", "/w/shared"])
    expect(model.state.defaultRoot).toBe("/w/shared")
    harness.dispose()
  })

  test("a folder change does not mirror a name that did not change", async () => {
    const harness = mount()
    const model = await loaded(harness)

    await model.add("/w/shared")

    expect(harness.mirrored).toEqual([])
    harness.dispose()
  })

  test("a second write while one is in flight is ignored", async () => {
    const harness = mount()
    const model = await loaded(harness)

    const first = model.add("/w/shared")
    const second = await model.add("/w/other")
    await first

    expect(second).toBe(false)
    expect(harness.saves).toHaveLength(1)
    harness.dispose()
  })

  test("rejects an empty project name", async () => {
    const harness = mount()
    const model = await loaded(harness)

    model.setName("   ")

    expect(await model.save()).toBe(false)
    expect(model.state.error?.code).toBe("name")
    expect(harness.saves).toEqual([])
    harness.dispose()
  })

  test("a reopened surface restores what was persisted", async () => {
    const saved = project({ name: "Persisted", roots: ["/w/app", "/w/shared"], defaultRoot: "/w/app" })
    const first = mount({ canonical: () => saved })
    const model = await loaded(first)
    await model.add("/w/shared")
    first.dispose()

    const reopened = mount({ stored: [saved] })
    const next = await loaded(reopened)

    expect(next.state.name).toBe("Persisted")
    expect(next.state.roots).toEqual(["/w/app", "/w/shared"])
    reopened.dispose()
  })

  test("a load failure blocks saving instead of writing a partial update", async () => {
    const harness = mount({ loadError: new Error("server unavailable") })
    const model = await loaded(harness)

    expect(model.state.status).toBe("failed")
    expect(model.state.error).toEqual({ code: "load", detail: "server unavailable" })
    expect(await model.add("/w/shared")).toBe(false)
    expect(harness.saves).toEqual([])
    harness.dispose()
  })

  test("a workspace without a project record is read-only", async () => {
    const harness = mount({ stored: [] })
    const model = await loaded(harness)

    expect(model.state.status).toBe("missing")
    expect(model.rows()).toEqual([{ directory: "/w/app", name: "app", primary: true }])

    expect(await model.add("/w/shared")).toBe(false)
    expect(model.state.roots).toEqual(["/w/app"])
    expect(harness.saves).toEqual([])
    harness.dispose()
  })

  test("mirroring the legacy name is non-fatal when it fails", async () => {
    const harness = mount({ mirrorError: new Error("legacy write failed") })
    const model = await loaded(harness)

    model.setName("Renamed")

    expect(await model.save()).toBe(true)
    expect(model.state.error).toBeUndefined()
    expect(harness.warns).toEqual(["legacy write failed"])
    harness.dispose()
  })

  test("loads the project directly by projectID when provided", async () => {
    const p1 = project({ id: "prj_custom", name: "Custom Project", roots: ["/w/custom"], defaultRoot: "/w/custom" })
    const model = createProjectFolders({
      projectID: "prj_custom",
      fallbackName: "fallback",
      deps: {
        load: async () => [p1],
        save: async (input) => project({ ...input }),
      },
    })
    await model.load()

    expect(model.state.status).toBe("ready")
    expect(model.state.name).toBe("Custom Project")
    expect(model.state.projectID).toBe("prj_custom")
    expect(model.rows()).toEqual([{ directory: "/w/custom", name: "custom", primary: true }])
  })
})

describe("folder availability", () => {
  const states = (reported: Record<string, FolderAvailability>) => {
    const asked: string[] = []
    return {
      asked,
      probe: async (directory: string) => {
        asked.push(directory)
        return reported[directory] ?? ("unavailable" as const)
      },
    }
  }

  test("records what the server reports for every folder, and nothing for an unasked path", async () => {
    const report = states({ "/w/app": "available", "/w/gone": "missing" })
    const harness = mount({
      stored: [project({ roots: ["/w/app", "/w/gone"], defaultRoot: "/w/app" })],
      probe: report.probe,
    })
    const model = await loaded(harness)

    await model.refreshChecks()

    expect(model.checkOf("/w/app")).toBe("available")
    expect(model.checkOf("/w/gone")).toBe("missing")
    expect(model.checkOf("/w/other")).toBeUndefined()
    expect(report.asked).toEqual(["/w/app", "/w/gone"])
    harness.dispose()
  })

  test("drops results for a draft that changed while the probes were running", async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let asked = 0
    const harness = mount({
      stored: [project({ roots: ["/w/app"], defaultRoot: "/w/app" })],
      probe: async () => {
        asked += 1
        if (asked > 1) return "missing" as const
        await gate
        return "available" as const
      },
    })
    const model = await loaded(harness)

    const pending = model.refreshChecks()
    const adding = model.add("/w/shared")
    release()
    await adding
    await pending

    // The early probe described the old row set, so its answer is not allowed to describe the new one.
    expect(model.checkOf("/w/app")).toBe("missing")
    harness.dispose()
  })

  test("reconnect replaces an unreachable folder in place and keeps it primary", async () => {
    const report = states({ "/w/app": "available", "/w/restored": "available", "/w/gone": "missing" })
    const harness = mount({
      stored: [project({ roots: ["/w/app", "/w/gone"], defaultRoot: "/w/gone" })],
      probe: report.probe,
    })
    const model = await loaded(harness)
    await model.refreshChecks()
    expect(model.checkOf("/w/gone")).toBe("missing")

    expect(await model.reconnect("/w/gone", "/w/restored")).toBe(true)

    expect(model.state.roots).toEqual(["/w/app", "/w/restored"])
    expect(model.state.defaultRoot).toBe("/w/restored")
    expect(model.checkOf("/w/gone")).toBeUndefined()
    expect(model.checkOf("/w/restored")).toBe("available")
    expect(harness.saves.map((input) => input.roots)).toEqual([["/w/app", "/w/restored"]])
    harness.dispose()
  })

  test("reconnect refuses a folder that is already part of the project", async () => {
    const harness = mount({
      stored: [project({ roots: ["/w/app", "/w/gone"], defaultRoot: "/w/app" })],
      probe: states({}).probe,
    })
    const model = await loaded(harness)

    expect(await model.reconnect("/w/gone", "/w/app/")).toBe(false)

    expect(model.state.error?.code).toBe("duplicate")
    expect(model.state.roots).toEqual(["/w/app", "/w/gone"])
    expect(harness.saves).toEqual([])
    harness.dispose()
  })

  test("re-checks the folders the server stored after a successful write", async () => {
    const report = states({ "/w/app": "available", "/w/shared": "missing" })
    const harness = mount({
      probe: report.probe,
      canonical: (input) => project({ ...input, roots: ["/w/app", "/w/shared"] }),
    })
    const model = await loaded(harness)

    expect(await model.add("/w/shared")).toBe(true)

    expect(model.checkOf("/w/shared")).toBe("missing")
    harness.dispose()
  })

  test("a surface without a probe simply shows no indicator", async () => {
    const harness = mount()
    const model = await loaded(harness)

    await model.refreshChecks()

    expect(model.checkOf("/w/app")).toBeUndefined()
    harness.dispose()
  })
})

describe("folder helpers", () => {
  test("derives a display name and the primary marker", () => {
    expect(folderRows(["/w/app", "C:\\w\\shared"], "/w/app")).toEqual([
      { directory: "/w/app", name: "app", primary: true },
      { directory: "C:\\w\\shared", name: "shared", primary: false },
    ])
  })

  test("recognises absolute paths without treating relative ones as absolute", () => {
    expect(["/w/app", "C:\\w", "\\\\server\\share", "c:/w"].every(isAbsolutePath)).toBe(true)
    expect(["w/app", "./app", ""].some(isAbsolutePath)).toBe(false)
  })

  test("only a saved folder is revealable, and path spelling does not matter", () => {
    const saved = ["/w/app", "C:\\w\\shared"]
    expect(["/w/app", "C:\\w\\shared", "C:/w/shared"].every((root) => revealable(root, saved))).toBe(true)
    // A folder that is not part of the project has nothing authoritative to reveal.
    expect(revealable("D:\\w\\other", saved)).toBe(false)
    expect(revealable("/w/app", [])).toBe(false)
  })
})
