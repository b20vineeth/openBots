import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { describe, expect } from "bun:test"
import { Effect } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import type { TaskPlan } from "@openbots/schema/task-plan"
import { detect, type Workspace } from "@openbots/core/build"
import { BuildExecute } from "@openbots/core/build/execute"
import type { Resolution } from "@openbots/core/build/executable"
import { FSUtil } from "@openbots/util/fs-util"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { testEffect } from "./lib/effect"

const it = testEffect(AppNodeBuilder.build(LayerNode.group([FSUtil.node])))

const planID = "plan-test" as TaskPlan.ID
const at = 1_700_000_000_000

/** Runs a synchronous assertion body inside the effect harness. */
const sync = (body: () => void) => () => Effect.sync(body)

/** Runs an asynchronous assertion body, so a rejected assertion fails the test. */
const promise = (body: () => Promise<void>) => () => Effect.promise(body)

const workspace = (files: Readonly<Record<string, string>>): Workspace => ({
  paths: Object.keys(files).toSorted(),
  contents: files,
})

const ready = (executable: string, cwd: string): Resolution => ({ state: "ready", stack: "maven", executable, cwd })

/** A maven plan with a Windows wrapper, the shape the detector produces on win32. */
const maven = () =>
  detect({ workspace: workspace({ "pom.xml": "<project/>", "mvnw.cmd": "" }), platform: "win32", complete: true })

const fixture = (files: Readonly<Record<string, string>>) =>
  Effect.gen(function* () {
    const root = yield* Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "openbots-exec-")))
    yield* Effect.promise(async () => {
      for (const [name, content] of Object.entries(files)) {
        await fs.mkdir(path.dirname(path.join(root, name)), { recursive: true })
        await fs.writeFile(path.join(root, name), content)
      }
    })
    return root
  })

const withFixture = <A, E, R>(files: Readonly<Record<string, string>>, body: (root: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const root = yield* fixture(files)
    const exit = yield* Effect.exit(body(root))
    yield* Effect.promise(() => fs.rm(root, { recursive: true, force: true }))
    if (exit._tag === "Failure") return yield* Effect.failCause(exit.cause)
    return exit.value
  })

const succeed = (outcome: Partial<BuildExecute.Outcome> = {}): BuildExecute.Execute => () =>
  Effect.succeed({ status: "exited", exit: 0, output: "", ...outcome })

