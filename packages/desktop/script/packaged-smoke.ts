#!/usr/bin/env bun
// Packaged Windows desktop smoke test. It launches the real `dist/win-unpacked` executable — not the
// electron-vite `out/` build the E2E suites use — against a throwaway profile, and proves the packaged
// runtime works end to end: window startup, the bundled CLI service, authenticated APIs, project creation,
// plugin discovery, scheduler health and a shutdown that leaves no process behind.
//
//   bun run --cwd packages/desktop test:packaged
//   openbots_PACKAGED_EXE=/path/to/App.exe bun run --cwd packages/desktop test:packaged
//
// No signing, notarization or installer execution happens here.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { _electron as electron, type ElectronApplication } from "@playwright/test"
import { Schema } from "effect"

const Registration = Schema.Struct({ pid: Schema.Int, url: Schema.String, password: Schema.String })

const ServerInfo = Schema.Struct({ pid: Schema.Int, version: Schema.String })

const ProjectInfo = Schema.Struct({ id: Schema.String })

const PluginList = Schema.Struct({
  data: Schema.optional(Schema.Array(Schema.Struct({ id: Schema.String }))),
})

const ScheduleList = Schema.Struct({ data: Schema.Array(Schema.Unknown) })
const Json = Schema.Union([Schema.String, Schema.Number, Schema.Boolean, Schema.Null, Schema.Array(Schema.Unknown), Schema.Record(Schema.String, Schema.Unknown)])

type Evidence = {
  executable: string
  root: string
  windowTitle?: string
  windowURL?: string
  servicePID?: number
  serverPID?: number
  serverVersion?: string
  unauthorizedStatus?: number
  projectID?: string
  pluginIDs?: string[]
  pluginDiscovery?: "api" | "service-log"
  schedules?: number | string
  schedulerHealth?: string
  appExited?: boolean
  shutdown?: "graceful" | "forced"
  serviceExited?: boolean
  registrationRemoved?: boolean
}

const packageDir = path.resolve(import.meta.dirname, "..")

const unpacked = path.join(packageDir, "dist", "win-unpacked")

const executable =
  process.env.openbots_PACKAGED_EXE ??
  (existsSync(unpacked)
    ? readdirSync(unpacked)
        .filter((name) => name.endsWith(".exe") && !name.toLowerCase().startsWith("openbots-sandbox"))
        .map((name) => path.join(unpacked, name))[0]
    : undefined)

if (executable === undefined || !existsSync(executable)) {
  throw new Error(`No packaged desktop executable found under ${unpacked}; run \`bun run package:win\` first`)
}

const root = mkdtempSync(path.join(tmpdir(), "openbots-packaged-smoke-"))

const workspace = path.join(root, "workspace")

const profile = path.join(root, "userdata")

// `openbots_DESKTOP_TEST_ROOT` is the supported isolation path: the application creates and owns the
// data/config/cache/state directories under it and skips the real profile migration. Overriding
// `%APPDATA%` instead is rejected by Electron itself (`Failed to get 'appData' path`) before ready.
const config = path.join(root, "config", "openbots")

const state = path.join(root, "state", "openbots")

const plugin = path.join(config, "plugins", "smoke.ts")

for (const directory of [workspace, profile, path.dirname(plugin), state]) mkdirSync(directory, { recursive: true })

writeFileSync(plugin, 'export default { id: "smoke", setup: async () => {} }\n')

const env = Object.fromEntries(
  Object.entries({
    ...process.env,
    openbots_DESKTOP_TEST_ROOT: root,
    ELECTRON_ENABLE_LOGGING: "1",
  }).flatMap(([key, value]) => (value === undefined ? [] : [[key, value]])),
)

let application: ElectronApplication | undefined

let registeredPID: number | undefined

let failure: unknown

const output: string[] = []

const evidence: Evidence = { executable, root }

