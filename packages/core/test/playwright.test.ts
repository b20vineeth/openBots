import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import type { Driver, Handle, ScreenshotInput, Snapshot } from "../src/playwright/driver.js"
import { create } from "../src/playwright/manager.js"
import { check, generate, parse, signature } from "../src/playwright/tests.js"

const scope = { projectID: "proj-1", sessionID: "ses-1" }
const foreign = { projectID: "proj-2", sessionID: "ses-2" }
const temporary: string[] = []

afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const snapshot: Snapshot = {
  url: "http://example.test/login",
  title: "Sign in",
  text: "Email Password Sign in",
  headings: ["Sign in"],
  links: ["http://example.test/help"],
  fields: ["email", "password"],
}

function fakeDriver(options: { slow?: boolean; available?: boolean; crash?: boolean } = {}) {
  const closed: string[] = []
  const launched: string[] = []
  let page = "http://example.test/login"
  const screenshots: ScreenshotInput[] = []
  const handle = (name: string): Handle => ({
    goto: (url) =>
      Effect.sync(() => {
        page = url
      }),
    newTab: () => Effect.void,
    tabs: () => Effect.succeed([]),
    selectTab: () => Effect.void,
    closeTab: () => Effect.void,
    click: () => (options.slow === true ? Effect.sleep("80 millis") : Effect.void),
    fill: () => Effect.void,
    type: () => Effect.void,
    select: () => Effect.void,
    upload: () => Effect.void,
    download: () => Effect.void,
    press: () => Effect.void,
    scroll: () => Effect.void,
    wait: () => Effect.void,
    inspect: () =>
      Effect.succeed({
        ...snapshot,
        url: page,
      }),
    screenshot: (input) =>
      Effect.sync(() => {
        screenshots.push(input)
      }),
    startTrace: () => Effect.void,
    stopTrace: () => Effect.void,
    console: () => ["console error: boom"],
    network: () => ["GET http://example.test/api — failed"],
    alive: () => options.crash !== true,
    close: () =>
      Effect.sync(() => {
        closed.push(name)
      }),
  })
  const driver: Driver = {
    available: () => Effect.succeed(options.available ?? true),
    launch: (input) =>
      Effect.sync(() => {
        launched.push(`launch:${input.engine}:${input.headless}`)
        return handle(`launch-${launched.length}`)
      }),
    connect: (endpoint) =>
      Effect.sync(() => {
        launched.push(`connect:${endpoint}`)
        return handle(`connect-${launched.length}`)
      }),
  }
  return { driver, closed, launched, screenshots }
}

type Settled<A, E> = { readonly value: A } | { readonly failure: E }
const settle = <A extends object, E>(effect: Effect.Effect<A, E>): Promise<Settled<A, E>> =>
  Effect.runPromise(effect.pipe(Effect.catch((error) => Effect.succeed({ failure: error })))).then((result) =>
    "failure" in result ? result : { value: result },
  ) as Promise<Settled<A, E>>

type Manager = ReturnType<typeof create>

const launch = (manager: Manager, input: Partial<Parameters<Manager["create"]>[0]> = {}) =>
  settle(manager.create({ ...scope, artifactsDir: "/tmp/browser", ...input }))

const ready = async (manager: Manager, input: Partial<Parameters<Manager["create"]>[0]> = {}) => {
  const result = await launch(manager, input)
  if ("failure" in result) throw new Error(`launch failed: ${result.failure.message}`)
  return result.value
}

