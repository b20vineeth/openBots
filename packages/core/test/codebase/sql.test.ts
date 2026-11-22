import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, test } from "bun:test"
import { SqlAnalysis } from "@openbots/core/codebase/sql"

const root = path.join(import.meta.dirname, "..", "fixtures", "sql")
const at = (folder: string) => path.join(root, folder)
const read = (folder: string, file: string) => readFileSync(path.join(at(folder), file), "utf8")
const analyze = (folder: string, extra: { maxFiles?: number; dialect?: SqlAnalysis.Dialect } = {}) =>
  SqlAnalysis.analyzeProject({ root: at(folder), ...extra })

describe("SQL dialect detection", () => {
  test("recognises Oracle, PostgreSQL, MySQL, SQL Server and SQLite syntax", () => {
    expect(SqlAnalysis.detectDialect(read("oracle", "orders.sql")).dialect).toBe("oracle")
    expect(SqlAnalysis.detectDialect("select total::numeric from orders returning id").dialect).toBe("postgresql")
    expect(SqlAnalysis.detectDialect(read("mysql", "users.sql")).dialect).toBe("mysql")
    expect(SqlAnalysis.detectDialect(read("sqlserver", "audit.sql")).dialect).toBe("sqlserver")
    expect(SqlAnalysis.detectDialect(read("sqlite", "notes.sql")).dialect).toBe("sqlite")
  })

  test("an explicit dialect wins and plain SQL is reported as unknown", () => {
    const explicit = SqlAnalysis.detectDialect("select 1", "sqlite")
    expect(explicit).toMatchObject({ dialect: "sqlite", confidence: "high" })
    expect(SqlAnalysis.detectDialect("select 1 from t").dialect).toBe("unknown")
  })

  test("splits T-SQL batches and keeps PL/SQL blocks whole", () => {
    expect(SqlAnalysis.splitStatements(read("sqlserver", "audit.sql"))).toHaveLength(2)
    expect(SqlAnalysis.splitStatements(read("oracle", "orders.sql"))).toHaveLength(6)
  })
})

describe("SQL query analysis", () => {
  test("reads tables, aliases, columns, joins and parameters", () => {
    const result = analyze("oracle")
    const query = result.queries.find((item) => item.kind === "select")!
    expect(query.tables.map((table) => table.name)).toEqual(expect.arrayContaining(["orders", "customers"]))
    expect(query.tables.find((table) => table.name === "orders")?.alias).toBe("o")
    expect(query.columns).toEqual(expect.arrayContaining(["o.order_id", "c.name", "o.total"]))
    expect(query.joins).toEqual([expect.objectContaining({ table: "customers", condition: "c . customer_id = o . customer_id" })])

  })

  test("reads a CTE, window function and a NULL comparison", () => {
    const query = analyze("postgres").queries[0]!
    expect(query.ctes).toEqual(["recent"])
    expect(query.window).toBe(true)
    expect(query.tables.map((table) => table.name)).toContain("recent")
    const findings = analyze("postgres").findings
    expect(findings.some((finding) => finding.title.includes("NULL") && finding.severity === "high")).toBe(true)
    expect(query.text).toContain("ROW_NUMBER")
  })

  test("defect fixtures produce join, function, wildcard, NOT IN and DISTINCT findings", () => {
    const titles = analyze("queries").findings.map((finding) => finding.title)
    expect(titles).toEqual(
      expect.arrayContaining([
        "JOIN without a condition",
        "Function applied to a filtered column",
        "Leading wildcard prevents an index range scan",
        "NOT IN with a subquery can drop rows",
        "DISTINCT may be masking duplicate joins",
      ]),
    )
    const join = analyze("queries").findings.find((finding) => finding.title === "JOIN without a condition")!
    expect(join.severity).toBe("high")
    expect(join.evidence).toContain("JOIN customers c")
  })

  test("an UPDATE without WHERE is critical and reported with its file and line", () => {
    const finding = analyze("mysql").findings.find((item) => item.title.startsWith("UPDATE"))
    expect(finding).toMatchObject({ severity: "critical", path: "users.sql", inferred: false })
    expect(finding?.line).toBeGreaterThan(0)
  })
})

