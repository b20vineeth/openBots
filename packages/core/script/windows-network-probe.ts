/**
 * OB-40V network denial probe: runs real commands inside the packaged AppContainer launcher and
 * records the operating system's answer. This is evidence collection, not a product test: it never
 * contacts a production service, and it only reports what the container actually returned.
 *
 * Run from `packages/core`: `bun run script/windows-network-probe.ts`
 */
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const launcher = join(import.meta.dir, "..", "native", "windows-sandbox", "bin", "openbots-sandbox.exe")
if (process.platform !== "win32" || !existsSync(launcher)) {
  console.log("SKIP: the AppContainer launcher is only available on Windows.")
  process.exit(0)
}

const root = mkdtempSync(join(tmpdir(), "openbots-net-probe-"))
const temp = join(root, "temp")
mkdirSync(temp)
const systemRoot = process.env.SystemRoot ?? "C:\\Windows"

// A listener inside this process proves whether a container connection ever arrives: a refused
// connection and a denied one both print an error, but only the denied one leaves the counter at 0.
let loopbackConnections = 0
const listener = Bun.listen({
  hostname: "127.0.0.1",
  port: 0,
  socket: {
    open() {
      loopbackConnections++
    },
    data() {},
    close() {},
  },
})
const loopbackPort = listener.port

interface Case {
  readonly name: string
  readonly command: string
}

const cases: ReadonlyArray<Case> = [
  { name: "public TCP (IPv4 direct IP:443)", command: "curl.exe -sS -m 5 -o NUL https://1.1.1.1/" },
  { name: "DNS name resolution", command: "curl.exe -sS -m 5 -o NUL http://example.com/" },
  { name: "loopback TCP listener", command: `curl.exe -sS -m 5 -o NUL http://127.0.0.1:${loopbackPort}/` },
  { name: "loopback by name", command: `curl.exe -sS -m 5 -o NUL http://localhost:${loopbackPort}/` },
  { name: "private LAN (192.168.1.1:80)", command: "curl.exe -sS -m 5 -o NUL http://192.168.1.1/" },
  { name: "IPv6 direct IP", command: "curl.exe -6 -sS -m 5 -o NUL https://[2606:4700:4700::1111]/" },
  // nslookup's resolution rides on UDP/53, so its failure is UDP and DNS denial in one case.
  { name: "DNS over UDP (nslookup)", command: "nslookup example.com 1.1.1.1" },
  { name: "UDP datagram send (nslookup port 53)", command: "nslookup example.com 1.1.1.1" },
]

function run(id: string, command: string) {
  const outputFile = join(root, "session.out")
  rmSync(outputFile, { force: true })
  const request = {
    protocolVersion: 2,
    executionId: id,
    projectId: "openbots-net-probe",
    executable: join(systemRoot, "System32", "cmd.exe"),
    arguments: ["/c", command],
    workingDirectory: root,
    tempDirectory: temp,
    filesystemRoots: [{ path: root, mode: "read-write" }],
    timeoutMs: 20_000,
    outputRoot: root,
    outputFile,
  }
  const started = Date.now()
  const result = spawnSync(launcher, [], { input: JSON.stringify(request), encoding: "utf8", timeout: 30_000 })
  const response = (() => {
    try {
      return JSON.parse(result.stdout ?? "") as { status?: string; exitCode?: number; reason?: string }
    } catch {
      return undefined
    }
  })()
  const output = existsSync(outputFile) ? readFileSync(outputFile, "utf8").trim().slice(0, 300) : ""
  return {
    status: response?.status ?? "invalid_response",
    exitCode: response?.exitCode ?? result.status,
    ms: Date.now() - started,
    output: output.replace(/\s+/g, " "),
  }
}

console.log(`launcher: ${launcher}`)
const results: Array<{ name: string; result: ReturnType<typeof run> }> = []
for (const [index, item] of cases.entries()) {
  const result = run(`net-${index + 1}`, item.command)
  results.push({ name: item.name, result })
  console.log(`\n[${item.name}]`)
  console.log(`  status=${result.status} exit=${String(result.exitCode)} ${result.ms}ms`)
  console.log(`  output=${result.output || "(none)"}`)
}

console.log(`\nloopback connections observed by the host listener: ${loopbackConnections}`)
listener.stop(true)
rmSync(root, { recursive: true, force: true })