describe("browser session manager", () => {
  test("launches an isolated headless session owned by the project and conversation", async () => {
    const fake = fakeDriver()
    const manager = create({ driver: fake.driver })
    const session = await ready(manager, { artifactsDir: "/tmp/browser" })

    expect(session.status).toBe("ready")
    expect(session.engine).toBe("chromium")
    expect(session.mode).toBe("isolated")
    expect(session.headless).toBe(true)
    expect(await Effect.runPromise(manager.list(scope))).toHaveLength(1)
    expect(await Effect.runPromise(manager.list(foreign))).toHaveLength(0)
    expect(fake.launched).toEqual(["launch:chromium:true"])
  })

  test("refuses another conversation's session", async () => {
    const fake = fakeDriver()
    const manager = create({ driver: fake.driver })
    const session = await ready(manager)

    const denied = await settle(manager.get(session.id, foreign))
    expect("failure" in denied && denied.failure.code).toBe("forbidden")
  })

  test("reports an unknown session instead of inventing one", async () => {
    const manager = create({ driver: fakeDriver().driver })
    const missing = await settle(manager.get("nope", scope))
    expect("failure" in missing && missing.failure.code).toBe("not_found")
  })

  test("enforces the concurrent session limit", async () => {
    const manager = create({ driver: fakeDriver().driver, maxSessions: 1 })
    await ready(manager)

    const limited = await launch(manager)
    expect("failure" in limited && limited.failure.code).toBe("limit")
  })

  test("refuses an engine whose runtime is unavailable", async () => {
    const manager = create({ driver: fakeDriver({ available: false }).driver })
    const unavailable = await launch(manager, { engine: "firefox" })
    expect("failure" in unavailable && unavailable.failure.code).toBe("unavailable")
  })

  test("navigates and reports the page URL with console and network context", async () => {
    const fake = fakeDriver()
    const manager = create({ driver: fake.driver })
    const session = await ready(manager)

    const result = await settle(
      manager.act(session.id, scope, { action: "navigate", url: "http://example.test/login?token=secret" }),
    )
    expect("failure" in result).toBe(false)
    if ("value" in result) {
      expect(result.value.ok).toBe(true)
      expect(result.value.url).toBe("http://example.test/login")
      expect(result.value.console).toHaveLength(1)
      expect(result.value.network).toHaveLength(1)
    }
    expect((await Effect.runPromise(manager.get(session.id, scope))).actions).toBe(1)
  })

  test("times out an action and records the failure on the session", async () => {
    const manager = create({ driver: fakeDriver({ slow: true }).driver, timeoutMs: 10 })
    const session = await ready(manager, { timeoutMs: 10 })

    const result = await settle(
      manager.act(session.id, scope, { action: "click", locator: { by: "role", value: "button" } }),
    )
    expect("failure" in result && result.failure.code).toBe("timeout")
    expect((await Effect.runPromise(manager.get(session.id, scope))).error).toContain("timed out")
  })

  test("asserts page text and fails when the page does not contain it", async () => {
    const manager = create({ driver: fakeDriver().driver })
    const session = await ready(manager)

    const passed = await settle(manager.act(session.id, scope, { action: "assert", value: "Sign in" }))
    expect("failure" in passed).toBe(false)
    const failed = await settle(manager.act(session.id, scope, { action: "assert", value: "Dashboard" }))
    expect("failure" in failed && failed.failure.code).toBe("action_failed")
  })

  test("captures screenshot evidence inside the artifacts directory", async () => {
    const manager = create({ driver: fakeDriver().driver })
    const session = await ready(manager, { artifactsDir: "/tmp/artifacts" })

    const result = await settle(manager.act(session.id, scope, { action: "screenshot" }))
    if ("value" in result) {
      expect(result.value.evidence[0]?.kind).toBe("screenshot")
      expect(result.value.evidence[0]?.path).toBe(path.join("/tmp/artifacts", `${session.id}-1.png`))
    } else {
      throw new Error("screenshot failed")
    }
  })

  test("narrows a screenshot to an element or a region, keeping the full page as the default", async () => {
    const fake = fakeDriver()
    const manager = create({ driver: fake.driver })
    const session = await ready(manager, { artifactsDir: "/tmp/artifacts" })

    await settle(
      manager.act(session.id, scope, {
        action: "screenshot",
        text: "element.png",
        locator: { by: "role", value: "button", name: "Save" },
      }),
    )
    // An element is captured through its own locator; full-page never applies to it.
    expect(fake.screenshots.at(-1)).toEqual({
      path: path.resolve("/tmp/artifacts", "element.png"),
      locator: { by: "role", value: "button", name: "Save" },
    })

    await settle(
      manager.act(session.id, scope, {
        action: "screenshot",
        text: "region.png",
        region: { x: 10, y: 20, width: 300, height: 40 },
      }),
    )
    expect(fake.screenshots.at(-1)?.clip).toEqual({ x: 10, y: 20, width: 300, height: 40 })

    await settle(manager.act(session.id, scope, { action: "screenshot", text: "viewport.png", fullPage: false }))
    expect(fake.screenshots.at(-1)?.fullPage).toBe(false)

    await settle(manager.act(session.id, scope, { action: "screenshot", text: "page.png" }))
    // No framing asked for: the driver decides, and its default is the whole page.
    expect(fake.screenshots.at(-1)).toEqual({ path: path.resolve("/tmp/artifacts", "page.png") })
  })

  test("refuses a region that cannot describe a rectangle", async () => {
    const manager = create({ driver: fakeDriver().driver })
    const session = await ready(manager, { artifactsDir: "/tmp/artifacts" })

    for (const region of [
      { x: 0, y: 0, width: 0, height: 10 },
      { x: -1, y: 0, width: 10, height: 10 },
      { x: 0, y: 0, width: Number.NaN, height: 10 },
      { x: 0, y: 0, width: 20_001, height: 10 },
    ]) {
      const result = await settle(manager.act(session.id, scope, { action: "screenshot", region }))

      expect("failure" in result && result.failure.code).toBe("invalid")
    }
  })

  test("cancels a session, closes its handle and forgets it", async () => {
    const fake = fakeDriver()
    const manager = create({ driver: fake.driver })
    const session = await ready(manager)

    await Effect.runPromise(manager.cancel(session.id, scope))
    expect(fake.closed).toHaveLength(1)
    const gone = await settle(manager.act(session.id, scope, { action: "inspect" }))
    expect("failure" in gone && gone.failure.code).toBe("not_found")
  })

  test("closeAll releases every live browser", async () => {
    const fake = fakeDriver()
    const manager = create({ driver: fake.driver })
    await ready(manager)

    await Effect.runPromise(manager.closeAll())
    expect(fake.closed).toHaveLength(1)
    expect(await Effect.runPromise(manager.list(scope))).toHaveLength(0)
  })

  test("rejects a remote CDP endpoint and a non-Chromium engine", async () => {
    const manager = create({ driver: fakeDriver().driver })
    const remote = await launch(manager, { mode: "cdp", endpoint: "http://10.0.0.5:9222" })
    expect("failure" in remote && remote.failure.code).toBe("cdp_denied")

    const webkit = await launch(manager, { mode: "cdp", engine: "webkit", endpoint: "http://127.0.0.1:9222" })
    expect("failure" in webkit && webkit.failure.code).toBe("invalid")
  })

  test("connects to an authorized loopback CDP endpoint", async () => {
    const fake = fakeDriver()
    const manager = create({ driver: fake.driver })
    const session = await ready(manager, { mode: "cdp", endpoint: "http://127.0.0.1:9222" })
    expect(session.mode).toBe("cdp")
    expect(fake.launched).toEqual(["connect:http://127.0.0.1:9222"])
  })

  test("refuses file and credentialed navigation URLs", async () => {
    const manager = create({ driver: fakeDriver().driver })
    const session = await ready(manager)

    const file = await settle(manager.act(session.id, scope, { action: "navigate", url: "file:///etc/passwd" }))
    expect("failure" in file && file.failure.code).toBe("invalid")
    const credentials = await settle(
      manager.act(session.id, scope, { action: "navigate", url: "https://user:secret@example.test/" }),
    )
    expect("failure" in credentials && credentials.failure.code).toBe("invalid")
  })

  test("confines screenshots to the session artifacts directory", async () => {
    const artifacts = await mkdtemp(path.join(os.tmpdir(), "ob09-artifacts-"))
    temporary.push(artifacts)
    const manager = create({ driver: fakeDriver().driver })
    const session = await ready(manager, { artifactsDir: artifacts })

    const result = await settle(
      manager.act(session.id, scope, { action: "screenshot", text: "../../escape.png" }),
    )
    expect("failure" in result && result.failure.code).toBe("invalid")
  })

  test("refuses uploads outside the authorized project", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ob09-project-"))
    const artifacts = await mkdtemp(path.join(os.tmpdir(), "ob09-artifacts-"))
    const outside = path.join(os.tmpdir(), `ob09-outside-${crypto.randomUUID()}.txt`)
    temporary.push(root, artifacts, outside)
    await writeFile(outside, "secret")
    const manager = create({ driver: fakeDriver().driver })
    const session = await ready(manager, { root, artifactsDir: artifacts })

    const result = await settle(
      manager.act(session.id, scope, {
        action: "upload",
        locator: { by: "label", value: "File" },
        paths: [outside],
      }),
    )
    expect("failure" in result && result.failure.code).toBe("invalid")
  })

  test("persists structured action evidence without form values", async () => {
    const artifacts = await mkdtemp(path.join(os.tmpdir(), "ob09-artifacts-"))
    temporary.push(artifacts)
    const manager = create({ driver: fakeDriver().driver })
    const session = await ready(manager, { artifactsDir: artifacts })

    const result = await settle(
      manager.act(session.id, scope, {
        action: "fill",
        locator: { by: "label", value: "Password" },
        value: "supersecret",
      }),
    )
    expect("value" in result && result.value.status).toBe("ok")
    const log = await Bun.file(path.join(artifacts, "actions.ndjson")).text()
    const record = JSON.parse(log.trim()) as Record<string, unknown>
    expect(record).toMatchObject({
      tool: "playwright.fill",
      projectID: scope.projectID,
      sessionID: session.id,
      traceID: scope.sessionID,
      status: "ok",
    })
    expect(typeof record.durationMs).toBe("number")
    expect(log).not.toContain("supersecret")
  })

  test("reports a crashed browser instead of dispatching another action", async () => {
    const manager = create({ driver: fakeDriver({ crash: true }).driver })
    const session = await ready(manager)

    const result = await settle(manager.act(session.id, scope, { action: "inspect" }))
    expect("failure" in result && result.failure.code).toBe("crashed")
    expect((await Effect.runPromise(manager.get(session.id, scope))).status).toBe("failed")
  })
})

