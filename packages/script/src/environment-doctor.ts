// WP-R01 development environment doctor. Reports every prerequisite the verification pipeline depends on
// with the requirement, the detected value, the expected value, a status, a failure reason and a remediation.
//
// It is deliberately read-only: a stale process, a temporary directory, a sandbox drive mapping or an
// occupied port is reported for its owner to handle. Nothing here terminates a process or deletes a file.
//
// Expected versions come from repository configuration (`engines`, `packageManager`, the desktop Electron
// pin, the Node SEA build pin) and from environment overrides for the two resource thresholds. No version
// requirement is invented in this file.
//
// Entry point: `script/environment-doctor.ts`, wired as `bun run doctor`.
import { existsSync, readdirSync, readFileSync, statfsSync, statSync } from "node:fs"
import { availableParallelism, freemem, release, tmpdir, totalmem } from "node:os"
import path from "node:path"
import semver from "semver"

export type CheckStatus = "pass" | "warn" | "fail" | "skip"
export type CheckCategory =
  | "runtime"
  | "toolchain"
  | "platform"
  | "resources"
  | "dependencies"
  | "ports"
  | "processes"
  | "temporary"
  | "sandbox"

export type Check = {
  id: string
  category: CheckCategory
  requirement: string
  detected: string
  expected: string
  status: CheckStatus
  reason: string
  remediation: string
}

export type Requirements = {
  /** Node range from the root `engines.node`, e.g. `>=22.12.0`. */
  node: string
  /** Bun version from the root `packageManager`, e.g. `1.4.4`. */
  bun: string
  /** Electron pin from `packages/desktop`, when the package is present. */
  electron: string | undefined
  /**
   * Node version `packages/cli/script/build-node.ts` requires for the Node SEA distribution. This is a
   * build-time pin, not a runtime requirement: the build downloads that release when the host differs.
   */
  nodeBuild: string | undefined
  minMemoryMb: number
  minDiskMb: number
  ports: number[]
}

export type Host = {
  platform: string
  release: string
  arch: string
  bun: string
  node: string
  cpus: number
  totalMemoryMb: number
  freeMemoryMb: number
  freeDiskMb: number | undefined
}

export type Summary = { pass: number; warn: number; fail: number; skip: number }

export type DoctorReport = {
  schemaVersion: 1
  generatedAt: string
  verdict: "pass" | "warn" | "fail"
  host: Host
  requirements: Requirements
  checks: Check[]
  summary: Summary
}

export type CommandProbe = { code: number; stdout: string; stderr: string }
export type ProcessRecord = { pid: number; name: string; command: string; startedAt?: string }
export type Substitution = { drive: string; target: string }
export type TempEntry = { path: string; ageHours: number }
export type ResourceSnapshot = { processes: string[]; temporary: string[]; drives: string[] }

export type Probes = {
  command: (file: string, args: string[]) => CommandProbe
  exists: (target: string) => boolean
  readText: (target: string) => string | undefined
  totalMemoryMb: () => number
  freeMemoryMb: () => number
  freeDiskMb: (target: string) => number | undefined
  portInUse: (port: number) => Promise<boolean>
  processes: () => ProcessRecord[]
  temporary: () => TempEntry[]
  substitutions: () => Substitution[]
  now: () => number
}

const DEFAULT_PORTS = [3000, 6006]
const TEMP_PREFIXES = ["openbots-", "oc-"]

/**
 * Resolves every requirement from repository configuration. A missing optional pin stays undefined rather
 * than becoming a default: the doctor reports what the repository asks for, not what this file assumes.
 */
