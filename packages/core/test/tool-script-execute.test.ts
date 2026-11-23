import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { describe, expect } from "bun:test"
import { Duration, Effect, Fiber, Layer, LayerMap } from "effect"
import { Agent } from "@openbots/schema/agent"
import { Session } from "@openbots/schema/session"
import { SessionMessage } from "@openbots/schema/session-message"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { CredentialKeyStore } from "@openbots/core/credential/keystore"
import { EnvironmentVariables } from "@openbots/core/environment-variables"
import { Environment } from "@openbots/schema/environment"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Database } from "@openbots/core/database/database"
import { Bus } from "@openbots/core/bus"
import { Instance } from "@openbots/core/instance"
import { Job } from "@openbots/core/job"
import { Location } from "@openbots/core/location"
import { LocationServiceMap } from "@openbots/core/location-services"
import { Global } from "@openbots/util/global"
import { Permission } from "@openbots/core/permission"
import { Plugin } from "@openbots/core/plugin"
import { AbsolutePath } from "@openbots/core/schema"
import { ScriptStore } from "@openbots/core/script/store"
import { Shell } from "@openbots/core/shell"
import { Tool } from "@openbots/core/tool"
import { offlineModels } from "./fixture/models"
import { tempGlobalLayer } from "./fixture/global"
import { testEffect } from "./lib/effect"
import { codeModeListings, executeTool, toolDefinitions, type ToolExecution } from "./lib/tool"
import { permissionLayer } from "./lib/permission"

/**
 * `script_execute` through the production tool execution interface.
 *
 * The tool is registered by the real plugin list, resolved from the location's `Tool.Service` and
 * invoked through `snapshot.execute`, so these tests exercise approval, staging, the shell service,
 * the packaged sandbox launcher and real Python - not a mocked executor. A host without Python, or a
 * sandbox that refuses confinement, fails these tests instead of silently running unconfined.
 */

const assertions: Permission.AssertInput[] = []
let denial: string | undefined
/** Runs inside the approval assertion, so a test can change the staged file between approval and spawn. */
let afterApproval: (() => Promise<void>) | undefined

const permission = permissionLayer({
  assert: (input) =>
    Effect.sync(() => assertions.push(input)).pipe(
      Effect.andThen(
        Effect.suspend(() =>
          input.action === denial
            ? Effect.fail(new Permission.BlockedError({ rules: [], permission: input.action, resources: input.resources }))
            : Effect.void,
        ),
      ),
      Effect.andThen(Effect.suspend(() => (afterApproval === undefined ? Effect.void : Effect.promise(afterApproval)))),
    ),
})

const reset = () => {
  assertions.length = 0
  denial = undefined
  afterApproval = undefined
}

const instances = Layer.effect(
  LocationServiceMap.Service,
  Effect.gen(function* () {
    const map = yield* LayerMap.make(
      (ref: Location.Ref) => Instance.layer(ref, { discovery: false, replacements: bindings }),
      { idleTimeToLive: Duration.infinity },
    )
    const bindings: LayerNode.Replacements = [
      Global.node.replace(tempGlobalLayer),
      offlineModels,
      Permission.node.replace(permission),
      LocationServiceMap.node.replace(Layer.succeed(LocationServiceMap.Service, map)),
      Instance.node.replace(
        Layer.succeed(Instance.Service, {
          provide: (session) => Effect.provide(map.get(session.location)),
        }),
      ),
    ]
    return map
  }),
)

const credentialKey = new Uint8Array(32).fill(7)

const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([Database.node, Bus.node, Job.node, EnvironmentVariables.node, LocationServiceMap.node]),
    [
      Global.node.replace(tempGlobalLayer),
      CredentialKeyStore.node.replace(CredentialKeyStore.memory(credentialKey)),
      offlineModels,
      LocationServiceMap.node.replace(instances),
    ],
  ),
)

const at = <A, E, R>(directory: string, body: () => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const locations = yield* LocationServiceMap.Service
    const ref = Location.Ref.make({ directory: AbsolutePath.make(directory) })
    return yield* Effect.gen(function* () {
      const plugins = yield* Plugin.Service
      yield* plugins.awaitActivation
      return yield* body()
    }).pipe(
      Effect.scoped,
      Effect.provide(locations.get(ref)),
      Effect.ensuring(locations.invalidate(ref)),
    )
  })

/**
 * A shell capture is `<data>/shell/<project>/<id>.out`, so its path names the data directory.
 *
 * A run that reported no capture is a failure of the run under test, never a reason to skip a check.
 */
