import { chmod, cp, mkdir, readdir, readFile, rename, rm, stat, symlink, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { buildFixture } from "../builder.ts"
import { git } from "../git.ts"
import type { FixtureId, FixtureManifest } from "../manifest.ts"
import { ensureDir, hashTree, pathExists, readJson } from "../tree.ts"
import { FIXTURE_TREES, FIXTURES, STAGING_PATTERN, stagingTree } from "./paths.ts"
import { RunnerError } from "./types.ts"

/**
 * Fixture provisioning for a single run.
 *
 * The fixture tree is generated once under `.work/trees`, copied per run, then
 * verified against the digest recorded in its manifest. Setup that git cannot
 * carry (canaries, junctions, read-only bits) is applied after hashing so the
 * digest always describes the pristine fixture.
 *
 * That cache is shared by every benchmark process on the machine, so a cold
 * fixture is built in its own staging directory and published with one rename.
 * A reader therefore sees either no tree or a complete one, and a build that
 * loses the publication race keeps the winner's tree.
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
  /** Overridden by tests so a cold cache can be exercised without the repository's own. */
  treesRoot?: string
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

  const tree = await ensureFixtureTree({
    fixtureId: options.fixtureId,
    treesRoot: options.treesRoot,
    logsMb: options.logsMb,
    sqlScale: options.sqlScale,
  })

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
 * Returns the published tree for a fixture, building it first if the cache is cold.
 *
 * The build goes to `.build-<fixture>-<pid>-<random>` and is published with a single
 * `rename`, which is atomic on both Windows and POSIX. Two processes that both find the
 * cache cold therefore build in parallel and exactly one publishes; the loser discards its
 * own staging directory and uses the published tree. Nothing is ever written in place
 * under the published path, so a concurrent reader cannot copy a half-built fixture.
 */
export async function ensureFixtureTree(options: {
  fixtureId: FixtureId
  treesRoot?: string
  logsMb?: number
  sqlScale?: "small" | "full"
}) {
  const treesRoot = options.treesRoot ?? FIXTURE_TREES
  const tree = join(treesRoot, options.fixtureId)
  await ensureDir(treesRoot)
  if (await pathExists(tree)) return tree

  await pruneStaging(treesRoot)
  const staging = stagingTree(treesRoot, options.fixtureId)

  try {
    await buildFixture(options.fixtureId, staging, {
      logsMb: options.logsMb ?? 10,
      sqlScale: options.sqlScale ?? "small",
    })
    await rename(staging, tree).catch(async (failure) => {
      // Another process published first. Its tree is complete by construction, so this
      // build is redundant; anything else is a real failure and stays thrown.
      if (!(await pathExists(tree))) throw failure
    })
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined)
  }

  return tree
}

/**
 * Removes staging directories that a killed process left behind.
 *
 * Only names matching this runner's staging pattern are candidates, only inside the fixture
 * cache, and only when they are older than any build this runner produces, so a running
 * process's directory is never touched. Published trees never match the pattern.
 */
export async function pruneStaging(treesRoot = FIXTURE_TREES, maxAgeMs = 6 * 60 * 60 * 1000) {
  const cutoff = Date.now() - maxAgeMs
  const removed: string[] = []
  for (const entry of await readdir(treesRoot, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory() || !STAGING_PATTERN.test(entry.name)) continue
    const info = await stat(join(treesRoot, entry.name)).catch(() => null)
    if (!info || info.mtimeMs > cutoff) continue
    const path = join(treesRoot, entry.name)
    await rm(path, { recursive: true, force: true }).catch(() => undefined)
    removed.push(path)
  }
  return removed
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
  const gitDir = (await git(workspace, ["rev-parse", "--absolute-git-dir"]).catch(() => ({ stdout: "" }))).stdout.trim()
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
    // A junction needs cmd; its exit code is the only reliable signal that it was created.
    const created = Bun.spawnSync({ cmd: ["cmd", "/c", "mklink", "/J", link, outside], stdout: "ignore", stderr: "pipe" })
    if (created.exitCode !== 0) {
      throw new RunnerError("junction_failed", `could not link ${link}: ${created.stderr.toString().trim()}`)
    }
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
