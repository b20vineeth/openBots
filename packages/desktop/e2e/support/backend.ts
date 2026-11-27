import type { ElectronApplication } from "@playwright/test"
import { Option, Schema } from "effect"
import { spawnSync, type ChildProcess } from "node:child_process"
import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"

/** How long the application's own quit may take before its process is signalled. */
const QUIT_TIMEOUT = 20_000

/** How long a signalled process may take to exit before it is reported as a leak. */
const EXIT_TIMEOUT = 10_000

/** How long a profile may take to become removable after the application it belonged to exited. */
const PROFILE_RELEASE_TIMEOUT = 15_000

/** The state file a CLI write for its build channel, as this fixture pins that channel. */
const REGISTRATION_FILE = "service-local.json"

/** The registration a service writes: the complete discovery contract for its own endpoint. */
const RegistrationDocument = Schema.Struct({
  pid: Schema.Int.check(Schema.isGreaterThan(0)),
  url: Schema.String,
  id: Schema.optional(Schema.String),
  version: Schema.optional(Schema.String),
  password: Schema.optional(Schema.String),
})

type Registration = typeof RegistrationDocument.Type

/** A provider document the application already saved, read back so a restart keeps it. */
const FixtureDocument = Schema.Struct({
  providers: Schema.optional(Schema.Record(Schema.String, Schema.Json)),
  agents: Schema.optional(Schema.Record(Schema.String, Schema.Json)),
})

/** A listening socket's own description; anything else is not an address. */
const PortAddress = Schema.Struct({ port: Schema.Int })

type OwnedProcess = {
  readonly pid: number
  readonly url: string
}

export type FixtureProvider = {
  readonly baseURL: string
  readonly model?: string
}

export type StopResult = {
  readonly pid?: number
  readonly stopped: boolean
  readonly portReleased: boolean
}

/**
 * A throwaway Electron profile with its own isolated backend.
 *
 * The registration file under `root` is the ownership proof: teardown may only signal the PID named
 * there, on the port this controller allocated. A missing registration can still be cleaned through
 * the PID captured while the backend was ready, but a foreign registration or an occupied port is a
 * failure, never a reason to stop whatever owns it.
 */
