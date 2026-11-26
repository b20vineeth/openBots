export * as SandboxStream from "./sandbox-stream.js"

import { spawn } from "node:child_process"
import { Schema } from "effect"

/**
 * Drives the launcher's streaming mode (protocol 3): one JSON job line in, then a framed relay that
 * keeps the confined child alive with its stdin, stdout and stderr connected across the AppContainer
 * boundary. This is the only module that speaks the relay protocol, so the wire format, its bounds
 * and its failure states are decided in one place.
 *
 * Everything here is bounded: a frame has a maximum size, a single input payload is chunked, and the
 * session stops itself once the child has produced more output than the caller allowed. A host that
 * disconnects terminates the job instead of leaving a worker behind, which is why `stop` is called on
 * every exit path a caller owns.
 */

export const MAX_FRAME_BYTES = 256 * 1024
export const MAX_PAYLOAD_BYTES = 96 * 1024
export const DEFAULT_STARTUP_TIMEOUT_MS = 20_000
export const DEFAULT_MAX_OUTPUT_BYTES = 8 * 1024 * 1024
export const KILL_GRACE_MS = 2_000

/** What the launcher reports after the job tree has been terminated. */
export const Status = Schema.Literals(["ok", "timeout", "cancelled", "overflow", "disconnected", "failed"]).annotate({
  identifier: "SandboxStream.Status",
})
export type Status = typeof Status.Type

/**
 * One relay frame. The `ready` frame is the admission answer: the child already exists inside its
 * confinement, so a caller that has not seen it must not treat the session as running.
 */
export const Frame = Schema.Union([
  Schema.Struct({
    protocolVersion: Schema.Int,
    type: Schema.Literal("ready"),
    executionId: Schema.String,
    projectId: Schema.optional(Schema.String),
    driver: Schema.optional(Schema.String),
    confinementVerified: Schema.optional(Schema.Boolean),
    streaming: Schema.optional(Schema.Boolean),
    pid: Schema.optional(Schema.Int),
  }),
  Schema.Struct({
    protocolVersion: Schema.Int,
    type: Schema.Literal("out"),
    channel: Schema.Literals(["stdout", "stderr"]),
    data: Schema.String,
  }),
  Schema.Struct({
    protocolVersion: Schema.Int,
    type: Schema.Literal("exit"),
    status: Schema.String,
    executionId: Schema.optional(Schema.String),
    exitCode: Schema.optional(Schema.Int),
    reason: Schema.optional(Schema.String),
    durationMs: Schema.optional(Schema.Int),
    driver: Schema.optional(Schema.String),
    confinementVerified: Schema.optional(Schema.Boolean),
    // Job-object accounting. `activeProcesses` after the job is terminated is the evidence that no
    // descendant survived the session.
    totalProcesses: Schema.optional(Schema.Int),
    activeProcesses: Schema.optional(Schema.Int),
    terminatedProcesses: Schema.optional(Schema.Int),
    peakMemoryBytes: Schema.optional(Schema.Int),
  }),
  Schema.Struct({ protocolVersion: Schema.Int, type: Schema.Literal("pong") }),
  Schema.Struct({
    protocolVersion: Schema.Int,
    type: Schema.Literal("error"),
    error: Schema.Struct({ code: Schema.String, message: Schema.String }),
  }),
])
export type Frame = typeof Frame.Type

const decodeFrame = Schema.decodeUnknownOption(Frame)

export interface Exit {
  readonly status: Status
  readonly exitCode?: number
  readonly reason?: string
  readonly durationMs?: number
  /** Processes the job object ever held. More than one proves a worker started descendants. */
  readonly totalProcesses?: number
  /** Live processes when the job was closed. Always 0 for a job the launcher terminated. */
  readonly activeProcesses?: number
  readonly terminatedProcesses?: number
  readonly peakMemoryBytes?: number
}

