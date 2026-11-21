import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { describe, expect } from "bun:test"
import { Duration, Effect, Fiber, Layer, LayerMap } from "effect"
import { Agent } from "@openbots/schema/agent"
import { Session } from "@openbots/schema/session"
import { SessionMessage } from "@openbots/schema/session-message"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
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
import { executeTool, toolDefinitions, type ToolExecution } from "./lib/tool"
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

const it = testEffect(
  AppNodeBuilder.build(LayerNode.group([Database.node, Bus.node, Job.node, LocationServiceMap.node]), [
    Global.node.replace(tempGlobalLayer),
    offlineModels,
    LocationServiceMap.node.replace(instances),
  ]),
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

/** A shell capture is `<data>/shell/<project>/<id>.out`, so its path names the data directory. */
const dataOf = (outputFile: string) => path.dirname(path.dirname(path.dirname(outputFile)))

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
const run = (input: Readonly<Record<string, unknown>>) =>
  Effect.gen(function* () {
    const registry = yield* Tool.Service
    calls += 1
    return yield* executeTool(registry, {
      sessionID,
      ...identity,
      call: { type: "tool-call", id: `call-script-${calls}`, name: "script_execute", input },
    })
  })

type ScriptOutput = {
  executionId: string
  language: string
  status: string
  exit?: number
  durationMs: number
  outputPreview: string
  outputTruncated: boolean
  outputFile: string
  artifacts: readonly string[]
  verification: { status: string; detail?: string }
  error?: string
  scriptHash: string
  retained: boolean
  dryRun: string
}

const output = (result: ToolExecution) => result.output as ScriptOutput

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
            "dryRun",
            "language",
            "purpose",
            "retention",
            "source",
            "timeoutMs",
            "workdir",
          ])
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
          expect(value.dryRun).toBe("advisory")
          expect(value.outputPreview).toContain("--dry-run")
        }),
      ),
    ),
  120_000)

  it.effect("denies network access from inside the sandbox", () =>
    withProject((root) =>
      at(root, () =>
        Effect.gen(function* () {
          reset()
          const result = yield* run({
            language: "python",
            source: [
              "import socket",
              "try:",
              "    socket.create_connection(('1.1.1.1', 443), timeout=5)",
              "    print('network reachable')",
              "except OSError:",
              "    print('network denied')",
            ].join("\n"),
            purpose: "network denial",
          })
          const value = output(result)

          // The AppContainer has no network capability, so denial is structural: the connection must
          // fail for the script itself, not for a wrapper that happened to block the call.
          expect(result.status, result.error?.message).toBe("completed")
          expect(value.exit).toBe(0)
          expect(value.outputPreview).toContain("network denied")
          expect(value.outputPreview).not.toContain("network reachable")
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
          // Well inside the sixty-second script and its two-minute deadline: the process ended
          // because the job was cancelled, not because a timeout fired.
          expect(Date.now() - started).toBeLessThan(30_000)
          expect((yield* shells.list()).filter((info) => info.id === target!.id)).toEqual([])
          expect((yield* jobs.get(target!.id))?.status).toBe("cancelled")
          const base = yield* storeOf(dataOf(value.outputFile))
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
})