export async function readRequirements(root: string, env: Record<string, string | undefined> = process.env): Promise<Requirements> {
  const rootPackage = await Bun.file(path.join(root, "package.json")).json()
  const desktopPath = path.join(root, "packages", "desktop", "package.json")
  const desktopPackage = existsSync(desktopPath) ? await Bun.file(desktopPath).json() : undefined
  const nodeBuildPath = path.join(root, "packages", "cli", "script", "build-node.ts")
  const nodeBuildSource = existsSync(nodeBuildPath) ? await Bun.file(nodeBuildPath).text() : ""
  const nodeBuild = /const NODE_VERSION = "([^"]+)"/.exec(nodeBuildSource)?.[1]
  return {
    node: rootPackage.engines?.node ?? "unspecified",
    bun: rootPackage.packageManager?.split("@")[1] ?? "unspecified",
    electron: desktopPackage?.devDependencies?.electron ?? desktopPackage?.dependencies?.electron,
    nodeBuild,
    minMemoryMb: numberFromEnv(env, "OPENBOTS_MIN_MEMORY_MB", 8192),
    minDiskMb: numberFromEnv(env, "OPENBOTS_MIN_DISK_MB", 10240),
    ports: portsFromEnv(env),
  }
}

/** `1.4.4` and `v1.4.4` both compare as the version the package manager pins. */
export function satisfiesVersion(detected: string | undefined, expected: string): boolean {
  if (detected === undefined || expected === "unspecified") return false
  const clean = detected.replace(/^v/, "").split(/\s+/)[0] ?? ""
  if (!semver.validRange(expected)) return false
  return semver.satisfies(clean, expected, { includePrerelease: true })
}

/** The Bun pin is exact in `packageManager`; the repository accepts its own minor range, as `src/index.ts` does. */
export function satisfiesBun(detected: string | undefined, expected: string): boolean {
  if (detected === undefined || expected === "unspecified") return false
  return semver.satisfies(detected.replace(/^v/, ""), `^${expected}`, { includePrerelease: true })
}

export function summarize(checks: Check[]): Summary {
  return {
    pass: checks.filter((check) => check.status === "pass").length,
    warn: checks.filter((check) => check.status === "warn").length,
    fail: checks.filter((check) => check.status === "fail").length,
    skip: checks.filter((check) => check.status === "skip").length,
  }
}

/** A failure outranks a warning, and a warning outranks a clean pass. Skips never make a run green. */
export function verdictOf(checks: Check[]): DoctorReport["verdict"] {
  if (checks.some((check) => check.status === "fail")) return "fail"
  if (checks.some((check) => check.status === "warn")) return "warn"
  return "pass"
}

export function formatMb(value: number | undefined): string {
  if (value === undefined) return "unknown"
  if (value >= 1024) return `${(value / 1024).toFixed(1)} GiB`
  return `${Math.round(value)} MiB`
}

/** `subst` prints `Z: => C:\path`; parsing is separate so a mapping can be asserted without Windows. */
export function parseSubst(output: string): Substitution[] {
  return output
    .split(/\r?\n/)
    .map((line) => /^([A-Za-z]):\s*=>\s*(.+)$/.exec(line.trim()))
    .filter((match) => match !== null)
    .map((match) => ({ drive: `${match[1]!.toUpperCase()}:`, target: match[2]!.trim() }))
}

/**
 * Matches processes that are plausibly owned by OpenBots. Ownership is established by the executable, not by
 * a path in the command line: every `bun`/`esbuild` child of a build carries the repository path, so path
 * matching attributed dozens of unrelated children to OpenBots. A source-run development process is also not
 * attributed, because stopping it would interrupt the developer's session; the doctor reports installed
 * executables and leaves source runs to their owner. The caller always excludes its own PID and parent.
 */
export function openBotsProcesses(processes: ProcessRecord[], exclude: number[] = []): ProcessRecord[] {
  const excluded = new Set(exclude)
  return processes.filter((entry) => {
    if (excluded.has(entry.pid)) return false
    const executable = /^\s*"?([^"\s]+)"?/.exec(entry.command)?.[1] ?? entry.name
    if (/(^|[\\/])openbots(\.exe)?$/i.test(executable)) return true
    return /\bopenbots\.exe\b/i.test(entry.command)
  })
}

