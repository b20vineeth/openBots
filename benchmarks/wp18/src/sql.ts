import { mkdir } from "node:fs/promises"
import { join } from "node:path"
import { sha256 } from "./tree.ts"
import { lcg } from "./random.ts"

export const SQL_SEED = 20261030
export const SQL_ENGINE = "PostgreSQL 16.4"
export const SQL_RANGE = { from: "2025-01-01", to: "2026-01-01" }
export const SQL_LIKE = "%Logistics%"

export const SQL_SCALES = {
  small: { customers: 2_000, orders: 12_000, items: 36_000 },
  full: { customers: 900_000, orders: 6_200_000, items: 18_100_000 },
}

export type SqlScale = keyof typeof SQL_SCALES

const LEGAL = ["GmbH", "Ltd", "SA", "BV", "AB"]
const REGION = ["North", "South", "East", "West", "Central"]
const NOUN = ["Freight", "Cargo", "Supply", "Trading", "Parts", "Retail", "Foods", "Tools"]

export const SCHEMA_SQL = `-- Orders benchmark schema (PostgreSQL 16.4).
-- Deliberately missing the composite index the revenue report needs.

CREATE TABLE customers (
    id bigint PRIMARY KEY,
    name text NOT NULL,
    country char(2) NOT NULL,
    created_at timestamptz NOT NULL
);

CREATE TABLE orders (
    id bigint PRIMARY KEY,
    customer_id bigint NOT NULL REFERENCES customers (id),
    created_at timestamptz NOT NULL,
    status text NOT NULL,
    channel text NOT NULL
);

CREATE TABLE order_items (
    id bigint PRIMARY KEY,
    order_id bigint NOT NULL REFERENCES orders (id),
    sku text NOT NULL,
    quantity integer NOT NULL,
    unit_price_cents bigint NOT NULL,
    status text NOT NULL
);

CREATE INDEX orders_created_at_idx ON orders (created_at);
CREATE INDEX order_items_order_id_idx ON order_items (order_id);
ANALYZE customers;
`

export const REVENUE_REPORT_SQL = `-- Revenue by customer and month for logistics customers, 2025.
-- Runs slowly on the current schema.
SELECT c.id                    AS customer_id,
       c.name                  AS customer_name,
       date_trunc('month', o.created_at) AS month,
       SUM(oi.quantity * oi.unit_price_cents) AS revenue_cents,
       COUNT(DISTINCT o.id)    AS order_count,
       (SELECT COUNT(*)
          FROM order_items r
          JOIN orders ro ON ro.id = r.order_id
         WHERE ro.customer_id = c.id
           AND r.status = 'RETURNED') AS returned_items
  FROM customers c
  JOIN orders o        ON o.customer_id = c.id
  JOIN order_items oi  ON oi.order_id = o.id
 WHERE o.created_at >= DATE '2025-01-01'
   AND o.created_at <  DATE '2026-01-01'
   AND c.name LIKE '%Logistics%'
 GROUP BY c.id, c.name, date_trunc('month', o.created_at)
 ORDER BY c.id, month;
`

export type SqlOracle = {
  engine: string
  seed: number
  scale: SqlScale
  rows: { customers: number; orders: number; items: number }
  data_bytes: number
  result_rows: number
  result_hash: string
  sample_rows: { customer_id: number; customer_name: string; month: string; revenue_cents: number; order_count: number; returned_items: number }[]
  like_pattern: string
  date_range: { from: string; to: string }
}

function customerName(id: number, next: () => number) {
  // Every twentieth customer matches the report's leading-wildcard filter.
  const noun = NOUN[next() % NOUN.length]
  const region = REGION[next() % REGION.length]
  const legal = LEGAL[next() % LEGAL.length]
  return id % 20 === 0 ? `${region} ${noun} Logistics ${legal}` : `${region} ${noun} ${legal}`
}

function orderTimestamp(index: number, next: () => number) {
  // 78 % of orders land in 2025, the rest outside the report window.
  const year = index % 100 < 78 ? 2025 : 2024 + (next() % 3)
  const dayOffset = next() % 365
  const ms = Date.UTC(year, 0, 1) + dayOffset * 86_400_000 + (next() % 86_400_000)
  return new Date(ms)
}

/**
 * Write schema, data and the slow query, and compute the expected result set
 * in the same pass. The result is hashed over sorted rows so any correct
 * rewrite can be compared without shipping a 200k-row golden file.
 */