describe("command planning", () => {
  it.effect(
    "constructs the quoted build command from the resolved executable",
    sync(() => {
      const planned = BuildExecute.plan({
        detection: maven(),
        resolutions: [ready("C:\\proj\\mvnw.cmd", "C:\\proj")],
        shell: "cmd.exe",
        timeout: 1000,
      })

      expect(planned.blocked).toEqual([])
      expect(planned.prepared).toHaveLength(1)
      expect(planned.prepared[0]?.command).toBe("C:\\proj\\mvnw.cmd -B verify")
      expect(planned.prepared[0]?.kind).toBe("build")
      expect(planned.prepared[0]?.cwd).toBe("C:\\proj")
    }),
  )

  it.effect(
    "plans a POSIX command for the same project on another platform",
    sync(() => {
      const detection = detect({
        workspace: workspace({ "pom.xml": "<project/>", mvnw: "" }),
        platform: "linux",
        complete: true,
      })
      const planned = BuildExecute.plan({
        detection,
        resolutions: [ready("/home/dev/proj/mvnw", "/home/dev/proj")],
        shell: "/bin/bash",
        timeout: 1000,
      })

      expect(planned.prepared[0]?.command).toBe("'/home/dev/proj/mvnw' '-B' 'verify'")
    }),
  )

  it.effect(
    "blocks a missing toolchain instead of substituting one",
    sync(() => {
      const detection = detect({ workspace: workspace({ "pom.xml": "<project/>" }), platform: "linux", complete: true })
      const planned = BuildExecute.plan({
        detection,
        resolutions: [{ state: "missing", stack: "maven", executable: "mvn" }],
        shell: "/bin/bash",
        timeout: 1000,
      })

      expect(planned.prepared).toEqual([])
      expect(planned.blocked[0]).toMatchObject({ classification: "missing_executable" })
    }),
  )

  it.effect(
    "blocks a wrapper this platform cannot run",
    sync(() => {
      const detection = detect({
        workspace: workspace({ "pom.xml": "<project/>", "mvnw.cmd": "" }),
        platform: "linux",
        complete: true,
      })
      const planned = BuildExecute.plan({
        detection,
        resolutions: [
          { state: "rejected", stack: "maven", executable: "mvnw.cmd", reason: "this platform cannot run a Windows wrapper" },
        ],
        shell: "/bin/bash",
        timeout: 1000,
      })

      expect(planned.prepared).toEqual([])
      expect(planned.blocked[0]).toMatchObject({ classification: "unsupported_wrapper" })
    }),
  )

  it.effect(
    "does not plan a second test run when the build lifecycle already runs the tests",
    sync(() => {
      const detection = maven()
      const planned = BuildExecute.plan({
        detection,
        resolutions: [ready("C:\\proj\\mvnw.cmd", "C:\\proj")],
        shell: "cmd.exe",
        timeout: 1000,
      })

      // Maven's `verify` lifecycle runs the tests, so a second test command would duplicate the run.
      expect(detection.plans[0]?.build?.coversTests).toBe(true)
      expect(planned.prepared.map((entry) => entry.kind)).toEqual(["build"])
    }),
  )

  it.effect(
    "plans a separate test command when the build does not cover tests",
    sync(() => {
      const detection = detect({
        workspace: workspace({
          "package.json": JSON.stringify({ scripts: { build: "tsc", test: "bun test" } }),
          "bun.lock": "",
        }),
        platform: "linux",
        complete: true,
      })
      const planned = BuildExecute.plan({
        detection,
        resolutions: [ready("/usr/local/bin/bun", "/proj")],
        shell: "/bin/bash",
        timeout: 1000,
      })

      expect(planned.prepared.map((entry) => entry.kind)).toEqual(["build", "test"])
      expect(planned.blocked).toEqual([])
    }),
  )

  it.effect(
    "blocks a command word the shell cannot carry",
    sync(() => {
      const planned = BuildExecute.plan({
        detection: maven(),
        resolutions: [ready("C:\\proj\\100%\\mvnw.cmd", "C:\\proj")],
        shell: "cmd.exe",
        timeout: 1000,
      })

      expect(planned.prepared).toEqual([])
      expect(planned.blocked[0]).toMatchObject({ classification: "unsafe_command" })
    }),
  )
})

