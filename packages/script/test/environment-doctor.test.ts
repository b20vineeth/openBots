import path from "node:path"
import { describe, expect, test } from "bun:test"
import {
  formatMb,
  newResources,
  openBotsProcesses,
  parseSubst,
  readRequirements,
  renderMarkdown,
  runDoctor,
  satisfiesBun,
  satisfiesVersion,
  snapshotOf,
  staleTemporaryEntries,
  summarize,
  verdictOf,
  type CommandProbe,
  type Probes,
  type Requirements,
} from "../src/environment-doctor"

const root = path.resolve(import.meta.dir, "../../..")

const requirements: Requirements = {
  node: ">=22.12.0",
  bun: "1.4.4",
  electron: "44.9.1",
  nodeBuild: "26.4.0",
  minMemoryMb: 8192,
  minDiskMb: 10240,
  ports: [3000, 6006],
}

const missing: CommandProbe = { code: 1, stdout: "", stderr: "not found" }

const commandFrom = (table: Record<string, CommandProbe>) => (file: string, args: string[]) =>
  table[[file, ...args].join(" ")] ?? table[file] ?? missing

const probes = (overrides: Partial<Probes> = {}): Probes => ({
  command: () => missing,
  exists: () => false,
  readText: () => undefined,
  totalMemoryMb: () => 16384,
  freeMemoryMb: () => 4096,
  freeDiskMb: () => 51200,
  portInUse: async () => false,
  processes: () => [],
  temporary: () => [],
  substitutions: () => [],
  now: () => Date.parse("2026-11-22T00:00:00.000Z"),
  ...overrides,
})

const healthy = () =>
  probes({
    command: commandFrom({
      node: { code: 0, stdout: "v24.14.1\n", stderr: "" },
      bun: { code: 0, stdout: "1.4.4\n", stderr: "" },
      "bun install --frozen-lockfile --dry-run": { code: 0, stdout: "", stderr: "" },
      git: { code: 0, stdout: "git version 2.56.0.windows.2\n", stderr: "" },
      "git worktree list": { code: 0, stdout: "D:/repo 397d35da [main]\n", stderr: "" },
      pwsh: { code: 0, stdout: "7.4.6\n", stderr: "" },
      powershell: { code: 0, stdout: "5.1.26100.1\n", stderr: "" },
      rg: { code: 0, stdout: "ripgrep 15.1.0\n", stderr: "" },
      sh: { code: 0, stdout: "ok\n", stderr: "" },
      bash: { code: 0, stdout: "ok\n", stderr: "" },
      hg: { code: 1, stdout: "", stderr: "not found" },
    }),
    exists: () => true,
    readText: (target) =>
      (target.endsWith(path.join("electron", "package.json")) ? JSON.stringify({ version: "44.9.1" }) : undefined),
  })

describe("version requirements", () => {
  test("reads the supported versions from repository configuration", async () => {
    const read = await readRequirements(root)
    const pkg = await Bun.file(path.join(root, "package.json")).json()
    expect(read.node).toBe(pkg.engines.node)
    expect(read.bun).toBe(pkg.packageManager.split("@")[1])
    expect(read.electron).toMatch(/^\d+\.\d+\.\d+/)
    // The Node SEA pin is a build-time requirement, read from the build script that enforces it.
    expect(read.nodeBuild).toBe("26.4.0")
    // The trusted-dependency pin is what the desktop build actually resolves.
    expect(read.minMemoryMb).toBe(8192)
    expect(read.minDiskMb).toBe(10240)
    expect(read.ports).toEqual([3000, 6006])
  })

  test("honours the documented environment overrides instead of inventing thresholds", async () => {
    const read = await readRequirements(root, { OPENBOTS_MIN_MEMORY_MB: "2048", OPENBOTS_MIN_DISK_MB: "4096", OPENBOTS_VERIFY_PORTS: "4000, 4001" })
    expect(read.minMemoryMb).toBe(2048)
    expect(read.minDiskMb).toBe(4096)
    expect(read.ports).toEqual([4000, 4001])
  })

  test("reports the Node SEA pin as a build requirement instead of a runtime floor", async () => {
    const report = await runDoctor({ root, requirements, probes: healthy(), platform: "win32" })
    const check = report.checks.find((entry) => entry.id === "node-build")
    expect(check?.expected).toBe("= 26.4.0")
    expect(check?.detected).toBe("v24.14.1")
    // A host Node below the pin is not a blocker: the build downloads the pinned release.
    expect(check?.status).toBe("pass")
    expect(check?.reason).toContain("downloads it when the host differs")
    expect(report.checks.find((entry) => entry.id === "node")?.expected).toBe(">=22.12.0")
  })

  test("compares Node ranges and the exact Bun pin", () => {
    expect(satisfiesVersion("v24.14.1", ">=22.12.0")).toBe(true)
    expect(satisfiesVersion("v20.1.0", ">=22.12.0")).toBe(false)
    expect(satisfiesVersion(undefined, ">=22.12.0")).toBe(false)
    expect(satisfiesVersion("v24.14.1", "unspecified")).toBe(false)
    expect(satisfiesBun("1.4.4", "1.4.4")).toBe(true)
    expect(satisfiesBun("1.5.0", "1.4.4")).toBe(true)
    expect(satisfiesBun("1.0.0", "1.4.4")).toBe(false)
    expect(satisfiesBun(undefined, "1.4.4")).toBe(false)
  })
})

