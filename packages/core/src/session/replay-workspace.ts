export * as ReplayWorkspace from "./replay-workspace.js"

import type { Replay } from "@openbots/schema/replay"
import { ReplayHistory } from "./replay.js"

/**
 * A bounded fingerprint of the workspace a plan ran in.
 *
 * Only identity, branch and dirty paths are read; file contents never are. The answer is what a
 * later eligibility decision compares, so an unreadable workspace returns undefined rather than a
 * fabricated revision.
 */
export async function fingerprint(directory: string): Promise<Replay.Fingerprint | undefined> {
  const head = await git(directory, ["rev-parse", "HEAD"])
  if (head === undefined) return undefined
  const branch = (await git(directory, ["rev-parse", "--abbrev-ref", "HEAD"])) ?? "HEAD"
  const status = (await git(directory, ["status", "--porcelain"])) ?? ""
  const paths = status
    .split("\n")
    .filter((line) => line.length > 3)
    .map((line) => line.slice(3).trim())
  return ReplayHistory.fingerprint({ head, branch, dirty: paths.length > 0, paths })
}

async function git(directory: string, args: readonly string[]) {
  const run = spawnGit(directory, args)
  if (run === undefined) return undefined
  const output = await new Response(run.stdout).text()
  return (await run.exited) === 0 ? output.trim() : undefined
}

function spawnGit(directory: string, args: readonly string[]) {
  try {
    return Bun.spawn({ cmd: ["git", "-C", directory, ...args], stdout: "pipe", stderr: "ignore" })
  } catch {
    return undefined
  }
}