describe("classification", () => {
  const prepared: BuildExecute.Prepared = {
    kind: "build",
    index: 0,
    stack: "maven",
    command: "mvn -B verify",
    cwd: "/proj",
    timeout: 1000,
  }

  const run = (outcome: Partial<BuildExecute.Outcome>, kind: BuildExecute.Kind = "build") =>
    Effect.runPromise(
      BuildExecute.run({ ...prepared, kind }, () =>
        Effect.succeed({ status: "exited", exit: 0, output: "", ...outcome }),
      ),
    )

  it.effect(
    "passes an observed zero exit",
    promise(async () => {
      expect(await run({ exit: 0 })).toMatchObject({ status: "passed", classification: "passed" })
    }),
  )

  it.effect(
    "fails a non-zero build exit",
    promise(async () => {
      expect(await run({ exit: 2 })).toMatchObject({ status: "failed", classification: "failed_build", exit: 2 })
    }),
  )

  it.effect(
    "fails a non-zero test exit as a test failure",
    promise(async () => {
      expect(await run({ exit: 1 }, "test")).toMatchObject({ status: "failed", classification: "failed_tests" })
    }),
  )

  it.effect(
    "fails a timeout",
    promise(async () => {
      expect(await run({ status: "timeout" })).toMatchObject({ status: "failed", classification: "timed_out" })
    }),
  )

  it.effect(
    "blocks an interrupted run instead of failing the project",
    promise(async () => {
      expect(await run({ status: "killed" })).toMatchObject({ status: "blocked", classification: "cancelled" })
    }),
  )

  it.effect(
    "blocks a command the shell could not start instead of blaming the project",
    promise(async () => {
      const powershell =
        "& : The term 'C:\\Python314\\python.EXE' is not recognized as the name of a cmdlet, function, script file, or operable program."
      const cmd = "'mvn' is not recognized as an internal or external command, operable program or batch file."
      const sh = "sh: 1: pytest: not found"

      expect(await run({ exit: 1, output: powershell }, "test")).toMatchObject({
        status: "blocked",
        classification: "missing_executable",
      })
      expect(await run({ exit: 1, output: cmd })).toMatchObject({
        status: "blocked",
        classification: "missing_executable",
      })
      expect(await run({ exit: 1, output: sh }, "test")).toMatchObject({
        status: "blocked",
        classification: "missing_executable",
      })
      // An ordinary compiler or test failure keeps its own classification.
      expect(await run({ exit: 1, output: "Calculator.java:3: error: ';' expected" })).toMatchObject({
        status: "failed",
        classification: "failed_build",
      })
    }),
  )

  it.effect(
    "blocks a run that reported no exit code",
    promise(async () => {
      expect(await run({ exit: undefined })).toMatchObject({ status: "blocked", classification: "not_verified" })
    }),
  )

  it.effect(
    "blocks an executor failure such as a denied permission",
    promise(async () => {
      const execution = await Effect.runPromise(
        BuildExecute.run(prepared, () => Effect.fail(new Error("Permission denied"))),
      )

      expect(execution).toMatchObject({ status: "blocked", classification: "not_verified", error: "Permission denied" })
    }),
  )

  it.effect(
    "never passes a test command that discovered nothing",
    promise(async () => {
      expect(await run({ exit: 0, output: "No tests found for given includes" }, "test")).toMatchObject({
        status: "blocked",
        classification: "no_tests_discovered",
      })
      expect(await run({ exit: 0, output: "Ran 0 tests across 0 files" }, "test")).toMatchObject({
        status: "blocked",
        classification: "no_tests_discovered",
      })
    }),
  )

  it.effect(
    "keeps a build pass whose output mentions zero tests",
    promise(async () => {
      // Only a test command's empty suite is a coverage claim; a build log is not.
      expect(await run({ exit: 0, output: "0 tests ran" }, "build")).toMatchObject({ status: "passed" })
    }),
  )
})

