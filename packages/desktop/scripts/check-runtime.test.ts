import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  MINIMUM_NODE,
  checkRuntime,
  parseNodeVersion,
  runtimeReport,
  supportsNodeVersion,
} from "./check-runtime"

const script = join(import.meta.dirname, "check-runtime.ts")

test("parses supported Node.js version formats", () => {
  expect(parseNodeVersion("v22.12.0")).toEqual([22, 12, 0])
  expect(parseNodeVersion("24.14.1")).toEqual([24, 14, 1])
  expect(parseNodeVersion("22.12.0-nightly20240101")).toEqual([22, 12, 0])
  expect(parseNodeVersion("not-a-version")).toBeUndefined()
})

test("the baseline rejects Node.js below 22.12 and accepts the supported line", () => {
  expect(supportsNodeVersion("v20.11.0")).toBe(false)
  expect(supportsNodeVersion("v22.11.0")).toBe(false)
  expect(supportsNodeVersion("v22.12.0")).toBe(true)
  expect(supportsNodeVersion("v23.0.0")).toBe(true)
  expect(supportsNodeVersion("v24.14.1")).toBe(true)
  expect(supportsNodeVersion("unknown")).toBe(false)
})

test("an unsupported runtime reports the executable, versions and abort message", () => {
  const report = runtimeReport({
    platform: "darwin",
    arch: "arm64",
    nodePath: "/usr/local/bin/node",
    nodeVersion: "v20.11.0",
    bunVersion: "1.4.4",
  })

  expect(report.ok).toBe(false)
  expect(report.text).toContain("Node.js Detected : v20.11.0")
  expect(report.text).toContain(`Node.js Required : >= ${MINIMUM_NODE}`)
  expect(report.text).toContain("Node.js Path     : /usr/local/bin/node")
  expect(report.text).toContain("ERROR: Unsupported Node.js runtime.")
  expect(report.text).toContain("Startup aborted before Vite and Electron.")
})

test("the report adapts install guidance to the operating system", () => {
  const facts = { platform: "darwin", arch: "arm64", nodeVersion: "v20.11.0", bunVersion: "1.4.4" }

  expect(runtimeReport(facts).text).toContain("brew install node@22")
  expect(runtimeReport({ ...facts, platform: "win32" }).text).toContain("winget install OpenJS.NodeJS.LTS")
  expect(runtimeReport({ ...facts, platform: "linux" }).text).toContain("nvm install 22")
})

test("a missing Node.js executable produces an actionable diagnostic", () => {
  const report = runtimeReport({ platform: "darwin", arch: "arm64", bunVersion: "1.4.4" })

  expect(report.ok).toBe(false)
  expect(report.text).toContain("Node.js Detected : not found")
  expect(report.text).toContain("Node.js was not found")
  expect(report.text).toContain("Startup aborted before Vite and Electron.")
})

test("the root package engines field uses the same baseline", () => {
  const root = join(import.meta.dirname, "../../..")
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
    engines?: { node?: string }
  }

  expect(pkg.engines?.node).toBe(`>=${MINIMUM_NODE}`)
})

test("the CLI exits nonzero and names the missing executable", () => {
  const missing = join(tmpdir(), "openbots-node-does-not-exist")
  const result = Bun.spawnSync([process.execPath, script, "--node", missing])

  expect(result.exitCode).toBe(1)
  expect(result.stdout.toString()).toContain(`Node.js Path     : ${missing}`)
  expect(result.stdout.toString()).toContain("Node.js Detected : not found")
})

test.skipIf(!Bun.which("node"))("the CLI accepts the actual installed Node.js", () => {
  const node = Bun.which("node")!
  const report = checkRuntime(node)

  expect(report.ok).toBe(true)
  expect(report.text).toContain(`Node.js Path     : ${node}`)
})