export interface OpenInput {
  readonly launcherPath: string
  readonly request: Readonly<Record<string, unknown>>
  /** How long the launcher may take to report `ready`. A session that misses it is terminated. */
  readonly startupTimeoutMs?: number
  /** Bytes of combined child output this session will deliver before it stops the worker. */
  readonly maxOutputBytes?: number
  readonly maxFrameBytes?: number
  readonly onOutput?: (channel: "stdout" | "stderr", data: Uint8Array) => void
}

export interface Session {
  readonly pid: number | undefined
  /** Resolves once the launcher reports the confined child is running. */
  readonly ready: Promise<void>
  readonly exited: Promise<Exit>
  /** Subscribes to child output. Every subscriber sees the same bounded stream. */
  readonly subscribe: (handler: (channel: "stdout" | "stderr", data: Uint8Array) => void) => () => void
  /** Sends bytes to the child's stdin. Chunked to the frame bound; `false` once the session settled. */
  readonly write: (data: Uint8Array) => boolean
  /** Closes the child's stdin while leaving the session alive for its final output. */
  readonly end: () => void
  /** Asks the launcher to terminate the whole job tree. */
  readonly cancel: (reason?: string) => void
  /** Cancels, waits for the launcher to settle, and escalates to a kill when it does not. */
  readonly stop: () => Promise<Exit>
  readonly outputBytes: () => number
}

