// Builds the Windows AppContainer sandbox launcher from the checked-in source and writes the
// manifest the driver verifies before it will claim kernel confinement.
//
// The driver trusts only `<launcher>.manifest.json` beside the artifact, so provisioning and
// manifest creation belong in one place: compiling by hand leaves a launcher the runtime refuses.
//
//   bun run --cwd packages/core build:sandbox-launcher                 # compile, then manifest
//   bun run --cwd packages/core build:sandbox-launcher -- --sign       # compile, sign, then manifest
//   bun run script/build-windows-sandbox.ts --manifest-only --launcher <path>
//
// Signing rewrites the executable, so the manifest is always written for the bytes on disk after
// the last write. A packaged build uses the manifest-only form: electron-builder signs the copied
// launcher, then regenerates its manifest. The manifest carries the SHA-256 of the exact binary, so
// rebuilding always invalidates an earlier verification instead of letting a stale hash stand for a
// new artifact.

import { existsSync, mkdirSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { SandboxManifest } from "../src/filesystem/sandbox-manifest.js"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const source = join(root, "native", "windows-sandbox", "launcher.cs")
const defaultLauncher = join(root, "native", "windows-sandbox", "bin", "openbots-sandbox.exe")

const launcher = argvValue("--launcher") ?? defaultLauncher

// A CI build asks for signing explicitly or by being CI at all; a development run has no signer and
// records the hash of the unsigned artifact, which is what that host can actually verify.
const sign = process.argv.includes("--sign") || process.env.GITHUB_ACTIONS === "true"

// The manifest records the `@openbots/core` version, the same one the driver reports on success.
const version = JSON.parse(await readFile(join(root, "package.json"), "utf8")).version ?? "0.0.0"

if (!process.argv.includes("--manifest-only")) {
  compile()
  if (sign) signLauncher()
}

const sha256 = await SandboxManifest.provision(launcher, version, source)

console.log(`launcher: ${launcher}`)
console.log(`manifest: ${SandboxManifest.path(launcher)}`)
console.log(`sha256:   ${sha256}`)

function argvValue(name: string) {
  const index = process.argv.indexOf(name)

  return index === -1 ? undefined : process.argv[index + 1]
}

function compile() {
  if (process.platform !== "win32") {
    console.error("The AppContainer launcher is Windows-only; nothing to build on " + process.platform + ".")
    process.exit(1)
  }

  if (!existsSync(source)) {
    console.error(`Launcher source is missing: ${source}`)
    process.exit(1)
  }

  const csc = compiler()

  if (!csc) {
    console.error("No in-box .NET Framework compiler found (csc.exe under Microsoft.NET\\Framework64\\v4.0.30319).")
    process.exit(1)
  }

  mkdirSync(dirname(launcher), { recursive: true })

  const compiled = spawnSync(
    csc,
    ["/nologo", "/optimize+", "/target:exe", "/platform:x64", "/r:System.Web.Extensions.dll", `/out:${launcher}`, source],
    { encoding: "utf8" },
  )

  if (compiled.status === 0) return

  console.error(compiled.stdout ?? "")
  console.error(compiled.stderr ?? "")
  console.error(`csc exited with ${compiled.status ?? "no status"}`)
  process.exit(1)
}

function compiler(): string | undefined {
  const framework = process.env.SystemRoot ? join(process.env.SystemRoot, "Microsoft.NET") : "C:\\Windows\\Microsoft.NET"

  return [
    join(framework, "Framework64", "v4.0.30319", "csc.exe"),
    join(framework, "Framework", "v4.0.30319", "csc.exe"),
  ].find((candidate) => existsSync(candidate))
}

function signLauncher() {
  const result = spawnSync(
    "pwsh",
    [
      "-NoLogo",
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      join(root, "..", "..", "script", "sign-windows.ps1"),
      launcher,
    ],
    { encoding: "utf8" },
  )

  if (result.error || result.status !== 0) {
    console.error(result.error?.message ?? result.stderr ?? `Signing exited with ${result.status ?? "no status"}`)
    process.exit(1)
  }

  // The signing script exits 0 without signing when its Azure profile is not configured. A launcher
  // shipped that way is blocked by Smart App Control, so the build reports it instead of implying
  // the artifact is trusted.
  if ((result.stdout ?? "").includes("Skipping Windows signing"))
    console.warn("warning: the sandbox launcher ships unsigned; Windows Smart App Control will block it.")
}
