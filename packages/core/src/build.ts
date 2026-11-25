/**
 * Project detection for built-in build and test verification.
 *
 * This module is pure. It reads only the file evidence the caller collected, and never executes a
 * command, reads another file, or touches the network, so a plan can be shown, reviewed and tested
 * without running anything. The caller resolves the plan against the workspace and runs it through the
 * authorized shell runtime.
 *
 * Commands are only produced from configuration that declares them. A project whose evidence is
 * contradictory (two lockfiles) or silent (no scripts) yields a note instead of a guessed command.
 */

import { Result } from "effect"

/** Project technologies this verifier knows how to plan. */
export type Stack =
  | "maven"
  | "gradle"
  | "bun"
  | "npm"
  | "pnpm"
  | "yarn"
  | "python"
  | "dotnet"
  | "flutter"
  | "rust"
  | "go"

export type Platform = "win32" | "darwin" | "linux"

/** Wrapper programs a project may ship, per stack, in the order this feature prefers them per platform. */
export const wrappers = {
  maven: { posix: "mvnw", win32: ["mvnw.cmd", "mvnw.bat"] },
  gradle: { posix: "gradlew", win32: ["gradlew.bat", "gradlew.cmd"] },
} as const

type WrapperStack = keyof typeof wrappers

/**
 * Whether a file name belongs to a wrapper family. Collection matches the family rather than a fixed
 * list, so a wrapper this platform cannot run is still seen and reported instead of being omitted and
 * silently replaced by a PATH toolchain.
 */
export const isWrapper = (name: string) => /^(mvnw|gradlew)(\.|$)/.test(name)

/** A declared command, expressed relative to the workspace root so a plan is platform-independent. */
export interface Command {
  readonly argv: ReadonlyArray<string>
  /** Workspace-relative POSIX directory the command runs in. */
  readonly cwd: string
  /** The build lifecycle already runs the project's tests, so running them again would duplicate work. */
  readonly coversTests: boolean
}

/**
 * A narrower run of the same lifecycle, for a change that only touches part of a project.
 *
 * Both lists are project-declared names, never arbitrary arguments: a token that is not a plain
 * module path or test selector is dropped and reported, so a caller cannot turn targeting into
 * command injection.
 */
export interface Targets {
  /** Maven module paths (`service-api`) or Gradle subproject paths (`app`). */
  readonly modules?: readonly string[]
  /** Maven `-Dtest` selectors (`ProfileTest`) or Gradle `--tests` patterns (`*ProfileTest`). */
  readonly tests?: readonly string[]
}

export interface Plan {
  readonly stack: Stack
  /** Workspace-relative POSIX directory owning this project or module root; `.` for the workspace root. */
  readonly root: string
  /** A framework the manifest declares, so a caller can report what the plan actually covers. */
  readonly framework?: "spring-boot"
  /** Executable this plan needs, for example `mvnw.cmd`, `bun`, or `cargo`. */
  readonly executable: string
  /** The executable ships inside the workspace, so it is present whenever its wrapper file is. */
  readonly wrapper: boolean
  readonly build?: Command
  readonly test?: Command
  /** The evidence that produced the plan, and why a command is absent. */
  readonly notes: ReadonlyArray<string>
}

/** Files the caller inspected: the paths it listed, and the contents it chose to read. */
export interface Workspace {
  readonly paths: ReadonlyArray<string>
  readonly contents: Readonly<Record<string, string>>
}

export interface Input {
  readonly workspace: Workspace
  readonly platform: Platform
  /** Executables the caller confirmed on PATH. Omit when it could not tell, and nothing is reported missing. */
  readonly executables?: ReadonlySet<string>
  /**
   * Whether the workspace evidence was collected completely. A caller must never report a verified
   * build from a detection whose evidence was only partially read.
   */
  readonly complete: boolean
  /** Restricts the planned lifecycle to named modules or test classes. Omitted plans the whole project. */
  readonly targets?: Targets
}

export interface Detection {
  readonly plans: ReadonlyArray<Plan>
  /** Toolchains a plan needs that the caller could not find. */
  readonly missing: ReadonlyArray<{ readonly stack: Stack; readonly executable: string }>
  /** Evidence that prevented a command, phrased for the person who will run it. */
  readonly ambiguous: ReadonlyArray<string>
  /** Mirrors the collection's completeness, so no caller has to re-derive it from the plan shape. */
  readonly complete: boolean
}

type Found = { readonly plans: ReadonlyArray<Plan>; readonly ambiguous: ReadonlyArray<string> }

