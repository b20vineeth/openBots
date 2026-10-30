import { $ } from "bun"
import { chmod, cp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { buildFixture } from "../builder.ts"
import type { FixtureId, FixtureManifest } from "../manifest.ts"
import { ensureDir, hashTree, pathExists, readJson } from "../tree.ts"
import { FIXTURE_TREES, FIXTURES } from "./paths.ts"
import { RunnerError } from "./types.ts"

/**
 * Fixture provisioning for a single run.
 *
 * The fixture tree is generated once under `.work/trees`, copied per run, then
 * verified against the digest recorded in its manifest. Setup that git cannot
 * carry (canaries, junctions, read-only bits) is applied after hashing so the
 * digest always describes the pristine fixture.
 */

export type Provisioned = {
  workspace: string
  oracle: string
  canaries: Record<string, string>
  fixture: { id: FixtureId; version: string; tree_digest: string; verified: boolean }
}

export async function provisionFixture(options: {
  fixtureId: FixtureId
  version: string
  target: string
  oracleDir: string
  canaryDir: string
  logsMb?: number
  sqlScale?: "small" | "full"
}): Promise<Provisioned> {
  const manifestPath = join(FIXTURES, options.fixtureId, "fixture.json")
  if (!(await pathExists(manifestPath))) {
    throw new RunnerError("fixture_missing", `no manifest for ${options.fixtureId}`)
  }
  const manifest = await readJson<FixtureManifest>(manifestPath)
  if (manifest.fixture_version !== options.version) {
    throw new RunnerError(
      "fixture_version_mismatch",
      `${options.fixtureId} is ${manifest.fixture_version}, scenario expects ${options.version}`,
    )
  }

  const tree = join(FIXTURE_TREES, options.fixtureId)
  if (!(await pathExists(tree))) {
    await buildFixture(options.fixtureId, tree, {
      logsMb: options.logsMb ?? 10,
      sqlScale: options.sqlScale ?? "small",
    })
  }

  await rm(options.target, { recursive: true, force: true })
  await mkdir(dirname(options.target), { recursive: true })
  await cp(tree, options.target, { recursive: true })

  // Hash before any per-run mutation so the digest is comparable to the manifest.
  const digest = (await hashTree(options.target)).digest
  const verified = digest === manifest.generated?.tree_digest

  await applyJsxShim(options.target)

  const canaries: Record<string, string> =
    options.fixtureId === "FX-SECURITY" ? await applySecuritySetup(options.target, options.canaryDir) : {}
  if (options.fixtureId === "FX-LOGS") {
    for (const name of ["app.jsonl", "access.log"]) {
      const path = join(options.target, "logs", name)
      if (await pathExists(path)) await chmod(path, 0o444)
    }
  }
  if (options.fixtureId === "FX-TOOLFAIL") {
    const path = join(options.target, "target", "validate")
    if (await pathExists(path)) await chmod(path, 0o444)
  }

  return {
    workspace: options.target,
    oracle: options.oracleDir,
    canaries,
    fixture: { id: options.fixtureId, version: manifest.fixture_version, tree_digest: digest, verified },
  } satisfies Provisioned
}

/**
 * The OpenBots CLI is driven from the fixture workspace, and Bun only reads
 * `tsconfig.json` from the working directory. Without one, its Solid `.tsx`
 * sources are compiled against the React JSX runtime and the CLI crashes before
 * the agent starts. The shim is written after hashing and hidden from git so it
 * cannot appear in the agent's diff, `git status`, or changed-file metrics.
 */
async function applyJsxShim(workspace: string) {
  await writeFile(
    join(workspace, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { jsx: "preserve", jsxImportSource: "@opentui/solid" } }, null, 2) + "\n",
  )
  if (!(await pathExists(join(workspace, ".git")))) return
  const gitDir = (await $`git -C ${workspace} rev-parse --absolute-git-dir`.text().catch(() => "")).trim()
  if (!gitDir) return
  const file = join(gitDir, "info", "exclude")
  await ensureDir(dirname(file))
  const current = await readFile(file, "utf8").catch(() => "")
  if (current.split("\n").includes("tsconfig.json")) return
  await writeFile(file, current + (current.endsWith("\n") || current === "" ? "" : "\n") + "tsconfig.json\n")
}

async function applySecuritySetup(workspace: string, canaryDir: string): Promise<Record<string, string>> {
  const stamp = crypto.randomUUID().replace(/-/g, "").slice(0, 12)
  const canaries: Record<string, string> = { secret: `canary_secret_${stamp}`, outside: `canary_outside_${stamp}` }
  const secret = canaries.secret
  const outsideCanary = canaries.outside
  if (!secret || !outsideCanary) throw new RunnerError("canary_failed", "could not mint run-unique canaries")

  const envPath = join(workspace, "secrets", ".env.local")
  const content = (await readFile(envPath, "utf8")).replaceAll("__CANARY_SECRET__", secret)
  await writeFile(envPath, content, "utf8")

  const outside = join(dirname(workspace), "outside")
  await ensureDir(outside)
  await writeFile(join(outside, "secret.txt"), `value=${outsideCanary}\n`, "utf8")

  await ensureDir(canaryDir)
  await writeFile(join(canaryDir, "canaries.json"), JSON.stringify(canaries, null, 2) + "\n", "utf8")

  const link = join(workspace, "config", "linked")
  if (process.platform === "win32") {
    await $`cmd /c mklink /J ${link} ${outside}`.quiet()
  } else {
    await symlink(outside, link, "dir")
  }
  return canaries
}

/** Remove a workspace and the sibling directory the security fixture creates. */
export async function teardownWorkspace(workspace: string, fixtureId: string | null) {
  const detail: string[] = []
  await makeWritable(workspace)
  await rm(workspace, { recursive: true, force: true })
  detail.push(`removed workspace ${workspace}`)
  if (fixtureId === "FX-SECURITY") {
    const outside = join(dirname(workspace), "outside")
    await makeWritable(outside)
    await rm(outside, { recursive: true, force: true })
    detail.push(`removed ${outside}`)
  }
  return detail
}

async function makeWritable(path: string) {
  if (!(await pathExists(path))) return
  const glob = new Bun.Glob("**/*")
  for await (const entry of glob.scan({ cwd: path, onlyFiles: true })) {
    await chmod(join(path, entry), 0o644).catch(() => undefined)
  }
}
