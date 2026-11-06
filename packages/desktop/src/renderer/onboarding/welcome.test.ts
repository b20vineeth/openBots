import { expect, test } from "bun:test"
import { Result } from "effect"
import { createWelcomeSubmission, createWorkspaceAttempt, shouldStartFirstLaunchDraft } from "./welcome"

function setup(
  overrides: {
    saveName?(value: string): Result.Result<string, string>
    finish?(createDefaultProject: boolean): Promise<string | null>
    flush?(): void
  } = {},
) {
  const calls = { saved: new Array<string>(), flushes: 0, finished: new Array<boolean>() }

  const submission = createWelcomeSubmission({
    saveName(value) {
      calls.saved.push(value)

      return overrides.saveName ? overrides.saveName(value) : Result.succeed(value)
    },
    flush() {
      calls.flushes += 1
      overrides.flush?.()
    },
    finish(createDefaultProject) {
      calls.finished.push(createDefaultProject)

      return overrides.finish ? overrides.finish(createDefaultProject) : Promise.resolve("/Users/me/Documents/OpenBots")
    },
  })

  return { submission, calls }
}

test("a fresh installation starts the welcome flow", () => {
  expect(
    shouldStartFirstLaunchDraft({ initialUrl: "/", routeType: "home", tabs: 0, builtinServersOnly: true }),
  ).toBe(true)
})

test("a fresh installation still starts the welcome flow after the router opens its own first draft", () => {
  // The pending launch redirects `/` to `/new-session`, so the route and the tab it created are startup state.
  expect(
    shouldStartFirstLaunchDraft({
      initialUrl: "/",
      routeType: "draft",
      tabs: 1,
      builtinServersOnly: true,
      openedFirstDraft: true,
    }),
  ).toBe(true)
})

test("an existing installation with restored tabs keeps skipping the welcome flow", () => {
  // One restored tab plus the draft this launch opened is still someone else's work.
  expect(
    shouldStartFirstLaunchDraft({
      initialUrl: "/",
      routeType: "draft",
      tabs: 2,
      builtinServersOnly: true,
      openedFirstDraft: true,
    }),
  ).toBe(false)
})

test("an existing installation with restored work skips the welcome flow", () => {
  expect(
    shouldStartFirstLaunchDraft({ initialUrl: "/", routeType: "home", tabs: 1, builtinServersOnly: true }),
  ).toBe(false)
  expect(
    shouldStartFirstLaunchDraft({
      initialUrl: "/session/abc",
      routeType: "home",
      tabs: 0,
      builtinServersOnly: true,
    }),
  ).toBe(false)
  expect(
    shouldStartFirstLaunchDraft({ initialUrl: "/", routeType: "home", tabs: 0, builtinServersOnly: false }),
  ).toBe(false)
})

test("rejects an empty name without saving or completing first launch", async () => {
  const { submission, calls } = setup()

  expect(await submission.submit("", true)).toEqual({ type: "invalid", message: "Enter a preferred name." })
  expect(await submission.submit("   ", true)).toEqual({ type: "invalid", message: "Enter a preferred name." })
  expect(calls.saved).toEqual([])
  expect(calls.finished).toEqual([])
})

test("rejects a name over the maximum length without truncating it", async () => {
  const { submission, calls } = setup()

  const long = "a".repeat(51)

  expect(await submission.submit(long, true)).toEqual({
    type: "invalid",
    message: "Use 50 characters or fewer.",
  })
  expect(calls.saved).toEqual([])
})

test("rejects control characters", async () => {
  const { submission } = setup()

  expect(await submission.submit("Ada\nLovelace", true)).toEqual({
    type: "invalid",
    message: "Remove control characters from the preferred name.",
  })
})

test("saves the trimmed Unicode name before completing first launch", async () => {
  const { submission, calls } = setup()

  expect(await submission.submit("  Zoë 李 🚀  ", true)).toEqual({
    type: "completed",
    directory: "/Users/me/Documents/OpenBots",
  })
  expect(calls.saved).toEqual(["Zoë 李 🚀"])
  expect(calls.flushes).toBe(1)
  expect(calls.finished).toEqual([true])
})

test("does not complete first launch when the name cannot be saved", async () => {
  const { submission, calls } = setup({ saveName: () => Result.fail("The settings store is read-only.") })

  expect(await submission.submit("Ada", true)).toEqual({
    type: "save-failed",
    message: "The settings store is read-only.",
  })
  expect(calls.finished).toEqual([])
  expect(calls.flushes).toBe(0)
})

test("keeps the form recoverable when first launch completion fails", async () => {
  const attempts: string[] = []

  const { submission } = setup({
    finish: () => {
      attempts.push("finish")

      return attempts.length === 1 ? Promise.reject(new Error("IPC bridge unavailable")) : Promise.resolve("/tmp")
    },
  })

  expect(await submission.submit("Ada", true)).toEqual({ type: "finish-failed" })
  expect(await submission.submit("Ada", true)).toEqual({ type: "completed", directory: "/tmp" })
  expect(attempts).toEqual(["finish", "finish"])
})

test("a submission in flight rejects a second one and saves once", async () => {
  const pending = Promise.withResolvers<string | null>()

  const { submission, calls } = setup({ finish: () => pending.promise })

  const first = submission.submit("Ada", true)
  const second = submission.submit("Ada", true)

  expect(await second).toEqual({ type: "busy" })
  expect(calls.saved).toEqual(["Ada"])

  pending.resolve("/tmp")
  expect(await first).toEqual({ type: "completed", directory: "/tmp" })
  expect(calls.finished).toEqual([true])
})

test("a failed workspace opens again only through retry", async () => {
  const attempts: Array<string | null> = []
  let fail = true

  const workspace = createWorkspaceAttempt(async (directory) => {
    attempts.push(directory)

    if (fail) throw new Error("workspace unavailable")
  })

  expect(await workspace.run("/tmp/project")).toBe(false)
  expect(workspace.pending).toBe("/tmp/project")

  fail = false
  expect(await workspace.retry()).toBe(true)
  expect(workspace.pending).toBeUndefined()
  expect(attempts).toEqual(["/tmp/project", "/tmp/project"])
  expect(await workspace.retry()).toBe(false)
})

test("a completed launch without a directory creates no draft", async () => {
  const { submission } = setup({ finish: () => Promise.resolve(null) })


  expect(await submission.submit("Ada", true)).toEqual({ type: "completed", directory: null })
})
