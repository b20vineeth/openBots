import { $ } from "bun"
import semver from "semver"
import path from "path"
import { resolveChannel, resolveRelease, resolveVersion } from "./version.js"

const rootPkgPath = path.resolve(import.meta.dir, "../../../package.json")
const rootPkg = await Bun.file(rootPkgPath).json()
const expectedBunVersion = rootPkg.packageManager?.split("@")[1]

if (!expectedBunVersion) {
  throw new Error("packageManager field not found in root package.json")
}

// relax version requirement
const expectedBunVersionRange = `^${expectedBunVersion}`

if (!semver.satisfies(process.versions.bun, expectedBunVersionRange)) {
  throw new Error(`This script requires bun@${expectedBunVersionRange}, but you are using bun@${process.versions.bun}`)
}

const env = {
  channel: process.env["openbots_CHANNEL"],
  bump: process.env["openbots_BUMP"],
  version: process.env["openbots_VERSION"],
  release: process.env["openbots_RELEASE"],
}

const CHANNEL = resolveChannel({
  branch: await $`git branch --show-current`.text().then((value) => value.trim()),
  bump: env.bump,
  channel: env.channel,
  version: env.version,
})
const IS_PREVIEW = CHANNEL !== "latest"
const VERSION = resolveVersion({
  branch: CHANNEL,
  bump: env.bump,
  channel: CHANNEL,
  rootVersion: rootPkg.version,
  runAttempt: process.env["GITHUB_RUN_ATTEMPT"],
  runNumber: process.env["GITHUB_RUN_NUMBER"],
  version: env.version,
})

const bot = ["actions-user", "openbots", "openbots-agent[bot]"]
const teamPath = path.resolve(import.meta.dir, "../../../.github/TEAM_MEMBERS")
const team = [
  ...(await Bun.file(teamPath)
    .text()
    .then((x) => x.split(/\r?\n/).map((x) => x.trim()))
    .then((x) => x.filter((x) => x && !x.startsWith("#")))),
  ...bot,
]

export const Script = {
  get channel() {
    return CHANNEL
  },
  get version() {
    return VERSION
  },
  get preview() {
    return IS_PREVIEW
  },
  get release(): boolean {
    return resolveRelease({ release: env.release })
  },
  get team() {
    return team
  },
}
console.log(`openbots script`, JSON.stringify(Script, null, 2))
