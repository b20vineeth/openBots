import { createServer } from "node:net"

/**
 * The port the development renderer is served on. The desktop window loads this URL directly, so the
 * server and the window must agree on it: a server that silently moves to the next free port leaves
 * the window on whatever was already serving this one, for example another checkout's dev server.
 */
export const rendererDevPort = 5173

/**
 * Whether another process already listens on `port`. Both loopback families are probed: the dev server
 * resolves `localhost` to the IPv6 loopback on Windows, and a probe that binds one family can succeed
 * while the other is taken.
 */
export async function rendererPortTaken(port: number) {
  const results = await Promise.all([takenOn("127.0.0.1", port), takenOn("::1", port)])

  return results.some(Boolean)
}

function takenOn(host: string, port: number) {
  return new Promise<boolean>((resolve) => {
    const server = createServer()

    server.once("error", (cause: NodeJS.ErrnoException) => resolve(cause.code === "EADDRINUSE"))
    server.listen(port, host, () => server.close(() => resolve(false)))
  })
}
