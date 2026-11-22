import { expect, test } from "@playwright/test"
import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { createProviderFixture } from "../support/quote-provider"
import { createQuoteHarness, type QuoteHarness } from "../quote/harness"

/**
 * `script_execute` acceptance in the real Electron application.
 *
 * The renderer, composer, backend, permission lifecycle, sandbox, launcher and Python are the
 * production implementations. Only the model is scripted: the fixture answers with a real OpenAI
 * tool call, so the application itself decides what to run, what to record and how each state is
 * presented. Screenshots go to the phase's verification artifact directory, beside the report that
 * references them.
 */

const screenshots = path.join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "..",
  "doc",
  "audit",
  "script-execution",
  "screenshots",
)

const provider = createProviderFixture()

let harness: QuoteHarness

let project = ""

let workspace = ""

type ToolPart = { name: string; status: string; error: string; output: string; created: number }

/** When the current scenario submitted its prompt, so a previous scenario's part is never reused. */
let mark = 0

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  await provider.start()
  harness = createQuoteHarness(provider, { artifacts: screenshots })
  await harness.launch()
  await harness.capture("application-startup", {
    testCaseID: "APP-STARTUP",
    feature: "application",
    note: "first application window after the backend is ready",
  })
  project = "script acceptance"
  workspace = path.join(harness.backend.root, "workspace", "script-acceptance")
  await harness.createProjectAt(project, workspace)
  // A repository gives the turn diff a baseline, which is what File Activity reconciles against.
  execFileSync("git", ["init"], { cwd: workspace, stdio: "ignore" })
  execFileSync(
    "git",
    ["-c", "user.email=e2e@openbots.ai", "-c", "user.name=E2E", "commit", "--allow-empty", "-m", "baseline"],
    { cwd: workspace, stdio: "ignore" },
  )
})

test.afterAll(async () => {
  await harness?.close()
  provider?.stop()
})

const page = () => harness.page!

const editor = () => page().locator('[data-component="composer-editor"]')

const submit = () => page().locator('[data-action="composer-submit"]')

// The application surfaces a turn's recorded changes through Response Changes.
const activity = () => page().locator('[data-component="response-changes-summary"]').last()

const activityPanel = () => page().locator('[data-component="response-changes-panel"]')

/** The tool parts the backend recorded for a conversation, with their real terminal state. */
async function toolParts(sessionID: string): Promise<ToolPart[]> {
  const messages = await harness.messages(sessionID)

  return messages.flatMap((message) =>
    (message.content ?? []).flatMap((part) => {
      const value = part as unknown as {
        type?: string
        t?: string
        name?: string
        time?: { created?: number }
        state?: string | {
          status?: string
          error?: { message?: string }
          content?: ReadonlyArray<{ text?: string }>
          metadata?: unknown
        }
      }

      if (value.type !== "tool" && value.t !== "tool") return []
      const state = value.state
      const status = typeof state === "string" ? state : (state?.status ?? "")
      const error = typeof state === "object" && state ? (state.error?.message ?? "") : ""

      // A completed tool records its text in `content` and its structured record in `metadata`; both
      // are the execution's own evidence, so a scenario can assert on either.
      const text =
        typeof state === "object" && state && Array.isArray(state.content)
          ? state.content.flatMap((item) => (typeof item?.text === "string" ? [item.text] : [])).join("\n")
          : ""

      const metadata = typeof state === "object" && state ? JSON.stringify(state.metadata ?? {}) : ""

      return [
        { name: value.name ?? "", status, error, output: `${text}\n${metadata}`, created: value.time?.created ?? 0 },
      ]
    }),
  )
}

/**
 * Waits until the script tool reached a terminal state and returns its recorded part.
 *
 * The request may be worked by the conversation itself or by an agent it dispatches the work to, and
 * the tool's record then belongs to that conversation. The search therefore covers every session the
 * backend knows about, not only the one the prompt created, so a delegated run is still found.
 */
async function settledScript(sessionID: string) {
  let part: ToolPart | undefined
  await expect
    .poll(
      async () => {
        const sessions = [sessionID, ...(await harness.sessionIDs().catch(() => [] as string[]))]

        for (const candidate of new Set(sessions)) {
          const found = (await toolParts(candidate).catch(() => [] as ToolPart[])).find(
            (entry) =>
              entry.name === "script_execute" &&
              entry.created >= mark &&
              (entry.status === "completed" || entry.status === "error"),
          )

          if (found !== undefined) {
            part = found
            break
          }
        }

        return part?.status ?? "missing"
      },
      { timeout: 240_000, intervals: [750] },
    )
    .toMatch(/^(completed|error)$/)

  return part!
}