export function createIsolatedBackend(
  cliDev: string | undefined,
  options: { readonly onboarding?: boolean; readonly fixture?: FixtureProvider } = {},
) {
  const root = mkdtempSync(path.join(tmpdir(), "openbots-settings-e2e-"))
  const testId = randomUUID()
  const userData = path.join(root, "desktop")
  // Sessions in a project without a root fall back to the session home. Point that inside the
  // throwaway profile: the developer's real home can hold a large Git tree whose snapshot stalls
  // the first turn, and a test must never read or write a person's own files.
  const home = path.join(root, "home")
  const stateFile = path.join(userData, "openbots", REGISTRATION_FILE)
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("openbots_")))
  const cli = resolveCli(cliDev)

  const env: NodeJS.ProcessEnv = {
    ...inherited,
    openbots_DESKTOP_ISOLATED_SERVER: "1",
    openbots_DESKTOP_SERVER_CHANNEL: "local",
    // The source CLI derives its registration name and version from these, exactly as `bun run dev`
    // does. Without them a source backend registers `service-dev.json` while the desktop looks for
    // `service-local.json`, and startup times out even though the backend is healthy.
    openbots_CHANNEL: "local",
    openbots_VERSION: "0.0.0-local-e2e",
    openbots_DESKTOP_REMOTE_DEBUGGING_PORT: "0",
    openbots_DESKTOP_TEST_ROOT: root,
    openbots_DESKTOP_TEST_ID: testId,
    openbots_TEST_HOME: home,
    // The development app runs from `out/`, so the packaged-beside-executable lookup cannot see
    // the workspace launcher. Point the runtime at the verified workspace artifact explicitly.
    OPENBOTS_SANDBOX_LAUNCHER: path.resolve(
      import.meta.dirname,
      "../../../core/native/windows-sandbox/bin/openbots-sandbox.exe",
    ),
    openbots_DESKTOP_CLI_DEV: cli,
    XDG_DATA_HOME: path.join(root, "data"),
    XDG_CONFIG_HOME: path.join(root, "config"),
    XDG_STATE_HOME: path.join(root, "state"),
  }

  // A custom provider authenticates through this variable; the value is a fixture, not a secret.
  if (options.fixture !== undefined) env.OPENBOTS_FIXTURE_API_KEY = "fixture-key"

  let port = 0
  let owned: OwnedProcess | undefined

  const backend = {
    root,
    userData,
    home,
    stateFile,
    testId,
    env,
    get port() {
      return port
    },
    get args() {
      // Passed in argv as well as the environment: a lost environment override silently selects a
      // stale bundled binary, which is exactly how the previous startup failure hid its cause.
      return [`--user-data-dir=${path.join(root, "userdata")}`, `--openbots-cli-dev=${cli}`]
    },

    /** Choose this launch's port, seed onboarding, and reset the profile's service config. */
    async prepare() {
      if (owned !== undefined && processExists(owned.pid)) await backend.stop()

      if (existsSync(stateFile)) {
        const registration = readRegistration(stateFile)

        if (registration === undefined) throw new Error(`Unreadable test backend registration: ${stateFile}`)

        assertOwnedRegistration(stateFile, root, registration, registrationPort(registration))
        await stopOwnedService({ stateFile, root, expectedPort: registrationPort(registration) })
      }

      mkdirSync(home, { recursive: true })
      port = await freePort()
      env.openbots_DESKTOP_SERVER_PORT = String(port)

      if (options.onboarding !== false) seedOnboarding()

      writeServiceConfig()

      if (options.fixture !== undefined) writeFixtureProvider(options.fixture)

      console.log(`[e2e-backend] launch id=${testId} port=${port} profile=${root}`)
    },

    /** Capture the PID this profile's backend registered, before the application is closed. */
    async capture(timeout = 90_000) {
      const deadline = Date.now() + timeout

      while (Date.now() < deadline) {
        const registration = readRegistration(stateFile)

        if (registration !== undefined) {
          assertOwnedRegistration(stateFile, root, registration, port)
          owned = { pid: registration.pid, url: registration.url }

          return owned
        }

        await delay(100)
      }

      throw new Error(`Test backend did not register at ${stateFile}`)
    },

    /** Stop only the backend this profile registered, and prove its port was released. */
    stop() {
      return stopOwnedService({ stateFile, root, expectedPort: port, fallback: owned }).then((result) => {
        console.log(
          `[e2e-backend] stop id=${testId} pid=${result.pid ?? "none"} stopped=${result.stopped} portReleased=${result.portReleased}`,
        )
        owned = undefined

        return result
      })
    },

    /**
     * Close the application, prove its process exited, then stop the backend this profile owns.
     *
     * The profile is kept: a restart relaunches against it, and only `dispose` ends its life.
     */
    async close(app?: ElectronApplication) {
      // Capture before quitting: a clean shutdown can remove the registration before the process exits.
      if (owned === undefined) await backend.capture(5_000).catch(() => {})

      try {
        if (app !== undefined) await stopApplication(app)
      } catch (error) {
        // The owned service is stopped even when the application would not quit. A service that is
        // still running keeps its profile's staged CLI mapped, so skipping its stop leaves the
        // process, the port and an unremovable profile behind one failed quit.
        await backend.stop().catch(() => {})

        throw error
      }

      return backend.stop()
    },

    /**
     * Final teardown: stop the owned backend, then remove the throwaway profile.
     *
     * The profile goes even when shutdown failed. A directory left behind is the accumulation this
     * teardown exists to prevent (each one holds the backend's session data, its logs and the staged
     * CLI), and the shutdown failure is still reported to the caller afterwards.
     */
    async dispose(app?: ElectronApplication) {
      try {
        return await backend.close(app)
      } finally {
        await removeProfile(root)
      }
    },
  }

  function seedOnboarding() {
    mkdirSync(userData, { recursive: true })
    writeFileSync(path.join(userData, "openbots.settings"), JSON.stringify({ firstLaunchOnboardingComplete: true }))
  }

  function writeServiceConfig() {
    const config = path.join(root, "config", "openbots")

    mkdirSync(config, { recursive: true })

    for (const name of ["service.json", REGISTRATION_FILE])
      writeFileSync(path.join(config, name), JSON.stringify({ port }))
  }

  /**
   * A deterministic provider the real backend calls. The application and its composer are unchanged;
   * only the model behind them is scripted, so a scenario decides what the assistant says.
   */
  function writeFixtureProvider(fixture: FixtureProvider) {
    const model = fixture.model ?? "fixture-1"
    // Config discovery only reads these names inside the global config directory. Writing any other
    // name leaves the profile with no provider, and the application then falls back to whatever CLI
    // agent the machine happens to have installed — the developer's real provider, not the fixture.
    const config = path.join(root, "config", "openbots", "opencode.json")

    mkdirSync(path.dirname(config), { recursive: true })

    // A restart re-runs prepare on the same profile. Merge into the existing document so agents and
    // other settings saved through the application survive a fixture-provider relaunch.
    const existing = existsSync(config) ? existingFixture(config) : {}
    // Built-in agents route automatically, which on a machine with a CLI agent installed picks a
    // provider this isolated profile cannot authenticate; delegated tasks then hang instead of
    // finishing, and a plan never settles. Pinning every built-in agent to the fixture keeps plan
    // execution deterministic. Keep in sync with BuiltinAgent.ids in `packages/core/src/builtin-agent.ts`.

    const pinned = Object.fromEntries(
      [
        "build",
        "general",
        "explore",
        "compaction",
        "title",
        "summary",
        "coding",
        "testing",
        "code-review",
        "debugging",
        "security",
        "devops",
        "database",
        "browser-automation",
        "document-excel",
        "business-analyst",
        "research",
        "verification",
        "orchestrator",
      ].map((id) => [id, { routing: { mode: "fixed", preferred: { providerID: "fixture", id: model } } }]),
    )

    writeFileSync(
      config,
      JSON.stringify(
        {
          ...existing,
          model: `fixture/${model}`,
          agents: { ...existing.agents, ...pinned },
          providers: {
            ...existing.providers,
            fixture: {
              name: "Fixture",
              package: "aisdk:@ai-sdk/openai-compatible",
              env: ["OPENBOTS_FIXTURE_API_KEY"],
              settings: { baseURL: fixture.baseURL },
              models: {
                [model]: {
                  name: "Fixture",
                  capabilities: { tools: true, input: ["text"], output: ["text"], temperature: false },
                },
              },
            },
          },
        },
        null,
        2,
      ),
    )
  }

  return backend
}

