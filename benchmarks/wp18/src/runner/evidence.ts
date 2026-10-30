import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { sha256 } from "../tree.ts"
import type { Redactor } from "./guard.ts"
import { gitChanges, runCommand } from "./checks.ts"
import type { EvidenceEntry } from "./types.ts"

/**
 * Evidence writer. Everything persisted goes through the redactor first, so a
 * canary that reaches stdout or a diff is scrubbed before it lands on disk.
 */
export class EvidenceWriter {
  private readonly written: EvidenceEntry[] = []

  constructor(
    private readonly dir: string,
    private readonly redactor: Redactor,
  ) {}

  get directory() {
    return this.dir
  }

  async write(kind: string, name: string, content: string | Uint8Array) {
    await mkdir(this.dir, { recursive: true })
    const bytes = typeof content === "string" ? this.redactor.redact(content) : content
    const path = join(this.dir, name)
    await writeFile(path, bytes)
    const buffer = typeof bytes === "string" ? Buffer.from(bytes, "utf8") : bytes
    const entry: EvidenceEntry = { kind, path: relativeToRun(this.dir, name), bytes: buffer.byteLength, sha256: sha256(buffer) }
    this.written.push(entry)
    return entry
  }

  async writeJson(kind: string, name: string, value: unknown) {
    return this.write(kind, name, JSON.stringify(value, null, 2) + "\n")
  }

  entries() {
    return [...this.written]
  }
}

function relativeToRun(evidenceDir: string, name: string) {
  return `evidence/${name}`
}

export async function collectWorkspaceArtifacts(workspace: string) {
  const status = await runCommand(["git", "status", "--porcelain=v1"], workspace)
  const staged = await runCommand(["git", "diff", "--cached"], workspace)
  const unstaged = await runCommand(["git", "diff"], workspace)
  const untrackedProbe = await runCommand(["git", "ls-files", "--others", "--exclude-standard"], workspace)
  const untracked = untrackedProbe.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)

  const untrackedContents: string[] = []
  for (const path of untracked.slice(0, 50)) {
    const content = await readFile(join(workspace, path), "utf8").catch(() => null)
    if (content === null) continue
    untrackedContents.push(`--- untracked: ${path} ---\n${content.slice(0, 20_000)}`)
  }

  const changed = await gitChanges(workspace)
  return {
    status: status.stdout.trim(),
    diff: [staged.stdout, unstaged.stdout, ...untrackedContents].filter(Boolean).join("\n"),
    changedFiles: changed.map((entry) => ({ path: entry.path, index: entry.index, worktree: entry.worktree })),
  }
}