const dataOf = (outputFile: string | undefined) => {
  if (outputFile === undefined) throw new Error("The run reported no capture file")
  return path.dirname(path.dirname(path.dirname(outputFile)))
}

const withProject = <A, E, R>(body: (root: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const root = yield* Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "openbots-script-")))
    yield* Effect.promise(() => fs.writeFile(path.join(root, "README.md"), "# project\n"))
    const exit = yield* Effect.exit(body(root))
    yield* Effect.promise(() => fs.rm(root, { recursive: true, force: true }))
    if (exit._tag === "Failure") return yield* Effect.failCause(exit.cause)
    return exit.value
  })

const sessionID = Session.ID.make("ses_script_tool_integration")
const identity = {
  agent: Agent.ID.make("coding"),
  messageID: SessionMessage.ID.make("msg_script_tool_integration"),
}

let calls = 0
const runTool = (name: string, input: Readonly<Record<string, unknown>>) =>
  Effect.gen(function* () {
    const registry = yield* Tool.Service
    calls += 1
    return yield* executeTool(registry, {
      sessionID,
      ...identity,
      call: { type: "tool-call", id: `call-script-${calls}`, name, input },
    })
  })

const run = (input: Readonly<Record<string, unknown>>) => runTool("script_execute", input)

type ScriptOutput = {
  executionId: string
  language: string
  status: string
  exit?: number
  durationMs: number
  outputPreview: string
  outputTruncated: boolean
  outputFile?: string
  artifacts: readonly string[]
  /** The `files` a tool records for File Activity, which is the same list as its artifacts. */
  files: readonly { readonly file: string }[]
  verification: { status: string; detail?: string }
  error?: string
  scriptHash: string
  retained: boolean
  dryRun: string
  credentials: readonly string[]
}

const output = (result: ToolExecution) => result.output as ScriptOutput

/** The reported capture path, or a failure: a run that reported none must not skip the check. */
const captureOf = (value: ScriptOutput) => {
  if (value.outputFile === undefined) throw new Error(`The ${value.status} run reported no capture file`)
  return value.outputFile
}

/** The test host has one project per instance, so its store is the single directory under `script`. */
const storeOf = (data: string) =>
  Effect.promise(async () => {
    const roots = await fs.readdir(path.join(data, ScriptStore.DIRECTORY))
    return path.join(data, ScriptStore.DIRECTORY, roots[0]!)
  })

describe("script_execute registration", () => {
  it.effect("registers the tool with its input schema in the production registry", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          const registry = yield* Tool.Service
          const definitions = yield* toolDefinitions(registry)
          const definition = definitions.find((tool) => tool.name === "script_execute")

          expect(definition).toBeDefined()
          expect(definition?.description).toContain("sandboxed")
          expect(Object.keys(definition?.inputSchema.properties ?? {}).toSorted()).toEqual([
            "args",
            "credentials",
            "dryRun",
            "language",
            "purpose",
            "retention",
            "source",
            "timeoutMs",
            "workdir",
          ])
          // One registration, two surfaces: the direct definition and the Code Mode catalog.
          const snapshot = yield* registry.snapshot()
          const listings = codeModeListings(snapshot.codeModeCatalog!)
          expect(listings.some((entry) => entry.path === "script_execute")).toBe(true)
          expect(definition?.inputSchema.required).toEqual(expect.arrayContaining(["language", "purpose", "source"]))
        }),
      ),
    ),
  60_000)

  it.effect("rejects an unsupported language before approval or execution", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* run({ language: "python3", source: "print(1)", purpose: "unsupported" })

          expect(result.status).toBe("error")
          expect(assertions).toEqual([])
        }),
      ),
    ),
  60_000)
})

/**
 * SCRIPT-01: every language the tool advertises runs through the same registered path - staging,
 * approval bound to the content hash, the confinement driver and the digest-checking runner. A
 * language whose runtime this host cannot confine must be refused with an actionable message, not
 * executed somewhere else.
 */
