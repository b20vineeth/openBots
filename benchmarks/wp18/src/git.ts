import { existsSync } from "node:fs"

/**
 * Runs git in a directory that must still exist.
 *
 * Bun's shell silently falls back to the process working directory when `.cwd()` names a path that
 * has disappeared. For a fixture builder that turns a lost staging directory into `git add -A` and
 * a commit inside the checkout the fixtures live in. Spawning directly fails on a missing directory
 * instead, so a vanished build root stops the build rather than touching the surrounding repository.
 */
export async function git(cwd: string, args: string[], env: Record<string, string | undefined> = {}) {
  if (!existsSync(cwd)) throw new Error(`refusing to run git ${args[0] ?? ""}: ${cwd} does not exist`)

  const proc = Bun.spawn({ cmd: ["git", ...args], cwd, env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" })
  const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()])
  const exitCode = await proc.exited
  if (exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed in ${cwd}: ${stderr.trim().slice(0, 400) || `exit ${exitCode}`}`)
  }
  return { stdout, stderr }
}
