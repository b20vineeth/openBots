import { expect, test } from "@playwright/test"
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { createProviderFixture } from "../support/quote-provider"
import { createQuoteHarness, type QuoteHarness } from "../quote/harness"

/**
 * Real-process crash recovery for `script_execute`.
 *
 * The application, its backend and the sandboxed script are real processes. The crash is a genuine
 * `TerminateProcess` on the application's own main process and then on its backend - never an
 * exception, a mock or a simulated failure - so the state a restart has to recover from is the state
 * a power loss leaves behind. Every process signalled here is one this harness launched and whose pid
 * it read from its own profile registration.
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

/** A script that announces itself, then runs long enough to be killed mid-execution. */
const longRunning = (marker: string) =>
  [
    "import os, pathlib, time",
    `out = pathlib.Path(${JSON.stringify(marker)})`,
    "out.parent.mkdir(parents=True, exist_ok=True)",
    "out.write_text('running', encoding='utf-8')",
    "pathlib.Path(str(out) + '.pid').write_text(str(os.getpid()), encoding='utf-8')",
    "print('running', os.getpid(), flush=True)",
    "for step in range(600):",
    "    time.sleep(1)",
    "    pathlib.Path(str(out) + '.beat').write_text(str(step), encoding='utf-8')",
  ].join("\n")

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** Every directory under the profile's script store, keyed by its execution identifier. */
function staged(root: string) {
  const found: { executionID: string; directory: string }[] = []
  const walk = (directory: string, depth: number) => {
    if (depth > 6) return
    const entries = (() => {
      try {
        return readdirSync(directory, { withFileTypes: true })
      } catch {
        return []
      }
    })()
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const child = path.join(directory, entry.name)
      if (entry.name === "script") {
        for (const project of readdirSync(child, { withFileTypes: true })) {
          if (!project.isDirectory()) continue
          for (const execution of readdirSync(path.join(child, project.name), { withFileTypes: true })) {
            if (!execution.isDirectory()) continue
            found.push({ executionID: execution.name, directory: path.join(child, project.name, execution.name) })
          }
        }
        continue
      }
      walk(child, depth + 1)
    }
  }
  walk(root, 0)
  return found
}

const waitFor = async (check: () => boolean, timeout: number) => {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (check()) return true
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return check()
}

const beat = (file: string) => {
  try {
    return readFileSync(file, "utf8")
  } catch {
    return ""
  }
}

/** Signals one process the harness launched, and proves it is gone. */
async function terminate(pid: number) {
  if (alive(pid)) process.kill(pid, "SIGKILL")
  expect(await waitFor(() => !alive(pid), 20_000)).toBe(true)
}

/**
 * The crash: the real application tree is forcibly terminated, then its backend is killed outright.
 *
 * `taskkill /T /F` is TerminateProcess over the tree the harness launched - the same sudden end a
 * power loss or a task-manager kill produces, with no quit path, no cleanup and no simulated failure.
 * Addresses are pids this harness started and read from its own profile, never an image name.
 */
async function crash(app: number, backend: number) {
  spawnSync("taskkill", ["/PID", String(app), "/T", "/F"], { windowsHide: true })
  expect(await waitFor(() => !alive(app), 20_000)).toBe(true)
  await terminate(backend)
}

const backendPid = (harness: QuoteHarness) =>
  (JSON.parse(readFileSync(harness.backend.stateFile, "utf8")) as { pid: number }).pid

/**
 * Prints which backend the harness is talking to, whether that process is alive, and whether its
 * HTTP surface answers. A recovery failure is otherwise only a bare `fetch failed`.
 */
async function probe(harness: QuoteHarness, label: string) {
  const registration = JSON.parse(readFileSync(harness.backend.stateFile, "utf8")) as {
    pid: number
    url: string
  }
  const answer = await fetch(`${registration.url}/api/health`)
    .then((response) => String(response.status))
    .catch((error: unknown) => `ERR ${String(error)}`)
  console.log(
    `[recovery] ${label} url=${registration.url} pid=${registration.pid} alive=${alive(registration.pid)} probe=${answer}`,
  )
}

/** Answers the run's approval prompt the way a person would before the script can start. */
async function approve(harness: QuoteHarness) {
  const pending = harness.page!.locator('[data-component="inline-permission-card"][data-state="pending"]').last()
  await expect(pending).toBeVisible({ timeout: 60_000 })
  await pending.getByRole("button", { name: "Allow once", exact: true }).click()
}

test.afterAll(() => {
  provider.stop()
})

