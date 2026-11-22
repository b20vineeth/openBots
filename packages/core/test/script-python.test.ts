import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "bun:test"
import { ScriptPython } from "@openbots/core/script/python"

/**
 * Runtime discovery without touching the host installation: every case builds its own PATH under a
 * temporary directory, so a missing or replaced interpreter is deterministic instead of depending on
 * what this machine happens to have installed.
 */

const withDirectory = async (body: (root: string) => Promise<void>, prefix = "openbots-python-") => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), prefix))
  try {
    await body(root)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
}

const place = async (root: string, relative: string) => {
  const file = path.join(root, relative)
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, "")
  return file
}

describe("script python runtime discovery", () => {
  it("resolves an interpreter on PATH from a directory containing spaces", async () => {
    await withDirectory(async (root) => {
      const directory = path.join(root, "Programs With Spaces")
      const python = await place(directory, "python.exe")

      expect(ScriptPython.resolve({ PATH: directory })).toEqual({ executable: python })
    })
  })

  it("resolves a project virtual environment exposed on PATH", async () => {
    await withDirectory(async (root) => {
      const python = await place(path.join(root, ".venv"), path.join("Scripts", "python.exe"))

      expect(ScriptPython.resolve({ PATH: path.join(root, ".venv", "Scripts") })).toEqual({ executable: python })
    })
  })

  it("reports a missing runtime instead of inventing one", () => {
    expect(ScriptPython.resolve({ PATH: "" })).toBeUndefined()
  })

  it("does not treat a directory named like the interpreter as an executable", async () => {
    await withDirectory(async (root) => {
      await fs.mkdir(path.join(root, "python.exe"), { recursive: true })

      expect(ScriptPython.resolve({ PATH: root })).toBeUndefined()
    })
  })

  it("stops resolving a runtime that was removed after it was found", async () => {
    await withDirectory(async (root) => {
      const python = await place(root, "python.exe")
      expect(ScriptPython.resolve({ PATH: root })).toEqual({ executable: python })

      await fs.rm(python)
      expect(ScriptPython.resolve({ PATH: root })).toBeUndefined()
    })
  })
})

describe("script contract validation", () => {
  const base = {
    language: "python",
    source: "print(1)",
    purpose: "validation",
    args: [],
    timeoutMs: 1_000,
    credentials: [],
  }

  it("accepts a conventional OB-ENV name", () => {
    expect(ScriptPython.validate({ ...base, credentials: ["JIRA_API_TOKEN"] })).toEqual({ ok: true })
  })

  it("rejects names that are not OB-ENV variables or that exceed the grant limit", () => {
    for (const name of ["1LEADING", "WITH SPACE", "DASHED-NAME", "DOTTED.NAME", ""]) {
      const result = ScriptPython.validate({ ...base, credentials: [name] })
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.message).toContain(name === "" ? "OB-ENV" : name)
    }
    const tooMany = Array.from({ length: ScriptPython.MAX_CREDENTIALS + 1 }, (_, index) => `VAR_${index}`)
    expect(ScriptPython.validate({ ...base, credentials: tooMany }).ok).toBe(false)
  })
})