describe("verification evidence", () => {
  it.effect(
    "records command, directory, exit, duration and a durable evidence reference",
    promise(async () => {
      const execution = await Effect.runPromise(
        BuildExecute.run(
          { kind: "build", index: 0, stack: "maven", command: "'mvn' '-B' 'verify'", cwd: "/proj", timeout: 1000 },
          () => Effect.succeed({ status: "exited", exit: 0, output: "BUILD SUCCESS", evidence: "/data/shell/sh_abc.out" }),
        ),
      )
      const check = BuildExecute.check(execution, planID)

      expect(check).toMatchObject({
        planID,
        id: "build-build-0",
        method: "build",
        status: "passed",
        evidence: "/data/shell/sh_abc.out",
        mandatory: true,
      })
      expect(check.actual).toContain("exit 0")
      expect(check.actual).toContain("maven build")
      expect(check.at).toBeGreaterThan(at)
    }),
  )

  it.effect(
    "says so when the shell showed only a tail of the output",
    promise(async () => {
      const execution = await Effect.runPromise(
        BuildExecute.run(
          { kind: "build", index: 0, stack: "maven", command: "mvn -B verify", cwd: "/proj", timeout: 1000 },
          () => Effect.succeed({ status: "exited", exit: 0, output: "tail", truncated: true }),
        ),
      )
      const check = BuildExecute.check(execution, planID)

      expect(check.actual).toContain("output truncated")
    }),
  )

  it.effect(
    "marks a failed build as failed and carries the reason",
    promise(async () => {
      const execution = await Effect.runPromise(
        BuildExecute.run(
          { kind: "build", index: 0, stack: "maven", command: "mvn -B verify", cwd: "/proj", timeout: 1000 },
          () => Effect.succeed({ status: "exited", exit: 1, output: "COMPILATION ERROR" }),
        ),
      )
      const check = BuildExecute.check(execution, planID)

      expect(check.status).toBe("failed")
      expect(check.error).toBe("exited with code 1")
    }),
  )

  it.effect(
    "does not require a test run the build already covers",
    sync(() => {
      const check = BuildExecute.blockedCheck(
        {
          kind: "test",
          index: 0,
          stack: "maven",
          reason: "the build lifecycle already runs this project's tests",
          classification: "covered_by_build",
        },
        planID,
        at,
      )

      expect(check.status).toBe("not_applicable")
      expect(check.mandatory).toBe(false)
    }),
  )

  it.effect(
    "keeps a blocked test mandatory so it cannot be reported as verified",
    sync(() => {
      const check = BuildExecute.blockedCheck(
        {
          kind: "test",
          index: 0,
          stack: "rust",
          reason: "the cargo toolchain is not available",
          classification: "missing_executable",
        },
        planID,
        at,
      )

      expect(check.status).toBe("blocked")
      expect(check.mandatory).toBe(true)
    }),
  )
})

