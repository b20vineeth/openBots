import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Runtime } from "../src/process/runtime.js"

const workspace = () => mkdtempSync(join(tmpdir(), "openbots-runtime-platform-"))

describe("runtime platform routing", () => {
  test("the macOS planner refuses because no approved driver exists", () => {
    const directory = workspace()
    try {
      const plan = Runtime.DarwinRuntime.plan({
        command: "bun test",
        projectDirectory: directory,
        tempDirectory: join(directory, "temp"),
      })
      expect(plan.effect).toBe("refuse")
      if (plan.effect === "refuse") expect(plan.reason).toBe("isolation_unsupported")
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  test("the host planner is the Windows planner on Windows and refuses elsewhere", () => {
    const directory = workspace()
    try {
      const plan = Runtime.plan({
        command: "echo hi",
        projectDirectory: directory,
        tempDirectory: join(directory, "temp"),
      })
      if (process.platform === "win32") expect(plan.effect).toBe("allow")
      else expect(plan.effect).toBe("refuse")
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  test("macOS discovery finds a runtime on PATH without executable extensions", () => {
    const directory = workspace()
    try {
      writeFileSync(join(directory, "bun"), "")
      writeFileSync(join(directory, "python3"), "")
      const found = Runtime.DarwinRuntime.locate({ PATH: directory, HOME: join(directory, "home") })
      expect(found.get("bun")).toBe(join(directory, "bun"))
      expect(found.get("python3")).toBe(join(directory, "python3"))
      expect(found.has("xcodebuild")).toBe(false)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  test("macOS requirements redirect toolchain caches into the execution temp tree", () => {
    const temp = join(tmpdir(), "openbots-runtime-platform-temp")
    const node = Runtime.DarwinRuntime.requirements("node", "/opt/homebrew/bin/node", temp)
    expect(node.variables.npm_config_cache).toBe(join(temp, "cache", "npm"))
    expect(node.directories).toEqual(["/opt/homebrew/bin"])
    const python = Runtime.DarwinRuntime.requirements("python3", "/usr/bin/python3", temp)
    expect(python.variables.PIP_CACHE_DIR).toBe(join(temp, "cache", "pip"))
    expect(Runtime.DarwinRuntime.grants("python3", "/usr/bin/python3", temp)).toEqual([
      { path: "/usr/bin", mode: "read-only" },
    ])
  })
})

describe("windows runtime allowlist", () => {
  test("grants a per-user python install and redirects its caches", () => {
    const directory = workspace()
    try {
      const binaries = join(directory, "tools", "python")
      mkdirSync(binaries, { recursive: true })
      writeFileSync(join(binaries, "python.exe"), "")
      const temp = join(directory, "temp")
      const plan = Runtime.WindowsRuntime.plan({
        command: "python script.py",
        projectDirectory: directory,
        tempDirectory: temp,
        host: { PATH: binaries, LOCALAPPDATA: join(directory, "local") },
      })
      expect(plan.effect).toBe("allow")
      if (plan.effect !== "allow") return
      expect(plan.runtimes).toEqual(["python"])
      expect(plan.environment.PIP_CACHE_DIR).toBe(join(temp, "cache", "pip"))
      expect(plan.environment.PYTHONNOUSERSITE).toBe("1")
      expect(plan.grants).toEqual([{ path: binaries, mode: "read-only" }])
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  test("refuses a python install in a directory a standard user cannot grant", () => {
    const directory = workspace()
    try {
      const binaries = join(directory, "Programs", "python")
      mkdirSync(binaries, { recursive: true })
      writeFileSync(join(binaries, "python.exe"), "")
      const plan = Runtime.WindowsRuntime.plan({
        command: "python --version",
        projectDirectory: directory,
        tempDirectory: join(directory, "temp"),
        host: { PATH: binaries, ProgramFiles: directory },
      })
      expect(plan.effect).toBe("refuse")
      if (plan.effect === "refuse") expect(plan.reason).toBe("runtime_install_protected")
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  test("refuses an absolute python outside the project and outside every approved runtime", () => {
    const directory = workspace()
    try {
      // The executable is a sibling of the project, so it is neither inside the project nor a
      // runtime the policy approved.
      const tools = join(directory, "tools")
      const project = join(directory, "project")
      mkdirSync(tools, { recursive: true })
      mkdirSync(project, { recursive: true })
      writeFileSync(join(tools, "python.exe"), "")
      const plan = Runtime.WindowsRuntime.plan({
        command: `"${join(tools, "python.exe")}" --version`,
        projectDirectory: project,
        tempDirectory: join(directory, "temp"),
        host: { LOCALAPPDATA: join(directory, "local") },
      })
      expect(plan.effect).toBe("refuse")
      if (plan.effect === "refuse") expect(plan.reason).toBe("runtime_not_allowed")
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
