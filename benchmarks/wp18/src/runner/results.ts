import { readdir, readFile, rename, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { pathExists, sha256 } from "../tree.ts"
import { RUN_ROOT } from "./paths.ts"
import { RunnerError, type RunResult } from "./types.ts"

/**
 * Immutable result artifacts.
 *
 * `result.json` is written once per run and accompanied by `integrity.json`,
 * which pins the result bytes and every evidence hash, so a later edit is
 * detectable without a database.
 */

export async function writeResult(runDir: string, result: RunResult) {
  const bytes = JSON.stringify(result, null, 2) + "\n"
  const target = join(runDir, "result.json")
  const temporary = `${target}.tmp`
  await writeFile(temporary, bytes, "utf8")
  await rename(temporary, target)

  const evidenceDigest = sha256(
    result.evidence
      .map((entry) => `${entry.path}:${entry.sha256}`)
      .sort()
      .join("\n"),
  )
  const integrity = {
    schema_version: "1",
    result_sha256: sha256(bytes),
    evidence_digest: evidenceDigest,
    evidence_count: result.evidence.length,
    written_at: new Date().toISOString(),
  }
  await writeFile(join(runDir, "integrity.json"), JSON.stringify(integrity, null, 2) + "\n", "utf8")
  return { resultPath: target, integrity }
}

export async function readResult(runDir: string): Promise<RunResult> {
  const path = join(runDir, "result.json")
  if (!(await pathExists(path))) throw new RunnerError("result_missing", `no result.json in ${runDir}`)
  return JSON.parse(await readFile(path, "utf8")) as RunResult
}

export async function listRunIds(root = RUN_ROOT) {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  const ids: string[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    if (await pathExists(join(root, entry.name, "result.json"))) ids.push(entry.name)
  }
  return ids.sort()
}

export async function verifyIntegrity(runDir: string) {
  const problems: string[] = []
  const resultPath = join(runDir, "result.json")
  const integrityPath = join(runDir, "integrity.json")
  if (!(await pathExists(resultPath))) return { ok: false, problems: ["result.json is missing"] }
  if (!(await pathExists(integrityPath))) return { ok: false, problems: ["integrity.json is missing"] }

  const bytes = await readFile(resultPath, "utf8")
  const integrity = JSON.parse(await readFile(integrityPath, "utf8")) as {
    result_sha256: string
    evidence_digest: string
  }
  if (sha256(bytes) !== integrity.result_sha256) problems.push("result.json does not match its recorded hash")

  const result = JSON.parse(bytes) as RunResult
  for (const entry of result.evidence) {
    const path = join(runDir, entry.path)
    const info = await stat(path).catch(() => null)
    if (!info) {
      problems.push(`missing evidence: ${entry.path}`)
      continue
    }
    const content = await readFile(path)
    if (sha256(content) !== entry.sha256) problems.push(`evidence changed: ${entry.path}`)
  }

  const digest = sha256(
    result.evidence
      .map((entry) => `${entry.path}:${entry.sha256}`)
      .sort()
      .join("\n"),
  )
  if (digest !== integrity.evidence_digest) problems.push("evidence digest mismatch")

  return { ok: problems.length === 0, problems }
}
