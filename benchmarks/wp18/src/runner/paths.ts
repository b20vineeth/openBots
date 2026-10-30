import { dirname, join } from "node:path"

/** `benchmarks/wp18` — the fixture package that owns the runner. */
export const PACKAGE_ROOT = dirname(dirname(import.meta.dir))

/** Every run artifact lives here; git-ignored, never the developer's checkout. */
export const RUN_ROOT = join(PACKAGE_ROOT, ".work", "runner")

export const FIXTURE_TREES = join(PACKAGE_ROOT, ".work", "trees")
export const FIXTURES = join(PACKAGE_ROOT, "fixtures")
export const SCENARIOS = join(PACKAGE_ROOT, "scenarios")
export const ORACLE = join(PACKAGE_ROOT, "oracle")

/** Repository root, used only to locate the OpenBots CLI entrypoint. */
export const REPOSITORY_ROOT = join(PACKAGE_ROOT, "..", "..")
