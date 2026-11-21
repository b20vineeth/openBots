import path from "path"
import { describe, expect, test } from "bun:test"
import type { ConfigDiscovery } from "@openbots/core/config/discovery"
import { ConfigWatch } from "@openbots/core/config/watch"
import { AbsolutePath } from "@openbots/core/schema"
import { FSUtil } from "@openbots/util/fs-util"

const project = path.resolve("watch-plan-project")
const root = AbsolutePath.make(path.join(project, ".openbots"))
const sources: ConfigDiscovery.Sources = {
  direct: ["openbots.json", "openbots.jsonc"].map((name) => AbsolutePath.make(path.join(project, name))),
  legacyDirect: [],
  project: [{ path: root, present: false }],
  legacyProject: [],
  claude: [AbsolutePath.make(path.join(project, ".claude"))],
  agents: [AbsolutePath.make(path.join(project, ".agents"))],
}

describe("ConfigWatch.plan", () => {
  test("groups missing candidates and keeps parent watches when roots appear", () => {
    const missing = ConfigWatch.plan(sources)
    expect(Array.from(missing.values())).toEqual([
      { path: project, type: "entries", names: [".agents", ".claude", ".openbots", "openbots.json", "openbots.jsonc"] },
    ])
    const system = AbsolutePath.make(path.join(project, "system-openbots"))
    const present = ConfigWatch.plan({
      ...sources,
      system: { path: system, present: true },
      project: [{ path: root, present: true }],
    })
    expect(Array.from(present.values())).toEqual([
      { path: system, type: "directory", ignore: FSUtil.ignoreGlobs },
      { path: root, type: "directory", ignore: FSUtil.ignoreGlobs },
      {
        path: project,
        type: "entries",
        names: [".agents", ".claude", ".openbots", "openbots.json", "openbots.jsonc", "system-openbots"],
      },
    ])
  })

  test("adds exact watches for explicit files only when not already covered", () => {
    expect(ConfigWatch.plan({ ...sources, explicit: sources.direct[0] })).toEqual(ConfigWatch.plan(sources))
    const present = { ...sources, project: [{ path: root, present: true }] }
    expect(ConfigWatch.plan({ ...present, explicit: AbsolutePath.make(path.join(root, "custom.json")) })).toEqual(
      ConfigWatch.plan(present),
    )
    const directory = path.resolve("watch-plan-external")
    expect(
      Array.from(
        ConfigWatch.plan({ ...sources, explicit: AbsolutePath.make(path.join(directory, "custom.json")) }).values(),
      ),
    ).toContainEqual({ path: directory, type: "entries", names: ["custom.json"] })
  })
  test("watches a legacy project directory during the migration period", () => {
    const legacy = AbsolutePath.make(path.join(project, ".opencode"))
    const present = ConfigWatch.plan({
      ...sources,
      project: [{ path: root, present: true }],
      legacyProject: [{ path: legacy, present: true }],
    })
    expect(Array.from(present.values())).toContainEqual({ path: root, type: "directory", ignore: FSUtil.ignoreGlobs })
    expect(Array.from(present.values())).toContainEqual({ path: legacy, type: "directory", ignore: FSUtil.ignoreGlobs })
  })

  test("watches both configuration names in one parent entry watch, without duplicate targets", () => {
    const legacy = AbsolutePath.make(path.join(project, ".opencode"))
    const plan = ConfigWatch.plan({
      ...sources,
      project: [{ path: root, present: false }],
      legacyProject: [{ path: legacy, present: false }],
    })
    const targets = Array.from(plan.values())
    expect(targets.filter((target) => target.type === "entries")).toHaveLength(1)
    expect(targets[0]).toEqual({
      path: project,
      type: "entries",
      names: [".agents", ".claude", ".openbots", ".opencode", "openbots.json", "openbots.jsonc"],
    })
    // A repeated plan call produces the same set: watchers are replaced, not accumulated.
    expect(ConfigWatch.plan({ ...sources, project: [{ path: root, present: false }], legacyProject: [{ path: legacy, present: false }] })).toEqual(plan)
  })

  test("merges legacy direct documents into the canonical entry watch", () => {
    const legacyFile = AbsolutePath.make(path.join(project, "opencode.json"))
    const plan = ConfigWatch.plan({ ...sources, legacyDirect: [legacyFile] })
    const entries = Array.from(plan.values()).filter((target) => target.type === "entries")
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ names: expect.arrayContaining(["opencode.json", "openbots.json"]) })
  })
})