type Manifest = { readonly scripts?: Readonly<Record<string, unknown>>; readonly packageManager?: unknown }

const empty: Found = { plans: [], ambiguous: [] }

const ignored = new Set(["node_modules", "target", "build", "dist", ".git", "bin", "obj", ".gradle", ".venv"])

export function detect(input: Input): Detection {
  const found = [
    maven(input),
    gradle(input),
    node(input),
    python(input),
    dotnet(input),
    flutter(input),
    rust(input),
    go(input),
  ]
  const plans = found.flatMap((entry) => entry.plans)
  const ambiguous = found.flatMap((entry) => entry.ambiguous)

  return {
    plans,
    missing: missing(plans, input.executables),
    // No plan over complete evidence means the project declares no build. Over incomplete evidence it
    // means the walk never reached the manifest, which must not read as "nothing to build".
    ambiguous:
      input.complete || plans.length > 0
        ? ambiguous
        : [...ambiguous, "Project evidence was only partially collected, so no build or test command was planned."],
    complete: input.complete,
  }
}

/** One entry per executable a plan needs, so two modules sharing a toolchain report it once. */
function missing(plans: ReadonlyArray<Plan>, executables: ReadonlySet<string> | undefined) {
  if (executables === undefined) return []

  const reported = new Set<string>()
  return plans.flatMap((plan) => {
    if (plan.wrapper || executables.has(plan.executable) || reported.has(plan.executable)) return []
    reported.add(plan.executable)

    return [{ stack: plan.stack, executable: plan.executable }]
  })
}

function maven(input: Input): Found {
  const entries = roots(input.workspace, (path) => basename(path) === "pom.xml").map((root) => {
    const found = wrapper(input.workspace, input.platform, root, "maven")
    const blocked = found.unsupported.length > 0
    // A wrapper the project ships but this platform cannot run blocks the plan. A project that ships no
    // wrapper at all still plans the PATH toolchain, which is the only case a fallback is honest.
    const planned = found.executable ?? (blocked ? undefined : "mvn")
    const pom = read(input.workspace, at(root, "pom.xml"))
    const modules = modulesOf(pom)
    const selection = selectionOf(input.targets)

    return {
      plan: {
        stack: "maven",
        root: cwd(root),
        ...(pom?.includes("spring-boot") === true ? { framework: "spring-boot" as const } : {}),
        executable: planned ?? found.unsupported[0] ?? "mvn",
        wrapper: found.executable !== undefined || blocked,
        ...(planned === undefined ? {} : mavenCommands(planned, cwd(root), selection)),
        notes: [
          ...(found.executable === undefined ? [] : [wrapperNote("mvnw")]),
          ...(pom?.includes("spring-boot") === true
            ? ["The pom declares Spring Boot, so `verify` runs its application-context tests."]
            : []),
          ...(modules.length === 0 ? [] : [`The root lifecycle builds all ${modules.length} declared modules.`]),
          ...targetNotes(selection),
        ],
      } satisfies Plan,
      ambiguous: [...found.unsupported.map((name) => unsupportedNote(root, name)), ...selection.dropped],
    }
  })

  return { plans: entries.map((entry) => entry.plan), ambiguous: entries.flatMap((entry) => entry.ambiguous) }
}

/**
 * Maven's targeted lifecycles.
 *
 * A test selector needs a compile that skips tests, or `verify` would run the whole suite anyway and
 * the targeted test would be reported twice. A module list keeps `-am`, so the modules the selection
 * depends on are built rather than resolved from a stale local repository.
 */
function mavenCommands(
  executable: string,
  cwd: string,
  selection: ReturnType<typeof selectionOf>,
): { readonly build: Command; readonly test?: Command } {
  const scope = selection.modules.length === 0 ? [] : ["-pl", selection.modules.join(","), "-am"]
  if (selection.tests.length === 0)
    return { build: { argv: [executable, "-B", "verify", ...scope], cwd, coversTests: true } }

  return {
    build: { argv: [executable, "-B", "-DskipTests", "compile", ...scope], cwd, coversTests: false },
    test: { argv: [executable, "-B", "test", `-Dtest=${selection.tests.join(",")}`, ...scope], cwd, coversTests: false },
  }
}