/** Temporary directories are only reported once they are old enough that no run can still own them. */
export function staleTemporaryEntries(entries: TempEntry[], ageHours = 24): TempEntry[] {
  return entries.filter((entry) => entry.ageHours >= ageHours)
}

export function snapshotOf(input: {
  processes: ProcessRecord[]
  temporary: TempEntry[]
  substitutions: Substitution[]
}): ResourceSnapshot {
  return {
    processes: input.processes.map((entry) => `${entry.pid}`).sort(),
    temporary: input.temporary.map((entry) => entry.path).sort(),
    drives: input.substitutions.map((entry) => `${entry.drive}=>${entry.target}`).sort(),
  }
}

/** Resources present after a run that were not present before it. Ownership is the caller's decision. */
export function newResources(before: ResourceSnapshot, after: ResourceSnapshot): ResourceSnapshot {
  const added = (previous: string[], next: string[]) => next.filter((entry) => !previous.includes(entry))
  return {
    processes: added(before.processes, after.processes),
    temporary: added(before.temporary, after.temporary),
    drives: added(before.drives, after.drives),
  }
}

export function renderMarkdown(report: DoctorReport): string {
  const categories = [...new Set(report.checks.map((check) => check.category))]
  const section = (category: CheckCategory) => {
    const checks = report.checks.filter((check) => check.category === category)
    return [
      `### ${category}`,
      "",
      "| Requirement | Detected | Expected | Status | Reason | Remediation |",
      "| --- | --- | --- | --- | --- | --- |",
      ...checks.map(
        (check) =>
          `| ${check.requirement} | ${check.detected} | ${check.expected} | ${check.status.toUpperCase()} | ${check.reason} | ${check.remediation} |`,
      ),
      "",
    ]
  }
  return [
    `# Environment doctor — ${report.verdict.toUpperCase()}`,
    "",
    `Generated: ${report.generatedAt}`,
    "",
    `- Host: ${report.host.platform} ${report.host.release} ${report.host.arch}, Bun ${report.host.bun}, Node ${report.host.node}, ${report.host.cpus} CPU(s)`,
    `- Memory: ${formatMb(report.host.totalMemoryMb)} total, ${formatMb(report.host.freeMemoryMb)} free (required total ${formatMb(report.requirements.minMemoryMb)})`,
    `- Disk: ${formatMb(report.host.freeDiskMb)} free on the repository drive (required ${formatMb(report.requirements.minDiskMb)})`,
    `- Summary: ${report.summary.pass} pass, ${report.summary.warn} warn, ${report.summary.fail} fail, ${report.summary.skip} skip`,
    "",
    ...categories.flatMap(section),
    "## Notes",
    "",
    "- A `warn` never fails the doctor; a `fail` does.",
    "- The doctor is read-only. It never terminates a process or deletes a temporary directory.",
    "",
  ].join("\n")
}

export async function snapshotResources(root: string, probes: Probes = defaultProbes(root)): Promise<ResourceSnapshot> {
  return snapshotOf({
    processes: openBotsProcesses(probes.processes(), [process.pid, process.ppid]),
    temporary: probes.temporary(),
    substitutions: probes.substitutions(),
  })
}

