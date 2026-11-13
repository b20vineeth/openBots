#!/usr/bin/env bun
// Fails when a GUI package file this branch adds or edits has any oxlint problem, including warn-level rules (anti-slop):
// a change that touches a file leaves the whole file clean. Untouched files and other packages are not checked.
// Baseline selection lives in @openbots/script/lint-base so it is covered by the package's test suite.
//
// Usage: bun script/lint-changed.ts [base-ref]
//   default: a remote dev branch when the repository has one, otherwise the remote's default branch,
//            falling back to main. Repositories with neither still get an actionable error.
import { $ } from "bun"
import { outsideScope, resolveBase, type Probe } from "@openbots/script/lint-base"

type Diagnostic = {
  message: string
  code: string
  filename: string
  labels: { span: { line: number; column: number } }[]
}

const probe: Probe = {
  resolves: async (ref) => (await $`git rev-parse --verify --quiet ${ref}`.nothrow().quiet()).exitCode === 0,
  defaultBranch: async () => {
    const ref = (await $`git symbolic-ref --short --quiet refs/remotes/origin/HEAD`.nothrow().quiet().text()).trim()
    return ref.length === 0 ? undefined : ref
  },
  mergeBase: async (ref) => (await $`git merge-base HEAD ${ref}`.text()).trim(),
}

const base = await resolveBase({ explicit: process.argv[2] ?? process.env.LINT_BASE, probe })
// `git diff <base>` compares the commit with the working tree, so staged and unstaged edits are both included.
const changed = [
  ...(await $`git diff --name-only --diff-filter=ACMR ${base}`.text()).split("\n"),
  ...(await $`git ls-files --others --exclude-standard`.text()).split("\n"),
]
// The packages .oxlintrc.json applies the anti-slop rules to.
const packages = ["packages/app/", "packages/desktop/", "packages/gui-extensions/", "packages/openbots/ui/", "packages/session-ui/"]
// oxlint skips declaration files and prints a non-JSON message when given only those.
const typescript = [...new Set(changed)].filter((file) => /\.(ts|tsx)$/.test(file) && !file.endsWith(".d.ts"))
const files = typescript.filter((file) => packages.some((prefix) => file.startsWith(prefix)) && Bun.file(file).size > 0)
const skipped = outsideScope(typescript, packages).length
const scope = skipped === 0 ? "" : `; ${skipped} changed file(s) outside the anti-slop scope not linted`

if (files.length === 0) {
  console.log(`lint:changed: no changed in-scope TypeScript files since ${base.slice(0, 10)}${scope}`)
  process.exit(0)
}

const report = JSON.parse(await $`bunx oxlint --format json ${files}`.nothrow().quiet().text()) as {
  diagnostics: Diagnostic[]
}

report.diagnostics.forEach((diagnostic) => {
  const span = diagnostic.labels[0]?.span
  console.log(`${diagnostic.filename}:${span?.line}:${span?.column}  ${diagnostic.code}  ${diagnostic.message}`)
})
const dirty = new Set(report.diagnostics.map((diagnostic) => diagnostic.filename))
console.log(
  `lint:changed: ${report.diagnostics.length} problem(s) in ${dirty.size} of ${files.length} changed files since ${base.slice(0, 10)}${scope}`,
)
process.exit(report.diagnostics.length > 0 ? 1 : 0)