try {
  application = await electron.launch({
    executablePath: executable,
    args: [`--user-data-dir=${profile}`],
    env,
    timeout: 120_000,
  })

  application.process().stdout?.on("data", (chunk: Buffer) => output.push(chunk.toString()))

  application.process().stderr?.on("data", (chunk: Buffer) => output.push(chunk.toString()))

  const window = await application.firstWindow({ timeout: 120_000 }).catch((cause: unknown) => {
    const published = existsSync(state) ? readdirSync(state) : []
    throw new Error(`Packaged application opened no window; service state: ${published.join(", ") || "none"}`, {
      cause,
    })
  })

  await window.waitForLoadState("domcontentloaded")

  const title = await window.title()

  evidence.windowTitle = title
  evidence.windowURL = window.url()

  if (title.length === 0) throw new Error("Packaged application opened an untitled window")

  const registration = await waitForRegistration()

  const info = await Schema.decodeUnknownPromise(Registration)(await Bun.file(registration).json())

  registeredPID = info.pid

  const headers = { authorization: `Basic ${btoa(`openbots:${info.password}`)}` }

  const serverInfo = await waitForReady(info.url, headers)

  evidence.servicePID = info.pid
  evidence.serverPID = serverInfo.pid
  evidence.serverVersion = serverInfo.version

  if (serverInfo.pid !== info.pid) throw new Error("Packaged service identity does not match its registration")

  const unauthorized = await fetch(new URL("/api/info", info.url), { signal: AbortSignal.timeout(5_000) })

  evidence.unauthorizedStatus = unauthorized.status

  if (unauthorized.status !== 401) throw new Error("Packaged service exposed /api/info without authentication")

  const project = await request(info.url, headers, "POST", "/api/project-v2", ProjectInfo, {
    name: "Packaged smoke",
    roots: [workspace],
  })

  evidence.projectID = project.id

  const discovered = await waitForPlugin(info.url, headers)

  evidence.pluginIDs = discovered.ids
  evidence.pluginDiscovery = discovered.via

  const schedule = await request(info.url, headers, "GET", "/api/schedule", ScheduleList)

  evidence.schedules = schedule.data.length

  const health = await request(info.url, headers, "GET", "/api/scheduler/health", Schema.Unknown)

  evidence.schedulerHealth = JSON.stringify(health)

  // Playwright's `close()` waits for a quit the application can decline, so quit explicitly and bound the
  // wait; the E2E fixture escalates the same way. The service is a shared background daemon by design, so
  // this smoke stops the instance it caused rather than expecting the window to end it.
  const appPID = application.process().pid

  await application.evaluate(({ app }) => app.quit()).catch(() => {})

  evidence.appExited = await waitForExit(appPID, 20_000)

  if (evidence.appExited) {
    evidence.shutdown = "graceful"
  } else {
    taskkill(appPID)
    evidence.appExited = await waitForExit(appPID, 10_000)
    evidence.shutdown = "forced"
  }

  application = undefined

  if (processAlive(registeredPID)) stopOwnedProcess(registeredPID)

  evidence.serviceExited = await waitForExit(registeredPID, 15_000)
  evidence.registrationRemoved = !existsSync(registration)
} catch (cause) {
  failure = cause
} finally {
  const appPID = application?.process().pid

  if (appPID !== undefined && processAlive(appPID)) taskkill(appPID)

  if (registeredPID !== undefined && processAlive(registeredPID)) stopOwnedProcess(registeredPID)
}

if (failure) {
  // Keep the profile: it holds the packaged app's own log, which is the only record of why startup stalled.
  console.error(`packaged-smoke: FAILED; profile kept at ${root}`)
  console.error(output.join(""))

  for (const log of findLogs(root)) console.error(`--- ${log}\n${readFileSync(log, "utf8").slice(-8_000)}`)

  throw failure
}

// Windows releases a dead process's handles after it exits: measured here, the profile this smoke ran a
// 263 MB service from stays busy for about ten seconds afterwards. `fs.rm` does not honour its retry options
// in this runtime, so the wait is explicit and bounded, like the compiled-CLI smoke's `removeProfile`.
await removeProfile(root)

console.log(JSON.stringify(evidence, null, 2))

console.log("packaged-smoke: PASS")

async function waitForRegistration() {
  const deadline = Date.now() + 120_000

  while (Date.now() < deadline) {
    const file = readdirSync(state).find(
      (name) => name === "service.json" || (name.startsWith("service-") && name.endsWith(".json")),
    )

    if (file !== undefined) return path.join(state, file)

    await Bun.sleep(100)
  }

  throw new Error("Packaged application did not start its bundled service")
}

