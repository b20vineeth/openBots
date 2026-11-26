import { app } from "electron"
import { Context, Effect, FileSystem, Layer, Path } from "effect"
import { ExtensionApprovalAuthority } from "../extension/approval-authority"
import { ExtensionApprovalSurface } from "../extension/approval-surface"
import { BackgroundServiceState } from "./background-service-state"
import { cleanStages } from "./cli-stages"
import { DesktopCli } from "./desktop-cli"
import { Ports } from "./ports.js"
import { registrationName } from "./registration-file"
import { SidecarCredentials } from "./sidecar-credentials"
import { sidecarProbe } from "./sidecar-probe"

export * as BackgroundService from "./background-service"

export interface Interface {
  readonly connection: Effect.Effect<SidecarCredentials.Data>
  readonly reconnect: Effect.Effect<SidecarCredentials.Data>
}

export class Service extends Context.Service<Service, Interface>()("openbots/desktop/BackgroundService") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const context = yield* Effect.context<FileSystem.FileSystem | Path.Path | DesktopCli.Service>()

    return Service.of(
      yield* BackgroundServiceState.make({
        initial: connect("initial").pipe(Effect.provide(context)),
        reconnect: connect("reconnect").pipe(Effect.provide(context), Effect.orDie),
      }),
    )
  }),
)

const connect = Effect.fn("BackgroundService.connect")(function* (mode: "initial" | "reconnect") {
  yield* Effect.logInfo("starting v2 background service")
  // Provisioned before the sidecar starts: only the public key travels, so the server can verify a
  // person's answer and nothing inside its process can produce one. A running service keeps the key
  // it started with, so restarted services pick up a new authority.
  const signer = yield* Effect.sync(() => ExtensionApprovalAuthority.publicKey())

  process.env[ExtensionApprovalAuthority.ENV] = signer
  const persistence = yield* Effect.sync(() => ExtensionApprovalAuthority.persistenceWarning())

  if (persistence) yield* Effect.logWarning("approval authority is session-only", { reason: persistence })
  // Clients that cannot receive the renderer's IPC ask this process instead. The sidecar learns the
  // loopback address and token through its environment, which grants asking for the dialog only.
  const surface = yield* Effect.promise(() => ExtensionApprovalSurface.ensure())

  if (surface.url) {
    process.env[ExtensionApprovalSurface.SURFACE_ENV] = surface.url
    process.env[ExtensionApprovalSurface.TOKEN_ENV] = surface.token
    yield* Effect.logInfo("approval surface listening", { url: surface.url })
  } else {
    yield* Effect.logWarning("approval surface unavailable", { reason: surface.reason })
  }

  const desktopCli = yield* DesktopCli.Service
  const runFork = Effect.runForkWith(yield* Effect.context<FileSystem.FileSystem | Path.Path>())
  const isolated = !app.isPackaged && process.env.openbots_DESKTOP_ISOLATED_SERVER === "1"
  // An isolated profile owns its own listener. A fixed port would make two profiles collide, so
  // each launch asks the kernel for a free port unless the caller pinned one explicitly.
  const isolatedPort = isolated ? yield* Effect.promise(() => Ports.isolatedPort()) : undefined
  const cli = yield* desktopCli.resolve
  const version = mode === "initial" ? cli.version : undefined

  if (isolated) process.env.XDG_STATE_HOME = app.getPath("userData")
  const client = yield* Effect.promise(() => import("@openbots/client/service"))

  // Ask the client for the file this CLI registers in. The CLI names it after its build channel, so
  // looking only at `service.json` misses a healthy service on every non-release build and turns
  // each launch into a second, duplicate contender instead of a reuse.
  const file =
    process.env.openbots_DESKTOP_SERVER_CHANNEL === "local"
      ? client.registrationFile("service-local.json")
      : client.registrationFile(registrationName(cli.version))

  const ensure = () =>
    client.Service.ensure({
      // The CLI picks its own state directory at startup (@openbots/util/global): `openbots`, or the
      // legacy `opencode` directory when that already exists. Asking the client for the same
      // resolution keeps this lookup on the file the CLI writes; naming one directory here orphans
      // every installation that still registers in the other.
      file,
      version,
      command: [
        ...cli.command,
        "serve",
        "--service",
        ...(isolatedPort === undefined ? [] : ["--hostname", "0.0.0.0", "--port", String(isolatedPort)]),
      ],
      onStart: (reason, previousVersion) =>
        runFork(Effect.logInfo("v2 CLI background service starting", { reason, previousVersion })),
    })

  // A compatible service the entry module already found is adopted at once; ensure() still runs
  // afterwards for its side effects (terminal handoff completion), off the renderer's path.
  const early = mode === "initial" && !isolated ? yield* Effect.promise(sidecarProbe) : undefined

  if (early) yield* Effect.sync(() => void ensure().catch(() => undefined))
  const service = early ?? (yield* Effect.tryPromise(ensure))

  if (service.auth?.type !== "basic") throw new Error("V2 CLI background service did not provide authentication")
  const url = new URL(service.url)

  if (url.hostname === "0.0.0.0") url.hostname = "127.0.0.1"
  yield* Effect.logInfo("v2 CLI background service ready", {
    version,
    probed: !!early,
    ...endpoint(url.origin),
  })

  // Only packaged and isolated builds run a staged copy; any other binary sits in the source tree.
  // The service now runs the current version, so an older copy at most belongs to a process still exiting.
  if (mode === "initial" && (app.isPackaged || isolated) && cli.binary)
    runFork(
      cleanStages(cli.binary).pipe(
        Effect.catch((error) => Effect.logError("failed to clean staged v2 CLIs", { error })),
      ),
    )
  const ready = { url: url.origin, password: service.auth.password } satisfies SidecarCredentials.Data
  SidecarCredentials.set(ready)

  return ready
})

function endpoint(url: string | undefined) {
  if (!url || !URL.canParse(url)) return {}
  const parsed = new URL(url)

  return { url, hostname: parsed.hostname, port: parsed.port }
}