describe("generated Playwright tests", () => {
  const scenarios = [
    {
      name: "signs in with valid credentials",
      url: "http://example.test/login",
      steps: [
        { action: "fill" as const, locator: { by: "label" as const, value: "Email" }, value: "user@example.test" },
        { action: "click" as const, locator: { by: "role" as const, value: "button", name: "Sign in" } },
      ],
      assertions: ["Welcome"],
    },
  ]

  test("generates a deterministic spec with resilient locators", () => {
    const spec = generate({ title: "Login", scenarios })
    expect(spec).toContain('test.describe("Login"')
    expect(spec).toContain('test("signs in with valid credentials"')
    expect(spec).toContain('page.getByLabel("Email").fill("user@example.test")')
    expect(spec).toContain('page.getByRole("button", { name: "Sign in" }).click()')
    expect(spec).toBe(generate({ title: "Login", scenarios }))
  })

  test("parses passing and failing reporter suites", () => {
    const base = {
      projectID: "proj-1",
      sessionID: "ses-1",
      engine: "chromium" as const,
      mode: "isolated" as const,
      headless: true,
      startedAt: 1,
    }
    const passed = parse({
      ...base,
      json: {
        suites: [{ title: "Login", specs: [{ title: "signs in", ok: true, tests: [{ results: [{ status: "passed" }] }] }] }],
      },
    })
    expect(passed.status).toBe("passed")
    expect(passed.assertions[0]?.name).toBe("Login › signs in")

    const failed = parse({
      ...base,
      json: {
        suites: [
          {
            title: "Login",
            specs: [
              {
                title: "rejects bad passwords",
                ok: false,
                tests: [{ results: [{ status: "failed", error: { message: "token=abc123 was rejected" } }] }],
              },
            ],
          },
        ],
      },
    })
    expect(failed.status).toBe("failed")
    expect(failed.assertions[0]?.error).toContain("[redacted]")
  })

  test("a report with no results is not_run, never passed", () => {
    const run = parse({
      projectID: "proj-1",
      sessionID: "ses-1",
      engine: "chromium",
      mode: "isolated",
      headless: true,
      startedAt: 1,
      json: {},
    })
    expect(run.status).toBe("not_run")
    expect(check(run, "plan-1").status).toBe("blocked")
  })

  test("maps a failed run to a failed mandatory check with a stable signature", () => {
    const run = parse({
      projectID: "proj-1",
      sessionID: "ses-1",
      engine: "webkit",
      mode: "isolated",
      headless: true,
      startedAt: 1,
      json: {
        suites: [
          {
            specs: [
              {
                title: "adds to cart",
                ok: false,
                tests: [{ results: [{ status: "failed", error: { message: "timeout" } }] }],
              },
            ],
          },
        ],
      },
    })
    const report = check(run, "plan-1", "req-1")
    expect(report.status).toBe("failed")
    expect(report.mandatory).toBe(true)
    expect(report.evidence).toBeUndefined()
    expect(signature(run)).toBe("browser:webkit|adds to cart|timeout")
  })
})