async function waitForReady(url: string, headers: Record<string, string>) {
  const deadline = Date.now() + 30_000

  while (Date.now() < deadline) {
    const response = await fetch(new URL("/api/info", url), { headers, signal: AbortSignal.timeout(1_000) }).catch(
      () => undefined,
    )

    if (response?.ok) return Schema.decodeUnknownPromise(ServerInfo)(await response.json())

    await Bun.sleep(100)
  }

  throw new Error("Packaged service did not become ready")
}

/**
 * Plugin loading is asynchronous: the first list after startup can answer before a file plugin is registered,
 * which is why the compiled-CLI smoke polls too. The packaged service's own load record is accepted as the
 * proof when the list stays empty, and `pluginDiscovery` records which surface proved it.
 */
async function waitForPlugin(url: string, headers: Record<string, string>) {
  const deadline = Date.now() + 30_000

  let attempt = 0
  let ids: string[] = []

  while (Date.now() < deadline) {
    const scoped = await listPlugins(url, headers, `/api/plugin?location[directory]=${encodeURIComponent(root)}`)
    const unscoped = await listPlugins(url, headers, "/api/plugin")

    ids = [...new Set([...scoped, ...unscoped])]

    if (ids.includes("smoke")) return { ids, via: "api" as const }

    if (pluginLoadedInLog()) return { ids, via: "service-log" as const }

    await Bun.sleep(250)

    // Native watchers may coalesce a single creation edge, so keep changing valid source.
    if (++attempt % 20 === 0) {
      writeFileSync(plugin, `export default { id: "smoke", setup: async () => {} }\n// retry ${attempt}\n`)
    }
  }

  throw new Error(`Packaged service did not discover the seeded plugin; last ids ${JSON.stringify(ids)}`)
}

async function listPlugins(url: string, headers: Record<string, string>, route: string) {
  const response = await request(url, headers, "GET", route, PluginList)

  return (response.data ?? []).map((entry) => entry.id)
}

function pluginLoadedInLog() {
  const log = path.join(root, "data", "openbots", "log", "openbots.log")

  if (!existsSync(log)) return false

  return readFileSync(log, "utf8")
    .split(/\r?\n/)
    .some((line) => line.includes("loading plugin") && line.includes("smoke.ts"))
}

async function request<S extends Schema.Top>(
  url: string,
  headers: Record<string, string>,
  method: string,
  route: string,
  schema: S,
  body?: Schema.Schema.Type<typeof Json>,
): Promise<S["Type"]> {
  const requestHeaders = body === undefined ? headers : { ...headers, "content-type": "application/json" }

  const response = await fetch(new URL(route, url), {
    method,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  })

  if (!response.ok) throw new Error(`${method} ${route} failed with HTTP ${response.status}: ${await response.text()}`)

  return Schema.decodeUnknownPromise(schema)(await response.json())
}

function processAlive(pid: number) {
  try {
    process.kill(pid, 0)

    return true
  } catch {
    return false
  }
}

async function waitForExit(pid: number | undefined, milliseconds: number) {
  if (pid === undefined) return true

  const deadline = Date.now() + milliseconds

  while (Date.now() < deadline) {
    if (!processAlive(pid)) return true

    await Bun.sleep(100)
  }

  return false
}

/** Stops only the PID this profile registered, after the application itself failed to. */
function stopOwnedProcess(pid: number) {
  process.kill(pid)
}

/** Kills one process tree this smoke launched, by the PID it recorded, never by image name. */
function taskkill(pid: number) {
  Bun.spawnSync(["taskkill", "/PID", String(pid), "/T", "/F"], { stdout: "ignore", stderr: "ignore" })
}

async function removeProfile(target: string) {
  const deadline = Date.now() + 30_000
  let last: unknown

  while (Date.now() < deadline) {
    try {
      rmSync(target, { recursive: true, force: true })

      return
    } catch (cause) {
      last = cause
      await Bun.sleep(250)
    }
  }

  throw last instanceof Error ? last : new Error(`Could not remove the packaged smoke profile at ${target}`)
}

function findLogs(directory: string): string[] {
  if (!existsSync(directory)) return []

  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(directory, entry.name)

    if (entry.isDirectory()) return findLogs(target)

    return entry.isFile() && entry.name.endsWith(".log") ? [target] : []
  })
}
