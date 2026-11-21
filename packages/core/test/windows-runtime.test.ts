import { describe, expect, test } from "bun:test"
import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Runtime } from "../src/process/runtime.js"

const launcher = join(import.meta.dir, "..", "native", "windows-sandbox", "bin", "openbots-sandbox.exe")
const available = process.platform === "win32" && existsSync(launcher) && existsSync(launcher + ".manifest.json")
const windows = process.platform === "win32"

describe.skipIf(!windows)("runtime allowlist", () => {
  test("discovers the toolchains the host actually has", () => {
    const found = Runtime.locate()
    if (found.size === 0) return
    for (const executable of found.values()) expect(Runtime.canonical(executable).ok).toBe(true)
  })

  test("grants a runtime directory for a command that names it", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbots-runtime-"))
    try {
      const plan = Runtime.plan({ command: "bun test", projectDirectory: directory, tempDirectory: join(directory, "temp") })
      if (!Runtime.locate().has("bun")) return
      expect(plan.effect).toBe("allow")
      if (plan.effect !== "allow") return
      expect(plan.runtimes).toContain("bun")
      expect(plan.pathDirectories.some((entry) => existsSync(join(entry, "bun.exe")))).toBe(true)
      // Caches are redirected into the execution temp tree, so no profile directory is writable.
      expect(plan.environment.BUN_INSTALL_CACHE_DIR).toStartWith(join(directory, "temp"))
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("refuses an executable outside the approved runtimes", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbots-runtime-"))
    try {
      const stranger = join(directory, "stranger.exe")
      await writeFile(stranger, "not a program")
      // A different root from the stranger's directory: project-local tools stay allowed, this one is not.
      const project = join(directory, "project")
      mkdirSync(project)
      const plan = Runtime.plan({ command: `"${stranger}" --help`, projectDirectory: project, tempDirectory: join(directory, "temp") })
      expect(plan.effect).toBe("refuse")
      if (plan.effect === "refuse") expect(plan.reason).toBe("runtime_not_allowed")
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("rejects a path that traverses a junction", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbots-runtime-"))
    try {
      const real = join(directory, "real")
      mkdirSync(real)
      await writeFile(join(real, "tool.exe"), "not a program")
      const link = join(directory, "link")
      symlinkSync(real, link, "junction")
      const resolved = Runtime.canonical(join(link, "tool.exe"))
      expect(resolved.ok).toBe(false)
      if (!resolved.ok) expect(resolved.reason).toBe("reparse_point")
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("an allowlisted runtime resolves, an unrelated binary does not", async () => {
    const bun = Runtime.locate().get("bun")
    if (!bun) return
    const plan = Runtime.plan({ command: "bun --version", projectDirectory: tmpdir(), tempDirectory: join(tmpdir(), "openbots-temp") })
    if (plan.effect !== "allow") return
    expect(Runtime.allows(bun, tmpdir(), plan.pathDirectories)).toBe(true)
    expect(Runtime.allows(join(tmpdir(), "stranger.exe"), tmpdir(), plan.pathDirectories)).toBe(false)
  })
})

interface Result {
  readonly code: number | null
  readonly response: Record<string, unknown> | undefined
  readonly stdout: string
}

async function run(input: {
  readonly project: string
  readonly command: string
  readonly mode: "read-only" | "read-write"
  readonly timeoutMs?: number
  /** Plan a different command than the one executed, to test OS denial instead of the pre-spawn refusal. */
  readonly planCommand?: string
}): Promise<Result> {
  const temp = join(input.project, ".sandbox-temp")
  await mkdir(temp, { recursive: true })
  const plan = Runtime.plan({ command: input.planCommand ?? input.command, projectDirectory: input.project, tempDirectory: temp })
  if (plan.effect === "refuse") throw new Error(`${plan.reason}: ${plan.message}`)
  const request = {
    protocolVersion: 2,
    executionId: "runtime_test",
    projectId: "runtime_test",
    executable: join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe"),
    arguments: ["/d", "/s", "/c", input.command],
    workingDirectory: input.project,
    tempDirectory: temp,
    filesystemRoots: [{ path: input.project, mode: input.mode }, ...plan.grants],
    pathDirectories: plan.pathDirectories,
    environment: plan.environment,
    timeoutMs: input.timeoutMs ?? 120_000,
    outputRoot: input.project,
    outputFile: join(input.project, "sandbox.out"),
    budget: { maxProcesses: 24 },
  }
  const result = await new Promise<Result>((resolve, reject) => {
    const child = spawn(launcher, [], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
    let stdout = ""
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()))
    child.on("error", reject)
    child.on("close", (code) => {
      let response: Record<string, unknown> | undefined
      try {
        const parsed: unknown = JSON.parse(stdout)
        if (typeof parsed === "object" && parsed !== null) response = parsed as Record<string, unknown>
      } catch {
        response = undefined
      }
      resolve({ code, response, stdout })
    })
    child.stdin.end(JSON.stringify(request))
  })
  const output = await readFile(join(input.project, "sandbox.out"), "utf8").catch(() => "")
  return { ...result, stdout: result.stdout + output }
}

describe.skipIf(!available)("windows runtime compatibility", () => {
  const setup = async () => {
    const project = await mkdtemp(join(tmpdir(), "openbots-runtime-project-"))
    await writeFile(join(project, "hello.ts"), 'const value: number = 41 + 1\nconsole.log(`TS_OK:${value}`)\nawait Bun.write("generated.txt", "GENERATED_OK")\n')
    await writeFile(join(project, "sample.test.ts"), 'import { expect, test } from "bun:test"\ntest("adds", () => expect(1 + 1).toBe(2))\n')
    return project
  }

  test("bun runs and reports its version inside the container", async () => {
    const project = await setup()
    try {
      const result = await run({ project, command: "bun --version", mode: "read-write" })
      expect(result.response?.status).toBe("ok")
      expect(result.response?.exitCode).toBe(0)
      expect(result.stdout).toMatch(/\d+\.\d+\.\d+/)
    } finally {
      await rm(project, { recursive: true, force: true })
    }
  }, 180_000)

  test("bun executes TypeScript and writes a generated file in a writable project", async () => {
    const project = await setup()
    try {
      const result = await run({ project, command: "bun run hello.ts", mode: "read-write" })
      expect(result.response?.exitCode).toBe(0)
      expect(result.stdout).toContain("TS_OK:42")
      expect(await readFile(join(project, "generated.txt"), "utf8")).toBe("GENERATED_OK")
    } finally {
      await rm(project, { recursive: true, force: true })
    }
  }, 180_000)

  test("bun test runs a unit test with caches redirected into the sandbox", async () => {
    const project = await setup()
    try {
      const result = await run({ project, command: "bun test", mode: "read-write" })
      expect(result.response?.exitCode).toBe(0)
      expect(result.stdout).toContain("1 pass")
      expect(result.stdout).not.toContain("Access is denied")
    } finally {
      await rm(project, { recursive: true, force: true })
    }
  }, 180_000)

  test("git reads and writes an existing repository", async () => {
    const project = await setup()
    try {
      // The repository is created on the host: git cannot create `.git` itself under the
      // AppContainer (recorded as a compatibility limit), but every operation inside an existing
      // repository must work, including the locks and renames a commit performs.
      execFileSync("git", ["init", "-q"], { cwd: project })
      const result = await run({
        project,
        command: "git status --short && git add . && git -c user.email=t@example.test -c user.name=T commit -qm init && git log --oneline && git diff --stat",
        mode: "read-write",
      })
      expect(result.response?.exitCode).toBe(0)
      expect(result.stdout).toContain("init")
    } finally {
      await rm(project, { recursive: true, force: true })
    }
  }, 240_000)

  test("a read-only project denies a write", async () => {
    const project = await setup()
    try {
      const result = await run({ project, command: "echo nope > blocked.txt", mode: "read-only" })
      expect(result.stdout.toLowerCase()).toContain("denied")
      expect(existsSync(join(project, "blocked.txt"))).toBe(false)
    } finally {
      await rm(project, { recursive: true, force: true })
    }
  }, 180_000)

  test("a file outside the project cannot be read", async () => {
    const project = await setup()
    const outside = await mkdtemp(join(tmpdir(), "openbots-outside-"))
    try {
      const marker = join(outside, "secret.txt")
      await writeFile(marker, "PROTECTED_MARKER")
      const result = await run({ project, command: `type ${marker}`, mode: "read-write" })
      expect(result.stdout.toLowerCase()).toContain("denied")
      expect(result.stdout).not.toContain("PROTECTED_MARKER")
    } finally {
      await rm(project, { recursive: true, force: true })
      await rm(outside, { recursive: true, force: true })
    }
  }, 180_000)

  test("an unapproved executable in its own directory is denied", async () => {
    const project = await setup()
    const outside = await mkdtemp(join(tmpdir(), "openbots-outside-"))
    try {
      const copy = join(outside, "stranger.exe")
      await writeFile(copy, "not a program")
      // Plan an approved command, then run the stranger: the denial must come from the OS, not from
      // the allowlist check that would have refused it before spawn.
      const result = await run({ project, command: `${copy}`, planCommand: "bun --version", mode: "read-write" })
      expect(result.response?.exitCode).not.toBe(0)
    } finally {
      await rm(project, { recursive: true, force: true })
      await rm(outside, { recursive: true, force: true })
    }
  }, 180_000)
})

describe.skipIf(!windows)("runtime install policy", () => {
  const install = (directory: string, name: string) => {
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, name), "")
  }

  test("prefers a per-user install over a machine-wide one", () => {
    const root = mkdtempSync(join(tmpdir(), "openbots-install-"))
    try {
      const perUser = join(root, "openbots", "runtimes", "node")
      install(perUser, "node.exe")
      install(join(root, "ProgramFiles", "nodejs"), "node.exe")
      const found = Runtime.locate({
        LOCALAPPDATA: root,
        ProgramFiles: join(root, "ProgramFiles"),
        PATH: join(root, "ProgramFiles", "nodejs"),
        SystemRoot: join(root, "Windows"),
      })
      expect(found.get("node")).toBe(join(perUser, "node.exe"))
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("refuses a machine-wide install with an actionable message", () => {
    const root = mkdtempSync(join(tmpdir(), "openbots-install-"))
    try {
      install(join(root, "ProgramFiles", "nodejs"), "node.exe")
      const plan = Runtime.plan({
        command: "node --version",
        projectDirectory: root,
        tempDirectory: join(root, "temp"),
        host: {
          LOCALAPPDATA: join(root, "local"),
          ProgramFiles: join(root, "ProgramFiles"),
          PATH: join(root, "ProgramFiles", "nodejs"),
          SystemRoot: join(root, "Windows"),
        },
      })
      expect(plan.effect).toBe("refuse")
      if (plan.effect !== "refuse") return
      expect(plan.reason).toBe("runtime_install_protected")
      expect(plan.message).toContain("node")
      expect(plan.message).toContain("runtimes")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("an unusable implied runtime does not refuse an unrelated command", () => {
    const root = mkdtempSync(join(tmpdir(), "openbots-install-"))
    try {
      const project = join(root, "project")
      mkdirSync(join(project, "node_modules"), { recursive: true })
      install(join(root, ".bun", "bin"), "bun.exe")
      install(join(root, "ProgramFiles", "nodejs"), "node.exe")
      const plan = Runtime.plan({
        command: "bun --version",
        projectDirectory: project,
        tempDirectory: join(root, "temp"),
        host: {
          USERPROFILE: root,
          LOCALAPPDATA: join(root, "local"),
          ProgramFiles: join(root, "ProgramFiles"),
          PATH: "",
          SystemRoot: join(root, "Windows"),
        },
      })
      expect(plan.effect).toBe("allow")
      if (plan.effect !== "allow") return
      expect(plan.runtimes).toEqual(["bun"])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("treats cmd's & as a command separator", () => {
    expect(Runtime.select("echo hi & git init", tmpdir()).required).toContain("git")
  })
})

describe.skipIf(!windows)("runtime install protection", () => {
  test("refuses a toolchain installed directly under a volume root", () => {
    // C:\Python314 is created by a machine-wide installer: the directory belongs to an
    // administrator, so the AppContainer grant cannot be written and the child would start without
    // its DLLs. It is refused by name instead.
    expect(Runtime.WindowsRuntime.grantable("C:/Python314/python.exe")).toBe(false)
  })

  test("allows a toolchain installed in the per-user runtime directory", () => {
    expect(Runtime.WindowsRuntime.grantable("C:/Users/someone/AppData/Local/openbots/runtimes/python/python.exe")).toBe(true)
  })
})

describe.skipIf(!available)("python confinement", () => {
  const python = join(process.env.LOCALAPPDATA ?? "", "openbots", "runtimes", "python", "python.exe")
  test.skipIf(!existsSync(python))(
    "runs a script from the per-user runtime directory and writes into the project",
    async () => {
      const project = await mkdtemp(join(tmpdir(), "openbots-python-"))
      const temp = join(project, ".sandbox-temp")
      await mkdir(temp, { recursive: true })
      const request = {
        protocolVersion: 2,
        executionId: "python_test",
        projectId: "python_test",
        executable: python,
        arguments: ["-c", "import sys;open('py.txt','w').write(sys.version.split()[0]);print('PY_OK')"],
        workingDirectory: project,
        tempDirectory: temp,
        // The production shape: the runtime directory is an authorized read-only root, not a PATH entry.
        filesystemRoots: [
          { path: project, mode: "read-write" },
          { path: join(process.env.LOCALAPPDATA ?? "", "openbots", "runtimes", "python"), mode: "read-only" },
        ],
        pathDirectories: [join(process.env.LOCALAPPDATA ?? "", "openbots", "runtimes", "python")],
        environment: {},
        timeoutMs: 240_000,
        outputRoot: project,
        outputFile: join(project, "sandbox.out"),
        budget: { maxProcesses: 24 },
      }
      const result = await new Promise<{ readonly response: Record<string, unknown> | undefined; readonly stdout: string }>(
        (resolve, reject) => {
          const child = spawn(launcher, [], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
          let stdout = ""
          child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()))
          child.on("error", reject)
          child.on("close", () => {
            let response: Record<string, unknown> | undefined
            try {
              const parsed: unknown = JSON.parse(stdout)
              if (typeof parsed === "object" && parsed !== null) response = parsed as Record<string, unknown>
            } catch {
              response = undefined
            }
            resolve({ response, stdout })
          })
          child.stdin.end(JSON.stringify(request))
        },
      )
      const output = await readFile(join(project, "sandbox.out"), "utf8").catch(() => "")
      try {
        expect(result.response?.status).toBe("ok")
        expect(result.response?.exitCode).toBe(0)
        expect(result.stdout + output).toContain("PY_OK")
        expect(await readFile(join(project, "py.txt"), "utf8")).toMatch(/^3\.\d+\.\d+$/)
      } finally {
        await rm(project, { recursive: true, force: true })
      }
    },
    300_000,
  )
})

describe.skipIf(!windows)("python discovery and virtual environments", () => {
  const interpreter = (directory: string) => {
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, "python.exe"), "")
    return join(directory, "python.exe")
  }

  test("reads the base interpreter recorded by pyvenv.cfg", () => {
    const root = mkdtempSync(join(tmpdir(), "openbots-venv-config-"))
    try {
      const config = join(root, "pyvenv.cfg")
      writeFileSync(config, "home = C:/Users/someone/AppData/Local/openbots/runtimes/python\ninclude-system-site-packages = false\n")
      expect(Runtime.WindowsRuntime.venvHome(config)).toBe("C:/Users/someone/AppData/Local/openbots/runtimes/python")
      expect(Runtime.WindowsRuntime.venvHome(join(root, "missing.cfg"))).toBeUndefined()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("detects a project virtual environment and the interpreter it borrows", () => {
    const project = mkdtempSync(join(tmpdir(), "openbots-venv-project-"))
    try {
      const base = join(project, "base")
      interpreter(base)
      const venv = join(project, ".venv")
      interpreter(join(venv, "Scripts"))
      writeFileSync(join(venv, "pyvenv.cfg"), "home = " + base + "\n")
      const found = Runtime.WindowsRuntime.pythonVenv(project)
      expect(found?.executable).toBe(join(venv, "Scripts", "python.exe"))
      expect(found?.home).toBe(base)
      expect(Runtime.WindowsRuntime.pythonVenv(mkdtempSync(join(tmpdir(), "openbots-empty-")))).toBeUndefined()
    } finally {
      rmSync(project, { recursive: true, force: true })
    }
  })

  test("orders installed python versions newest first and ignores non-installs", () => {
    const root = mkdtempSync(join(tmpdir(), "openbots-versions-"))
    try {
      const local = join(root, "local")
      interpreter(join(local, "openbots", "runtimes", "python"))
      interpreter(join(local, "openbots", "runtimes", "python3.12"))
      interpreter(join(local, "Programs", "Python", "Python313"))
      // A directory without python.exe is not an installation.
      mkdirSync(join(local, "Programs", "Python", "Python314", "Lib"), { recursive: true })
      expect(Runtime.WindowsRuntime.pythonCandidates({ LOCALAPPDATA: local })).toEqual([
        join(local, "Programs", "Python", "Python313", "python.exe"),
        join(local, "openbots", "runtimes", "python3.12", "python.exe"),
        join(local, "openbots", "runtimes", "python", "python.exe"),
      ])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("grants a venv's base installation read-only and points the child at the environment", () => {
    const root = mkdtempSync(join(tmpdir(), "openbots-venv-plan-"))
    try {
      const local = join(root, "local")
      const project = join(root, "project")
      mkdirSync(project, { recursive: true })
      const base = join(local, "openbots", "runtimes", "python")
      interpreter(base)
      const venv = join(project, ".venv")
      interpreter(join(venv, "Scripts"))
      writeFileSync(join(venv, "pyvenv.cfg"), "home = " + base + "\n")
      const plan = Runtime.plan({
        command: 'python -c "print(1)"',
        projectDirectory: project,
        tempDirectory: join(root, "temp"),
        host: { LOCALAPPDATA: local, USERPROFILE: root, PATH: "", SystemRoot: join(root, "Windows") },
      })
      expect(plan.effect).toBe("allow")
      if (plan.effect !== "allow") return
      expect(plan.grants).toContainEqual({ path: base, mode: "read-only" })
      expect(plan.environment.VIRTUAL_ENV).toBe(venv)
      expect(plan.pathDirectories).toContain(join(venv, "Scripts"))
      expect(plan.environment.PYTHONNOUSERSITE).toBe("1")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("refuses a venv created from an interpreter the sandbox cannot be granted", () => {
    const root = mkdtempSync(join(tmpdir(), "openbots-venv-protected-"))
    try {
      const programFiles = join(root, "ProgramFiles")
      const project = join(root, "project")
      mkdirSync(project, { recursive: true })
      const base = join(programFiles, "Python313")
      interpreter(base)
      const venv = join(project, ".venv")
      interpreter(join(venv, "Scripts"))
      writeFileSync(join(venv, "pyvenv.cfg"), "home = " + base + "\n")
      const plan = Runtime.plan({
        command: 'python -c "print(1)"',
        projectDirectory: project,
        tempDirectory: join(root, "temp"),
        host: {
          LOCALAPPDATA: join(root, "local"),
          USERPROFILE: root,
          ProgramFiles: programFiles,
          PATH: "",
          SystemRoot: join(root, "Windows"),
        },
      })
      expect(plan.effect).toBe("refuse")
      if (plan.effect !== "refuse") return
      expect(plan.reason).toBe("venv_base_protected")
      expect(plan.message).toContain("runtimes")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe.skipIf(!windows)("npm loader resolution", () => {
  test("sets symlink-preserving resolution for npm and npx, not for node", () => {
    // An AppContainer has no ACE on the volume root, and Node canonicalises a module path from
    // that root. Preserving symlinks keeps resolution inside the granted tree.
    for (const name of ["npm", "npx"] as const) {
      const requirement = Runtime.WindowsRuntime.requirements(name, "C:/node/npm.cmd", "C:/temp/exec")
      expect(requirement.variables.NODE_OPTIONS).toBe("--preserve-symlinks-main --preserve-symlinks")
    }
    const node = Runtime.WindowsRuntime.requirements("node", "C:/node/node.exe", "C:/temp/exec")
    expect(node.variables.NODE_OPTIONS).toBeUndefined()
  })

  test("keeps the cache inside the execution temp tree", () => {
    const temp = join("C:", "temp", "exec")
    const requirement = Runtime.WindowsRuntime.requirements("npm", "C:/node/npm.cmd", temp)
    expect(requirement.variables.npm_config_cache).toBe(join(temp, "cache", "npm"))
  })

  test("keeps a user's Node options and drops the ones that load code", () => {
    expect(
      Runtime.WindowsRuntime.nodeOptions({
        host: "--max-old-space-size=4096 --require C:/outside/preload.js --enable-source-maps",
        required: "--preserve-symlinks-main --preserve-symlinks",
        command: "npm run build",
      }),
    ).toBe("--max-old-space-size=4096 --enable-source-maps --preserve-symlinks-main --preserve-symlinks")
  })

  test("recognizes the test runner when the command names a full, quoted path", () => {
    // The shell quotes the resolved executable, so a pattern anchored on the bare name misses it and
    // the runner then deadlocks in the container without the workaround.
    for (const command of [
      '"C:\\Program Files\\nodejs\\node.exe" --test',
      '"C:\\Users\\me\\AppData\\Roaming\\npm\\npm.cmd" run test',
      '"C:\\Users\\me\\AppData\\Roaming\\npm\\npm.cmd" run test:unit',
    ])
      expect(Runtime.WindowsRuntime.nodeOptions({ command }) ?? "").toContain("--test-isolation=none")
    for (const command of [
      '"C:\\Users\\me\\AppData\\Roaming\\npm\\npm.cmd" run build',
      '"C:\\Program Files\\nodejs\\node.exe" script.js',
    ])
      expect(Runtime.WindowsRuntime.nodeOptions({ command }) ?? "").not.toContain("--test-isolation=none")
  })

  test("scopes the test-runner isolation to a command that starts Node's test runner", () => {
    for (const command of ["npm test", "npm run test", "node --test", "node --test test/unit"]) {
      expect(Runtime.WindowsRuntime.nodeOptions({ command }) ?? "").toContain("--test-isolation=none")
    }
    for (const command of ["npm run build", "npm install", "node script.js", "npx tsc"]) {
      expect(Runtime.WindowsRuntime.nodeOptions({ command }) ?? "").not.toContain("--test-isolation=none")
    }
  })
})