describe("doctor verdict", () => {
  test("every check carries the requirement, detected value, expected value, status, reason and remediation", async () => {
    const report = await runDoctor({ root, requirements, probes: probes(), platform: "win32" })
    expect(report.checks.length).toBeGreaterThan(10)
    for (const check of report.checks) {
      expect(check.requirement.length).toBeGreaterThan(0)
      expect(check.detected.length).toBeGreaterThan(0)
      expect(check.expected.length).toBeGreaterThan(0)
      expect(check.reason.length).toBeGreaterThan(0)
      expect(check.remediation.length).toBeGreaterThan(0)
      expect(["pass", "warn", "fail", "skip"]).toContain(check.status)
    }
    // A host with no toolchain cannot pass: these are the prerequisites the pipeline depends on.
    expect(report.verdict).toBe("fail")
    expect(report.checks.find((check) => check.id === "node")?.status).toBe("fail")
    expect(report.checks.find((check) => check.id === "ripgrep")?.status).toBe("fail")
    expect(report.checks.find((check) => check.id === "electron")?.status).toBe("fail")
    expect(report.checks.find((check) => check.id === "dependencies")?.status).toBe("fail")
  })

  test("a complete host passes, and a host without pwsh fails on Windows but only warns elsewhere", async () => {
    const windows = await runDoctor({ root, requirements, probes: healthy(), platform: "win32" })
    expect(windows.verdict).toBe("pass")
    expect(windows.summary.fail).toBe(0)
    expect(windows.checks.find((check) => check.id === "powershell-core")?.status).toBe("pass")

    const withoutPwsh = probes({
      command: commandFrom({
        node: { code: 0, stdout: "v24.14.1\n", stderr: "" },
        bun: { code: 0, stdout: "1.4.4\n", stderr: "" },
        "bun install --frozen-lockfile --dry-run": { code: 0, stdout: "", stderr: "" },
        git: { code: 0, stdout: "git version 2.56.0\n", stderr: "" },
        "git worktree list": { code: 0, stdout: "ok\n", stderr: "" },
        rg: { code: 0, stdout: "ripgrep 15.1.0\n", stderr: "" },
      }),
      exists: () => true,
      readText: () => JSON.stringify({ version: "44.9.1" }),
    })
    expect((await runDoctor({ root, requirements, probes: withoutPwsh, platform: "win32" })).verdict).toBe("fail")
    expect((await runDoctor({ root, requirements, probes: withoutPwsh, platform: "linux" })).verdict).toBe("warn")
  })

  test("an occupied development port warns and names it, without failing the host", async () => {
    const report = await runDoctor({
      root,
      requirements,
      probes: healthy(),
      platform: "win32",
    })
    const busy = await runDoctor({
      root,
      requirements,
      probes: { ...healthy(), portInUse: async (port) => port === 3000 },
      platform: "win32",
    })
    expect(report.checks.find((check) => check.id === "development-ports")?.status).toBe("pass")
    const ports = busy.checks.find((check) => check.id === "development-ports")
    expect(ports?.status).toBe("warn")
    expect(ports?.detected).toContain("3000")
    expect(busy.verdict).toBe("warn")
  })

  test("restricts the report to the requested categories", async () => {
    const report = await runDoctor({ root, requirements, probes: healthy(), platform: "win32", only: ["runtime"] })
    expect(report.checks.map((check) => check.category)).toEqual(["runtime", "runtime"])
    expect(report.summary.pass).toBe(2)
  })

  test("summarizes and ranks statuses", () => {
    const check = (status: "pass" | "warn" | "fail" | "skip") => ({
      id: status,
      category: "runtime" as const,
      requirement: "r",
      detected: "d",
      expected: "e",
      status,
      reason: "why",
      remediation: "how",
    })
    expect(summarize([check("pass"), check("warn"), check("fail"), check("skip")])).toEqual({ pass: 1, warn: 1, fail: 1, skip: 1 })
    expect(verdictOf([check("pass")])).toBe("pass")
    expect(verdictOf([check("pass"), check("skip")])).toBe("pass")
    expect(verdictOf([check("warn")])).toBe("warn")
    expect(verdictOf([check("warn"), check("fail")])).toBe("fail")
  })
})

