export * as SqlAnalysis from "./sql.js"

import { createHash } from "node:crypto"
import { lstatSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"

/**
 * Offline, read-only SQL analysis.
 *
 * The bundled tree-sitter grammar is PostgreSQL-flavoured and only outlines DDL,
 * so this module analyses tokens it understands and reports the rest instead of
 * pretending to parse it. Nothing here connects to a database, executes a
 * statement, or returns a literal that looks like a credential.
 */

export const dialects = ["oracle", "postgresql", "mysql", "mariadb", "sqlserver", "sqlite"] as const
export type Dialect = (typeof dialects)[number]
export type Detected = Dialect | "unknown"
export type Mode = "query" | "schema" | "plan" | "migration" | "review"

export type Severity = "critical" | "high" | "medium" | "low" | "info"
export type Category = "correctness" | "security" | "performance" | "migration"

export type Finding = {
  id: string
  severity: Severity
  category: Category
  title: string
  detail: string
  evidence: string
  path?: string
  line?: number
  inferred: boolean
}

export type TableRef = { schema?: string; name: string; alias?: string; line: number }

export type Join = {
  kind: string
  table: string
  alias?: string
  condition?: string
  line: number
}

export type QueryAnalysis = {
  path?: string
  line: number
  kind: string
  dialect: Detected
  tables: TableRef[]
  columns: string[]
  joins: Join[]
  ctes: string[]
  parameters: string[]
  groupBy: string[]
  orderBy: string[]
  window: boolean
  subqueries: number
  destructive: boolean
  text: string
}

export type Column = {
  name: string
  type: string
  nullable: boolean
  default?: string
  primaryKey: boolean
  unique: boolean
  references?: { table: string; columns: string[] }
}

export type ForeignKey = {
  columns: string[]
  table: string
  referencedColumns: string[]
  name?: string
  inferred: boolean
}

export type Table = {
  schema?: string
  name: string
  columns: Column[]
  primaryKey: string[]
  foreignKeys: ForeignKey[]
  uniques: string[][]
  checks: string[]
  path?: string
  line?: number
}

export type Index = {
  name: string
  table: string
  columns: string[]
  unique: boolean
  path?: string
  line?: number
}

export type Relation = {
  from: string
  to: string
  columns: string[]
  referencedColumns: string[]
  inferred: boolean
}

export type Schema = {
  tables: Table[]
  indexes: Index[]
  views: string[]
  sequences: string[]
  procedures: string[]
  triggers: string[]
  relations: Relation[]
  unsupported?: string[]
}

export type JavaQuery = {
  path: string
  line: number
  kind: "jpql" | "native" | "jdbc" | "mybatis"
  sql: string
}

export type PlanFinding = {
  operation: string
  relation?: string
  method: string
  rows?: number
  cost?: number
  fullScan: boolean
}

export type PlanAnalysis = {
  dialect: Detected
  operations: PlanFinding[]
  findings: Finding[]
  limitations: string[]
}

export type ProjectAnalysis = {
  id: string
  dialect: Detected
  confidence: "high" | "medium" | "low"
  reasons: string[]
  files: string[]
  truncated: boolean
  queries: QueryAnalysis[]
  schema: Schema
  javaQueries: JavaQuery[]
  findings: Finding[]
  unsupported: string[]
  diagram?: string
  limitations: string[]
}

const MAX_FILES = 2_000
const MAX_FILE_BYTES = 256 * 1024
const MAX_QUERIES = 400
const MAX_FINDINGS = 200
const SKIP = new Set([".git", "node_modules", "target", "build", "out", "dist", ".gradle", ".idea", "coverage", "vendor"])

const keyword = new Set(
  `select from where join inner left right full outer cross natural on using group by order having union intersect except all distinct as and or not null is in exists between like ilike case when then else end with recursive over partition rows range offset fetch limit top into values set returning insert update delete merge matched not matched by target source using create alter drop truncate table view index sequence procedure function trigger type schema primary key foreign references unique check default constraint add column cascade restrict no action deferrable initially immediate for share nowait skip locked dual rownum connect start prior level nvl coalesce decode to_char to_date sysdate systimestamp current_date current_timestamp cast convert exec execute immediate call begin declare if elsif loop while return returns language plpgsql sql security definer invoker varchar varchar2 nvarchar nchar number numeric decimal integer int bigint smallint tinyint bit boolean date datetime timestamp timestamptz time interval char text clob blob bytea json jsonb uuid serial auto_increment identity generated always as stored virtual engine charset collate unsigned zerofill unsigned comment go use database pragma explain analyze verbose buffers costs format leading wildcard`
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.toUpperCase()),
)

const tableIntroducers = new Set(["FROM", "JOIN", "UPDATE", "INTO", "USING"])
const joinWords = new Set(["JOIN", "INNER", "LEFT", "RIGHT", "FULL", "OUTER", "CROSS", "NATURAL"])
const stopWords = new Set([
  "WHERE",
  "GROUP",
  "ORDER",
  "HAVING",
  "UNION",
  "INTERSECT",
  "EXCEPT",
  "LIMIT",
  "OFFSET",
  "FETCH",
  "RETURNING",
  "ON",
  "USING",
  "SET",
  "VALUES",
  "WHEN",
  "THEN",
  "ELSE",
  "END",
])
const clauseEnd = new Set([...stopWords, "JOIN", "INNER", "LEFT", "RIGHT", "FULL", "CROSS", "NATURAL", "AND", "OR"])

type Kind = "word" | "string" | "number" | "symbol" | "param"
type Token = { value: string; upper: string; kind: Kind; line: number; start: number; end: number }

