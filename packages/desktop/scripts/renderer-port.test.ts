import { expect, test } from "bun:test"
import { createServer } from "node:net"
import { rendererDevPort, rendererPortTaken } from "./renderer-port"

test("the renderer port probe reports a taken port and then a free one", async () => {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  // SAFETY: a listening IPv4 socket always reports an address object carrying its port.
  const port = (server.address() as { port: number }).port

  try {
    expect(await rendererPortTaken(port)).toBe(true)
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }

  expect(await rendererPortTaken(port)).toBe(false)
})

test("the renderer port probe sees a server that only listens on the IPv6 loopback", async () => {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, "::1", resolve))
  // SAFETY: a listening IPv6 socket always reports an address object carrying its port.
  const port = (server.address() as { port: number }).port

  try {
    expect(await rendererPortTaken(port)).toBe(true)
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test("the desktop window and the dev server share one renderer port", () => {
  expect(rendererDevPort).toBe(5173)
})
