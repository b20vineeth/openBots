import { $ } from "bun"
import { rm } from "node:fs/promises"
import { join } from "node:path"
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
  const env = { ...process.env, GIT_AUTHOR_NAME: AUTHOR_NAME, GIT_AUTHOR_EMAIL: AUTHOR_EMAIL, GIT_COMMITTER_NAME: AUTHOR_NAME, GIT_COMMITTER_EMAIL: AUTHOR_EMAIL, GIT_CONFIG_NOSYSTEM: "1" }
  await $`git init -b main`.cwd(root).env(env).quiet()
  await $`git config core.autocrlf false`.cwd(root).env(env).quiet()
  await $`git config core.filemode false`.cwd(root).env(env).quiet()
  await $`git config user.name ${AUTHOR_NAME}`.cwd(root).env(env).quiet()
  await $`git config user.email ${AUTHOR_EMAIL}`.cwd(root).env(env).quiet()
  await $`git config commit.gpgsign false`.cwd(root).env(env).quiet()
  await $`git config gc.auto 0`.cwd(root).env(env).quiet()

  for (const [index, commit] of plan.entries()) {
    for (const [path, content] of commit.files) await writeText(root, path, content)
    for (const path of commit.remove ?? []) await rm(join(root, path), { force: true })
    const date = commitDate(index)
    await $`git add -A`.cwd(root).env(env).quiet()
    await $`git commit -m ${commit.message}`.cwd(root).env({ ...env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }).quiet()
  }

  const head = (await $`git rev-parse HEAD`.cwd(root).env(env).quiet().text()).trim()
  const count = Number((await $`git rev-list --count HEAD`.cwd(root).env(env).quiet().text()).trim())
  return { head, count }
}