/** Tokenizes SQL without depending on a dialect grammar; literals are kept as one token. */
export function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  let index = 0
  let line = 1

  const push = (value: string, kind: Kind, start: number, end: number) =>
    tokens.push({ value, upper: value.toUpperCase(), kind, line, start, end })

  while (index < text.length) {
    const char = text[index]!
    if (char === "\n") {
      line++
      index++
      continue
    }
    if (char === " " || char === "\t" || char === "\r") {
      index++
      continue
    }
    if (char === "-" && text[index + 1] === "-") {
      const end = text.indexOf("\n", index)
      index = end === -1 ? text.length : end
      continue
    }
    if (char === "/" && text[index + 1] === "*") {
      const end = text.indexOf("*/", index + 2)
      const stop = end === -1 ? text.length : end + 2
      line += text.slice(index, stop).split("\n").length - 1
      index = stop
      continue
    }
    const start = index
    if (char === "'" || char === '"' || char === "`") {
      const quote = char
      index++
      while (index < text.length) {
        if (text[index] === quote) {
          if (text[index + 1] === quote) {
            index += 2
            continue
          }
          index++
          break
        }
        if (text[index] === "\n") line++
        index++
      }
      push(text.slice(start + 1, Math.max(start + 1, index - 1)), char === "'" ? "string" : "word", start, index)
      continue
    }
    if (char === "[") {
      const end = text.indexOf("]", index + 1)
      const stop = end === -1 ? text.length : end + 1
      push(text.slice(index + 1, Math.max(index + 1, stop - 1)), "word", start, stop)
      index = stop
      continue
    }
    if (char === "$") {
      const tag = /^\$[A-Za-z_0-9]*\$/.exec(text.slice(index))?.[0]
      if (tag !== undefined) {
        const end = text.indexOf(tag, index + tag.length)
        const stop = end === -1 ? text.length : end + tag.length
        line += text.slice(index, stop).split("\n").length - 1
        push(text.slice(index + tag.length, Math.max(index + tag.length, stop - tag.length)), "string", start, stop)
        index = stop
        continue
      }
      const numeric = /^\$\d+/.exec(text.slice(index))?.[0]
      if (numeric !== undefined) {
        index += numeric.length
        push(numeric, "param", start, index)
        continue
      }
    }
    if (char === "?" || char === ":" || char === "@") {
      const parameter = new RegExp(`^\\${char}[A-Za-z_][A-Za-z0-9_]*`).exec(text.slice(index))?.[0]
      if (parameter !== undefined) {
        index += parameter.length
        push(parameter, "param", start, index)
        continue
      }
      if (char === "?") {
        index++
        push("?", "param", start, index)
        continue
      }
    }
    if (/[A-Za-z_#]/.test(char)) {
      while (index < text.length && /[A-Za-z0-9_$#]/.test(text[index]!)) index++
      const value = text.slice(start, index)
      push(value, "word", start, index)
      continue
    }
    if (/[0-9]/.test(char)) {
      while (index < text.length && /[0-9._]/.test(text[index]!)) index++
      push(text.slice(start, index), "number", start, index)
      continue
    }
    index++
    push(char, "symbol", start, index)
  }

  return tokens
}

/** Splits statements on `;` outside literals, with PL/SQL blocks and `GO` batch separators kept whole. */
export function splitStatements(text: string): { text: string; line: number }[] {
  const tokens = tokenize(text)
  const found: { text: string; line: number }[] = []
  let start = 0
  let depth = 0
  let plsql = false
  let seenEnd = false

  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]!
    if (token.value === "(") depth++
    if (token.value === ")") depth = Math.max(0, depth - 1)
    const first = tokens[start]
    if (!plsql && depth === 0 && token.upper === "CREATE") {
      const header = tokens.slice(index, index + 6).map((item) => item.upper)
      plsql = header.some((word) => word === "PROCEDURE" || word === "FUNCTION" || word === "TRIGGER")
    }
    if (plsql) {
      if (token.upper === "END") seenEnd = true
      if (seenEnd && token.value === ";") {
        found.push({ text: text.slice(first!.start, token.end).trim(), line: first!.line })
        start = index + 1
        plsql = false
        seenEnd = false
      }
      continue
    }
    const go = token.upper === "GO" && (index === 0 || tokens[index - 1]!.line < token.line)
    if ((token.value === ";" && depth === 0) || go) {
      const end = go ? token.start : token.end
      if (tokens[start] !== undefined && end > tokens[start]!.start)
        found.push({ text: text.slice(tokens[start]!.start, end).trim(), line: tokens[start]!.line })
      start = index + 1
    }
  }
  if (tokens[start] !== undefined)
    found.push({ text: text.slice(tokens[start]!.start).trim(), line: tokens[start]!.line })
  return found.filter((statement) => statement.text.length > 0 && !/^GO$/i.test(statement.text))
}