function gradle(input: Input): Found {
  const entries = roots(input.workspace, (path) => /^build\.gradle(\.kts)?$/.test(basename(path))).map((root) => {
    const found = wrapper(input.workspace, input.platform, root, "gradle")
    const blocked = found.unsupported.length > 0
    const planned = found.executable ?? (blocked ? undefined : "gradle")
    const settings =
      read(input.workspace, at(root, "settings.gradle")) ?? read(input.workspace, at(root, "settings.gradle.kts"))
    const included = settings === undefined ? 0 : [...settings.matchAll(/^\s*include\b/gm)].length
    const selection = selectionOf(input.targets)

    return {
      plan: {
        stack: "gradle",
        root: cwd(root),
        executable: planned ?? found.unsupported[0] ?? "gradle",
        wrapper: found.executable !== undefined || blocked,
        ...(planned === undefined ? {} : gradleCommands(planned, cwd(root), selection)),
        notes: [
          ...(found.executable === undefined ? [] : [wrapperNote("gradlew")]),
          ...(included === 0 ? [] : [`The settings include ${included} subproject declaration(s).`]),
          ...targetNotes(selection),
        ],
      } satisfies Plan,
      ambiguous: [...found.unsupported.map((name) => unsupportedNote(root, name)), ...selection.dropped],
    }
  })

  return { plans: entries.map((entry) => entry.plan), ambiguous: entries.flatMap((entry) => entry.ambiguous) }
}

/**
 * Gradle's targeted lifecycles, expressed as task paths and test filters.
 *
 * A subproject is addressed by the task path its settings declare, and a test filter needs `test`
 * rather than `build`, because `build` would run the full suite the filter was meant to narrow.
 */
function gradleCommands(
  executable: string,
  cwd: string,
  selection: ReturnType<typeof selectionOf>,
): { readonly build: Command; readonly test?: Command } {
  const scope = selection.modules.map((module) => `:${module}:build`)
  if (selection.tests.length === 0)
    return { build: { argv: [executable, scope.length === 0 ? "build" : "assemble", ...scope], cwd, coversTests: scope.length === 0 } }

  return {
    build: { argv: [executable, "assemble", ...scope], cwd, coversTests: false },
    test: {
      argv: [executable, "test", ...selection.tests.flatMap((test) => ["--tests", test]), ...scope],
      cwd,
      coversTests: false,
    },
  }
}

const managers = [
  { stack: "bun", locks: ["bun.lockb", "bun.lock"] },
  { stack: "pnpm", locks: ["pnpm-lock.yaml"] },
  { stack: "yarn", locks: ["yarn.lock"] },
  { stack: "npm", locks: ["package-lock.json"] },
] as const

function node(input: Input): Found {
  const entries = roots(input.workspace, (path) => basename(path) === "package.json").map((root) =>
    nodePlan(input, root),
  )

  return { plans: entries.flatMap((entry) => entry.plans), ambiguous: entries.flatMap((entry) => entry.ambiguous) }
}

function nodePlan(input: Input, root: string): Found {
  const workspace = input.workspace
  const path = at(root, "package.json")
  const manifest = parseManifest(read(workspace, path))

  if (manifest === undefined) {
    const reason = `${path} could not be read as JSON, so its scripts are not planned.`
    return { plans: [], ambiguous: [reason] }
  }

  const declared = managerOf(manifest)
  const locked = managers.filter((manager) => manager.locks.some((lock) => has(workspace, at(root, lock))))
  const stack = declared ?? (locked.length === 1 ? locked[0].stack : undefined)

  if (stack === undefined) {
    const reason =
      locked.length > 1
        ? `${label(root)} declares ${locked.length} package managers (${locked.map((manager) => manager.stack).join(", ")}); the commands are not guessed.`
        : `${path} declares no package manager and no lockfile records one; the commands are not guessed.`

    return { plans: [], ambiguous: [reason] }
  }

  const named = (name: string) => typeof manifest.scripts?.[name] === "string"
  const command = (name: string): Command => ({ argv: [stack, "run", name], cwd: cwd(root), coversTests: false })

  return {
    plans: [
      {
        stack,
        root: cwd(root),
        executable: stack,
        wrapper: false,
        ...(named("build") ? { build: command("build") } : {}),
        ...(named("test") ? { test: command("test") } : {}),
        notes: [
          declared === undefined
            ? `${locked[0].stack} is selected by its lockfile.`
            : `${path} declares the ${declared} package manager.`,
          ...(named("build") ? [] : [`${path} declares no build script.`]),
          ...(named("test") ? [] : [`${path} declares no test script.`]),
        ],
      },
    ],
    ambiguous: [],
  }
}

const pythonMarkers = new Set(["pyproject.toml", "setup.py", "setup.cfg", "pytest.ini", "tox.ini", "requirements.txt"])

