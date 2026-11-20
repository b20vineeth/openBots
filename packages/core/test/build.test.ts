import { describe, expect, test } from "bun:test"
import { fileURLToPath } from "node:url"
import { detect, type Platform, type Workspace } from "../src/build.js"

const workspace = (files: Record<string, string>): Workspace => ({
  paths: Object.keys(files).toSorted(),
  contents: files,
})

const at = (
  files: Record<string, string>,
  platform: Platform = "linux",
  executables?: ReadonlyArray<string>,
) =>
  detect({
    workspace: workspace(files),
    platform,
    complete: true,
    ...(executables === undefined ? {} : { executables: new Set(executables) }),
  })

const manifest = (scripts: Record<string, string>, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ name: "example", ...extra, scripts })

describe("platform wrappers", () => {
  test("uses the Windows wrapper and the POSIX wrapper for the same project", () => {
    const files = { "pom.xml": "<project/>", mvnw: "", "mvnw.cmd": "" }

    expect(at(files, "win32").plans[0]?.build?.argv[0]).toBe("mvnw.cmd")
    expect(at(files, "darwin").plans[0]?.build?.argv[0]).toBe("./mvnw")
    expect(at(files, "linux").plans[0]?.build?.argv[0]).toBe("./mvnw")
  })

  test("falls back to the PATH toolchain when the project ships no wrapper", () => {
    const files = { "pom.xml": "<project/>" }

    expect(at(files, "win32").plans[0]?.build?.argv[0]).toBe("mvn")
    expect(at(files, "darwin", ["mvn"]).missing).toEqual([])
  })

  test("uses the Gradle Windows wrapper and keeps the build lifecycle", () => {
    const files = { "build.gradle": "", "gradlew.bat": "", gradlew: "" }
    const plan = at(files, "win32").plans[0]

    expect(plan?.build?.argv).toEqual(["gradlew.bat", "build"])
    expect(plan?.build?.coversTests).toBe(true)
  })

  test("keeps the working directory relative and POSIX on every platform", () => {
    const files = { "services/api/pom.xml": "<project/>", "services/api/mvnw": "", "services/api/mvnw.cmd": "" }

    for (const platform of ["win32", "darwin", "linux"] as const) {
      const plan = at(files, platform).plans[0]

      expect(plan?.root).toBe("services/api")
      expect(plan?.build?.cwd).toBe("services/api")
    }
  })

  test("resolves the root module to a dot instead of an empty path", () => {
    const plan = at({ "pom.xml": "<project/>" }, "linux").plans[0]

    expect(plan?.root).toBe(".")
    expect(plan?.build?.cwd).toBe(".")
  })

  test("runs the Maven `.bat` wrapper on Windows", () => {
    const files = { "pom.xml": "<project/>", "mvnw.bat": "" }

    expect(at(files, "win32").plans[0]?.build?.argv).toEqual(["mvnw.bat", "-B", "verify"])
  })

  test("runs the Gradle `.cmd` wrapper on Windows", () => {
    const files = { "build.gradle": "", "gradlew.cmd": "" }
    const detection = at(files, "win32")

    expect(detection.plans[0]?.build?.argv).toEqual(["gradlew.cmd", "build"])
    expect(detection.ambiguous).toEqual([])
  })

  test("reports a Windows wrapper on POSIX instead of falling back to the PATH toolchain", () => {
    const files = { "pom.xml": "<project/>", "mvnw.cmd": "" }

    for (const platform of ["darwin", "linux"] as const) {
      const detection = at(files, platform, ["mvn"])

      expect(detection.plans[0]?.build).toBeUndefined()
      // The plan names the project wrapper, so it is not reported as a missing toolchain either.
      expect(detection.plans[0]?.wrapper).toBe(true)
      expect(detection.missing).toEqual([])
      expect(detection.ambiguous.join(" ")).toContain("mvnw.cmd")
      expect(detection.ambiguous.join(" ")).toContain("cannot run")
    }
  })

  test("reports a POSIX wrapper on Windows instead of falling back to the PATH toolchain", () => {
    const detection = at({ "pom.xml": "<project/>", mvnw: "" }, "win32", ["mvn"])

    expect(detection.plans[0]?.build).toBeUndefined()
    expect(detection.ambiguous.join(" ")).toContain("mvnw")
  })

  test("accepts the wrapper family and rejects the name a platform cannot run", () => {
    const files = { "build.gradle": "", "gradlew.cmd": "", "gradlew.bat": "" }

    expect(at(files, "win32").plans[0]?.build?.argv).toEqual(["gradlew.bat", "build"])
    expect(at(files, "win32").ambiguous).toEqual([])
    expect(at(files, "linux").plans[0]?.build).toBeUndefined()
    expect(at(files, "linux").ambiguous.join(" ")).toContain("gradlew.bat")
  })
})

