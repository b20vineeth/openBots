export * as Ports from "./ports.js"

import { createServer } from "node:net"

/**
 * The backend port an isolated profile asks its service to bind.
 *
 * A fixed port makes two profiles contend for one listener, so the default is an ephemeral port
 * the operating system proves is free. `openbots_DESKTOP_SERVER_PORT` exists for a caller that
 * needs a known port, such as a diagnostic run; an invalid value is ignored rather than making
 * the service unstartable.
 */
export const DEFAULT_PORTS: Readonly<Record<string, undefined>> = {}

export function parsePort(value: string | undefined) {
  if (value === undefined) return undefined
  const port = Number(value)
  return Number.isInteger(port) && port > 0 && port < 65_536 ? port : undefined
}

/** A port the kernel just released, so it is free for this launch on this host. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once("error", reject)
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address()
      const port = address !== null && typeof address === "object" ? address.port : 0
      probe.close(() => resolve(port))
    })
  })
}

export async function isolatedPort(env: NodeJS.ProcessEnv = process.env) {
  return parsePort(env.openbots_DESKTOP_SERVER_PORT) ?? (await freePort())
}
