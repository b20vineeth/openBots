#!/usr/bin/env bun
// WP-R01 environment doctor entry point. Read-only: it reports requirements and never terminates a process
// or deletes a file.
//
//   bun run doctor                                  print the report
//   bun run doctor --json .audit/environment.json   write the machine-readable report (and the Markdown one)
//   bun run doctor --only runtime,toolchain         restrict the categories
//   bun run doctor --list                           print the check ids without probing
//
// Exit status: 0 when no check failed (warnings are reported, not hidden), 1 when a check failed, 3 for an
// unusable invocation.
import { mkdir } from "node:fs/promises"
import { dirname } from "node:path"
import {
  defaultProbes,
  readRequirements,
  renderMarkdown,
  runDoctor,
  type CheckCategory,
} from "@openbots/script/environment-doctor"

const CATEGORIES: CheckCategory[] = [
  "runtime",
  "toolchain",
  "platform",
  "resources",
  "dependencies",
  "ports",
  "processes",
  "temporary",
  "sandbox",
]

const USAGE = `bun run doctor [options]

  --json <path>          write the JSON report here (default .audit/environment.json)
  --markdown <path>      write the Markdown report here (default: the JSON path with .md)
  --only <categories>    comma-separated subset of ${CATEGORIES.join(", ")}
  --list                 print the check categories and exit
  --help                 print this text

A failed check exits 1. Warnings are reported and do not fail the doctor, because a host can be usable and
still incomplete; the verification report names every warning instead of dropping it.`

const args = process.argv.slice(2)
if (args.includes("--help") || args.includes("-h")) {
  console.log(USAGE)
  process.exit(0)
}

const root = process.cwd()
const probes = defaultProbes(root)
const requirements = await readRequirements(root)
const options = { json: ".audit/environment.json", markdown: "", only: undefined as CheckCategory[] | undefined }

for (let index = 0; index < args.length; index++) {
  const arg = args[index]!
  if (arg === "--list") {
    CATEGORIES.forEach((category) => console.log(category))
    process.exit(0)
  }
  if (arg === "--json" || arg === "--markdown" || arg === "--only") {
    const value = args[index + 1]
    if (value === undefined) {
      console.error(`environment-doctor: ${arg} needs a value\n\n${USAGE}`)
      process.exit(3)
    }
    if (arg === "--json") options.json = value
    if (arg === "--markdown") options.markdown = value
    if (arg === "--only") {
      const names = value.split(",").map((entry) => entry.trim()).filter((entry) => entry !== "")
      const invalid = names.filter((entry) => !CATEGORIES.includes(entry as CheckCategory))
      if (invalid.length > 0) {
        console.error(`environment-doctor: unknown categor(ies) ${invalid.join(", ")}; valid: ${CATEGORIES.join(", ")}`)
        process.exit(3)
      }
      options.only = names as CheckCategory[]
    }
    index++
    continue
  }
  console.error(`environment-doctor: unknown option ${arg}\n\n${USAGE}`)
  process.exit(3)
}

const report = await runDoctor({ root, requirements, probes, only: options.only })
const markdown = renderMarkdown(report)

process.stdout.write(markdown)
console.log(
  `environment-doctor: ${report.verdict.toUpperCase()} — ${report.summary.pass} pass, ${report.summary.warn} warn, ${report.summary.fail} fail, ${report.summary.skip} skip`,
)

await mkdir(dirname(options.json), { recursive: true })
await Bun.write(options.json, `${JSON.stringify(report, null, 2)}\n`)
const markdownPath = options.markdown === "" ? options.json.replace(/\.json$/, ".md") : options.markdown
await Bun.write(markdownPath, markdown)
console.log(`environment-doctor: ${options.json}`)
console.log(`environment-doctor: ${markdownPath}`)

process.exit(report.verdict === "fail" ? 1 : 0)