describe("multi-module projects", () => {
  test("plans the root build once and reports the declared modules", () => {
    const files = {
      "pom.xml": "<project><modules><module>svc</module><module>web</module></modules></project>",
      "svc/pom.xml": "<project/>",
      "web/pom.xml": "<project/>",
    }
    const detection = at(files, "linux")

    expect(detection.plans).toHaveLength(1)
    expect(detection.plans[0]?.root).toBe(".")
    expect(detection.plans[0]?.notes.join(" ")).toContain("2 declared modules")
  })

  test("treats a nested manifest as part of its parent project", () => {
    const detection = at({ "package.json": manifest({ build: "tsc" }), "bun.lockb": "", "packages/a/package.json": manifest({ build: "tsc" }) })

    expect(detection.plans).toHaveLength(1)
    expect(detection.plans[0]?.root).toBe(".")
  })

  test("ignores manifests inside dependency and output trees", () => {
    const files = { "node_modules/dep/package.json": manifest({ build: "tsc" }), "node_modules/dep/bun.lockb": "" }

    expect(at(files).plans).toEqual([])
  })
})

describe("mixed technology", () => {
  test("reports each technology at the workspace root", () => {
    const detection = at({ "pom.xml": "<project/>", "package.json": manifest({ test: "bun test" }), "bun.lockb": "" })

    expect(detection.plans.map((plan) => plan.stack)).toEqual(["maven", "bun"])
    expect(detection.ambiguous).toEqual([])
  })
})

describe("node", () => {
  test("uses the lockfile package manager and the declared scripts", () => {
    const plan = at({ "package.json": manifest({ build: "tsc -p .", test: "bun test" }), "bun.lockb": "" }).plans[0]

    expect(plan?.stack).toBe("bun")
    expect(plan?.build?.argv).toEqual(["bun", "run", "build"])
    expect(plan?.test?.argv).toEqual(["bun", "run", "test"])
    expect(plan?.build?.coversTests).toBe(false)
  })

  test("reads npm from its lockfile", () => {
    const plan = at({ "package.json": manifest({ build: "tsc" }), "package-lock.json": "" }).plans[0]

    expect(plan?.stack).toBe("npm")
    expect(plan?.executable).toBe("npm")
  })

  test("prefers the declared package manager over a stale lockfile", () => {
    const plan = at({
      "package.json": manifest({ build: "tsc" }, { packageManager: "pnpm@9.12.0" }),
      "bun.lockb": "",
    }).plans[0]

    expect(plan?.stack).toBe("pnpm")
    expect(plan?.build?.argv).toEqual(["pnpm", "run", "build"])
  })

  test("omits scripts the project does not declare", () => {
    const plan = at({ "package.json": manifest({}), "bun.lockb": "" }).plans[0]

    expect(plan?.build).toBeUndefined()
    expect(plan?.test).toBeUndefined()
    expect(plan?.notes.join(" ")).toContain("declares no build script")
  })

  test("refuses to choose between two package managers", () => {
    const detection = at({ "package.json": manifest({ build: "tsc" }), "bun.lockb": "", "package-lock.json": "" })

    expect(detection.plans).toEqual([])
    expect(detection.ambiguous.join(" ")).toContain("2 package managers")
  })

  test("refuses to guess a package manager with no evidence", () => {
    const detection = at({ "package.json": manifest({ build: "tsc" }) })

    expect(detection.plans).toEqual([])
    expect(detection.ambiguous.join(" ")).toContain("not guessed")
  })

  test("reports an unreadable manifest instead of a command", () => {
    const detection = at({ "package.json": "{", "bun.lockb": "" })

    expect(detection.plans).toEqual([])
    expect(detection.ambiguous.join(" ")).toContain("could not be read as JSON")
  })
})

describe("python", () => {
  test("plans the declared build backend and the configured test runner", () => {
    const files = {
      "pyproject.toml": ['[build-system]', 'requires = ["setuptools"]', '[tool.pytest.ini_options]', 'addopts = "-q"'].join("\n"),
    }
    const plan = at(files).plans[0]

    expect(plan?.build?.argv).toEqual(["python", "-m", "build"])
    expect(plan?.test?.argv).toEqual(["python", "-m", "pytest"])
  })

  test("does not invent commands when the project declares neither", () => {
    const plan = at({ "requirements.txt": "flask" }).plans[0]

    expect(plan?.build).toBeUndefined()
    expect(plan?.test).toBeUndefined()
    expect(plan?.notes.join(" ")).toContain("No pytest configuration")
  })
})