/** Runs one script through a scripted model turn and returns the conversation it belongs to. */
async function drive(request: string, args: Record<string, unknown>, options: { approve?: boolean } = {}) {
  provider.setChat("The script run is recorded below.")
  provider.setScript([{ toolCalls: [{ name: "script_execute", args }] }])
  // The mark is taken before the prompt, so only a part this scenario produced can be accepted.
  mark = Date.now()
  const session = await harness.prompt(project, request)

  if (options.approve === false) return session
  // A script is arbitrary code, so every scenario but the approval acceptance itself answers the
  // prompt the same way a person would before the run can start.
  const pending = page().locator('[data-component="inline-permission-card"][data-state="pending"]').last()
  await expect(pending).toBeVisible({ timeout: 60_000 })
  await pending.getByRole("button", { name: "Allow once", exact: true }).click()

  return session
}

/**
 * What the renderer actually mounted, for a failure that no backend record explains.
 *
 * A missing panel has two different causes - a run that was never recorded, and a panel whose lookup
 * found nothing - and they need opposite fixes, so the evidence names both sides.
 */
async function mounted() {
  return page().evaluate(() =>
    [...document.querySelectorAll("[data-component]")]
      .map((node) => node.getAttribute("data-component") ?? "")
      .filter((name) => name.length > 0),
  )
}

test("APP-MAIN-CHAT the application shows a real conversation in the main chat", async () => {
  provider.setChat("OpenBots is ready in this project.")
  await harness.ask(project, "Show the main chat")
  await expect(editor()).toBeVisible({ timeout: 60_000 })
  await harness.capture("main-chat", {
    testCaseID: "APP-MAIN-CHAT",
    feature: "application",
    note: "a new conversation in a real project",
  })
})

test("VISUAL-MERMAID a diagram renders in the real conversation", async () => {
  provider.setChat(
    [
      "The flow is shown below.",
      "",
      "```mermaid",
      "flowchart TD",
      "  Request[Request] --> Plan[Plan]",
      "  Plan --> Verify[Verify]",
      "```",
    ].join("\n"),
  )
  await harness.ask(project, "Draw the acceptance flow")
  const diagram = page().locator('[data-component="visualization"][data-kind="mermaid"]').last()
  await expect(diagram).toBeVisible({ timeout: 60_000 })
  await expect(diagram.locator('[data-slot="visualization-diagram"] svg').first()).toBeVisible({ timeout: 30_000 })
  await harness.capture("mermaid-diagram", {
    testCaseID: "VISUAL-MERMAID",
    feature: "application",
    locator: diagram,
    note: "the Mermaid renderer's own diagram, not a storybook fixture",
  })
  await harness.capture("mermaid-window", {
    testCaseID: "VISUAL-MERMAID",
    feature: "application",
    note: "the diagram in the real conversation",
  })
})