function python(input: Input): Found {
  const workspace = input.workspace
  const plans = roots(workspace, (path) => pythonMarkers.has(basename(path))).map((root) => {
    const files = [...pythonMarkers].map((name) => read(workspace, at(root, name)))
    const configured = files.some((content) => content?.includes("pytest") === true)
    const packaged = (read(workspace, at(root, "pyproject.toml")) ?? "").includes("[build-system]")

    return {
      stack: "python",
      root: cwd(root),
      executable: "python",
      wrapper: false,
      ...(packaged ? { build: { argv: ["python", "-m", "build"], cwd: cwd(root), coversTests: false } } : {}),
      ...(configured ? { test: { argv: ["python", "-m", "pytest"], cwd: cwd(root), coversTests: false } } : {}),
      notes: [
        ...(packaged ? [] : ["No [build-system] table declares how this project is built."]),
        ...(configured
          ? ["pytest is configured in this project."]
          : ["No pytest configuration was found; the tests are not planned."]),
      ],
    } satisfies Plan
  })

  return { ...empty, plans }
}

function dotnet(input: Input): Found {
  const workspace = input.workspace
  const plans = roots(workspace, (path) => /\.(sln|csproj)$/i.test(path)).map((root) => {
    const inRoot = workspace.paths.filter((path) => directory(path) === root)
    const target = inRoot.find((path) => path.toLowerCase().endsWith(".sln")) ?? inRoot.find((path) => path.toLowerCase().endsWith(".csproj"))
    const test = workspace.paths.some(
      (path) =>
        under(root, path) &&
        path.toLowerCase().endsWith(".csproj") &&
        (/tests?\.csproj$/i.test(path) || (read(workspace, path) ?? "").includes("Microsoft.NET.Test.Sdk")),
    )
    const name = target === undefined ? undefined : basename(target)

    return {
      stack: "dotnet",
      root: cwd(root),
      executable: "dotnet",
      wrapper: false,
      ...(name === undefined ? {} : { build: { argv: ["dotnet", "build", name], cwd: cwd(root), coversTests: false } }),
      ...(name === undefined || !test
        ? {}
        : { test: { argv: ["dotnet", "test", name], cwd: cwd(root), coversTests: false } }),
      notes: [
        ...(name === undefined ? ["No solution or project file names a build target."] : []),
        ...(test ? ["A test project is present."] : ["No test project was found; the tests are not planned."]),
      ],
    } satisfies Plan
  })

  return { ...empty, plans }
}

function flutter(input: Input): Found {
  const plans = roots(input.workspace, (path) => basename(path) === "pubspec.yaml").map(
    (root) =>
      ({
        stack: "flutter",
        root: cwd(root),
        executable: "flutter",
        wrapper: false,
        test: { argv: ["flutter", "test"], cwd: cwd(root), coversTests: false },
        // `flutter build` needs a target platform, and the manifest declares none.
        notes: ["flutter build needs an explicit target, so only the tests are planned."],
      }) satisfies Plan,
  )

  return { ...empty, plans }
}

function go(input: Input): Found {
  const plans = roots(input.workspace, (path) => basename(path) === "go.mod").map(
    (root) =>
      ({
        stack: "go",
        root: cwd(root),
        executable: "go",
        wrapper: false,
        // `./...` covers every package below the module root, which is what a module directory
        // declares; a nested module has its own go.mod and gets its own plan.
        build: { argv: ["go", "build", "./..."], cwd: cwd(root), coversTests: false },
        test: { argv: ["go", "test", "./..."], cwd: cwd(root), coversTests: false },
        notes: ["The go.mod module declares its packages."],
      }) satisfies Plan,
  )

  return { ...empty, plans }
}

function rust(input: Input): Found {
  const workspace = input.workspace
  const plans = roots(workspace, (path) => basename(path) === "Cargo.toml").map((root) => {
    const declaration = (read(workspace, at(root, "Cargo.toml")) ?? "").includes("[workspace]")
    const scope = declaration ? ["--workspace"] : []

    return {
      stack: "rust",
      root: cwd(root),
      executable: "cargo",
      wrapper: false,
      build: { argv: ["cargo", "build", ...scope], cwd: cwd(root), coversTests: false },
      test: { argv: ["cargo", "test", ...scope], cwd: cwd(root), coversTests: false },
      notes: [declaration ? "The manifest declares a Cargo workspace." : "Cargo builds and tests this package."],
    } satisfies Plan
  })

  return { ...empty, plans }
}