export async function runDoctor(input: {
  root: string
  requirements: Requirements
  probes: Probes
  platform?: NodeJS.Platform
  env?: Record<string, string | undefined>
  only?: CheckCategory[]
}): Promise<DoctorReport> {
  const platform = input.platform ?? process.platform
  const probes = input.probes
  const requirements = input.requirements
  const checks: Check[] = []

  const node = probes.command("node", ["--version"])
  checks.push({
    id: "node",
    category: "runtime",
    requirement: "Node.js",
    detected: node.code === 0 ? node.stdout.trim() : "not found",
    expected: requirements.node,
    status: node.code === 0 && satisfiesVersion(node.stdout.trim(), requirements.node) ? "pass" : "fail",
    reason: node.code === 0 ? `engines.node is ${requirements.node}` : "node is not on PATH",
    remediation: `Install Node ${requirements.node} (or newer) and put it on PATH.`,
  })

  const bun = probes.command("bun", ["--version"])
  checks.push({
    id: "bun",
    category: "runtime",
    requirement: "Bun",
    detected: bun.code === 0 ? bun.stdout.trim() : "not found",
    expected: requirements.bun,
    status: bun.code === 0 && satisfiesBun(bun.stdout.trim(), requirements.bun) ? "pass" : "fail",
    reason: `packageManager pins bun@${requirements.bun}`,
    remediation: `Install bun@${requirements.bun}; the repository's scripts run under that version.`,
  })

  // The reported "Node >= 26.4.0" requirement is `build-node.ts`'s SEA pin, not the runtime floor. The Bun
  // CLI and the desktop app never need it; `resolveHostNode` downloads that exact release when the host
  // differs, so a mismatch is informational rather than a blocker.
  checks.push({
    id: "node-build",
    category: "toolchain",
    requirement: "Node.js for the Node SEA distribution (build only)",
    detected: node.code === 0 ? node.stdout.trim() : "not found",
    expected: requirements.nodeBuild === undefined ? "unspecified" : `= ${requirements.nodeBuild}`,
    status: node.code === 0 ? "pass" : "skip",
    reason:
      requirements.nodeBuild === undefined
        ? "packages/cli/script/build-node.ts declares no SEA pin"
        : `build-node.ts pins Node ${requirements.nodeBuild} for the Node SEA build; the build downloads it when the host differs, and the runtime floor stays engines.node`,
    remediation:
      requirements.nodeBuild === undefined
        ? "No action; the Node distribution build is not configured here."
        : `No action: the Node build downloads ${requirements.nodeBuild}. Set NODE_BIN to an installed ${requirements.nodeBuild} to avoid the download.`,
  })

  const git = probes.command("git", ["--version"])
  const worktree = probes.command("git", ["worktree", "list"])
  checks.push({
    id: "git",
    category: "toolchain",
    requirement: "Git with worktree support",
    detected: git.code === 0 ? git.stdout.trim() : "not found",
    expected: "git worktree list succeeds",
    status: git.code === 0 && worktree.code === 0 ? "pass" : "fail",
    reason: worktree.code === 0 ? "every work package is developed in an isolated worktree" : "git worktree is unavailable",
    remediation: "Install Git and ensure `git worktree list` runs inside the repository.",
  })

  const pwsh = probes.command("pwsh", ["--version"])
  checks.push({
    id: "powershell-core",
    category: "toolchain",
    requirement: "PowerShell Core (pwsh)",
    detected: pwsh.code === 0 ? pwsh.stdout.trim() : "not found",
    expected: "pwsh on PATH",
    status: pwsh.code === 0 ? "pass" : platform === "win32" ? "fail" : "warn",
    reason:
      pwsh.code === 0
        ? "used by the PowerShell shell-scan oracle and the desktop installer suite"
        : "a development-only prerequisite: the PowerShell oracle skips itself and the Windows installer suite fails without it; the app itself uses in-box Windows PowerShell",
    remediation: "Install PowerShell 7 (`winget install Microsoft.PowerShell`) and reopen the shell.",
  })

  const windowsPowerShell =
    platform === "win32" ? probes.command("powershell", ["-NoProfile", "-Command", "$PSVersionTable.PSVersion.ToString()"]) : undefined
  if (platform === "win32") {
    checks.push({
      id: "windows-powershell",
      category: "toolchain",
      requirement: "Windows PowerShell 5.1",
      detected: windowsPowerShell?.code === 0 ? windowsPowerShell.stdout.trim() : "not found",
      expected: "in-box Windows PowerShell",
      status: windowsPowerShell?.code === 0 ? "pass" : "warn",
      reason: "some Windows scripts fall back to the in-box shell when pwsh is absent",
      remediation: "Enable the Windows PowerShell feature; it ships with supported Windows versions.",
    })
  }

  // `winget` publishes its shims under LOCALAPPDATA\\Microsoft\\WinGet\\Links, which a shell started
  // before the install never has on PATH. The remediation below names winget, so the check has to look
  // where winget actually puts the tool before reporting it absent.
  const ripgrepOnPath = probes.command("rg", ["--version"])
  const wingetRipgrep =
    process.env.LOCALAPPDATA === undefined
      ? undefined
      : path.join(process.env.LOCALAPPDATA, "Microsoft", "WinGet", "Links", "rg.exe")
  const ripgrep =
    ripgrepOnPath.code === 0 || platform !== "win32" || wingetRipgrep === undefined || !probes.exists(wingetRipgrep)
      ? ripgrepOnPath
      : probes.command(wingetRipgrep, ["--version"])
  const packagedRipgrep = probes.exists(path.join(input.root, "packages", "core", "src", "ripgrep", "rg.exe"))
  checks.push({
    id: "ripgrep",
    category: "toolchain",
    requirement: "Ripgrep executable",
    detected:
      ripgrep.code === 0
        ? ripgrep.stdout.split(/\r?\n/)[0] ?? "found"
        : packagedRipgrep
          ? "packaged resource only"
          : "not found",
    expected: "rg on PATH, as the search workflow installs it",
    status: ripgrep.code === 0 ? "pass" : "fail",
    reason:
      ripgrep.code === 0
        ? "search tests resolve the binary from PATH or the verified cache"
        : "the managed binary is downloaded at runtime, so a cold, offline host cannot run the search suites",
    remediation: "Install ripgrep (`winget install BurntSushi.ripgrep.MSVC` or `choco install ripgrep`) and reopen the shell.",
  })

  const electronPath = path.join(input.root, "packages", "desktop", "node_modules", "electron", "package.json")
  const electronText = probes.readText(electronPath)
  const electronVersion = electronText === undefined ? undefined : packageVersion(electronText)
  checks.push({
    id: "electron",
    category: "dependencies",
    requirement: "Electron runtime",
    detected: electronVersion ?? (probes.exists(electronPath) ? "installed, unreadable" : "not installed"),
    expected: requirements.electron ?? "packages/desktop pin",
    status: electronVersion === undefined ? "fail" : "pass",
    reason:
      electronVersion === undefined
        ? "the desktop build and its Electron suites cannot start without the package"
        : `packages/desktop pins ${requirements.electron ?? "Electron"}`,
    remediation: "Run `bun install --frozen-lockfile` at the repository root; Electron is a trusted dependency.",
  })

  if (platform === "win32") {
    const sdk = ["C:\\Program Files (x86)\\Windows Kits\\10", "C:\\Program Files\\Windows Kits\\10"].find((candidate) =>
      probes.exists(candidate),
    )
    checks.push({
      id: "windows-sdk",
      category: "platform",
      requirement: "Windows SDK",
      detected: sdk ?? (process.env.WindowsSdkDir ?? "not found"),
      expected: "Windows 10/11 SDK",
      status: sdk === undefined ? "warn" : "pass",
      reason: "needed for native modules and the Windows confinement launcher, not for Bun unit tests",
      remediation: "Install the Windows SDK through the Visual Studio Build Tools installer.",
    })
    const vswhere = "C:\\Program Files (x86)\\Microsoft Visual Studio\\Installer\\vswhere.exe"
    checks.push({
      id: "build-tools",
      category: "platform",
      requirement: "MSVC build tools",
      detected: probes.exists(vswhere) ? "Visual Studio installer present" : "not found",
      expected: "C++ build tools for native dependency rebuilds",
      status: probes.exists(vswhere) ? "pass" : "warn",
      reason: "node-pty and other native modules fall back to prebuilt binaries when the toolchain is absent",
      remediation: "Install Visual Studio Build Tools with the Desktop development with C++ workload.",
    })
  }

  const totalMemoryMb = probes.totalMemoryMb()
  const freeMemoryMb = probes.freeMemoryMb()
  checks.push({
    id: "memory",
    category: "resources",
    requirement: "Available memory",
    detected: `${formatMb(totalMemoryMb)} total, ${formatMb(freeMemoryMb)} free`,
    expected: `>= ${formatMb(requirements.minMemoryMb)} total`,
    status: totalMemoryMb >= requirements.minMemoryMb ? "pass" : "warn",
    reason:
      totalMemoryMb >= requirements.minMemoryMb
        ? "typecheck, packaging and parallel tests peak well above a single build's working set"
        : "the recorded baseline ran with under 3 GiB free on a 16 GiB host; smaller hosts risk OOM",
    remediation: `Close unused applications, or lower concurrency with \`bun run verify:local --concurrency=1\`.`,
  })

  const freeDiskMb = probes.freeDiskMb(input.root)
  checks.push({
    id: "disk",
    category: "resources",
    requirement: "Free disk on the repository drive",
    detected: formatMb(freeDiskMb),
    expected: `>= ${formatMb(requirements.minDiskMb)}`,
    status: freeDiskMb === undefined ? "warn" : freeDiskMb >= requirements.minDiskMb ? "pass" : "fail",
    reason:
      freeDiskMb === undefined
        ? "free space could not be read on this platform"
        : "dependency installs, Electron packaging and build outputs share this drive",
    remediation: "Free space on the repository drive, or move the worktree to a larger volume.",
  })

  const lockfile = probes.exists(path.join(input.root, "bun.lock"))
  const installed = probes.exists(path.join(input.root, "node_modules"))
  const oxlint = probes.exists(path.join(input.root, "node_modules", ".bin", platform === "win32" ? "oxlint.exe" : "oxlint"))
  checks.push({
    id: "dependencies",
    category: "dependencies",
    requirement: "Installed workspace dependencies",
    detected: installed ? (oxlint ? "installed with the local toolchain" : "installed without oxlint") : "not installed",
    expected: "bun.lock present and `bun install --frozen-lockfile` completed",
    status: lockfile && installed && oxlint ? "pass" : "fail",
    reason: lockfile ? "the lockfile is the single dependency definition" : "bun.lock is missing",
    remediation: "Run `bun install --frozen-lockfile`; do not change the lockfile to work around a linker failure.",
  })

  const consistency = probes.command("bun", ["install", "--frozen-lockfile", "--dry-run"])
  checks.push({
    id: "lockfile-consistency",
    category: "dependencies",
    requirement: "Dependency installation consistency",
    detected: consistency.code === 0 ? "lockfile satisfied" : consistency.stderr.trim().split(/\r?\n/)[0] || "install would change",
    expected: "`bun install --frozen-lockfile --dry-run` exits 0",
    status: consistency.code === 0 ? "pass" : "warn",
    reason: "a lockfile that no longer matches the manifests makes every later result unreproducible",
    remediation: "Run `bun install --frozen-lockfile`; if it still fails, record the exact linker error before changing anything.",
  })

  const occupied: number[] = []
  for (const port of requirements.ports) {
    if (await probes.portInUse(port)) occupied.push(port)
  }
  checks.push({
    id: "development-ports",
    category: "ports",
    requirement: "Development ports",
    detected: occupied.length === 0 ? `${requirements.ports.join(", ")} free` : `${occupied.join(", ")} occupied`,
    expected: "configured development ports free before an isolated run",
    status: occupied.length === 0 ? "pass" : "warn",
    reason: "a test that binds a fixed port fails on collision but passes alone, which is a flake, not a product defect",
    remediation: "Stop the process that owns the port, or run the suite with its documented isolated-port override.",
  })

  const stale = openBotsProcesses(probes.processes(), [process.pid, process.ppid])
  checks.push({
    id: "stale-processes",
    category: "processes",
    requirement: "OpenBots-owned processes",
    detected: stale.length === 0 ? "none" : stale.map((entry) => `${entry.name}:${entry.pid}`).join(", "),
    expected: "no leftover service or desktop process between runs",
    status: stale.length === 0 ? "pass" : "warn",
    reason:
      "a leftover installed backend or desktop process keeps its registration and lock, which changes the next cold-start result; source-run development processes are not attributed",
    remediation: "Inspect and stop only the listed OpenBots executables; the doctor never terminates them.",
  })

  const temporary = staleTemporaryEntries(probes.temporary())
  checks.push({
    id: "temporary-directories",
    category: "temporary",
    requirement: "Stale OpenBots temporary directories",
    detected: temporary.length === 0 ? "none older than 24h" : `${temporary.length} (oldest ${temporary[0]?.path ?? "unknown"})`,
    expected: "no OpenBots temporary directory older than 24h",
    status: temporary.length === 0 ? "pass" : "warn",
    reason: "a stale isolated home can keep a socket, database or registration that a later run then reads",
    remediation: "Review the listed directories and remove only the ones a failed run owns.",
  })

  const drives = probes.substitutions()
  const openBotsDrives = drives.filter((entry) => entry.target.toLowerCase().includes("openbots") || entry.target.toLowerCase().includes("\\temp\\"))
  const dangling = openBotsDrives.filter((entry) => !probes.exists(entry.target))
  checks.push({
    id: "sandbox-drives",
    category: "sandbox",
    requirement: "Sandbox drive mappings",
    detected: drives.length === 0 ? "none" : `${openBotsDrives.length} OpenBots mapping(s), ${dangling.length} dangling`,
    expected: "no dangling mapping; active mappings owned by a running sandbox",
    status: dangling.length > 0 ? "warn" : "pass",
    reason: "a drive letter left behind by a crashed sandbox can be assigned to a later run's scratch root",
    remediation: "Remove only dangling mappings with `subst <drive>: /D` after confirming no OpenBots process uses them.",
  })

  const shell = probes.command("sh", ["-c", "echo ok"])
  const bash = probes.command("bash", ["-c", "echo ok"])
  const hg = probes.command("hg", ["--version"])
  checks.push({
    id: "platform-executables",
    category: "platform",
    requirement: "Optional platform executables",
    detected: [shell.code === 0 ? "sh" : undefined, bash.code === 0 ? "bash" : undefined, hg.code === 0 ? "hg" : undefined]
      .filter((entry) => entry !== undefined)
      .join(", ") || "none",
    expected: "sh/bash for POSIX suites, hg for the VCS suite; each absent tool skips its cases",
    status: shell.code === 0 && bash.code === 0 ? "pass" : "warn",
    reason: "the absent tools skip their cases, so this host proves less than a POSIX host",
    remediation: "Install Git Bash or WSL and Mercurial, or report the skipped cases as a platform limitation.",
  })

  const only = input.only
  const selected = only === undefined ? checks : checks.filter((check) => only.includes(check.category))
  return {
    schemaVersion: 1,
    generatedAt: new Date(probes.now()).toISOString(),
    verdict: verdictOf(selected),
    host: {
      platform,
      release: release(),
      arch: process.arch,
      bun: Bun.version,
      node: process.versions.node ?? "unknown",
      cpus: availableParallelism(),
      totalMemoryMb,
      freeMemoryMb,
      freeDiskMb,
    },
    requirements,
    checks: selected,
    summary: summarize(selected),
  }
}

