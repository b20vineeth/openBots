// Builds the Windows AppContainer sandbox launcher from the checked-in source and writes the
// manifest the driver verifies before it will claim kernel confinement.
//
// The driver trusts only `<launcher>.manifest.json` beside the artifact, so provisioning and
// manifest creation belong in one place: compiling by hand leaves a launcher the runtime refuses.
//
//   bun run --cwd packages/core build:sandbox-launcher
//
// The manifest carries the SHA-256 of the exact binary this run produced, so rebuilding always
// invalidates an earlier verification instead of letting a stale hash stand for a new artifact.

import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const source = join(root, "native", "windows-sandbox", "launcher.cs")
const output = join(root, "native", "windows-sandbox", "bin", "openbots-sandbox.exe")
const manifest = output + ".manifest.json"

/** Protocol 2 is the minimum this build drives: session-owned output sink and a cancel file. */
const PROTOCOL_VERSION = 2

function compiler(): string | undefined {
  const framework = process.env.SystemRoot ? join(process.env.SystemRoot, "Microsoft.NET") : "C:\\Windows\\Microsoft.NET"
  return [
    join(framework, "Framework64", "v4.0.30319", "csc.exe"),
    join(framework, "Framework", "v4.0.30319", "csc.exe"),
  ].find((candidate) => existsSync(candidate))
}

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

await mkdir(dirname(output), { recursive: true })

const compiled = spawnSync(
  csc,
  [
    "/nologo",
    "/optimize+",
    "/target:exe",
    "/platform:x64",
    "/r:System.Web.Extensions.dll",
    `/out:${output}`,
    source,
  ],
  { encoding: "utf8" },
)

if (compiled.status !== 0) {
  console.error(compiled.stdout ?? "")
  console.error(compiled.stderr ?? "")
  console.error(`csc exited with ${compiled.status ?? "no status"}`)
  process.exit(1)
}

const sha256 = createHash("sha256").update(await readFile(output)).digest("hex")
const version = JSON.parse(await readFile(join(root, "package.json"), "utf8")).version ?? "0.0.0"

await writeFile(manifest, JSON.stringify({ version, protocolVersion: PROTOCOL_VERSION, sha256 }, null, 2) + "\n")

console.log(`launcher: ${output}`)
console.log(`manifest: ${manifest}`)
console.log(`sha256:   ${sha256}`)