test("SCRIPT-RECOVERY-A a killed application's abandoned execution is reclaimed on restart", async () => {
  await provider.start()
  const harness = createQuoteHarness(provider, { artifacts: screenshots })
  await harness.launch()
  const workspace = path.join(harness.backend.root, "workspace", "crash")
  await harness.createProjectAt("crash", workspace)

  const marker = path.join(workspace, "crash-progress.txt")
  provider.setChat("The long script is recorded below.")
  provider.setScript([
    { toolCalls: [{ name: "script_execute", args: { language: "python", purpose: "long crash run", source: longRunning("crash-progress.txt") } }] },
  ])
  const session = await harness.prompt("crash", "Run the long crash script")
  await approve(harness)

  // The script is confirmed running by its own heartbeat, not by a spinner.
  expect(await waitFor(() => beat(marker) === "running", 240_000)).toBe(true)
  await harness.capture("crash-script-running")
  const execution = staged(harness.backend.root)
  expect(execution.length).toBe(1)
  const executionID = execution[0]!.executionID
  const directory = execution[0]!.directory
  const child = Number(beat(`${marker}.pid`))
  expect(Number.isInteger(child) && child > 0).toBe(true)
  const app = harness.application!.process().pid!
  const server = backendPid(harness)
  console.log(`[crash] execution=${executionID} child=${child} app=${app} backend=${server}`)

  // The crash: the application and its backend both end while the script is mid-execution.
  await crash(app, server)
  console.log(`[crash] child alive after the kill: ${alive(child)}`)

  // Restart on the same isolated profile, exactly as a person would reopen the application.
  await harness.launch()
  await probe(harness, "after-relaunch")
  await harness.openConversation(await harness.title(session)).catch(() => undefined)
  await probe(harness, "after-open")

  // The production recovery mechanism reclaims the staging directory of the dead instance.
  expect(await waitFor(() => !existsSync(directory), 240_000)).toBe(true)
  // The script's own process did not survive as an orphan, and nothing else of it is left behind.
  expect(await waitFor(() => !alive(child), 120_000)).toBe(true)
  expect(existsSync(directory)).toBe(false)
  expect(staged(harness.backend.root)).toEqual([])
  await harness.capture("crash-after-restart")

  // Recovery removed only what the dead execution owned: the user's own file is still there.
  expect(existsSync(marker)).toBe(true)

  // The project still works: a fresh execution completes after the recovery.
  provider.setChat("The follow-up script is recorded below.")
  provider.setScript([
    { toolCalls: [{ name: "script_execute", args: { language: "python", purpose: "after recovery", source: "print('recovered')" } }] },
  ])
  const followUp = await harness.prompt("crash", "Run the recovery check script")
  await probe(harness, "after-prompt")
  await approve(harness)
  await probe(harness, "after-approve")
  let part: { status?: string; text?: string } | undefined
  await expect
    .poll(
      async () => {
        const messages = await harness.messages(followUp)
        part = messages
          .flatMap((message) =>
            (message.content ?? []).flatMap((candidate) => {
              const value = candidate as unknown as {
                type?: string
                state?: { status?: string; content?: ReadonlyArray<{ text?: string }>; metadata?: unknown }
              }
              if (value.type !== "tool") return []
              const text = (value.state?.content ?? []).flatMap((item) => (typeof item?.text === "string" ? [item.text] : []))
              return [{ status: value.state?.status, text: `${text.join("\n")}\n${JSON.stringify(value.state?.metadata ?? {})}` }]
            }),
          )
          .find((candidate) => candidate.status === "completed" || candidate.status === "error")
        return part?.status ?? "missing"
      },
      { timeout: 240_000, intervals: [1000] },
    )
    .toBe("completed")
  expect(part?.text).toContain("Script completed")
  expect(part?.text).toContain("recovered")
  await harness.capture("crash-new-execution")

  // The evidence is recorded, so teardown ends the restarted instance the same way the crash did.
  // A graceful quit after a restarted tree is exactly what can wait forever on a process it no
  // longer owns, and a test must not hang the worker after its assertions passed.
  await crash(harness.application!.process().pid!, backendPid(harness))
  await harness.close()
})

test("SCRIPT-RECOVERY-B recovery leaves a second live instance's execution untouched", async () => {
  await provider.start()
  const owner = createQuoteHarness(provider, { artifacts: screenshots })
  const survivor = createQuoteHarness(provider, { artifacts: screenshots })
  await owner.launch()
  await survivor.launch()

  const ownerMarker = path.join(owner.backend.root, "workspace", "owner", "owner-progress.txt")
  const survivorMarker = path.join(survivor.backend.root, "workspace", "survivor", "survivor-progress.txt")
  await owner.createProjectAt("owner", path.join(owner.backend.root, "workspace", "owner"))
  await survivor.createProjectAt("survivor", path.join(survivor.backend.root, "workspace", "survivor"))

  provider.setChat("The long script is recorded below.")
  provider.setScript([
    { toolCalls: [{ name: "script_execute", args: { language: "python", purpose: "owner long run", source: longRunning("owner-progress.txt") } }] },
  ])
  const ownerSession = await owner.prompt("owner", "Run the owner script")
  await approve(owner)
  expect(await waitFor(() => beat(ownerMarker) === "running", 240_000)).toBe(true)

  provider.setScript([
    { toolCalls: [{ name: "script_execute", args: { language: "python", purpose: "survivor long run", source: longRunning("survivor-progress.txt") } }] },
  ])
  await survivor.prompt("survivor", "Run the survivor script")
  await approve(survivor)
  expect(await waitFor(() => beat(survivorMarker) === "running", 240_000)).toBe(true)

  const dead = staged(owner.backend.root)
  const live = staged(survivor.backend.root)
  expect(dead.length).toBe(1)
  expect(live.length).toBe(1)
  const survivorChild = Number(beat(`${survivorMarker}.pid`))

  // Only the owner instance dies; the survivor keeps running throughout.
  await crash(owner.application!.process().pid!, backendPid(owner))
  await owner.launch()
  await owner.openConversation(await owner.title(ownerSession)).catch(() => undefined)
  expect(await waitFor(() => !existsSync(dead[0]!.directory), 240_000)).toBe(true)

  // The survivor's own staging directory and its script were never touched by that recovery.
  expect(existsSync(live[0]!.directory)).toBe(true)
  expect(alive(survivorChild)).toBe(true)
  const before = beat(`${survivorMarker}.beat`)
  expect(await waitFor(() => beat(`${survivorMarker}.beat`) !== before, 60_000)).toBe(true)
  // Unrelated files are untouched too.
  expect(existsSync(survivorMarker)).toBe(true)

  await crash(owner.application!.process().pid!, backendPid(owner))
  await crash(survivor.application!.process().pid!, backendPid(survivor))
  await owner.close()
  await survivor.close()
})
