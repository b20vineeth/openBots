import { dirname, join } from "node:path"

/** `benchmarks/wp18` — the fixture package that owns the runner. */
export const PACKAGE_ROOT = dirname(dirname(import.meta.dir))

/** Every run artifact lives here; git-ignored, never the developer's checkout. */
export const RUN_ROOT = join(PACKAGE_ROOT, ".work", "runner")

/**
 * Fixture trees are a cache shared by every benchmark process, so a tree under this root is only ever
 * published by an atomic rename. Builds happen in a staging directory named after this token, which
 * makes two processes that need the same cold fixture build side by side instead of into one path.
 */
export const FIXTURE_TREES = join(PACKAGE_ROOT, ".work", "trees")

/** `.build-<fixture>-<pid>-<random>`; the only names provisioning may prune. */
export const STAGING_PATTERN = /^\.build-.+-\d+-[0-9a-f]{8}$/

/**
 * A staging path unique to this build, not just to this process: one process may provision several
 * fixtures at once, and two builders of the same fixture must never share a directory.
 */
export function stagingTree(treesRoot: string, fixtureId: string) {
  return join(treesRoot, `.build-${fixtureId}-${process.pid}-${crypto.randomUUID().slice(0, 8)}`)
}
export const FIXTURES = join(PACKAGE_ROOT, "fixtures")
export const SCENARIOS = join(PACKAGE_ROOT, "scenarios")
export const ORACLE = join(PACKAGE_ROOT, "oracle")

/** Repository root, used only to locate the OpenBots CLI entrypoint. */
export const REPOSITORY_ROOT = join(PACKAGE_ROOT, "..", "..")
