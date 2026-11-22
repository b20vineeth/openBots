import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, test } from "bun:test"
import { BuiltinAgent } from "@openbots/core/builtin-agent"
import { SqlAnalysis } from "@openbots/core/codebase/sql"
import { SkillSeed } from "@openbots/core/skill/seed"

const folder = "sql-schema-analysis"
const roots: string[] = []
const fixtures = path.join(import.meta.dirname, "..", "fixtures", "sql")

async function install() {
  const root = await mkdtemp(path.join(tmpdir(), "openbots-sql-skill-"))
  roots.push(root)
  await SkillSeed.ensure({ root, discovered: [] })
  return {
    skill: () => readFile(path.join(root, folder, "SKILL.md"), "utf8"),
    reference: (name: string) => readFile(path.join(root, folder, "references", name), "utf8"),
  }
}

afterAll(async () => {
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })))
})

describe("SQL & Schema Analysis skill", () => {
  test("installs as a built-in skill with its playbooks", async () => {
    const installed = await install()

    expect(await installed.skill()).toContain("# SQL & Schema Analysis")
    expect(await installed.skill()).toContain("name: SQL & Schema Analysis")
    expect(await installed.skill()).toContain("code_sql_analyze")
    expect(await installed.reference("analysis-result-schema.md")).toContain("confirmedFindings")
    expect(await installed.reference("dialect-playbook.md")).toContain("DBMS_XPLAN")
    expect(await installed.reference("technology-support.md")).toContain("@Query")
  })

  test("documents every analysis mode and the correction safety fields", async () => {
    const skill = await (await install()).skill()
    for (const mode of [
      "explain",
      "optimize",
      "review",
      "schema",
      "er",
      "plan",
      "procedure",
      "error",
      "diagnostics",
      "validate",
      "migration",
      "impact",
      "correction",
      "security",
    ])
      expect(skill).toContain(`\`${mode}\``)
    for (const field of [
      "Purpose:",
      "Target environment:",
      "Diagnostic SELECT:",
      "Proposed correction:",
      "Post-correction verification:",
      "Rollback strategy:",
      "Risks:",
    ])
      expect(skill).toContain(field)
  })

  test("is offered to the specialists that analyze SQL with a registered tool", () => {
    for (const id of ["database", "coding", "debugging", "code-review", "security", "business-analyst", "testing"]) {
      const definition = BuiltinAgent.get(id)
      expect(definition?.skills, `${id} should offer the SQL analysis skill`).toContain(folder)
      expect(definition?.tools, `${id} should be able to call the analyzer`).toContain("code_sql_analyze")
    }
  })

  test("the documented workflow reads a real fixture project with the production analyzer", () => {
    const schema = SqlAnalysis.analyzeProject({ root: path.join(fixtures, "schema") })
    expect(schema.schema.tables.map((table) => table.name)).toEqual(
      expect.arrayContaining(["accounts", "invoices", "payments", "tags", "account_tags"]),
    )
    expect(schema.diagram).toContain("erDiagram")
    expect(schema.schema.relations).toEqual(
      expect.arrayContaining([expect.objectContaining({ from: "invoices", to: "accounts", inferred: false })]),
    )

    const security = SqlAnalysis.analyzeProject({ root: path.join(fixtures, "security") })
    expect(security.findings).toEqual(
      expect.arrayContaining([expect.objectContaining({ title: "Hardcoded credential in SQL", severity: "critical" })]),
    )
    expect(JSON.stringify(security)).not.toContain("supersecret-value")

    const query = SqlAnalysis.analyzeProject({
      root: path.join(fixtures, "oracle"),
      sql: "select o.order_id, c.name from orders o join customers c on c.customer_id = o.customer_id where o.status = 'OPEN'",
      dialect: "oracle",
    })
    expect(query.dialect).toBe("oracle")
    expect(query.queries[0]?.tables.map((table) => table.name)).toEqual(expect.arrayContaining(["orders", "customers"]))
    expect(query.queries[0]?.joins[0]).toMatchObject({ table: "customers" })
  })
})
