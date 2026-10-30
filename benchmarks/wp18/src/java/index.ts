import { apiFiles, docsFiles, integrationTestFiles } from "./api.ts"
import { checksheetFiles, commonFiles, pricingFiles } from "./common.ts"
import { chunk, initHistory, type CommitPlan } from "./history.ts"
import { coreFiles, ledgerFiles, persistenceFiles } from "./platform.ts"
import { parentPom } from "./pom.ts"

export const BASE_MODULE_ORDER = [
  "root",
  "orders-common",
  "pricing",
  "orders-persistence",
  "ledger-spi",
  "ledger-client",
  "orders-core",
  "checksheet",
  "orders-api",
  "orders-integration-tests",
] as const

export const BASE_COMMIT_COUNT = 37

export function baseJavaFiles(): Record<string, string> {
  return {
    "pom.xml": parentPom(),
    ...docsFiles(),
    ...commonFiles(),
    ...pricingFiles(),
    ...persistenceFiles(),
    ...ledgerFiles(),
    ...coreFiles(),
    ...checksheetFiles(),
    ...apiFiles(),
    ...integrationTestFiles(),
  }
}

export function moduleOf(path: string) {
  const head = path.split("/")[0] ?? ""
  return (BASE_MODULE_ORDER as readonly string[]).includes(head) ? head : "root"
}

function fileRank(path: string) {
  if (path.endsWith("pom.xml")) return 0
  if (path.includes("/src/test/")) return 3
  if (path.includes("/src/main/resources/")) return 2
  if (path.includes("/src/")) return 1
  return 1
}

function className(name: string) {
  return name.replace(/\.[^.]+$/, "")
}

function commitMessage(path: string, module: string) {
  const name = path.split("/").pop() ?? path
  const scope = module === "root" ? "repo" : module
  if (name === "pom.xml") return `build(${scope}): add module build descriptor`
  if (path.includes("/src/test/")) return `test(${scope}): cover ${className(name)}`
  if (name.endsWith(".md")) return `docs: add ${name}`
  if (name.endsWith(".yml")) return `chore(${scope}): add ${name} configuration`
  if (name.endsWith(".csv")) return `chore(${scope}): add station configuration export`
  if (name === ".gitattributes" || name === ".gitignore") return `chore(repo): add repository metadata`
  if (name.endsWith(".http")) return `docs: add sample requests`
  return `feat(${scope}): add ${className(name)}`
}

/**
 * Distribute the file set into exactly `groups` commits, ordered by module
 * and by role inside a module. Group counts are balanced so no module is
 * starved of history and none swallows the whole log.
 */
export function planCommits(files: Record<string, string>, groups: number): CommitPlan {
  const ordered = BASE_MODULE_ORDER.flatMap((module) =>
    Object.keys(files)
      .filter((path) => moduleOf(path) === module)
      .sort((left, right) => fileRank(left) - fileRank(right) || left.localeCompare(right)),
  )
  if (ordered.length !== Object.keys(files).length) throw new Error("not every file is assigned to a module")

  const counts = BASE_MODULE_ORDER.map((module) => ({
    module,
    files: ordered.filter((path) => moduleOf(path) === module),
  })).filter((entry) => entry.files.length > 0)

  const perModule = new Map(counts.map((entry) => [entry.module, 1]))
  let allocated = counts.length
  while (allocated < groups) {
    const next = counts
      .filter((entry) => (perModule.get(entry.module) ?? 1) * 2 <= entry.files.length + 1)
      .sort((left, right) => right.files.length - left.files.length)[0]
    if (!next) break
    perModule.set(next.module, (perModule.get(next.module) ?? 1) + 1)
    allocated++
  }
  while (allocated > groups) {
    const largest = counts
      .filter((entry) => (perModule.get(entry.module) ?? 1) > 1)
      .sort((left, right) => (perModule.get(right.module) ?? 1) - (perModule.get(left.module) ?? 1))[0]
    if (!largest) break
    perModule.set(largest.module, (perModule.get(largest.module) ?? 1) - 1)
    allocated--
  }

  const plan: CommitPlan = []
  for (const entry of counts) {
    const chunks = chunk(entry.files, perModule.get(entry.module) ?? 1)
    for (const filesInCommit of chunks) {
      const first = filesInCommit[0]
      const content = first === undefined ? undefined : files[first]
      if (first === undefined || content === undefined) continue
      plan.push({
        message: commitMessage(first, entry.module),
        files: filesInCommit.map((path) => [path, files[path] ?? ""] as [string, string]),
      })
    }
  }

  const planned = plan.flatMap((commit) => commit.files.map((entry) => entry[0])).sort()
  if (planned.length !== ordered.length || planned.some((path, index) => path !== [...ordered].sort()[index])) {
    throw new Error("commit plan does not cover every file exactly once")
  }
  return plan
}

export async function buildBaseTree(root: string, groups = BASE_COMMIT_COUNT) {
  return initHistory(root, planCommits(baseJavaFiles(), groups))
}
