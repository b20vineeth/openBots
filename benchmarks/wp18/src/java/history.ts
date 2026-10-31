import { rm } from "node:fs/promises"
import { join } from "node:path"
import { git } from "../git.ts"
import { writeText } from "../tree.ts"

export type CommitPlan = { message: string; files: [path: string, content: string][]; remove?: string[] }[]

const AUTHOR_NAME = "OpenBots Fixture"
const AUTHOR_EMAIL = "fixture@example.invalid"
/** Fixed clock so commit hashes are reproducible on any machine. */
const CLOCK_START = Date.UTC(2026, 1, 2, 9, 0, 0)

export function commitDate(index: number) {
  return new Date(CLOCK_START + index * 3_600_000).toISOString()
}

/** Group files into exactly `groups` chunks, keeping the given order. */
export function chunk<T>(items: T[], groups: number): T[][] {
  if (groups <= 0) throw new Error("groups must be positive")
  const base = Math.floor(items.length / groups)
  const remainder = items.length % groups
  const result: T[][] = []
  let cursor = 0
  for (let index = 0; index < groups; index++) {
    const size = base + (index < remainder ? 1 : 0)
    result.push(items.slice(cursor, cursor + size))
    cursor += size
  }
  return result.filter((entry) => entry.length > 0)
}

export async function initHistory(root: string, plan: CommitPlan) {
  const env = { GIT_AUTHOR_NAME: AUTHOR_NAME, GIT_AUTHOR_EMAIL: AUTHOR_EMAIL, GIT_COMMITTER_NAME: AUTHOR_NAME, GIT_COMMITTER_EMAIL: AUTHOR_EMAIL, GIT_CONFIG_NOSYSTEM: "1" }
  await git(root, ["init", "-b", "main"], env)
  await git(root, ["config", "core.autocrlf", "false"], env)
  await git(root, ["config", "core.filemode", "false"], env)
  await git(root, ["config", "user.name", AUTHOR_NAME], env)
  await git(root, ["config", "user.email", AUTHOR_EMAIL], env)
  await git(root, ["config", "commit.gpgsign", "false"], env)
  await git(root, ["config", "gc.auto", "0"], env)

  for (const [index, commit] of plan.entries()) {
    for (const [path, content] of commit.files) await writeText(root, path, content)
    for (const path of commit.remove ?? []) await rm(join(root, path), { force: true })
    const date = commitDate(index)
    await git(root, ["add", "-A"], env)
    await git(root, ["commit", "-m", commit.message], { ...env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date })
  }

  const head = (await git(root, ["rev-parse", "HEAD"], env)).stdout.trim()
  const count = Number((await git(root, ["rev-list", "--count", "HEAD"], env)).stdout.trim())
  return { head, count }
}