describe("dotnet", () => {
  test("builds and tests the solution when a test project exists", () => {
    const files = { "Checkout.sln": "", "tests/Checkout.Tests.csproj": "" }
    const plan = at(files).plans[0]

    expect(plan?.build?.argv).toEqual(["dotnet", "build", "Checkout.sln"])
    expect(plan?.test?.argv).toEqual(["dotnet", "test", "Checkout.sln"])
  })

  test("plans no test command without a test project", () => {
    const plan = at({ "Checkout.sln": "", "src/Checkout.csproj": "" }).plans[0]

    expect(plan?.test).toBeUndefined()
    expect(plan?.notes.join(" ")).toContain("No test project")
  })
})

describe("flutter and rust", () => {
  test("plans only the tests when the build target is undeclared", () => {
    const plan = at({ "pubspec.yaml": "name: app" }).plans[0]

    expect(plan?.build).toBeUndefined()
    expect(plan?.test?.argv).toEqual(["flutter", "test"])
    expect(plan?.notes.join(" ")).toContain("explicit target")
  })

  test("scopes cargo to the declared workspace", () => {
    const plan = at({ "Cargo.toml": "[workspace]\nmembers = []" }).plans[0]

    expect(plan?.build?.argv).toEqual(["cargo", "build", "--workspace"])
    expect(plan?.test?.argv).toEqual(["cargo", "test", "--workspace"])
  })
})

describe("go", () => {
  test("builds and tests the module's packages", () => {
    const plan = at({ "go.mod": "module example.com/app\n\ngo 1.22" }).plans[0]

    expect(plan?.stack).toBe("go")
    expect(plan?.build?.argv).toEqual(["go", "build", "./..."])
    expect(plan?.test?.argv).toEqual(["go", "test", "./..."])
  })

  test("keeps one plan for a module nested below another module", () => {
    const detection = at({ "go.mod": "module example.com/app", "tools/go.mod": "module example.com/tools" })

    // The shared root rule applies: a manifest inside another project's directory belongs to that
    // project, so the nested module is not planned a second time.
    expect(detection.plans.map((plan) => plan.root)).toEqual(["."])
  })
})

describe("toolchains", () => {
  test("reports a missing toolchain once for every module that needs it", () => {
    const files = { "a/package.json": manifest({ build: "tsc" }), "a/bun.lockb": "", "b/package.json": manifest({ build: "tsc" }), "b/bun.lockb": "" }
    const detection = at(files, "linux", ["node"])

    expect(detection.plans).toHaveLength(2)
    expect(detection.missing).toEqual([{ stack: "bun", executable: "bun" }])
  })

  test("reports nothing missing when the caller cannot tell what is installed", () => {
    const detection = at({ "pom.xml": "<project/>" })

    expect(detection.missing).toEqual([])
  })

  test("never reports a project wrapper as missing", () => {
    const detection = at({ "pom.xml": "<project/>", mvnw: "" }, "linux", [])

    expect(detection.missing).toEqual([])
  })
})

describe("empty workspace", () => {
  test("plans nothing and invents nothing", () => {
    const detection = at({})

    expect(detection.plans).toEqual([])
    expect(detection.missing).toEqual([])
    expect(detection.ambiguous).toEqual([])
    expect(detection.complete).toBe(true)
  })
})

describe("incomplete discovery", () => {
  test("propagates an incomplete collection instead of reporting nothing to build", () => {
    const detection = detect({ workspace: workspace({}), platform: "linux", complete: false })

    expect(detection.complete).toBe(false)
    expect(detection.plans).toEqual([])
    expect(detection.ambiguous.join(" ")).toContain("partially collected")
  })

  test("keeps reporting the plan it did find, and still marks the run incomplete", () => {
    const detection = detect({
      workspace: workspace({ "package.json": manifest({ test: "bun test" }), "bun.lockb": "" }),
      platform: "linux",
      complete: false,
    })

    expect(detection.plans).toHaveLength(1)
    expect(detection.complete).toBe(false)
  })
})

describe("this repository", () => {
  test("plans the real manifest and lockfile without executing anything", async () => {
    const root = fileURLToPath(new URL("../../../", import.meta.url))
    const lockfiles = await Promise.all(
      ["bun.lockb", "bun.lock", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"].map(async (name) => ({
        name,
        present: await Bun.file(`${root}/${name}`).exists(),
      })),
    )
    const detection = detect({
      workspace: {
        paths: ["package.json", ...lockfiles.filter((lock) => lock.present).map((lock) => lock.name)],
        contents: { "package.json": await Bun.file(`${root}/package.json`).text() },
      },
      platform: "win32",
      complete: true,
    })

    expect(detection.plans).toHaveLength(1)
    expect(detection.plans[0]?.stack).toBe("bun")
    // The root declares a test script and no build script, so only the test command is planned.
    expect(detection.plans[0]?.test?.argv).toEqual(["bun", "run", "test"])
    expect(detection.plans[0]?.build).toBeUndefined()
    expect(detection.ambiguous).toEqual([])
  })
})