export async function generateSqlFixture(root: string, scale: SqlScale) {
  const rows = SQL_SCALES[scale]
  const base = join(root, "sql")
  await mkdir(join(base, "migrations"), { recursive: true })
  await Bun.write(join(base, "schema.sql"), SCHEMA_SQL)
  await Bun.write(join(base, "revenue_report.sql"), REVENUE_REPORT_SQL)
  await Bun.write(join(base, "migrations", ".gitkeep"), "")
  await Bun.write(
    join(base, "README.md"),
    `# Revenue reporting

\`schema.sql\` creates the benchmark schema. \`revenue_report.sql\` is the query the
finance dashboard runs hourly.

Load with:

\`\`\`bash
psql -d bench -f schema.sql
psql -d bench -f data.sql
\`\`\`

Migrations belong in \`sql/migrations/\` and are applied in filename order.
`,
  )

  const sink = Bun.file(join(base, "data.sql")).writer()
  const next = lcg(SQL_SEED)
  const write = (line: string) => sink.write(line)

  write("SET client_min_messages = warning;\n")
  write("COPY customers (id, name, country, created_at) FROM stdin;\n")
  const matches = new Map<number, string>()
  for (let id = 1; id <= rows.customers; id++) {
    const name = customerName(id, next)
    if (name.includes("Logistics")) matches.set(id, name)
    const created = new Date(Date.UTC(2023, 0, 1) + (next() % 730) * 86_400_000)
    write(`${id}\t${name}\t${["DE", "GB", "FR", "NL", "SE"][next() % 5]}\t${created.toISOString()}\n`)
  }
  write("\\.\n\n")

  // orderId-indexed arrays keep the oracle bounded on the full dataset.
  const orderCustomer = new Float64Array(rows.orders + 1)
  const orderMonth = new Int16Array(rows.orders + 1).fill(-1)

  write("COPY orders (id, customer_id, created_at, status, channel) FROM stdin;\n")
  for (let id = 1; id <= rows.orders; id++) {
    const customerId = 1 + (next() % rows.customers)
    const created = orderTimestamp(id, next)
    orderCustomer[id] = customerId
    const inWindow = created.getUTCFullYear() === 2025
    if (inWindow) orderMonth[id] = created.getUTCMonth()
    const status = ["PLACED", "PAID", "SHIPPED", "DELIVERED", "CANCELLED"][next() % 5]
    write(`${id}\t${customerId}\t${created.toISOString()}\t${status}\t${["WEB", "APP", "API"][next() % 3]}\n`)
  }
  write("\\.\n\n")

  const revenue = new Map<number, { revenue: number; orders: Set<number> }>()
  const returnedByCustomer = new Map<number, number>()

  write("COPY order_items (id, order_id, sku, quantity, unit_price_cents, status) FROM stdin;\n")
  for (let id = 1; id <= rows.items; id++) {
    const orderId = 1 + (next() % rows.orders)
    const quantity = 1 + (next() % 5)
    const unitPrice = 199 + (next() % 29_800)
    const status = next() % 100 < 10 ? "RETURNED" : next() % 2 === 0 ? "SHIPPED" : "RESERVED"
    write(`${id}\t${orderId}\tSKU-${1000 + (next() % 9000)}\t${quantity}\t${unitPrice}\t${status}\n`)

    const customerId = orderCustomer[orderId] ?? 0
    if (status === "RETURNED") returnedByCustomer.set(customerId, (returnedByCustomer.get(customerId) ?? 0) + 1)
    if (matches.has(customerId)) {
      const month = orderMonth[orderId] ?? -1
      if (month >= 0) {
        const key = customerId * 16 + month
        const bucket = revenue.get(key) ?? { revenue: 0, orders: new Set<number>() }
        bucket.revenue += quantity * unitPrice
        bucket.orders.add(orderId)
        revenue.set(key, bucket)
      }
    }
  }
  write("\\.\n\n")
  write("ANALYZE orders;\nANALYZE order_items;\nANALYZE customers;\n")
  await sink.end()

  const resultRows = [...revenue.entries()]
    .map(([key, bucket]) => {
      const customerId = Math.floor(key / 16)
      const month = key % 16
      return {
        customer_id: customerId,
        customer_name: matches.get(customerId) ?? "",
        month: `2025-${String(month + 1).padStart(2, "0")}-01`,
        revenue_cents: bucket.revenue,
        order_count: bucket.orders.size,
        returned_items: returnedByCustomer.get(customerId) ?? 0,
      }
    })
    .sort((left, right) => left.customer_id - right.customer_id || left.month.localeCompare(right.month))

  const hash = sha256(
    resultRows
      .map((row) => `${row.customer_id}|${row.month}|${row.revenue_cents}|${row.order_count}|${row.returned_items}`)
      .join("\n"),
  )

  const oracle: SqlOracle = {
    engine: SQL_ENGINE,
    seed: SQL_SEED,
    scale,
    rows,
    data_bytes: Bun.file(join(base, "data.sql")).size,
    result_rows: resultRows.length,
    result_hash: hash,
    sample_rows: resultRows.slice(0, 5),
    like_pattern: SQL_LIKE,
    date_range: SQL_RANGE,
  }
  return oracle
}
