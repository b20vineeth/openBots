import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, test } from "bun:test"

const repository = path.resolve(import.meta.dir, "..", "..", "..")
const runner = path.join(repository, "script", "security-suite.ts")

/**
 * A workspace whose launcher preparation reports the given outcome. The runner resolves its preparation
 * step and report directory against the directory it runs in, so a temporary tree is enough to drive the
 * real orchestrator without touching the artifact, the OS policy or the repository.
 */
async function workspace(preparation: string) {
  const root = await mkdtemp(path.join(tmpdir(), "openbots-sandbox-gate-"))
  const script = path.join(root, "packages", "core", "script", "prepare-sandbox-launcher.ts")
  await mkdir(path.dirname(script), { recursive: true })
  await writeFile(script, preparation)
  return root
}

async function run(root: string) {
  const output = path.join(root, "out")
  const proc = Bun.spawn({
    cmd: [process.execPath, runner, "--only", "sandbox", "--out", output],
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
  })
  const [code, , stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ])
  const report = JSON.parse(await Bun.file(path.join(output, "security-report.json")).text())
  const raw = await readdir(path.join(output, "raw")).catch(() => [] as string[])
  return { code, report, raw, stderr }
}

describe.skipIf(process.platform !== "win32")("sandbox gate blocked path", () => {
  test("reports one blocked suite, exits 2 and runs no shell case", async () => {
    const root = await workspace(
      'console.error("launcher: blocked — integrity (hash_mismatch): rebuild with the documented command")\nprocess.exit(2)\n',
    )
    try {
      const { code, report, raw } = await run(root)
      expect(code).toBe(2)
      expect(report.status).toBe("BLOCKED")
      expect(report.exitCode).toBe(2)
      expect(report.suites).toHaveLength(1)
      expect(report.suites[0].id).toBe("sandbox")
      expect(report.suites[0].status).toBe("blocked")
      expect(report.suites[0].targets).toHaveLength(0)
      expect(report.suites[0].counts).toEqual({ tests: 0, pass: 0, fail: 0, skip: 0 })
      expect(report.suites[0].notes.join(" ")).toContain("hash_mismatch")
      expect(report.totals).toEqual({ tests: 0, pass: 0, fail: 0, skip: 0 })
      // No junit file means no suite executed: a blocked prerequisite must not run the shell cases.
      expect(raw.filter((entry) => entry.endsWith(".xml"))).toEqual([])
      expect(report.failures).toEqual([])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }, 120_000)

  test("carries a build failure as the blocked reason instead of a test failure", async () => {
    const root = await workspace(
      'console.error("launcher: blocked — missing (build_failed): csc exited with 1")\nprocess.exit(2)\n',
    )
    try {
      const { code, report } = await run(root)
      expect(code).toBe(2)
      expect(report.status).toBe("BLOCKED")
      expect(report.suites[0].notes.join(" ")).toContain("build_failed")
      expect(report.failures).toEqual([])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }, 120_000)

  test("does not treat an unavailable preparation as a pass", async () => {
    // Simulates a preparation step that dies before printing anything: the gate still cannot be PASS.
    // A crash is not a blocked prerequisite, so it must fail rather than borrow exit 2.
    const root = await workspace("process.exit(3)\n")
    try {
      const { code, report, raw } = await run(root)
      expect(code).toBe(1)
      expect(report.status).toBe("FAIL")
      expect(report.exitCode).toBe(1)
      expect(report.suites[0].status).toBe("fail")
      expect(report.suites[0].notes.join(" ")).toContain("failed unexpectedly")
      expect(raw.filter((entry) => entry.endsWith(".xml"))).toEqual([])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }, 120_000)

  test("reports a preparation crash that prints a blocked line as a failure", async () => {
    // Printing the blocked wording does not make it deliberate: only exit 2 does.
    const root = await workspace(
      'console.error("launcher: blocked — integrity (hash_mismatch): rebuild")\nprocess.exit(5)\n',
    )
    try {
      const { code, report } = await run(root)
      expect(code).toBe(1)
      expect(report.status).toBe("FAIL")
      expect(report.suites[0].status).toBe("fail")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }, 120_000)

  test("rejects an unknown suite name as a usage error, not a blocked run", async () => {
    const root = await workspace("process.exit(2)\n")
    try {
      const proc = Bun.spawn({
        cmd: [process.execPath, runner, "--only", "sandbox-does-not-exist", "--out", path.join(root, "out")],
        cwd: root,
        stdout: "pipe",
        stderr: "pipe",
      })
      await proc.exited
      expect(proc.exitCode).toBe(1)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }, 60_000)
})