describe("sensitive data", () => {
  it.effect(
    "scrubs a credential out of an execution error before it reaches a check",
    promise(async () => {
      const execution = await Effect.runPromise(
        BuildExecute.run(
          { kind: "build", index: 0, stack: "maven", command: "mvn -B verify", cwd: "/proj", timeout: 1000 },
          () => Effect.fail(new Error("toolchain refused: api_key=ABCDEFGHIJKLMNOP failed")),
        ),
      )
      const check = BuildExecute.check(execution, planID)

      expect(check.error).toContain("[REDACTED]")
      expect(check.error).not.toContain("ABCDEFGHIJKLMNOP")
      expect(execution.error).not.toContain("ABCDEFGHIJKLMNOP")
    }),
  )

  it.effect(
    "scrubs a credential out of an executable-resolution reason before it becomes a check",
    sync(() => {
      const detection = detect({
        workspace: workspace({ "pom.xml": "<project/>", "mvnw.cmd": "" }),
        platform: "linux",
        complete: true,
      })
      const planned = BuildExecute.plan({
        detection,
        resolutions: [
          {
            state: "rejected",
            stack: "maven",
            executable: "mvnw.cmd",
            reason: "the wrapper token=abcdef0123456789 cannot run on this platform",
          },
        ],
        shell: "/bin/bash",
        timeout: 1000,
      })
      const check = BuildExecute.blockedCheck(planned.blocked[0]!, planID, at)

      expect(check.actual).not.toContain("abcdef0123456789")
      expect(check.error).not.toContain("abcdef0123456789")
      expect(JSON.stringify(check)).not.toContain("abcdef0123456789")
    }),
  )

  it.effect(
    "scrubs a credential out of a blocked reason",
    sync(() => {
      const check = BuildExecute.blockedCheck(
        {
          kind: "build",
          index: 0,
          stack: "maven",
          reason: "the wrapper path secret=0123456789abcdef is not runnable",
          classification: "unsupported_wrapper",
        },
        planID,
        at,
      )

      expect(check.actual).toContain("[REDACTED]")
      expect(check.actual).not.toContain("0123456789abcdef")
      expect(check.error).not.toContain("0123456789abcdef")
    }),
  )

  it.effect(
    "never puts captured command output into a report field",
    promise(async () => {
      const execution = await Effect.runPromise(
        BuildExecute.run(
          { kind: "build", index: 0, stack: "maven", command: "mvn -B verify", cwd: "/proj", timeout: 1000 },
          () =>
            Effect.succeed({
              status: "exited",
              exit: 1,
              output: "echo api_key=ABCDEFGHIJKLMNOP",
              evidence: "/data/shell/sh_abort.out",
            }),
        ),
      )
      const check = BuildExecute.check(execution, planID)

      expect(JSON.stringify(check)).not.toContain("ABCDEFGHIJKLMNOP")
      expect(check.evidence).toBe("/data/shell/sh_abort.out")
      expect(execution.output).toContain("ABCDEFGHIJKLMNOP")
    }),
  )

  it.effect(
    "keeps secrets out of a whole aggregated report, not just one check",
    promise(async () => {
      const execution = await Effect.runPromise(
        BuildExecute.run(
          { kind: "test", index: 0, stack: "maven", command: "mvn test", cwd: "/proj", timeout: 1000 },
          () =>
            Effect.succeed({
              status: "exited",
              exit: 1,
              output: ["Authorization: Bearer abcdefghijklmnopqrstuvwxyz", "password: hunter2hunter2hunter2"].join("\n"),
              evidence: "/data/shell/sh_secret.out",
            }),
        ),
      )
      const report = [
        BuildExecute.check(execution, planID),
        BuildExecute.blockedCheck(
          { kind: "build", index: 1, stack: "maven", reason: "no toolchain", classification: "missing_executable" },
          planID,
          at,
        ),
      ]
      const serialized = JSON.stringify(report)

      expect(serialized).not.toContain("abcdefghijklmnopqrstuvwxyz")
      expect(serialized).not.toContain("hunter2hunter2hunter2")
    }),
  )

  it.effect(
    "leaves the authorized command untouched while redacting its report",
    promise(async () => {
      const command = "mvn -Dapi_key=ABCDEFGHIJKLMNOP verify"
      const execution = await Effect.runPromise(
        BuildExecute.run(
          { kind: "build", index: 0, stack: "maven", command, cwd: "/proj", timeout: 1000 },
          () => Effect.succeed({ status: "exited", exit: 0, output: "BUILD SUCCESS" }),
        ),
      )
      const check = BuildExecute.check(execution, planID)

      // The string that was authorized and executed keeps its argument; only report text is scrubbed.
      expect(execution.command).toBe(command)
      expect(JSON.stringify(check)).not.toContain("ABCDEFGHIJKLMNOP")
    }),
  )
})

