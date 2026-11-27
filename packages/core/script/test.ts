import fs from "fs/promises"
import { existsSync } from "node:fs"
import path from "path"
import { Global } from "@openbots/util/global"
import { cacheKey, executableName, targetFor } from "../src/ripgrep/release.js"
import { tmpdir } from "../test/fixture/tmpdir"

// The isolated home below hides the managed ripgrep cache that a source checkout resolves at runtime, so
// search tests would report ripgrep as unavailable on a machine where the application finds it. Hand the
// child the verified cache entry through the explicit-path seam; RipgrepBinary re-validates it.
const target = targetFor(process.platform, process.arch)
const managedRipgrep = target
  ? path.join(Global.Path.bin, "ripgrep", cacheKey(target), executableName(process.platform))
  : undefined
const ripgrep = process.env.openbots_RIPGREP_PATH ?? managedRipgrep

await using directory = await tmpdir("oc-")
const home = directory.path
const temporary = path.join(home, "tmp")
await fs.mkdir(temporary)

const environment = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(([name]) => {
      if (process.env.RECORD === "true" && name === "OPENAI_API_KEY") return true
      if (
        /^(?:AWS|AZURE|GOOGLE|GCP|GCLOUD|VERTEX|OPENAI|ANTHROPIC|GEMINI|XAI|CLOUDFLARE|CF_AIG|SNOWFLAKE|AICORE|GITLAB|NPM_CONFIG)_/i.test(
          name,
        )
      ) {
        return false
      }
      return !/(?:^|_)(?:API_KEY|AUTHORIZATION|TOKEN|SECRET|PASSWORD|CREDENTIALS?)$/i.test(name)
    }),
  ),
  HOME: home,
  OPENBOTS_TEST_HOME: home,
  XDG_CONFIG_HOME: path.join(home, ".config"),
  XDG_DATA_HOME: path.join(home, ".local", "share"),
  XDG_CACHE_HOME: path.join(home, ".cache"),
  XDG_STATE_HOME: path.join(home, ".local", "state"),
  OPENBOTS_CONFIG_DIR: path.join(home, ".config", "openbots"),
  OPENCODE_CONFIG_DIR: undefined,
  OPENCODE_CONFIG: undefined,
  OPENCODE_CONFIG_CONTENT: undefined,
  TMPDIR: temporary,
  ...(process.platform === "win32" ? { USERPROFILE: home, TMP: temporary, TEMP: temporary } : {}),
  ...(ripgrep && existsSync(ripgrep) ? { openbots_RIPGREP_PATH: ripgrep } : {}),
}

const child = Bun.spawn({
  // The 30s default timeout matches cli and tui; npm.test's Git package installs ran past Bun's 5s default on Windows.
  cmd: [process.execPath, "test", "--only-failures", "--timeout=30000", ...process.argv.slice(2)],
  env: environment,
  stdin: "inherit",
  stdout: "inherit",
  stderr: "inherit",
})
const interrupt = () => child.kill("SIGINT")
const terminate = () => child.kill("SIGTERM")
process.once("SIGINT", interrupt)
process.once("SIGTERM", terminate)
const result = await child.exited
process.off("SIGINT", interrupt)
process.off("SIGTERM", terminate)

process.exitCode = result
