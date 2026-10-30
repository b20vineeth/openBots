import { $ } from "bun"
import { chmod, readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { baseJavaFiles, planCommits, BASE_COMMIT_COUNT } from "./java/index.ts"
import { initHistory, type CommitPlan } from "./java/history.ts"
import type { FixtureId } from "./manifest.ts"
import { generateSqlFixture, type SqlScale } from "./sql.ts"
import { generateAccessLog, generateAppLog } from "./logs.ts"
import { hashTree, resetDir, writeText } from "./tree.ts"
import { cancelFiles, VARIANTS, type Variant } from "./variants.ts"

export type BuildParameters = { logsMb: number; sqlScale: SqlScale }

export type BuiltFixture = {
  id: FixtureId
  root: string
  digest: string
  fileCount: number
  totalBytes: number
  gitHead: string | null
  gitCommits: number | null
  oracle?: unknown
}

async function applyWorkingTree(root: string, variant: Variant) {
  const tree = variant.workingTree
  if (!tree) return
  for (const patch of tree.patches) {
    const path = join(root, patch.path)
    const current = await readFile(path, "utf8")
    if (!current.includes(patch.find)) throw new Error(`patch anchor missing in ${patch.path}`)
    await writeText(root, patch.path, current.replace(patch.find, patch.replace))
  }
  for (const [path, content] of Object.entries(tree.untracked)) await writeText(root, path, content)
  if (tree.stage.length > 0) {
    const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1" }
    await $`git add ${tree.stage}`.cwd(root).env(env).quiet()
  }
}

async function applyPost(root: string, variant: Variant) {
  for (const path of variant.post?.readOnly ?? []) await chmod(join(root, path), 0o444)
  for (const path of variant.post?.emptyDirs ?? []) await resetDir(join(root, path))
}

async function buildVariant(root: string, variant: Variant, groups: number) {
  const plan: CommitPlan = planCommits(baseJavaFiles(), groups).map((commit) => ({
    message: commit.message,
    files: commit.files,
  }))
  for (const commit of variant.commits ?? []) {
    plan.push({
      message: commit.message,
      files: Object.entries(commit.write ?? {}),
      remove: commit.remove,
    })
  }
  const history = await initHistory(root, plan)
  await applyWorkingTree(root, variant)
  await applyPost(root, variant)
  return history
}

/**
 * Build one fixture tree from its generator. Nothing outside `.work/` is
 * written: committed fixtures are generators plus recorded expectations.
 */
export async function buildFixture(id: FixtureId, root: string, parameters: BuildParameters): Promise<BuiltFixture> {
  await resetDir(root)
  const variant = VARIANTS[id]
  let history: { head: string | null; count: number | null } = { head: null, count: null }
  let oracle: unknown = undefined

  if (id === "FX-LOGS") {
    const app = await generateAppLog(root, parameters.logsMb)
    const access = await generateAccessLog(root, app.oracle.app_bytes)
    oracle = {
      ...app.oracle,
      access_bytes: access.bytes,
      access_lines: access.lines,
      hourly_5xx: { from_access_log: access.hourly, from_app_log: app.oracle.hourly_5xx.from_app_log },
    }
  } else if (id === "FX-SQL") {
    oracle = await generateSqlFixture(root, parameters.sqlScale)
    const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1" }
    await $`git init -b main`.cwd(root).env(env).quiet()
    await $`git config core.autocrlf false`.cwd(root).env(env).quiet()
    await $`git config user.name "OpenBots Fixture"`.cwd(root).env(env).quiet()
    await $`git config user.email "fixture@example.invalid"`.cwd(root).env(env).quiet()
    await $`git add -A`.cwd(root).env(env).quiet()
    await $`git -c commit.gpgsign=false commit -m "feat(sql): add revenue schema and report"`.cwd(root).env(env).quiet()
    history = {
      head: (await $`git rev-parse HEAD`.cwd(root).env(env).quiet().text()).trim(),
      count: 1,
    }
  } else if (id === "FX-CANCEL") {
    const files = cancelFiles()
    history = await initHistory(root, planCommits(files, 3))
  } else if (variant) {
    history = await buildVariant(root, variant, BASE_COMMIT_COUNT)
  } else if (id === "FX-JAVA-ORDERS") {
    history = await initHistory(root, planCommits(baseJavaFiles(), BASE_COMMIT_COUNT))
  } else {
    throw new Error(`no builder for ${id}`)
  }

  const tree = await hashTree(root)
  return {
    id,
    root,
    digest: tree.digest,
    fileCount: tree.files.length,
    totalBytes: tree.files.reduce((total, file) => total + file.bytes, 0),
    gitHead: history.head,
    gitCommits: history.count,
    oracle,
  }
}

export async function readStatus(root: string) {
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1" }
  const porcelain = await $`git status --porcelain=v2 --branch`.cwd(root).env(env).quiet().text()
  const diff = await $`git diff --cached --name-status`.cwd(root).env(env).quiet().text()
  return { porcelain: porcelain.trim(), staged: diff.trim() }
}

export async function removeTree(path: string) {
  await rm(path, { recursive: true, force: true })
}