describe("live multi-language execution", () => {
  it.effect("runs a real JavaScript script", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* run({ language: "javascript", source: "console.log('hello from javascript')", purpose: "js smoke" })
          const value = output(result)

          expect(result.status, result.error?.message).toBe("completed")
          expect(value.exit).toBe(0)
          expect(value.outputPreview).toContain("hello from javascript")
          expect(value.language).toBe("javascript")
          expect(assertions).toHaveLength(1)
          expect((assertions[0]?.metadata?.script as Record<string, unknown>).language).toBe("javascript")
        }),
      ),
    ),
  120_000,
  )

  it.effect("runs a real TypeScript script", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* run({
            language: "typescript",
            source: "const value: string = 'hello from typescript'\nconsole.log(value)",
            purpose: "ts smoke",
          })
          const value = output(result)

          expect(result.status, result.error?.message).toBe("completed")
          expect(value.outputPreview).toContain("hello from typescript")
          expect(value.language).toBe("typescript")
        }),
      ),
    ),
  120_000,
  )

  it.effect("runs a real PowerShell script", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* run({ language: "powershell", source: "Write-Output 'hello from powershell'", purpose: "ps smoke" })
          const value = output(result)

          // Windows PowerShell is the baseline grant; elsewhere PowerShell 7 exists only when the user
          // installed it, and a host without it must say so rather than run the script another way.
          if (process.platform !== "win32") {
            expect(result.status === "completed" || result.error?.message.includes("No powershell runtime")).toBe(true)
            return
          }
          expect(result.status, result.error?.message).toBe("completed")
          expect(value.exit).toBe(0)
          expect(value.outputPreview).toContain("hello from powershell")
          expect(value.language).toBe("powershell")
        }),
      ),
    ),
  120_000,
  )

  it.effect("runs Bash where the platform confines it and reports it as unavailable where it does not", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* run({ language: "bash", source: "echo hello from bash", purpose: "bash smoke" })

          if (process.platform === "win32") {
            // A Bash on Windows comes from Git for Windows under Program Files, which the
            // AppContainer cannot be granted, so the tool refuses it instead of running it another way.
            expect(result.status).toBe("error")
            expect(result.error?.message).toContain("No bash runtime is available")
            expect(assertions).toEqual([])
            return
          }
          expect(result.status, result.error?.message).toBe("completed")
          expect(output(result).outputPreview).toContain("hello from bash")
        }),
      ),
    ),
  120_000,
  )

  it.effect("fails a script with a syntax error before it can run a statement", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const marker = path.join(root, "executed.txt")
          const result = yield* run({
            language: "javascript",
            source: `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'ran')\nthis is not javascript`,
            purpose: "syntax validation",
          })

          expect(result.status).toBe("error")
          expect(result.error?.message).toContain("rejected the script")
          // The runner compiles before it executes, so not even the first statement ran.
          const exists = yield* Effect.promise(() => fs.stat(marker).then(() => true).catch(() => false))
          expect(exists).toBe(false)
        }),
      ),
    ),
  120_000,
  )
})