export function defaultProbes(root: string): Probes {
  return {
    command: (file, args) => {
      // A missing executable makes spawnSync throw; the doctor reports that as an absent tool instead of
      // aborting the whole run on the first prerequisite it cannot find.
      try {
        const proc = Bun.spawnSync({ cmd: [file, ...args], cwd: root, stdout: "pipe", stderr: "pipe", stdin: "ignore" })
        return { code: proc.exitCode ?? 1, stdout: proc.stdout.toString(), stderr: proc.stderr.toString() }
      } catch (error) {
        return { code: 1, stdout: "", stderr: error instanceof Error ? error.message : String(error) }
      }
    },
    exists: (target) => existsSync(target),
    readText: (target) => (existsSync(target) ? readFileSync(target, "utf8") : undefined),
    totalMemoryMb: () => Math.round(totalmem() / 1024 / 1024),
    freeMemoryMb: () => Math.round(freemem() / 1024 / 1024),
    freeDiskMb: (target) => freeDiskMb(target),
    portInUse: (port) => portInUse(port),
    processes: () => listProcesses(root),
    temporary: () => listTemporaryEntries(),
    substitutions: () => (process.platform === "win32" ? parseSubst(defaultProbes(root).command("subst", []).stdout) : []),
    now: () => Date.now(),
  }
}

