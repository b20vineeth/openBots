# SQL analysis result schema

Return one result per question, after a short prose summary. The analyzer's JSON
is the evidence base; this envelope adds the question, assumptions and proposed
SQL. Keep it copyable into a ticket.

```json
{
  "analysisID": "SQL-001",
  "project": { "id": "prj_...", "path": "orders-service" },
  "revision": { "branch": "main", "commit": "da534535" },
  "dialect": { "value": "oracle", "confidence": "high", "reasons": ["Oracle function or clause"] },
  "mode": "explain",
  "sourceFiles": [
    { "path": "db/schema/orders.sql", "line": 1 },
    { "path": "src/main/java/com/acme/OrderRepository.java", "line": 24 }
  ],
  "summary": "The report query joins ORDERS to CUSTOMERS and filters on a nullable status.",
  "referencedTables": [
    { "schema": "APP", "name": "ORDERS", "alias": "o", "source": "db/schema/orders.sql:12", "confirmed": true },
    { "name": "CUSTOMERS", "alias": "c", "source": "query", "confirmed": true }
  ],
  "referencedColumns": ["o.order_id", "c.name", "o.status"],
  "confirmedFindings": [
    {
      "id": "SQL-001",
      "severity": "high",
      "category": "correctness",
      "title": "NULL comparison never matches",
      "detail": "status = NULL is unknown for every row; use IS NULL or a real value.",
      "evidence": "WHERE c.status = NULL",
      "path": "db/queries/report.sql",
      "line": 9
    }
  ],
  "inferredFindings": [
    {
      "title": "PAYMENTS.invoice_id references INVOICES",
      "reason": "No foreign key was declared; the column name matches the primary key.",
      "evidence": "db/schema/shop.sql:18"
    }
  ],
  "performanceRisks": [
    {
      "table": "ORDERS",
      "risk": "Function applied to an indexed column",
      "evidence": "UPPER(email) = :email",
      "measured": false
    }
  ],
  "proposedSQL": [
    {
      "purpose": "Read-only diagnostic",
      "sql": "SELECT order_id FROM orders WHERE status IS NULL AND customer_id = :customerId",
      "executed": false,
      "parameters": ["customerId"]
    }
  ],
  "assumptions": ["STATUS is nullable; confirmed by DDL."],
  "verification": "static-analysis-only",
  "limitations": [
    "No database was contacted; no plan, row count or timing was measured.",
    "PL/SQL exception handlers are not fully modeled."
  ],
  "diagram": "erDiagram ..."
}
```

## Rules

- `analysisID` is the analyzer's `id` when one result is returned; otherwise mint a
  stable local ID and say so.
- `confirmedFindings` need a source reference. `inferredFindings` must explain the
  inference and must not reuse the confirmed severity language.
- `proposedSQL` is always `executed: false`. Include parameters and purpose.
- `verification` is one of `static-analysis-only`, `schema-confirmed`,
  `plan-supplied` or `not-verified`. Never write `verified` for a query you did not
  run.
- `limitations` must mention omitted files when `truncated` is true.
- Omit empty arrays rather than inventing content.
