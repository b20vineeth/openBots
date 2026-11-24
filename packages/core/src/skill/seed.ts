/// <reference path="../markdown.d.ts" />

export * as SkillSeed from "./seed.js"

import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { ConfigMarkdown } from "../config/markdown.js"
import { SkillImport } from "./import.js"
import architecturePatterns from "./seed/architecture-diagram-generator/references/architecture-patterns.md" with { type: "text" }
import architecture from "./seed/architecture-diagram-generator/SKILL.md" with { type: "text" }
import buildTestVerification from "./seed/build-test-verification/SKILL.md" with { type: "text" }
import codebaseJava from "./seed/codebase-java-analysis/SKILL.md" with { type: "text" }
import codebaseJavaPlaybook from "./seed/codebase-java-analysis/references/spring-java-playbook.md" with { type: "text" }
import codebaseJavaResultSchema from "./seed/codebase-java-analysis/references/analysis-result-schema.md" with { type: "text" }
import codebaseJavaTechnology from "./seed/codebase-java-analysis/references/technology-support.md" with { type: "text" }
import chartTypes from "./seed/chart-generator/references/chart-types.md" with { type: "text" }
import chart from "./seed/chart-generator/SKILL.md" with { type: "text" }
import diagramTypes from "./seed/diagram-generator/references/diagram-types.md" with { type: "text" }
import diagram from "./seed/diagram-generator/SKILL.md" with { type: "text" }
import logDiagnostics from "./seed/log-diagnostics/SKILL.md" with { type: "text" }
import releaseNotes from "./seed/release-notes/SKILL.md" with { type: "text" }
import sqlSchema from "./seed/sql-schema-analysis/SKILL.md" with { type: "text" }
import sqlSchemaDialects from "./seed/sql-schema-analysis/references/dialect-playbook.md" with { type: "text" }
import sqlSchemaResult from "./seed/sql-schema-analysis/references/analysis-result-schema.md" with { type: "text" }
import sqlSchemaTechnology from "./seed/sql-schema-analysis/references/technology-support.md" with { type: "text" }

interface Seed {
  readonly id: string
  readonly title: string
  /** Every file of the folder, relative to the skill directory. */
  readonly files: Readonly<Record<string, string>>
}

/**
 * Skills that ship with OpenBots. They are copied into the global skill directory through the normal
 * importer on first use, and every later edit is read from that folder like any other user-owned
 * skill, so a release only ever adds a skill the user does not already have.
 */
const seeds: ReadonlyArray<Seed> = [
  {
    id: "release-notes-generator",
    title: "Release Notes Generator",
    files: { "SKILL.md": releaseNotes },
  },
  {
    id: "build-test-verification",
    title: "Build, Test & Verification",
    files: { "SKILL.md": buildTestVerification },
  },
  {
    id: "log-diagnostics",
    title: "Log Diagnostics",
    files: { "SKILL.md": logDiagnostics },
  },
  {
    id: "diagram-generator",
    title: "Diagram Generator",
    files: {
      "SKILL.md": diagram,
      "references/diagram-types.md": diagramTypes,
    },
  },
  {
    id: "chart-generator",
    title: "Chart Generator",
    files: {
      "SKILL.md": chart,
      "references/chart-types.md": chartTypes,
    },
  },
  {
    id: "codebase-java-analysis",
    title: "Codebase & Java Analysis",
    files: {
      "SKILL.md": codebaseJava,
      "references/analysis-result-schema.md": codebaseJavaResultSchema,
      "references/spring-java-playbook.md": codebaseJavaPlaybook,
      "references/technology-support.md": codebaseJavaTechnology,
    },
  },
  {
    id: "sql-schema-analysis",
    title: "SQL & Schema Analysis",
    files: {
      "SKILL.md": sqlSchema,
      "references/analysis-result-schema.md": sqlSchemaResult,
      "references/dialect-playbook.md": sqlSchemaDialects,
      "references/technology-support.md": sqlSchemaTechnology,
    },
  },
  {
    id: "architecture-diagram-generator",
    title: "Architecture Diagram Generator",
    files: {
      "SKILL.md": architecture,
      "references/architecture-patterns.md": architecturePatterns,
    },
  },
]

/** Installs every bundled skill the user does not have. Returns whether anything was written. */
export async function ensure(input: {
  readonly root: string
  readonly discovered: readonly { readonly id: string }[]
}) {
  let installed = false

  for (const seed of seeds) installed = (await install(seed, input)) || installed

  return installed
}

async function install(seed: Seed, input: { readonly root: string; readonly discovered: readonly { readonly id: string }[] }) {
  if (input.discovered.some((skill) => skill.id === seed.id)) return false
  const target = path.join(input.root, seed.id)
  if (await exists(target)) return false
  if (await exists(path.join(input.root, `${seed.id}.md`))) return false

  const staging = await mkdtemp(path.join(tmpdir(), `openbots-${seed.id}-`))
  try {
    const source = path.join(staging, seed.id)

    for (const [name, content] of Object.entries(seed.files)) {
      const file = path.join(source, name)
      await mkdir(path.dirname(file), { recursive: true })
      await writeFile(file, content, "utf8")
    }

    await SkillImport.install({
      source: { type: "folder", path: staging },
      root: input.root,
      scope: "global",
      names: [seed.id],
    })
    // The importer requires a slug in frontmatter so the destination folder is safe. Keep the
    // user-facing name from the original built-in now that the folder has been committed.
    const parsed = ConfigMarkdown.parse(seed.files["SKILL.md"] ?? "")
    await writeFile(
      path.join(input.root, seed.id, "SKILL.md"),
      ConfigMarkdown.stringify(parsed.content, { ...parsed.data, name: seed.title }),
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