export function portInUse(port: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    Bun.listen({ hostname: "127.0.0.1", port, socket: { data() {} } }).stop()
    resolve(false)
  }).catch(() => true)
}

function freeDiskMb(target: string): number | undefined {
  try {
    const stats = statfsSync(target)
    return Math.round((stats.bavail * stats.bsize) / 1024 / 1024)
  } catch {
    return undefined
  }
}

export function listProcesses(root: string): ProcessRecord[] {
  if (process.platform === "win32") {
    const output = defaultProbes(root).command("powershell", [
      "-NoProfile",
      "-Command",
      "Get-CimInstance Win32_Process | Select-Object ProcessId,Name,CreationDate,CommandLine | ConvertTo-Json -Compress -Depth 2",
    ])
    const parsed = safeJson(output.stdout)
    const rows = Array.isArray(parsed) ? parsed : parsed === undefined ? [] : [parsed]
    return rows.flatMap((row) => {
      const record = row as Record<string, unknown>
      const pid = Number(record.ProcessId)
      if (!Number.isFinite(pid)) return []
      return [
        {
          pid,
          name: String(record.Name ?? "unknown"),
          command: String(record.CommandLine ?? ""),
          startedAt: record.CreationDate === undefined ? undefined : String(record.CreationDate),
        },
      ]
    })
  }
  const output = defaultProbes(root).command("ps", ["-eo", "pid=,comm=,args="])
  return output.stdout
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "")
    .flatMap((line) => {
      const match = /^\s*(\d+)\s+(\S+)\s+(.*)$/.exec(line)
      if (match === null) return []
      return [{ pid: Number(match[1]), name: match[2]!, command: match[3]! }]
    })
}