const markers: { dialect: Dialect; pattern: RegExp; weight: number; reason: string }[] = [
  { dialect: "oracle", pattern: /\b(ROWNUM|NVL|VARCHAR2|NVARCHAR2|SYSDATE|DUAL|CONNECT\s+BY|START\s+WITH|DBMS_|PL\/SQL)\b/i, weight: 3, reason: "Oracle function or clause" },
  { dialect: "oracle", pattern: /\bCREATE\s+(OR\s+REPLACE\s+)?(PROCEDURE|FUNCTION|TRIGGER|PACKAGE)\b/i, weight: 2, reason: "PL/SQL object" },
  { dialect: "postgresql", pattern: /::[A-Za-z]|\bSERIAL\b|\bRETURNING\b|\bILIKE\b|\bJSONB?\b|\$\d+/i, weight: 2, reason: "PostgreSQL cast, type or parameter" },
  { dialect: "postgresql", pattern: /\bLANGUAGE\s+plpgsql\b|\bON\s+CONFLICT\b/i, weight: 3, reason: "PostgreSQL-only syntax" },
  { dialect: "sqlserver", pattern: /\[[A-Za-z_][A-Za-z0-9_]*\]|\bNVARCHAR\b|\bIDENTITY\s*\(|\bTOP\s+\d+|(?<![A-Za-z0-9_])@[A-Za-z_]\w*|\bGO\s*$/m, weight: 2, reason: "T-SQL identifier, type or batch separator" },
  { dialect: "mysql", pattern: /`[^`]+`/, weight: 2, reason: "MySQL backtick quoting" },
  { dialect: "mysql", pattern: /\bAUTO_INCREMENT\b|\bENGINE\s*=|\bUNSIGNED\b|\bLIMIT\s+\d+\s*,\s*\d+|\bIFNULL\b/i, weight: 2, reason: "MySQL table option or function" },
  { dialect: "mariadb", pattern: /\bAUTO_INCREMENT\b.*\bENGINE\s*=\s*InnoDB\b/i, weight: 1, reason: "MySQL-compatible table definition" },
  { dialect: "sqlite", pattern: /\bPRAGMA\b|\bAUTOINCREMENT\b|\bWITHOUT\s+ROWID\b/i, weight: 3, reason: "SQLite-only statement or table option" },
]

/** Picks a dialect from syntax markers; ties and conflicts lower the confidence instead of guessing. */
export function detectDialect(text: string, explicit?: Dialect): {
  dialect: Detected
  confidence: "high" | "medium" | "low"
  reasons: string[]
} {
  if (explicit !== undefined) return { dialect: explicit, confidence: "high", reasons: ["dialect selected explicitly"] }
  const scores = new Map<Dialect, number>()
  const reasons: string[] = []
  for (const marker of markers) {
    if (!marker.pattern.test(text)) continue
    scores.set(marker.dialect, (scores.get(marker.dialect) ?? 0) + marker.weight)
    if (!reasons.includes(marker.reason)) reasons.push(marker.reason)
  }
  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1])
  if (ranked.length === 0) return { dialect: "unknown", confidence: "low", reasons: ["no dialect-specific syntax found"] }
  const [best, score] = ranked[0]!
  const runnerUp = ranked[1]?.[1] ?? 0
  const confidence = score >= 3 && score > runnerUp ? "high" : score > runnerUp ? "medium" : "low"
  return { dialect: best, confidence, reasons }
}

function statementKind(tokens: Token[]): string {
  const words = tokens.slice(0, 8).map((token) => token.upper)
  if (words[0] === "WITH") return "select"
  if (words[0] === "CREATE") {
    const object = words.find((word) => ["TABLE", "VIEW", "INDEX", "SEQUENCE", "PROCEDURE", "FUNCTION", "TRIGGER", "TYPE", "SCHEMA"].includes(word))
    return object === undefined ? "create" : `create-${object.toLowerCase()}`
  }
  if (words[0] === "ALTER") return "alter"
  if (words[0] === "DROP") return "drop"
  if (words[0] === "TRUNCATE") return "truncate"
  if (words[0] === "PRAGMA") return "pragma"
  if (words[0] === "EXPLAIN") return "explain"
  if (words[0] === "MERGE") return "merge"
  return (words[0] ?? "unknown").toLowerCase()
}

const destructiveKinds = new Set(["insert", "update", "delete", "merge", "drop", "truncate", "alter", "create", "pragma"])

function identifier(tokens: Token[], index: number): { name: string; next: number } | undefined {
  const first = tokens[index]
  if (first === undefined || first.kind !== "word" || keyword.has(first.upper)) return undefined
  let name = first.value
  let next = index + 1
  while (tokens[next]?.value === "." && tokens[next + 1]?.kind === "word") {
    name += `.${tokens[next + 1]!.value}`
    next += 2
  }
  return { name, next }
}

const aliasStop = new Set([...keyword, ...joinWords, ...stopWords, ","])

function tableRefs(tokens: Token[]): TableRef[] {
  const found: TableRef[] = []
  const seen = new Set<string>()
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]!
    if (token.kind !== "word" || !tableIntroducers.has(token.upper)) continue
    let next = index + 1
    // `DELETE FROM`, `INSERT INTO`, and a comma-separated FROM list.
    while (next < tokens.length) {
      const current = tokens[next]!
      if (current.value === "(") break
      if (current.kind !== "word" || keyword.has(current.upper)) break
      const reference = identifier(tokens, next)
      if (reference === undefined) break
      const parts = reference.name.split(".")
      const schema = parts.length > 1 ? parts.slice(0, -1).join(".") : undefined
      const name = parts.at(-1)!
      const aliasToken = tokens[reference.next]
      const alias =
        aliasToken?.upper === "AS" && tokens[reference.next + 1]?.kind === "word"
          ? tokens[reference.next + 1]!.value
          : aliasToken?.kind === "word" && !aliasStop.has(aliasToken.upper)
            ? aliasToken.value
            : undefined
      const key = `${schema ?? ""}.${name}`.toLowerCase()
      if (!seen.has(key) && !["dual", "select", "values", "set"].includes(name.toLowerCase())) {
        seen.add(key)
        found.push({ ...(schema === undefined ? {} : { schema }), name, ...(alias === undefined ? {} : { alias }), line: current.line })
      }
      next = reference.next
      if (aliasToken?.upper === "AS") next += 2
      else if (alias !== undefined) next += 1
      if (tokens[next]?.value !== ",") break
      next += 1
    }
  }
  return found
}

function selectColumns(tokens: Token[]): string[] {
  const start = tokens.findIndex((token) => token.upper === "SELECT")
  if (start < 0) return []
  const columns: string[] = []
  let depth = 0
  let from = tokens.length
  for (let index = start + 1; index < tokens.length; index++) {
    const token = tokens[index]!
    if (token.value === "(") depth++
    if (token.value === ")") depth = Math.max(0, depth - 1)
    if (depth === 0 && token.upper === "FROM") {
      from = index
      break
    }
  }
  const expression = tokens.slice(start + 1, from)
  let local = 0
  let current: Token[] = []
  const flush = () => {
    // Drop a trailing alias (`id AS x`, `id x`) but keep qualified chains (`o.id`).
    const as = current.findIndex((token) => token.upper === "AS")
    const body = as >= 0 ? current.slice(0, as) : current
    const words = body.filter((token) => token.kind === "word")
    if (words.length === 0) {
      current = []
      return
    }
    const chain: string[] = []
    for (let index = 0; index < body.length; index++) {
      const token = body[index]!
      if (token.kind !== "word" || keyword.has(token.upper)) continue
      const previous = chain.at(-1)
      const separator = body[index - 1]?.value === "."
      if (previous !== undefined && separator) chain[chain.length - 1] = `${previous}.${token.value}`
      else chain.push(token.value)
    }
    const value = chain.at(-1) ?? ""
    if (value !== "" && value !== "*" && !value.includes("(") && !columns.includes(value)) columns.push(value)
    current = []
  }
  for (const token of expression) {
    if (token.value === "(") local++
    if (token.value === ")") local = Math.max(0, local - 1)
    if (token.value === "," && local === 0) {
      flush()
      continue
    }
    current.push(token)
  }
  flush()
  return columns.slice(0, 100)
}

function joins(tokens: Token[]): { joins: Join[]; missing: Join[] } {
  const found: Join[] = []
  const missing: Join[] = []
  let depth = 0
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]!
    if (token.value === "(") depth++
    if (token.value === ")") depth = Math.max(0, depth - 1)
    if (depth !== 0 || token.kind !== "word" || !joinWords.has(token.upper)) continue
    let next = index + 1
    let kind = token.upper
    while (joinWords.has(tokens[next]?.upper ?? "")) {
      kind += ` ${tokens[next]!.upper}`
      next++
    }
    const reference = identifier(tokens, next)
    if (reference === undefined) continue
    const table = reference.name
    const aliasToken = tokens[reference.next]
    const alias =
      aliasToken?.upper === "AS" ? tokens[reference.next + 1]?.value : aliasToken?.kind === "word" && !aliasStop.has(aliasToken.upper) ? aliasToken.value : undefined
    let end = reference.next + (aliasToken?.upper === "AS" ? 2 : alias === undefined ? 0 : 1)
    let condition: string | undefined
    let seen = false
    for (; end < tokens.length; end++) {
      const item = tokens[end]!
      if (item.value === "(") depth++
      if (item.value === ")") depth = Math.max(0, depth - 1)
      if (item.upper === "ON" || item.upper === "USING") {
        seen = true
        const start = end + 1
        let stop = start
        while (stop < tokens.length) {
          const inner = tokens[stop]!
          if (inner.value === "(") depth++
          if (inner.value === ")") depth = Math.max(0, depth - 1)
          if (depth === 0 && inner.kind === "word" && (clauseEnd.has(inner.upper) || joinWords.has(inner.upper))) break
          stop++
        }
        condition = tokens.slice(start, stop).map((part) => part.value).join(" ").slice(0, 300)
        end = stop - 1
        break
      }
      if (depth === 0 && item.kind === "word" && (clauseEnd.has(item.upper) || joinWords.has(item.upper))) break
    }
    const join: Join = { kind, table, ...(alias === undefined ? {} : { alias }), ...(condition === undefined ? {} : { condition }), line: token.line }
    found.push(join)
    if (!seen && !kind.includes("CROSS") && !kind.includes("NATURAL")) missing.push(join)
    index = Math.max(index, end - 1)
  }
  return { joins: found, missing }
}

function quote(content: string) {
  return content.length > 160 ? `${content.slice(0, 157)}...` : content
}

function redact(text: string) {
  return text
    .replace(/(')[^']*(')/g, "$1[redacted]$2")
    .replace(/\b(password|pwd|secret|token|apikey|api_key)\s*=\s*[^,\s;]+/gi, "$1=[redacted]")
}

/** Reads one statement into the structure the analysis and the skill report need. */
export function analyzeStatement(input: {
  text: string
  path?: string
  line: number
  dialect?: Detected
}): { query: QueryAnalysis; findings: Omit<Finding, "id">[]; schema?: Partial<Schema> } {
  const tokens = tokenize(input.text)
  const kind = statementKind(tokens)
  const detected = input.dialect ?? detectDialect(input.text).dialect
  const refs = tableRefs(tokens)
  const joinAnalysis = joins(tokens)
  const findings: Omit<Finding, "id">[] = []
  const line = input.line
  const where = tokens.findIndex((token) => token.upper === "WHERE")
  const hasWhere = where >= 0
  const group = tokens.filter((token) => token.upper === "GROUP").length > 0
  const order = tokens.filter((token) => token.upper === "ORDER").length > 0
  const ctes: string[] = []
  for (let index = 0; index < tokens.length - 1; index++) {
    if (tokens[index]!.upper !== "WITH" && tokens[index - 1]?.value !== ",") continue
    const reference = identifier(tokens, index + 1)
    if (reference !== undefined && tokens[reference.next]?.upper === "AS") ctes.push(reference.name)
  }
  const parameters = [...new Set(tokens.filter((token) => token.kind === "param").map((token) => token.value))]
  const text = redact(input.text).slice(0, 4_000)
  const evidence = quote(text)
  const path = input.path

  if (kind === "select" && tokens.some((token) => token.value === "*")) {
    findings.push({
      severity: "info",
      category: "performance",
      title: "SELECT * returns every column",
      detail: "The projection is not explicit, so added columns change the result shape and can move more data than the query needs.",
      evidence,
      ...(path === undefined ? {} : { path }),
      line,
      inferred: false,
    })
  }
  if (kind === "drop" || kind === "truncate" || (kind === "alter" && tokens.some((token) => token.upper === "DROP"))) {
    findings.push({
      severity: "critical",
      category: "migration",
      title: "Destructive schema change",
      detail: "The statement removes an object or data. A migration that contains it needs a verified backup and an explicit rollback plan.",
      evidence,
      ...(path === undefined ? {} : { path }),
      line,
      inferred: false,
    })
  }
  if ((kind === "update" || kind === "delete") && !hasWhere) {
    findings.push({
      severity: "critical",
      category: "correctness",
      title: `${kind.toUpperCase()} has no WHERE clause`,
      detail: "The statement applies to every row in the target table. Confirm this is intentional before it is ever run.",
      evidence,
      ...(path === undefined ? {} : { path }),
      line,
      inferred: false,
    })
  }
  if (joinAnalysis.missing.length > 0) {
    findings.push({
      severity: "high",
      category: "correctness",
      title: "JOIN without a condition",
      detail: `${joinAnalysis.missing.map((item) => item.table).join(", ")} is joined without ON or USING, which produces a Cartesian product unless it is a deliberate CROSS JOIN.`,
      evidence,
      ...(path === undefined ? {} : { path }),
      line,
      inferred: false,
    })
  }
  const nullComparison = tokens.findIndex(
    (token, index) =>
      (token.value === "=" || token.value === "!=" || token.value === "<>") && tokens[index + 1]?.upper === "NULL",
  )
  if (nullComparison >= 0) {
    findings.push({
      severity: "high",
      category: "correctness",
      title: "Comparison with NULL never matches",
      detail: "Use IS NULL or IS NOT NULL; a comparison with NULL evaluates to unknown and filters every row.",
      evidence,
      ...(path === undefined ? {} : { path }),
      line,
      inferred: false,
    })
  }
  if (tokens.some((token, index) => token.upper === "LIKE" && tokens[index + 1]?.kind === "string" && tokens[index + 1]!.value.startsWith("%"))) {
    findings.push({
      severity: "medium",
      category: "performance",
      title: "Leading wildcard prevents an index range scan",
      detail: "A LIKE pattern that starts with % cannot use a normal B-tree index for the search; verify the access path with a real execution plan.",
      evidence,
      ...(path === undefined ? {} : { path }),
      line,
      inferred: true,
    })
  }
  const functionOnColumn = tokens.find(
    (token, index) =>
      token.kind === "word" &&
      ["UPPER", "LOWER", "NVL", "COALESCE", "TO_CHAR", "TO_DATE", "SUBSTR", "TRIM", "DATE", "CAST", "CONVERT"].includes(token.upper) &&
      tokens[index + 1]?.value === "(" &&
      tokens[index + 2]?.kind === "word" &&
      tokens[index + 3]?.value === ")" &&
      (tokens[index - 1]?.upper === "WHERE" || tokens[index - 1]?.upper === "AND" || tokens[index - 1]?.upper === "ON") &&
      tokens[index + 4]?.value === "=",
  )
  if (functionOnColumn !== undefined) {
    findings.push({
      severity: "medium",
      category: "performance",
      title: "Function applied to a filtered column",
      detail: `${functionOnColumn.upper}() wraps a column in a predicate, so a plain index on that column generally cannot be used. An expression index or a rewrite may be required.`,
      evidence,
      ...(path === undefined ? {} : { path }),
      line,
      inferred: true,
    })
  }
  if (tokens.some((token, index) => token.upper === "NOT" && tokens[index + 1]?.upper === "IN" && tokens[index + 2]?.value === "(")) {
    findings.push({
      severity: "medium",
      category: "correctness",
      title: "NOT IN with a subquery can drop rows",
      detail: "If the subquery returns NULL, NOT IN evaluates to unknown for every row. NOT EXISTS or an IS NOT NULL guard is usually safer.",
      evidence,
      ...(path === undefined ? {} : { path }),
      line,
      inferred: true,
    })
  }
  if (kind === "select" && tokens.some((token) => token.upper === "DISTINCT") && joinAnalysis.joins.length > 0) {
    findings.push({
      severity: "low",
      category: "performance",
      title: "DISTINCT may be masking duplicate joins",
      detail: "DISTINCT adds a sort or hash. Confirm the join cardinality instead of removing duplicates after the fact.",
      evidence,
      ...(path === undefined ? {} : { path }),
      line,
      inferred: true,
    })
  }
  if (/\b(IDENTIFIED\s+BY|PASSWORD\s*=|PWD\s*=|SECRET\s*=)/i.test(input.text)) {
    findings.push({
      severity: "critical",
      category: "security",
      title: "Hardcoded credential in SQL",
      detail: "A password or secret literal is present in the source. Move it to an approved secret store and reference it by name.",
      evidence: quote(redact(input.text)),
      ...(path === undefined ? {} : { path }),
      line,
      inferred: false,
    })
  }
  if (/\b(EXECUTE\s+IMMEDIATE|EXEC\s*\(|sp_executesql|PREPARE\s+\w+\s+AS)\b/i.test(input.text)) {
    findings.push({
      severity: "medium",
      category: "security",
      title: "Dynamic SQL needs parameterization review",
      detail: "Dynamic SQL built from concatenated input is injection-prone. Verify values are bound, not concatenated.",
      evidence,
      ...(path === undefined ? {} : { path }),
      line,
      inferred: false,
    })
  }
  const schema = kind.startsWith("create-") ? ddl(input.text, input.path, line) : undefined
  return {
    query: {
      ...(path === undefined ? {} : { path }),
      line,
      kind,
      dialect: detected,
      tables: refs,
      columns: selectColumns(tokens),
      joins: joinAnalysis.joins,
      ctes,
      parameters,
      groupBy: group ? clauseColumns(tokens, "GROUP") : [],
      orderBy: order ? clauseColumns(tokens, "ORDER") : [],
      window: tokens.some((token, index) => token.upper === "OVER" && tokens[index + 1]?.value === "("),
      subqueries: tokens.filter((token, index) => token.value === "(" && tokens[index + 1]?.upper === "SELECT").length,
      destructive:
        destructiveKinds.has(kind) ||
        kind.startsWith("create-") ||
        kind === "drop" ||
        kind === "truncate" ||
        kind === "alter",
      text,
    },
    findings,
    ...(schema === undefined ? {} : { schema }),
  }
}

function clauseColumns(tokens: Token[], clause: "GROUP" | "ORDER"): string[] {
  const start = tokens.findIndex((token, index) => token.upper === clause && tokens[index + 1]?.upper === "BY")
  if (start < 0) return []
  const values: string[] = []
  for (let index = start + 2; index < tokens.length; index++) {
    const token = tokens[index]!
    if (token.kind === "word" && ["LIMIT", "OFFSET", "FETCH", "HAVING", "UNION", "FOR"].includes(token.upper)) break
    if (token.kind === "word" && !keyword.has(token.upper)) values.push(token.value)
  }
  return [...new Set(values)].slice(0, 50)
}

/** Parses the DDL subset this analyzer models; unknown clauses are reported, never invented. */
export function ddl(text: string, file?: string, line = 1): Partial<Schema> & { unsupported?: string[] } {
  const tokens = tokenize(text)
  const result: Partial<Schema> & { unsupported: string[] } = {
    tables: [],
    indexes: [],
    views: [],
    sequences: [],
    procedures: [],
    triggers: [],
    relations: [],
    unsupported: [],
  }
  const kindIndex = tokens.findIndex((token) => ["TABLE", "INDEX", "VIEW", "SEQUENCE", "PROCEDURE", "FUNCTION", "TRIGGER"].includes(token.upper))
  if (kindIndex < 0) return result
  const kind = tokens[kindIndex]!.upper
  const nameIndex = tokens.findIndex((token, index) => index > kindIndex && token.kind === "word" && !["IF", "NOT", "EXISTS", "UNIQUE", "OR", "REPLACE"].includes(token.upper))
  if (nameIndex < 0) return result
  const reference = identifier(tokens, nameIndex)
  if (reference === undefined) return result
  const name = reference.name.replaceAll(".", ".")
  if (kind === "TABLE") {
    const open = tokens.findIndex((token, index) => index >= reference.next && token.value === "(")
    if (open < 0) {
      result.unsupported.push(`Table ${name} has no column list (CREATE TABLE AS SELECT is not modeled)`)
      return result
    }
    let depth = 1
    let close = open + 1
    for (; close < tokens.length && depth > 0; close++) {
      if (tokens[close]!.value === "(") depth++
      if (tokens[close]!.value === ")") depth--
    }
    const body = tokens.slice(open + 1, close - 1)
    const definitions: Token[][] = []
    let current: Token[] = []
    let local = 0
    for (const token of body) {
      if (token.value === "(") local++
      if (token.value === ")") local--
      if (token.value === "," && local === 0) {
        definitions.push(current)
        current = []
        continue
      }
      current.push(token)
    }
    if (current.length > 0) definitions.push(current)
    const table: Table = { name, columns: [], primaryKey: [], foreignKeys: [], uniques: [], checks: [], ...(file === undefined ? {} : { path: file }), line }
    for (const definition of definitions) {
      const words = definition.filter((token) => token.kind === "word")
      if (words.length === 0) continue
      const head = words[0]!.upper
      if (["CONSTRAINT", "PRIMARY", "FOREIGN", "UNIQUE", "CHECK"].includes(head)) {
        const keyIndex = definition.findIndex((token) => ["PRIMARY", "FOREIGN", "UNIQUE", "CHECK"].includes(token.upper))
        const type = definition[keyIndex]?.upper
        if (type === "PRIMARY" || type === "UNIQUE") {
          const columns = parenthesized(definition)
          if (type === "PRIMARY") table.primaryKey = columns
          else table.uniques.push(columns)
        }
        if (type === "FOREIGN") {
          const references = definition.findIndex((token) => token.upper === "REFERENCES")
          const target = references < 0 ? undefined : identifier(definition, references + 1)
          if (target !== undefined) {
            const referenced = parenthesized(definition, target.next)
            const constraint = words[0]?.upper === "CONSTRAINT" ? words[1]?.value : undefined
            table.foreignKeys.push({
              columns: parenthesized(definition),
              table: target.name,
              referencedColumns: referenced,
              ...(constraint === undefined ? {} : { name: constraint }),
              inferred: false,
            })
          }
        }
        if (type === "CHECK") table.checks.push(definition.map((token) => token.value).join(" ").slice(0, 300))
        continue
      }
      const columnName = words[0]!.value
      const typeWords = words.slice(1).filter((token) => !["NOT", "NULL", "DEFAULT", "PRIMARY", "KEY", "UNIQUE", "REFERENCES", "CHECK", "CONSTRAINT", "GENERATED", "ALWAYS", "IDENTITY", "AUTO_INCREMENT", "COLLATE"].includes(token.upper))
      const references = definition.findIndex((token) => token.upper === "REFERENCES")
      const target = references < 0 ? undefined : identifier(definition, references + 1)
      const defaultValue = definition.findIndex((token) => token.upper === "DEFAULT")
      const column: Column = {
        name: columnName,
        type: typeWords.slice(0, 3).map((token) => token.value).join(" "),
        nullable: !definition.some((token, index) => token.upper === "NOT" && definition[index + 1]?.upper === "NULL"),
        primaryKey: definition.some((token) => token.upper === "PRIMARY"),
        unique: definition.some((token) => token.upper === "UNIQUE"),
        ...(target === undefined
          ? {}
          : { references: { table: target.name, columns: parenthesized(definition, target.next) } }),
        ...(defaultValue < 0
          ? {}
          : { default: definition.slice(defaultValue + 1, defaultValue + 3).map((token) => token.value).join(" ").slice(0, 80) }),
      }
      table.columns.push(column)
      if (column.primaryKey) table.primaryKey.push(columnName)
      if (column.unique) table.uniques.push([columnName])
      if (column.references !== undefined)
        table.foreignKeys.push({
          columns: [columnName],
          table: column.references.table,
          referencedColumns: column.references.columns,
          inferred: false,
        })
    }
    result.tables!.push(table)
    return result
  }
  if (kind === "INDEX") {
    const unique = tokens.slice(0, kindIndex).some((token) => token.upper === "UNIQUE")
    const on = tokens.findIndex((token) => token.upper === "ON")
    const target = on < 0 ? undefined : identifier(tokens, on + 1)
    result.indexes!.push({
      name,
      table: target?.name ?? "",
      columns: parenthesized(tokens, target?.next ?? on + 1),
      unique,
      ...(file === undefined ? {} : { path: file }),
      line,
    })
    return result
  }
  if (kind === "VIEW") result.views!.push(name)
  if (kind === "SEQUENCE") result.sequences!.push(name)
  if (kind === "PROCEDURE" || kind === "FUNCTION") result.procedures!.push(name)
  if (kind === "TRIGGER") result.triggers!.push(name)
  return result
}

function parenthesized(tokens: Token[], from = 0): string[] {
  const open = tokens.findIndex((token, index) => index >= from && token.value === "(")
  if (open < 0) return []
  let depth = 1
  const names: string[] = []
  for (let index = open + 1; index < tokens.length && depth > 0; index++) {
    const token = tokens[index]!
    if (token.value === "(") depth++
    if (token.value === ")") depth--
    if (depth > 0 && token.kind === "word" && !keyword.has(token.upper)) names.push(token.value)
  }
  return names
}

/** Explicit foreign keys plus relationships inferred from `_id` columns, labelled as inferred. */
export function relations(schema: Schema): Relation[] {
  const tables = new Map(schema.tables.map((table) => [table.name.toLowerCase(), table]))
  const found: Relation[] = []
  const seen = new Set<string>()
  for (const table of schema.tables) {
    for (const key of table.foreignKeys) {
      const id = `${table.name}.${key.columns.join(",")}->${key.table}.${key.referencedColumns.join(",")}`
      if (seen.has(id)) continue
      seen.add(id)
      found.push({
        from: table.name,
        to: key.table,
        columns: key.columns,
        referencedColumns: key.referencedColumns,
        inferred: key.inferred,
      })
    }
    for (const column of table.columns) {
      if (table.foreignKeys.some((key) => key.columns.includes(column.name))) continue
      const match = /^(.*)_id$/i.exec(column.name)
      if (match === null) continue
      const base = match[1]!.toLowerCase()
      const target = tables.get(base) ?? tables.get(`${base}s`) ?? tables.get(base.replace(/s$/, ""))
      if (target === undefined || target.name === table.name) continue
      const id = `${table.name}.${column.name}->${target.name}`
      if (seen.has(id)) continue
      seen.add(id)
      found.push({
        from: table.name,
        to: target.name,
        columns: [column.name],
        referencedColumns: target.primaryKey.length === 0 ? [] : [target.primaryKey[0]!],
        inferred: true,
      })
    }
  }
  return found
}

export function diagram(schema: Schema): string {
  const lines = ["erDiagram"]
  for (const table of schema.tables.sort((a, b) => a.name.localeCompare(b.name))) {
    lines.push(`  "${table.name}" {`)
    for (const column of table.columns.slice(0, 40)) {
      const type = column.type.replaceAll(/[^A-Za-z0-9_]/g, "_") || "UNKNOWN"
      const key = table.primaryKey.includes(column.name) ? " PK" : table.foreignKeys.some((item) => item.columns.includes(column.name)) ? " FK" : ""
      lines.push(`    ${type} ${column.name.replaceAll(/[^A-Za-z0-9_]/g, "_")}${key}`)
    }
    lines.push("  }")
  }
  for (const relation of relations(schema)) {
    const label = relation.inferred ? "inferred" : relation.columns.join(", ")
    lines.push(`  "${relation.to}" ||--o{ "${relation.from}" : "${label}"`)
  }
  return lines.join("\n")
}

/** Reads the plan text a person supplies. It never produces a plan or an estimate of its own. */
export function analyzePlan(text: string, dialect?: Dialect): PlanAnalysis {
  const detected =
    dialect ??
    (/\b(TABLE ACCESS|INDEX RANGE SCAN|INDEX UNIQUE SCAN|DBMS_XPLAN)\b/i.test(text)
      ? "oracle"
      : /\b(Seq Scan|Index Scan|Nested Loop|Hash Join|cost=)/i.test(text)
        ? "postgresql"
        : /\b(Clustered Index Scan|Clustered Index Seek|Table Scan|Hash Match)\b/i.test(text)
          ? "sqlserver"
          : /\btype:\s*ALL\b/i.test(text)
            ? "mysql"
            : detectDialect(text).dialect)
  const operations: PlanFinding[] = []
  for (const line of text.split(/\r?\n/)) {
    const upper = line.toUpperCase()
    const cells = line.split("|").map((cell) => cell.trim())
    const oracleRow = cells.length >= 6 && /^\d+$/.test(cells[1] ?? "")
    const rows =
      /(?:rows|cardinality)[=:]\s*(\d+)/i.exec(line)?.[1] ?? (oracleRow ? cells[4] : /\|\s*(\d+)\s*\|/.exec(line)?.[1])
    const cost = /cost[=:]\s*([\d.]+)/i.exec(line)?.[1] ?? (oracleRow ? cells[5] : undefined)
    const operation =
      /TABLE ACCESS (FULL|BY INDEX ROWID)/.exec(upper)?.[0] ??
      /INDEX (RANGE|UNIQUE|FULL) SCAN/.exec(upper)?.[0] ??
      /(SEQ SCAN|INDEX SCAN|INDEX ONLY SCAN|BITMAP HEAP SCAN)/.exec(upper)?.[0] ??
      /(NESTED LOOP|HASH JOIN|MERGE JOIN|SORT MERGE JOIN)/.exec(upper)?.[0] ??
      /(TABLE SCAN|CLUSTERED INDEX SCAN|INDEX SEEK)/.exec(upper)?.[0] ??
      (/\btype:\s*ALL\b/i.test(line) ? "FULL TABLE SCAN" : undefined) ??
      (/\b(USING (?:TEMP|FILESORT)|SORT)\b/.exec(upper)?.[0] ?? undefined)
    if (operation === undefined) continue
    const relation = oracleRow
      ? cells[3] === ""
        ? undefined
        : cells[3]
      : (/(?:on|from)\s+([A-Za-z_][\w.$#]*)/i.exec(line)?.[1] ?? /\|\s*([A-Za-z_][\w.$#]*)\s*\|/.exec(line)?.[1])
    operations.push({
      operation,
      ...(relation === undefined ? {} : { relation }),
      method: /INDEX/.test(operation) ? "index" : /SCAN|FULL/.test(operation) ? "scan" : /JOIN|LOOP/.test(operation) ? "join" : "sort",
      ...(rows === undefined ? {} : { rows: Number(rows) }),
      ...(cost === undefined ? {} : { cost: Number(cost) }),
      fullScan: /FULL|SEQ SCAN|TABLE SCAN|type:\s*ALL/i.test(operation),
    })
  }
  const findings: Finding[] = operations
    .filter((operation) => operation.fullScan)
    .slice(0, 20)
    .map((operation, index) => ({
      id: `PLAN-${String(index + 1).padStart(3, "0")}`,
      severity: "medium" as const,
      category: "performance" as const,
      title: "Full scan in the supplied plan",
      detail: `${operation.operation}${operation.relation === undefined ? "" : ` on ${operation.relation}`} reads the whole relation. Confirm the predicate and available indexes before changing anything.`,
      evidence: operation.relation ?? operation.operation,
      inferred: false,
      line: 1,
    }))
  return {
    dialect: detected,
    operations,
    findings,
    limitations: [
      "Only the supplied plan text was read; no statement was executed and no statistics or timings were produced.",
      operations.length === 0 ? "No recognized plan operations were found, so the format may be unsupported." : "",
    ].filter(Boolean),
  }
}

export function analyzeProject(input: {
  root: string
  dialect?: Dialect
  maxFiles?: number
  sql?: string
  path?: string
}): ProjectAnalysis {
  const maxFiles = Math.min(input.maxFiles ?? MAX_FILES, MAX_FILES)
  const files: string[] = []
  let truncated = false
  const statements: { text: string; line: number; path?: string }[] = []
  const javaQueries: JavaQuery[] = []
  const schema: Schema = { tables: [], indexes: [], views: [], sequences: [], procedures: [], triggers: [], relations: [] }
  const unsupported: string[] = []

  if (input.sql !== undefined) statements.push({ text: input.sql, line: 1, ...(input.path === undefined ? {} : { path: input.path }) })

  if (input.sql === undefined) {
    const relativePath = (absolute: string) => path.relative(input.root, absolute).replaceAll("\\", "/")
    const scanFile = (absolute: string, size: number) => {
      const extension = path.extname(absolute).toLowerCase()
      if (![".sql", ".ddl", ".pks", ".pkb", ".pls", ".java", ".xml"].includes(extension)) return
      if (size > MAX_FILE_BYTES) {
        unsupported.push(`${relativePath(absolute)} exceeds ${MAX_FILE_BYTES} bytes and was skipped`)
        return
      }
      let content: string
      try {
        content = readFileSync(absolute, "utf8")
      } catch {
        return
      }
      files.push(relativePath(absolute))
      if (extension !== ".java" && extension !== ".xml") {
        for (const statement of splitStatements(content)) {
          statements.push({ ...statement, path: relativePath(absolute) })
          if (statements.length >= MAX_QUERIES * 4) {
            truncated = true
            break
          }
        }
        return
      }
      javaQueries.push(...javaSql(content, relativePath(absolute)))
    }
    const walk = (directory: string, depth: number) => {
      if (files.length >= maxFiles) {
        truncated = true
        return
      }
      if (depth > 8) return
      let entries
      try {
        entries = readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
      } catch {
        return
      }
      for (const entry of entries) {
        if (files.length >= maxFiles) {
          truncated = true
          return
        }
        if (SKIP.has(entry.name)) continue
        const absolute = path.join(directory, entry.name)
        let info
        try {
          info = lstatSync(absolute)
        } catch {
          continue
        }
        if (info.isSymbolicLink()) continue
        if (info.isDirectory()) {
          walk(absolute, depth + 1)
          continue
        }
        if (entry.isFile()) scanFile(absolute, info.size)
      }
    }
    const start = input.path === undefined ? input.root : path.resolve(input.root, input.path)
    const relative = path.relative(input.root, start)
    if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("The SQL analysis path is outside the project.")
    const startInfo = lstatSync(start)
    if (startInfo.isSymbolicLink()) throw new Error("SQL analysis refuses a symbolic link.")
    if (startInfo.isFile()) scanFile(start, startInfo.size)
    else walk(start, 0)
  }

  const queries: QueryAnalysis[] = []
  const findings: Omit<Finding, "id">[] = []
  const dialectVotes = new Map<Dialect, number>()
  for (const statement of statements.slice(0, MAX_QUERIES * 4)) {
    const analysis = analyzeStatement({
      text: statement.text,
      line: statement.line,
      ...(statement.path === undefined ? {} : { path: statement.path }),
      ...(input.dialect === undefined ? {} : { dialect: input.dialect }),
    })
    queries.push(analysis.query)
    findings.push(...analysis.findings)
    if (analysis.query.dialect !== "unknown") dialectVotes.set(analysis.query.dialect, (dialectVotes.get(analysis.query.dialect) ?? 0) + 1)
    if (analysis.schema !== undefined) {
      const parsed = analysis.schema
      schema.tables.push(...(parsed.tables ?? []))
      schema.indexes.push(...(parsed.indexes ?? []))
      schema.views.push(...(parsed.views ?? []))
      schema.sequences.push(...(parsed.sequences ?? []))
      schema.procedures.push(...(parsed.procedures ?? []))
      schema.triggers.push(...(parsed.triggers ?? []))
      unsupported.push(...(parsed.unsupported ?? []))
    }
  }
  if (queries.length >= MAX_QUERIES) truncated = true
  // The same table can be declared in a base script and a migration; the last declaration wins.
  schema.tables = [...new Map(schema.tables.map((table) => [table.name.toLowerCase(), table])).values()]
  schema.indexes = [...new Map(schema.indexes.map((index) => [index.name.toLowerCase(), index])).values()]
  schema.views = [...new Set(schema.views)]
  schema.sequences = [...new Set(schema.sequences)]
  schema.procedures = [...new Set(schema.procedures)]
  schema.triggers = [...new Set(schema.triggers)]
  const ranked = [...dialectVotes.entries()].sort((a, b) => b[1] - a[1])
  const detected = input.dialect ?? (ranked[0]?.[0] ?? "unknown")
  const confidence = input.dialect !== undefined ? "high" : ranked.length === 0 ? "low" : ranked[0]![1] >= 3 ? "high" : "medium"
  schema.relations = relations(schema)

  // Java queries are analysed as queries too, so a repository method's SQL gets the same findings.
  for (const java of javaQueries) {
    const analysis = analyzeStatement({
      text: java.sql,
      line: java.line,
      path: java.path,
      ...(input.dialect === undefined ? {} : { dialect: input.dialect }),
    })
    queries.push(analysis.query)
    findings.push(...analysis.findings)
  }

  const numbered = findings
    .sort((a, b) => `${a.path ?? ""}:${a.line ?? 0}:${a.title}`.localeCompare(`${b.path ?? ""}:${b.line ?? 0}:${b.title}`))
    .slice(0, MAX_FINDINGS)
    .map((finding, index): Finding => ({ ...finding, id: `SQL-${String(index + 1).padStart(3, "0")}`, evidence: quote(finding.evidence) }))

  return {
    id: `sql_${createHash("sha256").update(JSON.stringify(queries.map((query) => query.text))).digest("hex").slice(0, 12)}`,
    dialect: detected,
    confidence,
    reasons: input.dialect !== undefined ? ["dialect selected explicitly"] : detectDialect(statements.map((statement) => statement.text).join("\n")).reasons,
    files,
    truncated,
    queries: queries.slice(0, MAX_QUERIES),
    schema,
    javaQueries,
    findings: numbered,
    unsupported: [...new Set(unsupported)].slice(0, 50),
    ...(schema.tables.length === 0 ? {} : { diagram: diagram(schema) }),
    limitations: [
      "Static analysis only: nothing was connected to a database, executed, or measured.",
      "The bundled SQL grammar is PostgreSQL-flavoured; Oracle, T-SQL and MySQL procedures are analysed from tokens and may be partial.",
      "An execution plan can only be analysed when the user supplies its text; no plan, statistic or timing is invented.",
      queries.length === 0 ? "No SQL statements were found in the scanned files." : "",
    ].filter(Boolean),
  }
}

/** Extracts SQL embedded in Java persistence code and MyBatis XML, with the source line. */
export function javaSql(text: string, file: string): JavaQuery[] {
  const found: JavaQuery[] = []
  const lineOf = (offset: number) => text.slice(0, offset).split("\n").length
  const annotation = /@Query\s*\(\s*(?:value\s*=\s*)?("""[\s\S]*?"""|"(?:[^"\\]|\\.)*")/g
  for (const match of text.matchAll(annotation)) {
    const raw = match[1]!
    const sql = raw.startsWith('"""') ? raw.slice(3, -3) : raw.slice(1, -1).replaceAll('\\"', '"')
    const call = text.slice(match.index ?? 0, (match.index ?? 0) + match[0].length + 120)
    found.push({ path: file, line: lineOf(match.index ?? 0), kind: /\bnativeQuery\s*=\s*true\b/.test(call) ? "native" : "jpql", sql })
  }
  const native = /createNativeQuery\s*\(\s*("(?:[^"\\]|\\.)*")/g
  for (const match of text.matchAll(native)) {
    found.push({ path: file, line: lineOf(match.index ?? 0), kind: "jdbc", sql: match[1]!.slice(1, -1) })
  }
  const mybatis = /<(select|insert|update|delete)\b[^>]*>([\s\S]*?)<\/\1>/gi
  for (const match of text.matchAll(mybatis)) {
    found.push({ path: file, line: lineOf(match.index ?? 0), kind: "mybatis", sql: match[2]!.trim() })
  }
  return found
}