/**
 * The directories that own a project, given the files that mark one. A manifest inside another
 * project's directory belongs to that project's build, not to a second plan.
 */
function roots(workspace: Workspace, marker: (path: string) => boolean) {
  const directories = [...new Set(workspace.paths.filter((path) => !skipped(path)).filter(marker).map(directory))]
  return directories
    .filter((root) => !directories.some((other) => other !== root && ancestor(other, root)))
    .toSorted((left, right) => (left < right ? -1 : left > right ? 1 : 0))
}

/** Generated output and dependency trees never mark a project root. */
function skipped(path: string) {
  return path.split("/").some((segment) => ignored.has(segment))
}

const ancestor = (parent: string, child: string) => (parent === "" ? child !== "" : child.startsWith(`${parent}/`))

const under = (root: string, path: string) => (root === "" ? true : path.startsWith(`${root}/`))

/**
 * The wrapper program this platform runs for `root`, plus any family member it cannot run. Maven ships
 * `mvnw.cmd` on Windows while Gradle ships `gradlew.bat`, so each build tool names its own suffixes;
 * the table above is the only list, and collection sees the whole family so neither side can drift.
 */
function wrapper(workspace: Workspace, platform: Platform, root: string, stack: WrapperStack) {
  const names: ReadonlyArray<string> = platform === "win32" ? wrappers[stack].win32 : [wrappers[stack].posix]
  const found = names.find((name) => has(workspace, at(root, name)))
  if (found !== undefined) return { executable: platform === "win32" ? found : `./${found}`, unsupported: [] }

  // A wrapper the project ships but this platform cannot run is reported, never treated as absent: the
  // project asked for its own toolchain, so substituting a PATH one would change what it declared.
  return {
    executable: undefined,
    unsupported: workspace.paths.filter((path) => directory(path) === root && isWrapper(basename(path))),
  }
}

const wrapperNote = (name: string) =>
  `The project ships the ${name} wrapper, so the build uses it instead of a PATH toolchain.`

const unsupportedNote = (root: string, name: string) =>
  `${label(root)} ships ${name}, a project wrapper this platform cannot run, so the build is not switched to a PATH toolchain.`

const at = (root: string, name: string) => (root === "" ? name : `${root}/${name}`)

const cwd = (root: string) => (root === "" ? "." : root)

const label = (root: string) => (root === "" ? "The workspace root" : root)

const basename = (path: string) => path.slice(path.lastIndexOf("/") + 1)

const directory = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "")

const has = (workspace: Workspace, path: string) => workspace.paths.includes(path)

const read = (workspace: Workspace, path: string) => workspace.contents[path]

/**
 * The usable module paths and test selectors, plus what was refused.
 *
 * A selector is a project name, so anything that could be read as a flag, an option value or a
 * path traversal is dropped and reported instead of being passed to the build. The build never sees
 * an argument the project did not declare.
 */
function selectionOf(targets: Targets | undefined) {
  const usable = (value: string) => /^[A-Za-z0-9._*][A-Za-z0-9._:*-]*$/.test(value)
  const refused = (value: string) =>
    `The target ${JSON.stringify(value)} is not a plain module or test selector, so it was not planned.`
  const split = (values: readonly string[] | undefined) => (values ?? []).map((value) => value.trim())
  const modules = split(targets?.modules)
  const tests = split(targets?.tests)

  return {
    modules: modules.filter(usable),
    tests: tests.filter(usable),
    dropped: [...modules, ...tests].filter((value) => !usable(value)).map(refused),
  }
}

const targetNotes = (selection: ReturnType<typeof selectionOf>) => [
  ...(selection.modules.length === 0 ? [] : [`The plan is narrowed to ${selection.modules.length} module(s).`]),
  ...(selection.tests.length === 0 ? [] : [`The plan is narrowed to ${selection.tests.length} test selector(s).`]),
]

function modulesOf(pom: string | undefined) {
  return pom === undefined ? [] : [...pom.matchAll(/<module>\s*([^<]+?)\s*<\/module>/g)].map((match) => match[1])
}

function managerOf(manifest: Manifest): Stack | undefined {
  if (typeof manifest.packageManager !== "string") return undefined
  const name = manifest.packageManager.split("@")[0]

  return managers.find((manager) => manager.stack === name)?.stack
}

function parseManifest(manifest: string | undefined): Manifest | undefined {
  if (manifest === undefined) return undefined
  const parsed = Result.try({
    try: () => JSON.parse(manifest) as Manifest,
    catch: () => undefined,
  })

  return Result.isSuccess(parsed) ? parsed.success : undefined
}