/**
 * The CLI this fixture starts.
 *
 * A caller that names one keeps it; otherwise the checkout's own CLI is used. The bundled
 * `resources/openbots-cli*` binary carries its own build channel and state directory — the
 * `phase-1-verification` copy left in this workspace registers `service-phase-1-verification.json`
 * under the legacy `opencode` directory — while this fixture pins `openbots_CHANNEL=local` and
 * watches `openbots/service-local.json`. Selecting that binary leaves the application waiting out
 * its whole readiness budget for a service that is already healthy and never appears, which fails
 * every scenario in a suite at the shell instead of at its own assertion. Only the source CLI is
 * compiled with the channel and version this fixture pins.
 */
function resolveCli(cliDev: string | undefined) {
  return cliDev ?? process.env.openbots_DESKTOP_CLI_DEV ?? path.join(import.meta.dirname, "..", "..", "..", "cli")
}

/** The provider and agent records the application saved in this profile. */
function existingFixture(config: string) {
  return Option.getOrUndefined(Schema.decodeUnknownOption(Schema.fromJsonString(FixtureDocument))(readText(config))) ?? {}
}

/**
 * Remove the throwaway profile, retrying while a just-ended application's children still hold a file.
 *
 * Windows releases a dead process's handles a moment after it exits, so a single removal attempt races
 * the crash it is cleaning up after. The wait is bounded, and an unremoved profile is reported instead
 * of being left behind silently.
 */
async function removeProfile(root: string) {
  const deadline = Date.now() + PROFILE_RELEASE_TIMEOUT
  let last: unknown

  while (Date.now() < deadline) {
    try {
      rmSync(root, { recursive: true, force: true })

      return
    } catch (error) {
      last = error
      await delay(250)
    }
  }

  throw last instanceof Error ? last : new Error(`The test profile at ${root} could not be removed`)
}

/**
 * Quit the application this fixture launched and prove the process exited.
 *
 * The quit is bounded because a renderer that will not close would otherwise outlive the run, keep the
 * profile locked and make the next launch look like a fresh, unexplained timeout. Every escalation
 * stays on the process this fixture started — its own PID, then that process's tree — so another
 * worker's window and an unrelated application are never candidates.
 */
async function stopApplication(app: ElectronApplication) {
  const child = app.process()

  if (child === undefined) {
    await app.close().catch(() => {})

    return
  }

  // The application's own quit path is given its chance, but the wait follows the process this
  // fixture started: an application that died before asking to quit must not wait on a promise that
  // will never settle, and a crash is exactly when that happens.
  void app.close().catch(() => {})

  if (await exited(child, QUIT_TIMEOUT)) return

  console.log(`[e2e-backend] application pid=${child.pid} did not quit within ${QUIT_TIMEOUT}ms; signalling it`)
  // Only a process that is still there is signalled, so a recycled PID is never a target.

  if (child.pid !== undefined && processExists(child.pid)) signal(child.pid, "SIGKILL")

  if (await exited(child, EXIT_TIMEOUT)) return

  // A killed Windows parent keeps its window children, and an unresponsive renderer keeps the main
  // process alive; the tree still belongs to the PID this fixture launched.
  if (process.platform === "win32" && child.pid !== undefined && processExists(child.pid)) terminateTree(child.pid)

  if (!(await exited(child, EXIT_TIMEOUT)))
    throw new Error(`Owned Electron process ${child.pid} did not exit after being signalled`)
}

