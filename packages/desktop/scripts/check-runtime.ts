import { join } from "node:path"

/**
 * The installed desktop toolchain requires this baseline:
 * - Rolldown 1.2.5 imports node:util.styleText, added in Node 20.12.
 * - Vite 8 declares ^20.19.0 || >=22.12.0 for its Node peer.
 * - Electron 44.9.1 declares node >= 22.12.0.
 * Keep this in sync with the root package.json engines field; the tests assert they agree.
 */
export const MINIMUM_NODE = "22.12.0"

const [minimumMajor, minimumMinor, minimumPatch] = MINIMUM_NODE.split(".").map(Number)

export function parseNodeVersion(raw: string) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(raw.trim())

  if (!match) return undefined

  return [Number(match[1]), Number(match[2]), Number(match[3])] as const
}

export function supportsNodeVersion(raw: string) {
  const parsed = parseNodeVersion(raw)

  if (!parsed) return false

  const [major, minor, patch] = parsed

  return (
    major > minimumMajor ||
    (major === minimumMajor &&
      (minor > minimumMinor || (minor === minimumMinor && patch >= minimumPatch)))
  )
}

type RuntimeFacts = {
  platform: string
  arch: string
  nodePath?: string
  nodeVersion?: string
  bunVersion?: string
}

export function runtimeReport(facts: RuntimeFacts) {
  const lines = [
    "OpenBots Desktop Runtime Check",
    "",
    `Operating System : ${facts.platform} ${facts.arch}`,
    `Node.js Detected : ${facts.nodeVersion ?? "not found"}`,
    `Node.js Required : >= ${MINIMUM_NODE}`,
    `Node.js Path     : ${facts.nodePath ?? "not found"}`,
    `Bun Version      : ${facts.bunVersion ?? "not found"}`,
  ]

  if (facts.nodeVersion === undefined) {
    return {
      ok: false,
      text: [
        ...lines,
        "",
        "ERROR: Node.js was not found on the PATH used to start OpenBots.",
        "",
        ...installGuidance(facts.platform),
        "",
        "Startup aborted before Vite and Electron.",
      ].join("\n"),
    }
  }

  if (!supportsNodeVersion(facts.nodeVersion)) {
    return {
      ok: false,
      text: [
        ...lines,
        "",
        "ERROR: Unsupported Node.js runtime.",
        "",
        "OpenBots requires a newer Node.js version for the installed desktop build dependencies.",
        "",
        ...installGuidance(facts.platform),
        "",
        "Install a supported Node.js version and restart the terminal.",
        "Startup aborted before Vite and Electron.",
      ].join("\n"),
    }
  }

  return { ok: true, text: lines.join("\n") }
}

/** Resolves the same `node` a Bun child process would find, then validates it. */
export function checkRuntime(explicitNode?: string) {
  const nodePath = explicitNode ?? Bun.which("node") ?? undefined
  const bunVersion = process.versions.bun

  if (!nodePath) return runtimeReport({ platform: process.platform, arch: process.arch, bunVersion })

  const nodeVersion = readNodeVersion(nodePath)

  return runtimeReport({ platform: process.platform, arch: process.arch, nodePath, nodeVersion, bunVersion })
}

function readNodeVersion(nodePath: string) {
  try {
    const result = Bun.spawnSync([nodePath, "--version"], { stdout: "pipe", stderr: "pipe" })

    if (result.exitCode !== 0) return undefined

    return result.stdout.toString().trim()
  } catch {
    return undefined
  }
}

function installGuidance(platform: string) {
  if (platform === "darwin") {
    return [
      "Install a supported Node.js version:",
      "",
      "  Homebrew        : brew install node@22",
      "  nvm             : nvm install 22 && nvm use 22",
      "",
      "If the launcher was opened from Finder, make sure the Homebrew or nvm bin",
      "directory is on the PATH, or run start-openbots-macos.command from Terminal.",
    ]
  }

  if (platform === "win32") {
    return [
      "Install a supported Node.js version:",
      "",
      "  winget          : winget install OpenJS.NodeJS.LTS",
      "  nvm-windows     : nvm install 22 && nvm use 22",
    ]
  }

  return ["Install a supported Node.js version:", "", "  nvm             : nvm install 22 && nvm use 22"]
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const index = args.indexOf("--node")
  const explicitNode = index >= 0 ? args[index + 1] : undefined
  const report = checkRuntime(explicitNode)

  console.log(report.text)
  process.exit(report.ok ? 0 : 1)
}