describe("resource attribution", () => {
  test("attributes an installed OpenBots executable, not every child whose path mentions the repository", () => {
    const processes = [
      { pid: 1, name: "openbots.exe", command: '"C:\\Users\\dev\\.openbots\\bin\\openbots.exe" serve --service' },
      { pid: 2, name: "bun.exe", command: "bun D:\\repo\\openbots-dev\\packages\\app\\dev.ts" },
      { pid: 3, name: "esbuild.exe", command: "esbuild --serve=D:\\repo\\openbots-dev" },
      { pid: 4, name: "OpenBots.exe", command: "C:\\Program Files\\OpenBots\\OpenBots.exe" },
      { pid: 5, name: "bun.exe", command: "bun D:\\repo\\openbots-dev\\packages\\cli\\src\\index.ts serve" },
    ]
    expect(openBotsProcesses(processes).map((entry) => entry.pid)).toEqual([1, 4])
    expect(openBotsProcesses(processes, [1, 4]).map((entry) => entry.pid)).toEqual([])
  })

  test("reports a temporary directory only after a run can no longer own it", () => {
    const entries = [
      { path: "openbots-old", ageHours: 48 },
      { path: "openbots-new", ageHours: 1 },
      { path: "oc-old", ageHours: 30 },
    ]
    expect(staleTemporaryEntries(entries).map((entry) => entry.path)).toEqual(["openbots-old", "oc-old"])
  })

  test("reports only resources that appeared after the snapshot", () => {
    const before = snapshotOf({
      processes: [{ pid: 10, name: "bun", command: "openbots serve --service" }],
      temporary: [{ path: "openbots-a", ageHours: 1 }],
      substitutions: [{ drive: "Z:", target: "D:\\scratch" }],
    })
    const after = snapshotOf({
      processes: [
        { pid: 10, name: "bun", command: "openbots serve --service" },
        { pid: 11, name: "bun", command: "openbots serve --service" },
      ],
      temporary: [
        { path: "openbots-a", ageHours: 1 },
        { path: "openbots-b", ageHours: 0 },
      ],
      substitutions: [{ drive: "Z:", target: "D:\\scratch" }],
    })
    expect(newResources(before, after)).toEqual({ processes: ["11"], temporary: ["openbots-b"], drives: [] })
    expect(newResources(after, after)).toEqual({ processes: [], temporary: [], drives: [] })
  })

  test("parses subst output without assuming a locale", () => {
    expect(parseSubst("Z: => D:\\scratch\\openbots-sandbox\r\nY: => C:\\work\r\nnot a mapping")).toEqual([
      { drive: "Z:", target: "D:\\scratch\\openbots-sandbox" },
      { drive: "Y:", target: "C:\\work" },
    ])
    expect(parseSubst("")).toEqual([])
  })
})

describe("markdown report", () => {
  test("renders every requirement with its detected, expected, status and remediation", async () => {
    const report = await runDoctor({ root, requirements, probes: healthy(), platform: "win32" })
    const markdown = renderMarkdown(report)
    expect(markdown.startsWith("# Environment doctor — PASS")).toBe(true)
    expect(markdown).toContain("| Requirement | Detected | Expected | Status | Reason | Remediation |")
    expect(markdown).toContain("| Node.js | v24.14.1 | >=22.12.0 | PASS |")
    expect(markdown).toContain("### runtime")
    expect(markdown).toContain("read-only")
    expect(formatMb(undefined)).toBe("unknown")
    expect(formatMb(1536)).toBe("1.5 GiB")
    expect(formatMb(512)).toBe("512 MiB")
  })
})
