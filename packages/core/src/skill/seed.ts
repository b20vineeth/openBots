/// <reference path="../markdown.d.ts" />

export * as SkillSeed from "./seed.js"

import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { ConfigMarkdown } from "../config/markdown.js"
import { SkillImport } from "./import.js"
import releaseNotes from "./seed/release-notes/SKILL.md" with { type: "text" }

const releaseNotesName = "release-notes-generator"

/**
 * Release Notes Generator is bundled content, not a built-in runtime skill. It is copied into the
 * global skill directory through the normal importer on first use, and every later edit is read
 * from that folder like any other user-owned skill.
 */
export async function ensure(input: {
  readonly root: string
  readonly discovered: readonly { readonly id: string }[]
}) {
  if (input.discovered.some((skill) => skill.id === releaseNotesName)) return false
  const target = path.join(input.root, releaseNotesName)
  if (await exists(target)) return false
  if (await exists(path.join(input.root, `${releaseNotesName}.md`))) return false

  const staging = await mkdtemp(path.join(tmpdir(), "openbots-release-notes-"))
  try {
    const source = path.join(staging, releaseNotesName)
    await mkdir(source, { recursive: true })
    await writeFile(path.join(source, "SKILL.md"), releaseNotes, "utf8")
    await SkillImport.install({
      source: { type: "folder", path: staging },
      root: input.root,
      scope: "global",
      names: [releaseNotesName],
    })
    // The importer requires a slug in frontmatter so the destination folder is safe. Keep the
    // user-facing name from the original built-in now that the folder has been committed.
    const parsed = ConfigMarkdown.parse(releaseNotes)
    await writeFile(
      path.join(input.root, releaseNotesName, "SKILL.md"),
      ConfigMarkdown.stringify(parsed.content, { ...parsed.data, name: "Release Notes Generator" }),
      "utf8",
    )
    return true
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function exists(target: string) {
  return stat(target).then(
    () => true,
    () => false,
  )
}