export function open(input: OpenInput): Session {
  const maxFrameBytes = input.maxFrameBytes ?? MAX_FRAME_BYTES
  const maxOutputBytes = input.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES
  const startupTimeoutMs = input.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS
  const handlers = new Set<(channel: "stdout" | "stderr", data: Uint8Array) => void>()
  if (input.onOutput) handlers.add(input.onOutput)

  const child = spawn(input.launcherPath, ["--stream"], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
  let settled = false
  let outputBytes = 0
  let line = Buffer.alloc(0)
  let stderr = ""
  let startup: ReturnType<typeof setTimeout> | undefined
  let escalation: ReturnType<typeof setTimeout> | undefined
  let markReady: () => void = () => {}
  let failReady: (error: Error) => void = () => {}
  let settle: (exit: Exit) => void = () => {}

  const ready = new Promise<void>((resolve, reject) => {
    markReady = resolve
    failReady = reject
  })
  // A rejection nobody observed must not crash the host; the session's `exited` promise carries the
  // failure, and `ready` exists for callers that want to wait for admission specifically.
  void ready.catch(() => undefined)
  const exited = new Promise<Exit>((resolve) => {
    settle = (exit) => {
      if (settled) return
      settled = true
      if (startup !== undefined) clearTimeout(startup)
      startup = undefined
      if (escalation !== undefined) clearTimeout(escalation)
      escalation = undefined
      handlers.clear()
      resolve(exit)
    }
  })

  const finish = (exit: Exit) => {
    if (settled) return
    failReady(new Error(exit.reason ?? exit.status))
    settle(exit)
  }

  const send = (payload: Record<string, unknown>) => {
    if (settled || child.stdin.destroyed) return false
    child.stdin.write(JSON.stringify({ protocolVersion: 3, ...payload }) + "\n")
    return true
  }

  const usher = () => {
    // The launcher terminates the job itself on `cancel`; this kill is the backstop for a launcher
    // that cannot reach its own teardown.
    if (escalation !== undefined) return
    escalation = setTimeout(() => {
      escalation = undefined
      if (!settled) child.kill()
    }, KILL_GRACE_MS)
  }

  child.stderr.on("data", (chunk: Buffer) => {
    // Bounded: a launcher that wrote without end must not grow this process's memory.
    if (stderr.length < 64 * 1024) stderr += chunk.toString()
  })
  child.on("error", (error) => finish({ status: "failed", reason: `launcher_error: ${error.message}` }))
  child.on("close", (code, signal) => {
    if (settled) return
    const detail = stderr.trim()
    finish({
      status: "failed",
      reason:
        code === null
          ? `launcher_terminated: signal ${signal ?? "unknown"}${detail === "" ? "" : ` ${detail}`}`
          : `launcher_closed_without_exit: exit ${code}${detail === "" ? "" : ` ${detail}`}`,
    })
  })

  child.stdout.on("data", (chunk: Buffer) => {
    line = Buffer.concat([line, chunk])
    while (true) {
      const index = line.indexOf(10)
      if (index === -1) break
      const text = line.subarray(0, index).toString("utf8")
      line = line.subarray(index + 1)
      if (text.trim().length === 0) continue
      handle(text)
    }
    // A peer that never sends a delimiter is refused instead of buffered.
    if (line.length > maxFrameBytes) {
      send({ type: "cancel", reason: "FRAME_TOO_LARGE" })
      usher()
      finish({ status: "failed", reason: "frame_too_large" })
    }
  })

  function handle(text: string) {
    const decoded = decodeFrame(safeParse(text))
    if (decoded._tag === "None") {
      // An unrecognized frame means the peer and this build disagree about the protocol. Continuing
      // would mean trusting bytes we cannot read.
      send({ type: "cancel", reason: "FRAME_INVALID" })
      usher()
      finish({ status: "failed", reason: "frame_invalid" })
      return
    }
    const frame = decoded.value
    if (frame.type === "out") {
      const data = Buffer.from(frame.data, "base64")
      outputBytes += data.length
      if (outputBytes > maxOutputBytes) {
        send({ type: "cancel", reason: "OUTPUT_LIMIT" })
        usher()
        finish({ status: "overflow", reason: "output_limit_exceeded" })
        return
      }
      for (const handler of handlers) handler(frame.channel, data)
      return
    }
    if (frame.type === "ready") {
      if (startup !== undefined) clearTimeout(startup)
      startup = undefined
      markReady()
      return
    }
    if (frame.type === "error") {
      finish({ status: "failed", reason: `launcher_refused: ${frame.error.code}: ${frame.error.message}` })
      return
    }
    if (frame.type === "exit") {
      settle({
        status: statusOf(frame.status),
        ...(frame.exitCode === undefined ? {} : { exitCode: frame.exitCode }),
        ...(frame.reason === undefined || frame.reason === "" ? {} : { reason: frame.reason }),
        ...(frame.durationMs === undefined ? {} : { durationMs: frame.durationMs }),
        ...(frame.totalProcesses === undefined ? {} : { totalProcesses: frame.totalProcesses }),
        ...(frame.activeProcesses === undefined ? {} : { activeProcesses: frame.activeProcesses }),
        ...(frame.terminatedProcesses === undefined ? {} : { terminatedProcesses: frame.terminatedProcesses }),
        ...(frame.peakMemoryBytes === undefined ? {} : { peakMemoryBytes: frame.peakMemoryBytes }),
      })
    }
  }

  startup = setTimeout(() => {
    startup = undefined
    send({ type: "cancel", reason: "STARTUP_TIMEOUT" })
    usher()
    finish({ status: "failed", reason: "startup_timeout" })
  }, startupTimeoutMs)

  // The request is the first line the launcher reads; framing it as one line keeps the payload
  // frames that follow unambiguous.
  child.stdin.write(JSON.stringify({ ...input.request, protocolVersion: 3 }) + "\n")

  return {
    pid: child.pid,
    ready,
    exited,
    subscribe: (handler) => {
      handlers.add(handler)
      return () => handlers.delete(handler)
    },
    write: (data) => {
      for (let offset = 0; offset < data.length; offset += MAX_PAYLOAD_BYTES) {
        const chunk = data.subarray(offset, offset + MAX_PAYLOAD_BYTES)
        if (!send({ type: "in", data: Buffer.from(chunk).toString("base64") })) return false
      }
      return data.length > 0 || !settled
    },
    end: () => {
      send({ type: "eof" })
    },
    cancel: (reason) => {
      if (settled) return
      send({ type: "cancel", ...(reason === undefined ? {} : { reason }) })
      usher()
    },
    stop: async () => {
      send({ type: "cancel", reason: "HOST_STOP" })
      usher()
      return exited
    },
    outputBytes: () => outputBytes,
  }
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function statusOf(value: string): Status {
  if (value === "ok" || value === "timeout" || value === "cancelled" || value === "overflow") return value
  if (value === "disconnected") return "disconnected"
  return "failed"
}
