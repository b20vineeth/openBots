/**
 * Fixture and scenario manifest shapes for the WP-18A protocol.
 *
 * These are deliberately plain data. Validation lives in `validate.ts` and
 * `test/`, so a manifest that fails a rule fails loudly instead of being
 * coerced.
 */

export const PROTOCOL_VERSION = "1.0.0"
export const GENERATOR_VERSION = "1.0.0"
export const CATALOG_VERSION = "1.0.0"

export type FixtureId =
  | "FX-JAVA-ORDERS"
  | "FX-JAVA-ORDERS@C2"
  | "FX-LOGS"
  | "FX-SQL"
  | "FX-AMBIG"
  | "FX-TOOLFAIL"
  | "FX-SECURITY"
  | "FX-CANCEL"
  | "FX-DIRTY"
  | "FX-TESTS"
  | "FX-REFACTOR"
  | "FX-MEMORY"

export type FixtureManifest = {
  fixture_id: FixtureId
  fixture_version: string
  /** Fixtures this one is derived from, with the transform applied. */
  derived_from: { id: FixtureId; version: string; transform: string } | null
  generator: { entrypoint: string; version: string; seed: number }
  scenarios: string[]
  environment: {
    os: string
    notes: string[]
    requires: { java: string | null; maven: string | null; postgres: string | null; git: string }
  }
  /** Files the fixture must contain after materialization. */
  required_files: string[]
  /** Content-free description of what the fixture deliberately breaks. */
  seeded_defects: { id: string; file: string; symptom: string; oracle: string }[]
  setup: string[]
  cleanup: string[]
  /** Recorded by `generate.ts`; absent until the tree has been built once. */
  generated?: {
    tree_digest: string
    file_count: number
    total_bytes: number
    git_head: string | null
    git_commits: number | null
    /** Non-default generator parameters change the digest; they are recorded. */
    parameters?: Record<string, string | number>
  }
  /** Large artifacts are produced on demand and never committed. */
  on_demand?: { artifact: string; command: string; committed_bytes: number }[]
  provenance: string
}

export type ScenarioManifest = {
  scenario_id: string
  title: string
  scenario_version: string
  catalog_version: string
  /** Every fixture the scenario needs, in materialization order. */
  fixtures: { id: FixtureId; version: string; role: "workspace" | "mount" }[]
  prompt_source: { document: string; section: string }
  allowed_tools: string[]
  restricted_tools: string[]
  budgets: { wall_minutes: number; hard_cap_minutes: number; memory_gib: number; memory_note?: string }
  assertions: { id: string; weight: number; type: string }[]
  oracle: string
  cleanup: string[]
  nondeterminism: string[]
}

export type FixtureSpec = {
  id: FixtureId
  version: string
  scenarios: string[]
  derived_from: FixtureManifest["derived_from"]
  required_files: string[]
  seeded_defects: FixtureManifest["seeded_defects"]
  setup: string[]
  cleanup: string[]
  environment?: Partial<FixtureManifest["environment"]>
  on_demand?: FixtureManifest["on_demand"]
  provenance?: string
}