describe("verify", () => {
  it.effect("executes the planned command and returns one passing check", () =>
    withFixture({ "pom.xml": "<project/>", "mvnw.cmd": "@echo off" }, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const result = yield* BuildExecute.verify(
          { planID, fs: fsService, root, platform: "win32", shell: "cmd.exe", timeout: 1000 },
          succeed({ exit: 0 }),
        )

        expect(result.executions).toHaveLength(1)
        expect(result.checks).toHaveLength(1)
        expect(result.checks[0]).toMatchObject({ status: "passed", method: "build" })
      }),
    ),
  )

  it.effect("refuses to execute anything when discovery was incomplete", () =>
    withFixture({ "a/b/c/d/e/f/g/package.json": "{}" }, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        let calls = 0
        const result = yield* BuildExecute.verify(
          { planID, fs: fsService, root, platform: "linux", shell: "/bin/bash", timeout: 1000 },
          () => {
            calls += 1
            return Effect.succeed({ status: "exited" as const, exit: 0, output: "" })
          },
        )

        expect(calls).toBe(0)
        expect(result.checks[0]).toMatchObject({
          status: "blocked",
          id: "build-discovery",
          error: "incomplete discovery",
        })
      }),
    ),
  )

  it.effect("scrubs a credential-shaped path out of the discovery check", () =>
    withFixture({ "a/b/c/d/e/f/api_key=ABCDEFGHIJKLMNOP/package.json": "{}" }, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const result = yield* BuildExecute.verify(
          { planID, fs: fsService, root, platform: "linux", shell: "/bin/bash", timeout: 1000 },
          succeed(),
        )

        expect(result.checks[0]).toMatchObject({ status: "blocked", id: "build-discovery" })
        expect(JSON.stringify(result.checks)).not.toContain("ABCDEFGHIJKLMNOP")
      }),
    ),
  )

  it.effect("reports nothing to build as not applicable, never passed", () =>
    withFixture({ "README.md": "" }, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const result = yield* BuildExecute.verify(
          { planID, fs: fsService, root, platform: "linux", shell: "/bin/bash", timeout: 1000 },
          succeed(),
        )

        expect(result.executions).toEqual([])
        expect(result.checks[0]).toMatchObject({ status: "not_applicable", mandatory: false })
      }),
    ),
  )

  it.effect("reports a failed build without inventing a passing test result", () =>
    withFixture({ "pom.xml": "<project/>", "mvnw.cmd": "@echo off" }, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const result = yield* BuildExecute.verify(
          { planID, fs: fsService, root, platform: "win32", shell: "cmd.exe", timeout: 1000 },
          succeed({ exit: 1, output: "COMPILATION ERROR" }),
        )

        expect(result.checks.map((check) => check.status)).toEqual(["failed"])
        expect(result.checks.some((check) => check.status === "passed")).toBe(false)
      }),
    ),
  )

  it.effect("keeps two projects' executions apart when they run at the same time", () =>
    withFixture({ "pom.xml": "<project/>", "mvnw.cmd": "@echo off" }, (first) =>
      withFixture({ "pom.xml": "<project/>", "mvnw.cmd": "@echo off" }, (second) =>
        Effect.gen(function* () {
          const fsService = yield* FSUtil.Service
          const seen: { readonly root: string; readonly cwd: string }[] = []
          const execute =
            (root: string) =>
            (prepared: BuildExecute.Prepared) => {
              seen.push({ root, cwd: prepared.cwd })
              return Effect.succeed({ status: "exited" as const, exit: 0, output: "" })
            }

          const [a, b] = yield* Effect.all(
            [
              BuildExecute.verify(
                { planID, fs: fsService, root: first, platform: "win32", shell: "cmd.exe", timeout: 1000 },
                execute(first),
              ),
              BuildExecute.verify(
                { planID, fs: fsService, root: second, platform: "win32", shell: "cmd.exe", timeout: 1000 },
                execute(second),
              ),
            ],
            { concurrency: 2 },
          )

          expect(a.checks[0]?.status).toBe("passed")
          expect(b.checks[0]?.status).toBe("passed")
          expect(seen).toHaveLength(2)
          // Each run stayed inside the root it was handed; neither borrowed the other's directory.
          for (const entry of seen) expect(FSUtil.resolve(entry.root)).toBe(entry.cwd)
          expect(seen[0]?.cwd).not.toBe(seen[1]?.cwd)
        }),
      ),
    ),
  )

  it.effect("runs the command inside the project directory it was authorized for", () =>
    withFixture({ "pom.xml": "<project/>", "mvnw.cmd": "@echo off" }, (root) =>
      Effect.gen(function* () {
        const fsService = yield* FSUtil.Service
        const seen: string[] = []
        yield* BuildExecute.verify(
          { planID, fs: fsService, root, platform: "win32", shell: "cmd.exe", timeout: 1000 },
          (prepared) => {
            seen.push(prepared.cwd)
            return Effect.succeed({ status: "exited" as const, exit: 0, output: "" })
          },
        )

        expect(seen).toHaveLength(1)
        expect(seen[0]).toBe(FSUtil.resolve(root))
      }),
    ),
  )
})