describe("schema and relationships", () => {
  test("extracts tables, columns, composite primary keys, foreign keys, indexes, views and sequences", () => {
    const schema = analyze("schema").schema
    const accounts = schema.tables.find((table) => table.name === "accounts")!
    expect(accounts.primaryKey).toEqual(["tenant_id", "account_id"])
    expect(accounts.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining(["tenant_id", "account_id", "email"]),
    )
    const invoices = schema.tables.find((table) => table.name === "invoices")!
    expect(invoices.foreignKeys[0]).toMatchObject({
      columns: ["tenant_id", "account_id"],
      table: "accounts",
      referencedColumns: ["tenant_id", "account_id"],
      inferred: false,
    })
    expect(schema.indexes).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "ux_accounts_email", unique: true, columns: ["email"] })]),
    )
    expect(schema.views).toContain("active_accounts")
    expect(analyze("oracle").schema.sequences).toContain("orders_seq")
    expect(analyze("oracle").schema.procedures).toContain("close_orders")
  })

  test("labels inferred relationships and models junction tables", () => {
    const schema = analyze("schema").schema
    expect(schema.relations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: "invoices", to: "accounts", inferred: false }),
        expect.objectContaining({ from: "payments", to: "invoices", columns: ["invoice_id"], inferred: true }),
        expect.objectContaining({ from: "account_tags", to: "accounts" }),
        expect.objectContaining({ from: "account_tags", to: "tags" }),
      ]),
    )
    const inferred = schema.relations.filter((relation) => relation.inferred).map((relation) => relation.from)
    expect(inferred).toEqual(["payments"])
  })

  test("generates a Mermaid ER diagram with keys and verified relationships", () => {
    const diagram = analyze("schema").diagram!
    expect(diagram.startsWith("erDiagram")).toBe(true)
    expect(diagram).toContain('"accounts" {')
    expect(diagram).toContain("PK")
    expect(diagram).toContain('"accounts" ||--o{ "invoices" : "tenant_id, account_id"')
  })
})

describe("security and migration review", () => {
  test("flags hardcoded credentials and dynamic SQL without leaking the value", () => {
    const result = analyze("security")
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ severity: "critical", title: "Hardcoded credential in SQL" }),
        expect.objectContaining({ title: "Dynamic SQL needs parameterization review" }),
      ]),
    )
    expect(JSON.stringify(result)).not.toContain("supersecret-value")
  })

  test("reports destructive DDL in a migration as critical", () => {
    const result = analyze("migrations")
    expect(result.findings).toEqual(
      expect.arrayContaining([expect.objectContaining({ severity: "critical", title: "Destructive schema change" })]),
    )
    expect(result.queries.find((query) => query.kind === "drop")?.destructive).toBe(true)
  })
})

describe("execution plans", () => {
  test("reads an Oracle DBMS_XPLAN full table scan", () => {
    const plan = SqlAnalysis.analyzePlan(read("plans", "oracle.txt"))
    expect(plan.dialect).toBe("oracle")
    expect(plan.operations).toEqual(
      expect.arrayContaining([expect.objectContaining({ operation: "TABLE ACCESS FULL", fullScan: true, rows: 1000 })]),
    )
    expect(plan.findings[0]).toMatchObject({ severity: "medium", title: "Full scan in the supplied plan" })
  })

  test("reads PostgreSQL EXPLAIN with a sequential and an index scan", () => {
    const plan = SqlAnalysis.analyzePlan(read("plans", "postgres.txt"))
    expect(plan.operations.map((operation) => operation.operation)).toEqual(
      expect.arrayContaining(["SEQ SCAN", "INDEX SCAN", "NESTED LOOP"]),
    )
    expect(plan.operations.find((operation) => operation.operation === "SEQ SCAN")?.fullScan).toBe(true)
    expect(plan.limitations[0]).toContain("no statement was executed")
  })

  test("does not invent operations when the format is unsupported", () => {
    const plan = SqlAnalysis.analyzePlan("this is not a plan")
    expect(plan.operations).toEqual([])
    expect(plan.limitations.join(" ")).toContain("unsupported")
  })
})

describe("Java and project analysis", () => {
  test("extracts JPQL and native queries from Java persistence code", () => {
    const queries = SqlAnalysis.javaSql(read("java", "UserRepository.java"), "UserRepository.java")
    expect(queries).toHaveLength(2)
    expect(queries[0]).toMatchObject({ kind: "jpql", line: 4 })
    expect(queries[0]?.sql).toContain("from User u")
    expect(queries[1]?.kind).toBe("native")
  })

  test("scans a project with bounded files and reports truncation", () => {
    const result = analyze("migrations", { maxFiles: 1 })
    expect(result.files).toHaveLength(1)
    expect(result.truncated).toBe(true)
  })

  test("refuses a path outside the project", () => {
    expect(() => SqlAnalysis.analyzeProject({ root: at("schema"), path: "../oracle" })).toThrow(/outside the project/)
  })

  test("analyses a single supplied statement with an explicit dialect", () => {
    const result = SqlAnalysis.analyzeProject({
      root: at("schema"),
      sql: "select * from accounts where tenant_id = :tenant",
      dialect: "oracle",
    })
    expect(result.dialect).toBe("oracle")
    expect(result.queries[0]?.tables[0]?.name).toBe("accounts")
    expect(result.queries[0]?.parameters).toEqual([":tenant"])
    expect(result.findings[0]?.title).toContain("SELECT *")
  })
})
