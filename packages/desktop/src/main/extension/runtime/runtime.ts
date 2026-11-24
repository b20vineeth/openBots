export * as ExtensionRuntime from "./runtime.js"

/**
 * One installed extension's isolated host process.
 *
 * The process is launched through the verified Windows AppContainer launcher. It receives no project
 * root, no user profile and no host environment: its only grant is the staged directory containing
 * its own bundle and the RPC mailbox. Every privileged operation crosses the mailbox to this trusted
 * process, where the invocation context, live grant journal and canonical path checks decide it.
 *
 * The launcher is one-shot, so this uses its full job lifetime (24 hours) and its cancel file rather
 * than a bespoke pipe protocol. A shutdown request lets the runner deactivate cleanly; the cancel
 * file and job termination are the backstop, so no extension process survives its host.
 */

import { spawn, type ChildProcess } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { access, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { ExecutionContext } from "../execution-context.js"
import { ExtensionError } from "../error.js"
import { Protocol } from "./protocol.js"
import { RuntimeSandbox } from "./sandbox.js"
import { ExtensionWorker } from "./worker.js"

const startTimeout = 20_000
const requestTimeout = 30_000
const shutdownTimeout = 2_000
const jobLifetime = 24 * 60 * 60 * 1000 - 1_000

/** Privileged calls one runtime serves at once; the rest wait on disk for the next scan. */
const inFlightLimit = 8

/** The privileged operations the trusted host answers for a runner. */
export type Operations = {
  call(context: ExecutionContext.Context, method: string, params: unknown): Promise<unknown>
}

type Pending = {
  readonly resolve: (value: unknown) => void
  readonly reject: (error: unknown) => void
  readonly timer: ReturnType<typeof setTimeout>
}

export type Runtime = Awaited<ReturnType<typeof create>>

/** Verifies the runtime boundary without starting an extension process. */
export function verify(input: { readonly launcher?: string } = {}) {
  return RuntimeSandbox.verify(input)
}

export async function create(input: {
  readonly launcher?: string
  readonly executable?: string
  readonly environment?: Readonly<Record<string, string>>
  readonly operations: Operations
}) {
  const verification = await RuntimeSandbox.verify({ launcher: input.launcher })
  if (!verification.available) throw new ExtensionError("unavailable", { message: verification.reason })

  return createVerified(verification, input)
}

function createVerified(
  verification: RuntimeSandbox.Verified,
  input: {
    readonly executable?: string
    readonly environment?: Readonly<Record<string, string>>
    readonly operations: Operations
  },
) {
  let running: Running | undefined

  return {
    status: verification,
    /** Starts this extension's process and activates the bundle under an application context. */
    async start(extension: { readonly id: string; readonly version: string; readonly bundle: string }, activation: ExecutionContext.Context) {
      if (running) return running
      running = await launch(extension, activation, verification.launcher, input.executable, input.environment, input.operations)

      return running
    },
    /** Runs one registered operation under the caller's trusted invocation context. */
    async invoke(extension: { readonly id: string; readonly version: string }, name: string, value: unknown, context: ExecutionContext.Context) {
      if (!running) throw new ExtensionError("unavailable", { message: "The extension runtime is not running." })

      ExecutionContext.validate(context)
      if (context.extension.id !== extension.id) throw new ExtensionError("failed", { message: "Invocation extension mismatch." })

      return running.invoke(name, value, context)
    },
    async stop() {
      const active = running
      running = undefined
      await active?.stop()
    },
    running: () => running !== undefined,
  }
}

type Running = Awaited<ReturnType<typeof launch>>

async function launch(
  extension: { readonly id: string; readonly version: string; readonly bundle: string },
  activation: ExecutionContext.Context,
  launcher: string,
  executable: string | undefined,
  environment: Readonly<Record<string, string>> | undefined,
  operations: Operations,
) {
  const root = await mkdtemp(path.join(tmpdir(), "openbots-extension-"))
  const toChild = path.join(root, "to-child")
  const toHost = path.join(root, "to-host")
  const bundle = path.join(root, "bundle.js")
  const ready = path.join(root, "ready.json")
  const fatal = path.join(root, "fatal.json")
  const cancel = path.join(root, "cancel")
  const output = path.join(root, "session.out")

  await mkdir(toChild)
  await mkdir(toHost)
  await writeFile(bundle, extension.bundle)

  const context = new Map<string, ExecutionContext.Context>([[activation.invocationID, activation]])
  const pending = new Map<string, Pending>()
  const seenCalls = new Set<string>()
  let inFlight = 0
  let stopping = false
  let exited = false
  let failure: string | undefined

  const runner = ExtensionWorker.source({
    extension: extension.id,
    version: extension.version,
    bundle,
    toChild,
    toHost,
    ready,
    fatal,
  })

  const target = executable ?? process.execPath
  const request = {
    protocolVersion: 2,
    executionId: randomUUID().replaceAll("-", "").slice(0, 32),
    projectId: "extension-" + createHash("sha256").update(extension.id).digest("hex").slice(0, 16),
    executable: target,
    arguments: ["-e", runner],
    workingDirectory: root,
    tempDirectory: root,
    filesystemRoots: [{ path: root, mode: "read-write" }],
    environment: {
      ...(path.basename(target).toLowerCase().startsWith("electron") ? { ELECTRON_RUN_AS_NODE: "1" } : {}),
      ...environment,
    },
    timeoutMs: jobLifetime,
    cancelFile: cancel,
    outputRoot: root,
    outputFile: output,
  }

  const fail = (reason: string) => {
    failure ??= reason
    for (const [id, item] of pending) {
      clearTimeout(item.timer)
      item.reject(new ExtensionError("failed", { message: failure }))
      pending.delete(id)
    }
  }

  const child = spawn(launcher, [], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
  child.on("error", (error) => {
    fail(`The sandbox launcher could not start: ${error.message}`)
  })
  child.on("close", (code) => {
    exited = true
    fail(`The extension runtime exited (launcher ${String(code)}).`)
  })
  child.stdin?.end(JSON.stringify(request))

  const writeRequest = (value: unknown) => {
    const id = (value as { id: string }).id
    const target = path.join(toChild, `${id}.request.json`)

    return writeFile(`${target}.tmp`, JSON.stringify(value)).then(() => rename(`${target}.tmp`, target))
  }

  const ask = (value: { readonly id: string } & Readonly<Record<string, unknown>>, timeout = requestTimeout) => {
    if (failure) return Promise.reject(new ExtensionError("failed", { message: failure }))

    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(value.id)
        reject(new ExtensionError("failed", { message: "The extension runtime did not answer in time." }))
      }, timeout)

      pending.set(value.id, { resolve, reject, timer })
      void writeRequest(value).catch((cause: unknown) => {
        clearTimeout(timer)
        pending.delete(value.id)
        reject(cause)
      })
    })
  }

  const writeResponse = async (value: Protocol.Response) => {
    const text = JSON.stringify(value)
    const target = path.join(toHost, `${value.id}.response.json`)
    if (text.length > Protocol.frameLimit) {
      await writeFile(
        target,
        JSON.stringify({
          protocol: Protocol.version,
          id: value.id,
          ok: false,
          error: { code: "tooLarge", message: "The extension result is too large." },
        }),
      )
      return
    }

    await writeFile(`${target}.tmp`, text)
    await rename(`${target}.tmp`, target)
  }

  const answer = async (call: Protocol.Call) => {
    const contextForCall = context.get(call.authorization)
    if (!contextForCall)
      return writeResponse({
        protocol: Protocol.version,
        id: call.id,
        ok: false,
        error: { code: "unauthorized", message: "The invocation is no longer authorized." },
      })

    const outcome = await ExecutionContext.run(contextForCall, async () => {
      try {
        return { ok: true as const, value: await operations.call(contextForCall, call.method, call.params) }
      } catch (cause: unknown) {
        return { ok: false as const, message: cause instanceof Error ? cause.message : String(cause) }
      }
    })

    if (!outcome.ok)
      return writeResponse({
        protocol: Protocol.version,
        id: call.id,
        ok: false,
        error: { code: "denied", message: outcome.message.slice(0, 2_048) },
      })

    return writeResponse({ protocol: Protocol.version, id: call.id, ok: true, result: outcome.value ?? null })
  }

  const tick = async () => {
    if (exited || stopping) return

    // A bundle can write mailbox entries faster than the host serves them. Taking only what fits
    // under the in-flight limit leaves the surplus on disk for the next scan instead of starting an
    // unbounded number of privileged operations at once.
    const inbox = (await readdir(toHost).catch(() => [])).filter(
      (entry) => entry.endsWith(".call.json") && !seenCalls.has(entry),
    )

    for (const entry of inbox.slice(0, Math.max(0, inFlightLimit - inFlight))) {
      const file = path.join(toHost, entry)
      const bytes = await stat(file).then((value) => value.size, () => -1)
      if (bytes < 0) continue
      seenCalls.add(entry)

      const stem = entry.slice(0, -".call.json".length)
      // A frame the protocol would refuse is deleted before it is read, so its size cannot cost host
      // memory; the refusal still names the request the frame declared.
      if (bytes > Protocol.frameLimit) {
        await rm(file, { force: true })

        if (stem.length > 0 && stem.length <= 128)
          await writeResponse({
            protocol: Protocol.version,
            id: stem,
            ok: false,
            error: { code: "tooLarge", message: "The extension request is too large." },
          })
        continue
      }

      const parsed = await readFile(file, "utf8").then((text) => Protocol.call(text)).catch(() => undefined)
      await rm(file, { force: true })
      if (!parsed || parsed._tag === "None") continue

      inFlight++
      void answer(parsed.value).finally(() => {
        inFlight--
      })
    }

    // Names are only remembered to avoid reading a file twice; dropped files stay dropped.
    if (seenCalls.size > 10_000) seenCalls.clear()

    for (const entry of await readdir(toChild).catch(() => [])) {
      if (!entry.endsWith(".response.json")) continue
      const id = entry.slice(0, -".response.json".length)
      const item = pending.get(id)
      if (!item) continue
      const file = path.join(toChild, entry)
      const parsed = await readFile(file, "utf8").then((text) => Protocol.response(text)).catch(() => undefined)
      await rm(file, { force: true })
      if (!parsed || parsed._tag === "None") continue

      pending.delete(id)
      clearTimeout(item.timer)
      if (parsed.value.ok) item.resolve(parsed.value.result)
      else item.reject(new ExtensionError("failed", { message: parsed.value.error.message }))
    }
  }

  const timer = setInterval(() => {
    void tick()
  }, 10)

  // Wait for the runner to signal that its bundle loaded. A launcher refusal or a fatal runner error
  // is reported with its own text instead of a generic startup timeout.
  const started = await waitForReady(ready, fatal, startTimeout, () => failure)
  if (!started) {
    clearInterval(timer)
    child.kill()
    await rm(root, { recursive: true, force: true })
    throw new ExtensionError("failed", { message: failure ?? "The extension runtime did not start." })
  }

  await ask({ protocol: Protocol.version, id: randomUUID(), method: "activate", authorization: activation.invocationID })

  return {
    async invoke(name: string, value: unknown, invocation: ExecutionContext.Context) {
      const id = randomUUID()
      context.set(invocation.invocationID, invocation)

      return ask({
        protocol: Protocol.version,
        id,
        method: "invoke",
        authorization: invocation.invocationID,
        name,
        input: value ?? null,
      }).finally(() => {
        context.delete(invocation.invocationID)
        pending.delete(id)
      })
    },
    async stop() {
      if (stopping) return
      await ask({ protocol: Protocol.version, id: randomUUID(), method: "shutdown" }, shutdownTimeout).catch(() => undefined)
      stopping = true
      clearInterval(timer)
      await writeFile(cancel, "cancel").catch(() => undefined)

      if (!exited) await waitForExit(child, shutdownTimeout)
      if (!exited) child.kill()
      await rm(root, { recursive: true, force: true }).catch(() => undefined)
    },
  }
}

async function waitForReady(path: string, fatal: string, timeout: number, reason: () => string | undefined) {
  const deadline = Date.now() + timeout

  while (Date.now() < deadline) {
    if (await access(path).then(() => true, () => false)) return true
    const failure = await readFile(fatal, "utf8").then(() => true, () => false)
    if (failure) return false
    if (reason()) return false
    await new Promise((resolve) => setTimeout(resolve, 25))
  }

  return false
}

function waitForExit(child: ChildProcess, timeout: number) {
  return new Promise<void>((resolve) => {
    if (child.exitCode !== null) return resolve()
    const timer = setTimeout(() => {
      child.removeListener("close", close)
      resolve()
    }, timeout)
    const close = () => {
      clearTimeout(timer)
      resolve()
    }
    child.once("close", close)
  })
}
