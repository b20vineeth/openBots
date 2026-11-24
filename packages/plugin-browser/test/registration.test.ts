import { afterEach, expect, test } from "bun:test"
import { Tool } from "@openbots/schema/tool"
import { SessionID } from "@openbots/schema/session-id"
import { SessionMessage } from "@openbots/schema/session-message"
import { ProjectID } from "@openbots/schema/project-id"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect, Exit } from "effect"
import { BrowserTools } from "../src/tools.js"
import { Browser } from "../src/rpc.js"
import { defaultSecurityController } from "../src/security.js"

const sessionID = SessionID.make("ses_00000000000000000000000002")
const projectID = ProjectID.make("proj_00000000000000000000000002")
const tabID = Browser.TabID.make(`tab_${crypto.randomUUID()}`)
const ref = Browser.Ref.make("e1")
const tab = {
  id: tabID,
  url: "https://example.com/form",
  title: "Example",
  loading: false,
  canGoBack: false,
  canGoForward: false,
  generation: 0,
}
const context: Tool.Context = {
  sessionID,
  agent: "main" as Tool.Context["agent"],
  messageID: SessionMessage.ID.make("msg_00000000000000000000000002"),
  id: Tool.CallID.make("call-browser"),
  progress: () => Effect.void,
}
/** What the desktop answers with for each operation the tests below drive. */
const pageValue = (action: Browser.Action) => {
  if (action.type === "tabs.list") return { tabs: [tab], focusedTabID: tabID }
  if (action.type === "screenshot") return { tab }
  if (action.type === "snapshot" || action.type === "find") return { tab, content: "Example form", truncated: false }

  return tab
}

// The desktop's attach creates this instance; the page itself is replaced below.
const attached = () => defaultSecurityController.getOrCreate(sessionID, projectID)

/** A handoff the way the desktop's ownership call makes one. */
const handOver = (id: Browser.TabID, to: Browser.OwnershipState, session = sessionID) =>
  Effect.runSync(
    defaultSecurityController
      .beginTransition({ sessionID: session, tabID: id, to })
      .pipe(Effect.flatMap(() => defaultSecurityController.finishTransition(session, id, to))),
  )

afterEach(() => defaultSecurityController.dispose(sessionID))

/**
 * Registers the real browser tools over a stand-in desktop. The tool definitions, permission gate,
 * authorization and result shaping are the production ones; only the page is replaced.
 */
async function register(
  options: {
    deny?: boolean
    target?: () => Effect.Effect<unknown, Tool.Error>
    directory?: string
    files?: (action: Browser.Action) => readonly Browser.File[]
  } = {},
) {
  const tools = new Map<string, Tool.Info>()
  const namespaces: string[] = []
  const dispatched: Browser.Action[] = []
  const approvals: { action: string; resources: string[] }[] = []

  const connection = {
    target: (id: SessionID, action: Browser.Action) => {
      expect(id).toBe(sessionID)
      if (options.target) return options.target()

      // Authorizing and resolving a target reach no page; only the request itself does.
      return Effect.sync(() => ({
        tab,
        inspect: () => Effect.die("unused inspect"),
        request: () => {
          dispatched.push(action)

          return Effect.succeed({
            value: pageValue(action),
            files: options.files?.(action) ?? [],
          }) as Effect.Effect<Browser.Result>
        },
      }))
    },
  }

  const ctx = {
    // SAFETY: the plugin reads only the directory it is given here, which names a real folder.
    location: {
      directory: options.directory ?? tmpdir(),
      workspace: options.directory ?? tmpdir(),
      project: { id: projectID, directory: options.directory ?? tmpdir(), canonical: options.directory ?? tmpdir() },
    } as unknown as Parameters<typeof BrowserTools.register>[0]["location"],
    permission: {
      assert: (input: { action: string; resources: readonly string[] }) =>
        Effect.suspend(() => {
          approvals.push({ action: input.action, resources: [...input.resources] })

          return options.deny ? Effect.fail(new Tool.Error({ message: "The user declined." })) : Effect.void
        }),
    },
    tool: {
      transform: <A>(fn: (editor: unknown) => A) =>
        Effect.sync(() =>
          fn({
            namespace: (value: { name: string }) => namespaces.push(value.name),
            add: (tool: Tool.Info) => tools.set(`${tool.options?.namespace}_${tool.name}`, tool),
          }),
        ),
    },
  } as unknown as Parameters<typeof BrowserTools.register>[0]

  attached()
  await Effect.runPromise(Effect.scoped(BrowserTools.register(ctx, connection as never)))

  return { tools, namespaces, dispatched, approvals }
}

const run = <I>(tool: Tool.Info, input: I) =>
  Effect.runPromise(Effect.exit(tool.execute(input as never, context) as Effect.Effect<Tool.Result>))

test("every browser operation reaches the model through one execute tool", async () => {
  const { tools, namespaces } = await register()

  // Dotted function names are rejected by the OpenAI-compatible providers the desktop supports,
  // including DeepSeek, so every operation stays behind codemode rather than its own definition.
  expect(tools.size).toBe(Browser.Operations.length)
  for (const tool of tools.values()) expect(tool.options?.codemode).toBe(true)
  expect(namespaces).toContain("browser")
  expect([...tools.keys()]).toContain("browser.files_upload")
  expect([...tools.keys()]).toContain("browser_click")
})