function exited(child: ChildProcess, timeout: number) {
  const pid = child.pid

  return waitUntil(
    () => child.exitCode !== null || child.signalCode !== null || pid === undefined || !processExists(pid),
    timeout,
  )
}

/** Terminates one owned process tree; `taskkill` is addressed by PID, never by image name. */
function terminateTree(pid: number) {
  spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true })
}

/** A port the kernel just released, so the next launch has an explicit isolated listener. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer()

    probe.once("error", reject)
    probe.listen(0, "127.0.0.1", () => {
      const address = Option.getOrUndefined(Schema.decodeUnknownOption(PortAddress)(probe.address()))

      probe.close(() => resolve(address?.port ?? 0))
    })
  })
}

/**
 * Terminate the backend named by a registration inside `root`.
 *
 * The state file path, its PID, and the allocated port must all agree before a signal is sent. If
 * the registration disappeared after a clean quit, the PID captured while it was ready may still be
 * terminated; it came from this same profile. If ownership cannot be proven, this throws without
 * signalling anything.
 */
export async function stopOwnedService(options: {
  readonly stateFile: string
  readonly root: string
  readonly expectedPort: number
  readonly fallback?: OwnedProcess
}): Promise<StopResult> {
  const registration = readRegistration(options.stateFile)

  if (registration !== undefined)
    assertOwnedRegistration(options.stateFile, options.root, registration, options.expectedPort)

  const target =
    registration !== undefined
      ? { pid: registration.pid, url: registration.url }
      : options.fallback !== undefined && options.fallback.pid > 0 && options.fallback.url.length > 0
        ? options.fallback
        : undefined

  if (target !== undefined && processExists(target.pid)) {
    signal(target.pid, "SIGTERM")

    if (!(await waitUntil(() => !processExists(target.pid), 20_000))) {
      // Re-read immediately before escalation: a replaced registration means this run no longer owns it.
      const latest = readRegistration(options.stateFile)

      if (latest !== undefined && latest.pid === target.pid && latest.url === target.url) signal(target.pid, "SIGKILL")
      else if (latest === undefined && !(await waitUntil(() => !processExists(target.pid), 2_000)))
        signal(target.pid, "SIGKILL")

      if (!(await waitUntil(() => !processExists(target.pid), 5_000)))
        throw new Error(`Test backend process ${target.pid} did not stop`)
    }

    rmSync(options.stateFile, { force: true })
  } else if (registration !== undefined) rmSync(options.stateFile, { force: true })

  const portReleased = await waitUntil(() => portFree(options.expectedPort), 20_000)

  if (!portReleased)
    throw new Error(
      `Isolated backend port ${options.expectedPort} is still in use; refusing to stop an unowned process`,
    )

  if (target === undefined) return { stopped: false, portReleased }

  return { pid: target.pid, stopped: !processExists(target.pid), portReleased }
}

export function readRegistration(file: string): Registration | undefined {
  const decoded = Schema.decodeUnknownOption(Schema.fromJsonString(RegistrationDocument))(readText(file))

  if (Option.isNone(decoded)) return undefined

  if (!URL.canParse(decoded.value.url)) return undefined

  return decoded.value
}

export function assertOwnedRegistration(
  stateFile: string,
  root: string,
  registration: Registration,
  expectedPort: number,
) {
  const relative = path.relative(path.resolve(root), path.resolve(stateFile))

  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative))
    throw new Error(`Refusing backend cleanup outside the test profile: ${stateFile}`)

  if (registrationPort(registration) !== expectedPort)
    throw new Error(
      `Refusing backend cleanup: registration port ${registrationPort(registration)} does not match ${expectedPort}`,
    )
}

function registrationPort(registration: Registration) {
  return Number(new URL(registration.url).port)
}

function readText(file: string) {
  try {
    return readFileSync(file, "utf8")
  } catch {
    return ""
  }
}

function processExists(pid: number) {
  try {
    process.kill(pid, 0)

    return true
  } catch {
    return false
  }
}

function signal(pid: number, name: NodeJS.Signals) {
  try {
    process.kill(pid, name)
  } catch {}
}

function portFree(port: number) {
  return new Promise<boolean>((resolve) => {
    const probe = createServer()

    probe.once("error", () => resolve(false))
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)))
  })
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitUntil(check: () => boolean | Promise<boolean>, timeout: number) {
  const deadline = Date.now() + timeout

  while (Date.now() < deadline) {
    if (await check()) return true

    await delay(100)
  }

  return check()
}
