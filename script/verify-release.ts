import { getConfig } from "../packages/desktop/electron-builder.config"

const packages = ["package.json", "packages/desktop/package.json", "packages/cli/package.json", "packages/server/package.json"]

const versions = await Promise.all(
  packages.map(async (file) => {
    const pkg = await Bun.file(file).json()
    return { file, version: pkg.version as string }
  }),
)

const root = versions[0]!
const mismatch = versions.filter((entry) => entry.version !== root.version)

if (mismatch.length) {
  throw new Error(
    `Release versions disagree: ${versions.map((entry) => `${entry.file}=${entry.version}`).join(", ")}`,
  )
}

const previousChannel = process.env.openbots_CHANNEL
const previousTarget = process.env.openbots_CLI_TARGET

delete process.env.openbots_CLI_TARGET

for (const channel of ["dev", "beta", "prod"] as const) {
  process.env.openbots_CHANNEL = channel
  const config = getConfig()

  if (!config.appId) throw new Error(`${channel}: appId is missing`)
  if (!config.productName) throw new Error(`${channel}: productName is missing`)
  if (!config.artifactName?.includes("${version}")) throw new Error(`${channel}: artifact name must include the version`)

  const protocols = Array.isArray(config.protocols) ? config.protocols : config.protocols ? [config.protocols] : []
  const schemes = protocols.flatMap((protocol) => protocol.schemes ?? [])

  if (!schemes.length) throw new Error(`${channel}: no application protocol is registered`)

  if (channel !== "dev") {
    if (config.win?.verifyUpdateCodeSignature !== true)
      throw new Error(`${channel}: Windows updates must verify the publisher signature`)
    if (!config.publish || Array.isArray(config.publish))
      throw new Error(`${channel}: a single update feed must be configured`)
    if (!config.publish.url?.startsWith("https://"))
      throw new Error(`${channel}: the update feed must use HTTPS`)
    if (config.mac?.notarize !== true) throw new Error(`${channel}: macOS notarization must be enabled`)
    if (config.mac?.hardenedRuntime !== true) throw new Error(`${channel}: macOS hardened runtime must be enabled`)
  }

  console.log(`${channel}: ${config.productName} (${config.appId}) ${config.artifactName} ${schemes.join(",")}`)
}

if (previousChannel === undefined) delete process.env.openbots_CHANNEL
else process.env.openbots_CHANNEL = previousChannel

if (previousTarget === undefined) delete process.env.openbots_CLI_TARGET
else process.env.openbots_CLI_TARGET = previousTarget

console.log(`release preflight passed for ${root.version}`)
