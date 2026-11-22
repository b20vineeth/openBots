import { describe, expect, it } from "bun:test"
import type { Context } from "@openbots/schema/tool"
import type { ShellCreateBefore } from "@openbots/plugin/effect/shell"
import { Agent } from "@openbots/schema/agent"
import { Session } from "@openbots/schema/session"
import { SessionMessage } from "@openbots/schema/session-message"
import { Effect } from "effect"
import type { Permission } from "@openbots/core/permission"
import { ShellAuthorize } from "@openbots/core/shell/authorize"

/**
 * The structured-argv overrides are the only way a caller can skip the command scanner. These tests
 * pin the boundaries of that path: a shell string can never use it, and a read-only grant can never
 * become an approved writable root.
 */

const root = process.platform === "win32" ? "C:\\project" : "/project"
const staged = process.platform === "win32" ? "C:\\data\\script\\run" : "/data/script/run"

const context: Context = {
  sessionID: Session.ID.make("ses_authorize_options"),
  agent: Agent.ID.make("coding"),
  messageID: SessionMessage.ID.make("msg_authorize_options"),
  id: "call-authorize-options" as Context["id"],
  progress: () => Effect.void,
}

const invocation = (structured: boolean): ShellCreateBefore => ({
  command: "python script.py",
  cwd: root,
  timeout: 1_000,
  shell: "python",
  env: {},
  structured,
})

const harness = () => {
  const asserted: Permission.AssertInput[] = []
  const deps = {
    access: {
      resolve: () => Effect.succeed({ absolute: root, canonical: root }),
      authorizeExternal: () => Effect.void,
    },
    permission: { assert: (input: Permission.AssertInput) => Effect.sync(() => asserted.push(input)) },
    environment: { files: { stat: () => Effect.succeed({ type: "directory" }) } },
    config: { entries: () => Effect.succeed([]) },
  } as unknown as ShellAuthorize.Deps
  return { deps, asserted }
}

describe("structured authorization options", () => {
  it("refuses to skip scanning for a shell command string", async () => {
    const { deps, asserted } = harness()
    await Effect.runPromise(
      Effect.gen(function* () {
        const exit = yield* ShellAuthorize.prepare(deps, invocation(false), context, { skipScan: true }).pipe(
          Effect.exit,
        )

        expect(exit._tag).toBe("Failure")
        expect(asserted).toEqual([])
      }),
    )
  })

  it("grants an approved workdir and keeps read grants out of the writable roots", async () => {
    const { deps, asserted } = harness()
    const target = invocation(true)
    await Effect.runPromise(
      Effect.gen(function* () {
        yield* ShellAuthorize.prepare(deps, target, context, {
          skipScan: true,
          action: "shell",
          resources: ["script:abc"],
          readOnlyRoots: [staged],
          metadata: { kind: "script_execute" },
        })

        expect(target.roots).toEqual([root])
        expect(target.readRoots).toEqual([staged])
        expect(asserted).toHaveLength(1)
        expect(asserted[0]?.action).toBe("shell")
        expect(asserted[0]?.metadata).toEqual({ kind: "script_execute" })
      }),
    )
  })
})