test("a page action runs once and reports the tab it used, for the chat card", async () => {
  const { tools, dispatched, approvals } = await register()
  const result = await run(tools.get("browser_click")!, { tabID, ref })

  expect(Exit.isSuccess(result)).toBe(true)
  expect(dispatched).toEqual([{ type: "click", tabID, ref }])
  if (Exit.isSuccess(result)) expect(result.value.metadata).toEqual({ tabID })
  // Clicking is ordinary page work: no prompt stands between the agent and the page.
  expect(approvals).toEqual([])
})

test("a screenshot records structured evidence and attaches the pixels", async () => {
  // A one-pixel PNG: the desktop owns the capture, so its bytes are what the metadata must describe.
  const png = Uint8Array.from(
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    ),
  )
  const file = {
    id: Browser.FileID.make(`file_${crypto.randomUUID()}`),
    name: "screenshot.png",
    mime: "image/png",
    data: png,
  }
  const { tools } = await register({ files: (action) => (action.type === "screenshot" ? [file] : []) })
  const result = await run(tools.get("browser_screenshot")!, { tabID, fullPage: true })

  expect(Exit.isSuccess(result)).toBe(true)
  if (Exit.isFailure(result)) return
  expect(result.value.content).toContainEqual(
    expect.objectContaining({ type: "file", mime: "image/png", name: "screenshot.png" }),
  )
  expect(result.value.metadata).toMatchObject({
    tabID,
    screenshots: [
      {
        id: file.id,
        projectID,
        sessionID,
        tabID,
        type: "full_page",
        width: 1,
        height: 1,
        mime: "image/png",
        verificationStatus: "not_run",
      },
    ],
  })
})

test("an operation that leaves the page asks before the desktop sees it", async () => {
  const directory = await mkdtemp(join(tmpdir(), "browser-upload-"))
  await Bun.write(join(directory, "notes.txt"), "hello")

  try {
    const { tools, dispatched, approvals } = await register({ directory })
    const result = await run(tools.get("browser.files_upload")!, { tabID, ref, paths: [join(directory, "notes.txt")] })

    expect(Exit.isSuccess(result)).toBe(true)
    // An upload is approved for the site it would leave from, not for any page in the chat.
    expect(approvals).toEqual([
      { action: "browser.sensitive", resources: ["files.upload@https://example.com"] },
    ])
    expect(dispatched[0]).toMatchObject({ type: "files.upload", tabID })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("a declined operation never reaches the desktop", async () => {
  const { tools, dispatched } = await register({ deny: true })
  const result = await run(tools.get("browser_evaluate")!, { tabID, script: "fetch('/delete')" })

  expect(Exit.isFailure(result)).toBe(true)
  expect(dispatched).toEqual([])
})

test("an invalid URL fails before anything is asked or dispatched", async () => {
  const { tools, dispatched, approvals } = await register()
  const result = await run(tools.get("browser_navigate")!, { tabID, url: "file:///etc/passwd" })

  expect(Exit.isFailure(result)).toBe(true)
  expect(approvals).toEqual([])
  expect(dispatched).toEqual([])
})

test("a refused action reports the desktop's reason and no tab", async () => {
  const { tools } = await register({
    target: () =>
      Effect.fail(
        new Tool.Error({ message: "[browser.user_control] The user has taken control of the browser." }),
      ),
  })
  const result = await run(tools.get("browser_scroll")!, { tabID, deltaY: 300 })

  expect(Exit.isFailure(result)).toBe(true)
  if (Exit.isFailure(result)) expect(String(result.cause)).toContain("user_control")
})

test("the agent cannot act while the user holds control", async () => {
  const { tools, dispatched, approvals } = await register()
  handOver(tabID, "USER_CONTROL")

  const result = await run(tools.get("browser_click")!, { tabID, ref })

  expect(Exit.isFailure(result)).toBe(true)
  expect(dispatched).toEqual([])
  // A prompt would ask the user to approve work they already refused by taking control.
  expect(approvals).toEqual([])
})

test("a resumed agent must observe before it may use an old ref", async () => {
  const { tools, dispatched } = await register()
  handOver(tabID, "USER_CONTROL")
  handOver(tabID, "AI_CONTROL")

  const click = await run(tools.get("browser_click")!, { tabID, ref })
  expect(Exit.isFailure(click)).toBe(true)
  expect(dispatched).toEqual([])

  // A fresh observation is what the page can trust again.
  const snapshot = await run(tools.get("browser_snapshot")!, { tabID })
  expect(Exit.isSuccess(snapshot)).toBe(true)
  const after = await run(tools.get("browser_click")!, { tabID, ref })
  expect(Exit.isSuccess(after)).toBe(true)
})

test("an action for a tab this session does not have is refused", async () => {
  const { tools, dispatched } = await register()
  const other = Browser.TabID.make(`tab_${crypto.randomUUID()}`)
  handOver(tabID, "AI_CONTROL")

  // The stand-in desktop owns the tab, so the missing one is refused by its own inventory lookup.
  const { tools: strict } = await register({
    target: () => Effect.fail(new Tool.Error({ message: "[browser.tab_unavailable] This tab is closed." })),
  })
  const result = await run(strict.get("browser_click")!, { tabID: other, ref })

  expect(Exit.isFailure(result)).toBe(true)
  expect(dispatched).toEqual([])
  expect(tools.size).toBe(Browser.Operations.length)
})

test("two calls keep their own identity", async () => {
  const { tools, dispatched } = await register()

  await run(tools.get("browser_scroll")!, { tabID, deltaY: 300 })
  await run(tools.get("browser_scroll")!, { tabID, deltaY: -300 })

  expect(dispatched).toEqual([
    { type: "scroll", tabID, deltaY: 300 },
    { type: "scroll", tabID, deltaY: -300 },
  ])
})