export function listTemporaryEntries(): TempEntry[] {
  const root = tmpdir()
  if (!existsSync(root)) return []
  const now = Date.now()
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && TEMP_PREFIXES.some((prefix) => entry.name.startsWith(prefix)))
    .flatMap((entry) => {
      const target = path.join(root, entry.name)
      const ageHours = (now - statSync(target).mtimeMs) / 3_600_000
      return [{ path: target, ageHours }]
    })
    .sort((left, right) => right.ageHours - left.ageHours)
}

function numberFromEnv(env: Record<string, string | undefined>, name: string, fallback: number) {
  const value = Number(env[name])
  return Number.isFinite(value) && value > 0 ? value : fallback
}

function portsFromEnv(env: Record<string, string | undefined>) {
  const raw = env.OPENBOTS_VERIFY_PORTS
  if (raw === undefined) return DEFAULT_PORTS
  const ports = raw
    .split(",")
    .map((entry) => Number(entry.trim()))
    .filter((port) => Number.isInteger(port) && port > 0 && port < 65536)
  return ports.length > 0 ? ports : DEFAULT_PORTS
}

/** Reads only the `version` a package manifest declares; a manifest without one has no version to compare. */
function packageVersion(text: string): string | undefined {
  const parsed: unknown = safeJson(text)
  if (typeof parsed !== "object" || parsed === null || !("version" in parsed)) return undefined
  return typeof parsed.version === "string" ? parsed.version : undefined
}

function safeJson(text: string): unknown {
  const trimmed = text.trim()
  if (trimmed === "") return undefined
  try {
    return JSON.parse(trimmed)
  } catch {
    return undefined
  }
}