test("SCRIPT-DESKTOP-A a successful script shows its execution and its created file", async () => {
  const session = await drive("Generate the acceptance report artifact", {
    language: "python",
    purpose: "generate the acceptance artifact",
    source: [
      "from pathlib import Path",
      "report = Path('acceptance-artifact.txt')",
      "report.write_text('generated by script_execute\\n', encoding='utf-8')",
      "print('wrote', report.name, report.stat().st_size, 'bytes')",
    ].join("\n"),
  })

  const part = await settledScript(session)

  // The real execution completed, in the project, with its own recorded outcome.
  expect(part.status, part.error).toBe("completed")
  expect(part.output).toContain("Script completed")
  expect(part.output).toContain("wrote acceptance-artifact.txt")
  expect(part.output).toMatch(/Script completed \(exit 0/)
  // Python translates newlines on Windows, so the content is compared with its line endings normalized.
  expect((await readFile(path.join(workspace, "acceptance-artifact.txt"), "utf8")).replaceAll("\r\n", "\n")).toBe(
    "generated by script_execute\n",
  )
  // The result carries its execution identity, purpose and artifacts.
  expect(part.output).toContain("sc_")
  expect(part.output).toContain("acceptance-artifact.txt")
  const scriptRow = page().locator('[data-component="tool-trigger"]').first()
  await expect(scriptRow).toBeVisible({ timeout: 120_000 })
  await harness.capture("script-completed")
  // Expand the recorded tool so the image carries the run's own exit status and output, not only
  // the approval that preceded it.
  await scriptRow.click()
  await harness.capture("script-success-detail")

  // The file the run created is real activity: the tool records it and the turn's Response Changes
  // summary names it. Both halves are asserted, so a backend record without a mounted panel fails.
  const recorded = (await harness.messages(session))
    .flatMap((message) => message.content ?? [])
    .filter((part) => (part as { type?: string }).type === "tool")

  expect(
    recorded.some((part) => {
      const files = (part as { state?: { metadata?: { files?: unknown } } }).state?.metadata?.files

      return Array.isArray(files) && files.some((file) => (file as { file?: string }).file === "acceptance-artifact.txt")
    }),
  ).toBe(true)
  await expect(activity()).toBeVisible({ timeout: 30_000 })
  // Capture the summary before asserting its text: the image is the evidence for what the renderer
  // actually shows, including a count-only summary that would fail the assertion below.
  await harness.capture("script-file-activity")
  await activity().click()
  await expect(activityPanel()).toBeVisible({ timeout: 30_000 })
  await harness.capture("script-file-activity-panel", { locator: activityPanel() })
  await page().keyboard.press("Escape")
  await expect(activity()).toContainText("acceptance-artifact.txt")
  console.log(`[script-desktop] mounted: ${(await mounted()).join(", ")}`)
  await expect(page().locator('[data-component="tool-trigger"]').first()).toBeVisible({ timeout: 60_000 })
})

test("SCRIPT-DESKTOP-B a failing script is reported as failed, never as verified", async () => {
  const session = await drive("Run the failing acceptance script", {
    language: "python",
    purpose: "fail on purpose",
    source: ["print('about to fail')", "raise SystemExit(3)"].join("\n"),
  })

  const part = await settledScript(session)

  expect(part.status, part.error).toBe("completed")
  expect(part.output).toContain("Script failed")
  expect(part.output).toContain("exit 3")
  // A non-zero exit is never a verified task.
  expect(part.output).not.toContain("Script completed")
  await harness.capture("script-failed")
})

test("SCRIPT-DESKTOP-C a script that outlives its timeout is reported as timed out", async () => {
  const session = await drive("Run the timeout acceptance script", {
    language: "python",
    purpose: "exceed the timeout",
    timeoutMs: 3_000,
    source: ["import time", "print('started', flush=True)", "time.sleep(120)", "print('never')"].join("\n"),
  })

  const part = await settledScript(session)

  expect(part.status, part.error).toBe("completed")
  expect(part.output).toContain("Script timed_out")
  expect(part.output).toContain("exceeded its 3000 ms timeout")
  await harness.capture("script-timeout")
})

test("SCRIPT-DESKTOP-D cancelling a running script reports cancellation without a stale output path", async () => {
  const session = await drive("Run the cancellable acceptance script", {
    language: "python",
    purpose: "cancel a running script",
    timeoutMs: 120_000,
    source: ["import time", "print('running', flush=True)", "time.sleep(120)", "print('never')"].join("\n"),
  })

  // The composer's own control becomes Stop while the turn runs; it is the user's cancellation path.
  await expect(submit()).toHaveAttribute("aria-label", "Stop", { timeout: 240_000 })
  await expect(page().locator("body")).toContainText("running", { timeout: 240_000 })
  await harness.capture("script-running")
  await submit().click()

  const part = await settledScript(session)
  // Reported behaviour, pinned: stopping the turn interrupts the tool call, so the conversation shows
  // an interrupted error rather than the tool's own `cancelled` result. The execution still ends, and
  // no deleted capture path is reported: the process is gone and nothing points at removed output.
  expect(part.status, part.error).toBe("error")
  expect(part.error).toContain("interrupted")
  expect(part.output).not.toMatch(/\.out\b/)
  console.log("[script-desktop] cancellation surfaced as an interrupted tool call, not a cancelled result")
  await harness.capture("script-cancelled")
})

test("SCRIPT-DESKTOP-E a dry run cannot write, and reports no file activity", async () => {
  const session = await drive("Run the dry-run acceptance script", {
    language: "python",
    purpose: "deny writes during a dry run",
    dryRun: true,
    source: [
      "from pathlib import Path",
      "try:",
      "    Path('dry-run-should-not-exist.txt').write_text('written', encoding='utf-8')",
      "    print('write allowed')",
      "except OSError as error:",
      "    print('write denied', type(error).__name__)",
    ].join("\n"),
  })

  const part = await settledScript(session)

  expect(part.status, part.error).toBe("completed")
  expect(part.output).toContain("Dry run: read-only")
  expect(part.output).toContain("write denied")
  expect(part.output).not.toContain("write allowed")
  // The confinement denied the write, so nothing was created and nothing is claimed as changed.
  expect(existsSync(path.join(workspace, "dry-run-should-not-exist.txt"))).toBe(false)
  await harness.capture("script-dry-run")
})

test("SCRIPT-DESKTOP-F retained execution evidence survives an application restart", async () => {
  const session = await drive("Retain the acceptance script for replay", {
    language: "python",
    purpose: "retain the acceptance script",
    retention: "always",
    source: "print('retained evidence')",
  })

  const part = await settledScript(session)
  expect(part.status, part.error).toBe("completed")
  expect(part.output).toContain("retained")
  expect((await toolParts(session)).filter((candidate) => candidate.name === "script_execute")).toHaveLength(1)
  const title = await harness.title(session)

  await harness.restart()
  await harness.openConversation(title)

  // One execution record, same terminal state, after the restart.
  const after = (await toolParts(session)).filter((candidate) => candidate.name === "script_execute")
  expect(after).toHaveLength(1)
  expect(after[0]?.status).toBe("completed")
  expect(after[0]?.output).toContain("retained evidence")
  await expect(page().locator('[data-component="tool-trigger"]').first()).toBeVisible({ timeout: 120_000 })
  await harness.capture("script-after-restart")
  console.log(`[script-desktop] mounted after restart: ${(await mounted()).join(", ")}`)
  expect(harness.logs.filter((log) => log.startsWith("[pageerror]"))).toEqual([])
})

test("SCRIPT-DESKTOP-G the project still accepts a new execution after a restart", async () => {
  const session = await drive("Run the post-restart acceptance script", {
    language: "python",
    purpose: "post-restart execution",
    source: "print('after restart')",
  })

  const part = await settledScript(session)

  expect(part.status, part.error).toBe("completed")
  expect(part.output).toContain("Script completed")
  expect(part.output).toContain("after restart")
  await expect(editor()).toBeVisible({ timeout: 120_000 })
  await harness.capture("script-post-restart")
})

/**
 * Positive and negative acceptance for the approval gate: the prompt appears, nothing runs before it
 * is answered, denial leaves no side effect, and approval runs the exact script that was shown.
 */
test("SCRIPT-DESKTOP-H a script run requires approval, and denial prevents every side effect", async () => {
  const marker = "approval-gate.txt"

  const pending = () =>
    page().locator('[data-component="inline-permission-card"][data-state="pending"]').last()

  // Denial: the prompt is the only thing that happened.
  const denied = await drive(
    "Run the approval-gated script",
    {
      language: "python",
      purpose: "prove the approval gate",
      source: [
        "from pathlib import Path",
        `Path(${JSON.stringify(marker)}).write_text('approved', encoding='utf-8')`,
        "print('ran after approval')",
      ].join("\n"),
    },
    { approve: false },
  )

  // The request must be visible to this session before the renderer can show it, so a missing card
  // has exactly one of two causes and the failure names which one.
  await expect
    .poll(
      async () => {
        const reply = await harness.client().get(`/api/session/${denied}/permission`)
        const body = reply.body as { data?: ReadonlyArray<{ id: string }> } | undefined

        return body?.data?.length ?? 0
      },
      { timeout: 60_000, message: "the session exposes the pending script approval" },
    )
    .toBeGreaterThan(0)
  await expect(pending()).toBeVisible({ timeout: 60_000 })
  // No execution before the answer, so the script's own first statement cannot have run.
  expect(existsSync(path.join(workspace, marker))).toBe(false)
  const before = (await toolParts(denied)).find((candidate) => candidate.name === "script_execute")
  expect(before?.status).toBe("running")
  expect(before?.output ?? "").not.toContain("Script completed")
  await harness.capture("script-approval-pending")
  await pending().getByRole("button", { name: "Reject", exact: true }).click()

  const refused = await settledScript(denied)
  expect(refused.status).toBe("error")
  expect(refused.output).not.toContain("Script completed")
  expect(existsSync(path.join(workspace, marker))).toBe(false)
  await harness.capture("script-approval-denied")

  // Approval: the same run executes exactly once, and its output is the script's own.
  const approved = await drive(
    "Run the approved script",
    {
      language: "python",
      purpose: "run after approval",
      source: [
        "from pathlib import Path",
        `Path(${JSON.stringify(marker)}).write_text('approved', encoding='utf-8')`,
        "print('ran after approval')",
      ].join("\n"),
    },
    { approve: false },
  )

  await expect(pending()).toBeVisible({ timeout: 60_000 })
  await pending().getByRole("button", { name: "Allow once", exact: true }).click()

  const completed = await settledScript(approved)
  expect(completed.status, completed.error).toBe("completed")
  expect(completed.output).toContain("Script completed")
  expect(completed.output).toContain("ran after approval")
  expect(await readFile(path.join(workspace, marker), "utf8")).toBe("approved")
  expect((await page().locator('[data-component="inline-permission-card"][data-state="pending"]').count())).toBe(0)
  await harness.capture("script-approval-approved")
})