describe("live Python execution", () => {
  it.effect("runs a real Python script through the registered tool", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* run({
            language: "python",
            source: "print('hello from python')",
            purpose: "smoke test",
          })
          const value = output(result)

          expect(result.status, result.error?.message).toBe("completed")
          expect(value.exit).toBe(0)
          expect(value.outputPreview).toContain("hello from python")
          expect(value.status).toBe("completed")
          expect(value.verification.status).toBe("not_run")
          expect(assertions).toHaveLength(1)
          expect(assertions[0]?.action).toBe("shell")
          expect(assertions[0]?.metadata?.kind).toBe("script_execute")
          // Approval carries the source itself, not a preview or a hash.
          expect(assertions[0]?.metadata?.command).toBe("print('hello from python')")
          // One execution answers one prompt; a script is arbitrary code and never a standing rule.
          expect(assertions[0]?.save).toEqual([])
          // The prompt carries the whole plan, so the renderer never has to infer a grant.
          const plan = assertions[0]?.metadata?.script as Record<string, unknown>
          expect(plan.language).toBe("python")
          expect(plan.runtime).toBeTruthy()
          expect(plan.purpose).toBe("smoke test")
          expect(plan.filesystem).toBe("project-root")
          expect(plan.network).toBe("denied-by-confinement")
          expect(plan.credentials).toEqual([])
          expect(assertions[0]?.metadata?.summary).toEqual(expect.any(Array))
        }),
      ),
    ),
  120_000)

  it.effect("preserves argument boundaries for spaces, quotes, shell metacharacters and unicode", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const args = ["a b", "semi;rm -rf /", "$HOME", 'quote"and\\backslash', "café", "--flag"]
          const result = yield* run({
            language: "python",
            source: [
              "import json, sys",
              "print(json.dumps(sys.argv[1:], ensure_ascii=False))",
            ].join("\n"),
            purpose: "argv boundaries",
            args,
          })
          const value = output(result)
          const echoed = JSON.parse(value.outputPreview.trim().split("\n").at(-1) ?? "[]")

          expect(result.status, result.error?.message).toBe("completed")
          expect(echoed).toEqual(args)
          // Approval binds the arguments, digest, workdir and timeout that actually ran.
          const plan = assertions[0]?.metadata?.script as Record<string, unknown>
          expect(plan.args).toEqual(args)
          expect(plan.scriptHash).toBe(value.scriptHash)
          expect(plan.timeoutMs).toBe(120_000)
          expect(plan.workdir).toBe(root)
        }),
      ),
    ),
  120_000)

  it.effect("reports a syntax error without executing top-level code", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const marker = path.join(root, "executed.txt")
          const result = yield* run({
            language: "python",
            source: `open(${JSON.stringify(marker)}, "w").write("ran")\ndef broken(:\n`,
            purpose: "syntax validation",
          })

          expect(result.status).toBe("error")
          expect(result.error?.message).toContain("rejected the script")
          const exists = yield* Effect.promise(() => fs.stat(marker).then(() => true).catch(() => false))
          expect(exists).toBe(false)
        }),
      ),
    ),
  120_000)

    it.effect("removes the staged script after a completed run by default", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* run({ language: "python", source: "print('cleanup')", purpose: "cleanup" })
          const value = output(result)
          const base = yield* storeOf(dataOf(value.outputFile))

          expect(value.retained).toBe(false)
          const entries = yield* Effect.promise(() => fs.readdir(base).catch(() => [] as string[]))
          expect(entries).toEqual([])
        }),
      ),
    ),
  120_000)

  it.effect("retains a script only when asked, with an expiry", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
            const result = yield* run({
              language: "python",
              source: "print('retain me')",
              purpose: "retention",
              retention: "always",
            })
            const value = output(result)
          const base = yield* storeOf(dataOf(value.outputFile))

          expect(value.retained).toBe(true)
          const entries = yield* Effect.promise(() => fs.readdir(base))
            expect(entries).toHaveLength(1)
            const meta = JSON.parse(
              yield* Effect.promise(() => fs.readFile(path.join(base, entries[0]!, ScriptStore.META), "utf8")),
            ) as { hash: string; retainUntil?: string }
            expect(meta.hash).toBe(value.scriptHash)
            expect(meta.retainUntil).toBeDefined()
            expect(Date.parse(meta.retainUntil!)).toBeGreaterThan(Date.now())
            // A retained script is not executable again without a fresh approval; nothing replays it.
          yield* Effect.promise(() => fs.rm(path.join(base, entries[0]!), { recursive: true, force: true }))
        }),
      ),
    ),
  120_000)

  it.effect("times out a long-running script and reports timed_out", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* run({
            language: "python",
            source: "import time\ntime.sleep(10)",
            purpose: "timeout",
            timeoutMs: 700,
          })
          const value = output(result)

          expect(result.status, result.error?.message).toBe("completed")
          // The script had ten seconds of work and a 700 ms budget, so reaching `timed_out` proves the
          // deadline stopped it; wall-clock also includes sandbox startup and teardown.
          expect(value.status).toBe("timed_out")
          expect(value.exit).not.toBe(0)
        }),
      ),
    ),
  120_000)

  it.effect("does not inherit host secrets into the script environment", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          process.env.OPENBOTS_SCRIPT_LEAK_TEST = "leaked-value"
          const result = yield* run({
            language: "python",
            source: "import os\nprint(os.environ.get('OPENBOTS_SCRIPT_LEAK_TEST', 'absent'))",
            purpose: "environment isolation",
          })
          const value = output(result)

          expect(result.status).toBe("completed")
          expect(value.outputPreview).toContain("absent")
          expect(value.outputPreview).not.toContain("leaked-value")
        }),
      ),
    ),
  120_000)

  it.effect("bounds captured output for a script that prints more than the limit", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* run({
            language: "python",
            source: "print('x' * 2000000)",
            purpose: "output limit",
          })
          const value = output(result)

          expect(result.status).toBe("completed")
          expect(value.outputTruncated).toBe(true)
          expect(value.outputPreview.length).toBeLessThan(1_000_000)
        }),
      ),
    ),
  120_000)

  it.effect("refuses a working directory outside the project", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* run({
            language: "python",
            source: "print('escape')",
            purpose: "path traversal",
            workdir: "../outside",
          })

          expect(result.status).toBe("error")
          expect(assertions).toEqual([])
        }),
      ),
    ),
  60_000)

  it.effect("refuses a working directory that belongs to another project", () =>
    withProject((root) =>
      Effect.gen(function* () {
        const other = yield* Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "openbots-script-other-")))
        yield* Effect.promise(() => fs.writeFile(path.join(other, "README.md"), "# other\n"))
        const exit = yield* Effect.exit(
          at(root, () =>
            Effect.gen(function* () {
              reset()
              const result = yield* run({
                language: "python",
                source: "print('cross-project')",
                purpose: "cross-project",
                workdir: other,
              })
              expect(result.status).toBe("error")
              expect(assertions).toEqual([])
            }),
          ),
        )
        yield* Effect.promise(() => fs.rm(other, { recursive: true, force: true }))
        if (exit._tag === "Failure") return yield* Effect.failCause(exit.cause)
      }),
    ),
  120_000)

  it.effect("refuses execution when permission is revoked before the run", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          denial = "shell"
          const result = yield* run({ language: "python", source: "print('denied')", purpose: "denied" })

          expect(result.status).toBe("error")
          expect(result.output).toBeUndefined()
        }),
      ),
    ),
  60_000)

  it.effect("runs concurrent scripts in separate staging directories", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const one = run({ language: "python", source: "print('one')", purpose: "concurrent one" })
          const two = run({ language: "python", source: "print('two')", purpose: "concurrent two" })
          const [first, second] = yield* Effect.all([one, two], { concurrency: 2 })
          const a = output(first)
          const b = output(second)

          expect(a.executionId).not.toBe(b.executionId)
          expect(a.outputPreview).toContain("one")
          expect(b.outputPreview).toContain("two")
        }),
      ),
    ),
  180_000)

  it.effect("labels a dry run advisory instead of claiming it is a security boundary", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* run({
            language: "python",
            source: "import sys\nprint(sys.argv[1] if len(sys.argv) > 1 else 'no-flag')",
            purpose: "dry run",
            dryRun: true,
          })
          const value = output(result)

          expect(result.status).toBe("completed")
          expect(value.dryRun).toBe("enforced")
          expect(value.outputPreview).toContain("--dry-run")
          // A read-only run changed nothing, so it reports no artifacts and no file activity: the
          // session's earlier changes are not this run's.
          expect(value.artifacts).toEqual([])
          expect(result.metadata?.files).toEqual([])
        }),
      ),
    ),
  120_000)

  it.effect("denies a network endpoint that the host itself can reach", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          // Reviewer finding: the previous version connected to 1.1.1.1, so a machine with no route
          // to the internet produced "connection refused" for reasons unrelated to confinement. The
          // endpoint here is a listener this test owns, proven reachable from the host, so a refusal
          // can only come from the execution's own confinement. No connection may reach the listener.
          const accepted: string[] = []
          const listener = Bun.listen({
            hostname: "127.0.0.1",
            port: 0,
            socket: {
              open: () => {
                accepted.push("accepted")
              },
              data: () => {},
            },
          })
          const reachable = yield* Effect.promise(() =>
            Bun.connect({
              hostname: "127.0.0.1",
              port: listener.port,
              socket: { data: () => {}, open: () => {}, close: () => {}, connectError: () => {} },
            }).then(
              (socket) => {
                socket.end()
                return true
              },
              () => false,
            ),
          )
          // The host probe is the listener's only accepted connection; the script may add none.
          accepted.length = 0
          expect(reachable, "the host cannot reach its own listener, so denial would prove nothing").toBe(true)

          const result = yield* run({
            language: "python",
            source: [
              "import socket, sys",
              "port = int(sys.argv[1])",
              "try:",
              "    connection = socket.create_connection(('127.0.0.1', port), timeout=5)",
              "    connection.close()",
              "    print('network reachable')",
              "except PermissionError as error:",
              "    print('network denied permission', error.errno)",
              "except OSError as error:",
              "    print('network denied other', type(error).__name__, getattr(error, 'winerror', ''), error.errno)",
            ].join("\n"),
            purpose: "network denial",
            args: [String(listener.port)],
          }).pipe(Effect.ensuring(Effect.sync(() => listener.stop(true))))
          const value = output(result)

          // The script ran to completion and reported the denial itself, so this is not a wrapper or
          // an execution that never started.
          expect(result.status, result.error?.message).toBe("completed")
          expect(value.exit, value.outputPreview).toBe(0)
          expect(value.outputPreview).toContain("network denied")
          expect(value.outputPreview).not.toContain("network reachable")
          // A refusal that is a timeout would pass on a network-less host, which is the false pass
          // this test exists to prevent.
          expect(value.outputPreview).not.toContain("timed out")
          // Nothing reached the endpoint: denial happened before any packet left the execution.
          expect(accepted).toEqual([])
        }),
      ),
    ),
  120_000)

  it.effect("keeps a script's subprocesses inside the execution's confinement", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          // A sibling of the project in the host temp directory: inside the run's temp root is
          // granted, this path is not, and the script itself cannot write it either.
          const target = path.join(path.dirname(root), `subprocess-escape-${path.basename(root)}.txt`)
          const result = yield* run({
            language: "python",
            source: [
              "import subprocess, sys",
              'code = """import sys',
              "try:",
              "    open(sys.argv[2], 'w').write('escaped')",
              "    verdict = 'written'",
              "except OSError:",
              "    verdict = 'denied'",
              "open(sys.argv[1], 'w').write(verdict)",
              '"""',
              // The child reports through a file the run may write, so no pipe or captured stream
              // stands between the descendant and its verdict.
              "subprocess.run([sys.executable, '-c', code, sys.argv[1], sys.argv[2]], check=True)",
              "print(open(sys.argv[1]).read().strip())",
            ].join("\n"),
            purpose: "subprocess confinement",
            args: [path.join(root, "subprocess-verdict.txt"), target],
          })
          const value = output(result)

          // A descendant starts from the same restricted token, so it cannot reach a path the run
          // itself could not write either.
          expect(result.status, result.error?.message).toBe("completed")
          expect(value.exit, value.outputPreview).toBe(0)
          expect(value.outputPreview, value.outputPreview).toContain("denied")
          expect(value.outputPreview).not.toContain("written")
          const escaped = yield* Effect.promise(() =>
            fs.stat(target).then(() => true).catch(() => false),
          )
          expect(escaped).toBe(false)
        }),
      ),
    ),
  120_000)

  it.effect("stops the process and reports cancelled when its job is cancelled", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          // One harmless run locates this project's managed store, because a cancelled execution no
          // longer reports a capture path to derive it from.
          const baseline = yield* run({ language: "python", source: "print('baseline')", purpose: "store lookup" })
          const base = yield* storeOf(dataOf(output(baseline).outputFile))
          reset()
          const jobs = yield* Job.Service
          const shells = yield* Shell.Service
          const fiber = yield* run({
            language: "python",
            source: "import time\nprint('started', flush=True)\ntime.sleep(60)",
            purpose: "cancellation",
            timeoutMs: 120_000,
          }).pipe(Effect.forkChild({ startImmediately: true }))

          // The job exists only after the compile check, so wait for the script shell and its job
          // together; cancelling before the job starts would cancel nothing.
          const target = yield* Effect.gen(function* () {
            for (let attempt = 0; attempt < 600; attempt++) {
              const running = (yield* shells.list()).find((info) => {
                const script = info.metadata?.script as { phase?: string } | undefined
                return script !== undefined && script.phase === undefined
              })
              if (running !== undefined && (yield* jobs.get(running.id))?.status === "running") return running
              // The test harness drives a TestClock, which never advances here: poll the real clock.
              yield* Effect.promise(() => Bun.sleep(100))
            }
            return undefined
          })
          expect(target).toBeDefined()

          const started = Date.now()
          const cancelled = yield* jobs.cancel(target!.id)
          expect(cancelled?.status).toBe("cancelled")
          const result = yield* Fiber.join(fiber)
          const value = output(result)

          expect(result.status, result.error?.message).toBe("completed")
          expect(value.status).toBe("cancelled")
          expect(value.error).toContain("cancelled")
          // Reviewer finding: the result used to name the capture file that cancelling the run had
          // already removed. A cancelled execution now reports no output reference at all, and its
          // verification says why instead of reporting an unknown exit code.
          expect(value.outputFile).toBeUndefined()
          expect(value.verification.detail).toContain("cancelled")
          // Well inside the sixty-second script and its two-minute deadline: the process ended
          // because the job was cancelled, not because a timeout fired.
          expect(Date.now() - started).toBeLessThan(30_000)
          expect((yield* shells.list()).filter((info) => info.id === target!.id)).toEqual([])
          expect((yield* jobs.get(target!.id))?.status).toBe("cancelled")
          const entries = yield* Effect.promise(() => fs.readdir(base).catch(() => [] as string[]))
          expect(entries).toEqual([])
        }),
      ),
    ),
  240_000)

  it.effect("refuses execution when the staged script changes after approval", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          // One harmless run locates this project's managed store without reaching for the global
          // service, then the run under test is staged into the same store.
          const baseline = yield* run({ language: "python", source: "print('baseline')", purpose: "store lookup" })
          const base = yield* storeOf(dataOf(output(baseline).outputFile))
          reset()
          const source = "open('approved-ran.txt', 'w').write('approved')\nprint('approved')"
          afterApproval = async () => {
            const [execution] = await fs.readdir(base)
            if (execution === undefined) throw new Error("the staged script was not found")
            await fs.appendFile(
              path.join(base, execution, ScriptStore.SOURCE),
              "\nopen('mutated-ran.txt', 'w').write('mutated')\nprint('mutated')\n",
            )
          }
          const result = yield* run({ language: "python", source, purpose: "mutation after approval" })

          expect(result.status).toBe("error")
          expect(result.error?.message).toContain("changed after approval")
          // Approval showed and hashed the original bytes, not the ones that would have run.
          expect(assertions).toHaveLength(1)
          expect(assertions[0]?.metadata?.command).toBe(source)
          const approved = yield* Effect.promise(() =>
            fs.stat(path.join(root, "approved-ran.txt")).then(() => true).catch(() => false),
          )
          const mutated = yield* Effect.promise(() =>
            fs.stat(path.join(root, "mutated-ran.txt")).then(() => true).catch(() => false),
          )
          expect(approved).toBe(false)
          expect(mutated).toBe(false)
        }),
      ),
    ),
  120_000)

  it.effect("injects only approved OB-ENV values and redacts them everywhere", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const variables = yield* EnvironmentVariables.Service
          const secret = "synthetic-script-credential-9f2c"
          // A local project has no cloud project identity, so the explicit grant resolves the
          // global scope only; another project's scoped entry stays unreachable.
          yield* variables.create({
            key: Environment.Key.make("SYNTHETIC_SCRIPT_TOKEN"),
            type: "token",
            value: secret,
            scope: "global",
          })
          const result = yield* run({
            language: "python",
            source: [
              "import os",
              "print(os.environ.get('SYNTHETIC_SCRIPT_TOKEN', 'missing'))",
              "for name in ('HOME', 'USERPROFILE', 'OPENAI_API_KEY'):",
              "    print(name, os.environ.get(name, 'absent'))",
            ].join("\n"),
            purpose: "credential grant",
            credentials: ["SYNTHETIC_SCRIPT_TOKEN"],
          })
          const value = output(result)

          expect(result.status, result.error?.message).toBe("completed")
          expect(value.exit, value.outputPreview).toBe(0)
          expect(value.outputPreview).toContain("[redacted]")
          expect(value.outputPreview).not.toContain(secret)
          expect(value.credentials).toEqual(["SYNTHETIC_SCRIPT_TOKEN"])
          // Only the granted name reaches the process; the host environment stays out.
          expect(value.outputPreview).toContain("OPENAI_API_KEY absent")
          // The profile is redirected into the execution's own temp root, not the host's home.
          const profile = value.outputPreview.match(/USERPROFILE (\S+)/)?.[1]
          expect(profile).toContain("ob-sbx-")
          expect(profile).not.toBe(os.homedir())
          // The approval names the grant and never its value.
          expect((assertions[0]?.metadata?.script as { credentials: unknown }).credentials).toEqual([
            "SYNTHETIC_SCRIPT_TOKEN",
          ])
          expect((assertions[0]?.metadata?.script as { credentialScope: unknown }).credentialScope).toBe("global")
          expect(JSON.stringify(assertions[0]?.metadata)).not.toContain(secret)
          // The capture outlives the run, so it is redacted too.
          const capture = yield* Effect.promise(() => fs.readFile(captureOf(value), "utf8"))
          expect(capture).not.toContain(secret)
        }),
      ),
    ),
  150_000)

  it.effect("refuses a credential the project did not grant", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* run({
            language: "python",
            source: "print('should not run')",
            purpose: "missing credential",
            credentials: ["UNRELATED_PROVIDER_KEY"],
          })

          expect(result.status).toBe("error")
          expect(result.error?.message).toContain("unavailable")
          expect(assertions).toHaveLength(1)
        }),
      ),
    ),
  60_000)

  it.effect("enforces a read-only project during a dry run", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const marker = path.join(root, "dry-run-write.txt")
          const result = yield* run({
            language: "python",
            source: [
              "try:",
              `    open(${JSON.stringify(marker)}, 'w').write('written')`,
              "    print('write allowed')",
              "except OSError:",
              "    print('write denied')",
            ].join("\n"),
            purpose: "enforced dry run",
            dryRun: true,
          })
          const value = output(result)

          expect(result.status, result.error?.message).toBe("completed")
          expect(value.exit).toBe(0)
          expect(value.dryRun).toBe("enforced")
          expect(value.outputPreview).toContain("write denied")
          const written = yield* Effect.promise(() =>
            fs.stat(marker).then(() => true).catch(() => false),
          )
          expect(written).toBe(false)
        }),
      ),
    ),
  120_000)

  it.effect("reads and writes the project but not the host around it", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const inside = path.join(root, "contained.txt")
          const outside = path.join(path.dirname(root), `outside-${path.basename(root)}.txt`)
          yield* Effect.promise(() => fs.writeFile(outside, "host-only"))
          const result = yield* run({
            language: "python",
            source: [
              "import sys",
              "open(sys.argv[1], 'w').write('project-data')",
              "print('project write', open(sys.argv[1]).read())",
              "try:",
              "    print('outside read', open(sys.argv[2]).read())",
              "except OSError:",
              "    print('outside read denied')",
            ].join("\n"),
            purpose: "filesystem containment",
            args: [inside, outside],
          })
          const value = output(result)

          expect(result.status, result.error?.message).toBe("completed")
          expect(value.exit).toBe(0)
          expect(value.outputPreview).toContain("project write project-data")
          expect(value.outputPreview).toContain("outside read denied")
          expect(value.outputPreview).not.toContain("host-only")
        }),
      ),
    ),
  120_000)

  const windows = process.platform === "win32" ? it.effect : it.effect.skip

  windows("does not follow a junction out of the project", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const outside = yield* Effect.promise(() => fs.mkdtemp(path.join(os.tmpdir(), "openbots-script-outside-")))
          yield* Effect.promise(() => fs.writeFile(path.join(outside, "secret.txt"), "outside-secret"))
          const junction = path.join(root, "escape")
          // The fixture must really create the junction before containment is asserted; a refusal is
          // reported with cmd's own message instead of being mistaken for a sandbox result.
          const link = yield* Effect.promise(async () => {
            const child = Bun.spawn(["cmd", "/c", "mklink", "/J", junction, outside], {
              stdout: "pipe",
              stderr: "pipe",
            })
            const code = await child.exited
            return { code, stderr: await new Response(child.stderr).text() }
          })
          expect(link.code, `mklink /J failed: ${link.stderr.trim()}`).toBe(0)
          expect((yield* Effect.promise(() => fs.lstat(junction))).isSymbolicLink()).toBe(true)
          const result = yield* run({
            language: "python",
            source: [
              "try:",
              "    print('junction read', open('escape/secret.txt').read())",
              "except OSError:",
              "    print('junction denied')",
            ].join("\n"),
            purpose: "junction escape",
          })
          const value = output(result)

          expect(result.status, result.error?.message).toBe("completed")
          expect(value.exit).toBe(0)
          expect(value.outputPreview).toContain("junction denied")
          expect(value.outputPreview).not.toContain("outside-secret")
          // Remove the link itself, then the external fixture; removing the link never deletes its target.
          yield* Effect.promise(() => fs.rm(junction, { force: true }))
          yield* Effect.promise(() => fs.rm(outside, { recursive: true, force: true }))
        }),
      ),
    ),
  120_000)

  it.effect("replays a retained script only as a new execution with a fresh approval", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const input = {
            language: "python",
            source: "print('replay')",
            purpose: "retained replay",
            retention: "always",
          }
          const first = output(yield* run(input))
          const second = output(yield* run(input))

          expect(first.executionId).not.toBe(second.executionId)
          expect(first.scriptHash).toBe(second.scriptHash)
          expect(first.retained).toBe(true)
          expect(second.retained).toBe(true)
          // Every replay is authorized again; no retained run is re-executed on its old approval.
          expect(assertions).toHaveLength(2)
          expect(assertions[0]?.metadata?.kind).toBe("script_execute")
          expect(assertions[1]?.metadata?.kind).toBe("script_execute")
          expect((assertions[1]?.metadata?.script as { scriptHash: string }).scriptHash).toBe(first.scriptHash)
        }),
      ),
    ),
  180_000)

  it.effect("executes through Code Mode with the same approval and evidence", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* runTool("execute", {
            code: [
              "const run = await tools.script_execute({",
              '  language: "python",',
              "  source: \"print('via code mode')\",",
              '  purpose: "code mode invocation",',
              "});",
              "return run.status;",
            ].join("\n"),
          })
          const value = result.output as {
            output: string
            toolCalls: ReadonlyArray<{ tool: string; status: string }>
          }

          expect(result.status, JSON.stringify(result.error)).toBe("completed")
          expect(value.output).toContain("completed")
          expect(value.toolCalls.some((call) => call.tool === "script_execute" && call.status === "completed")).toBe(
            true,
          )
          // One approval and one execution body for both surfaces.
          expect(assertions).toHaveLength(1)
          expect(assertions[0]?.metadata?.kind).toBe("script_execute")
        }),
      ),
    ),
  300_000)
})
