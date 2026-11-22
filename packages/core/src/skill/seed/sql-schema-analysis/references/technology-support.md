# Technology support

## Inputs the analyzer reads

| Input | Extensions / shape | Support |
| --- | --- | --- |
| SQL scripts and DDL | `.sql`, `.ddl` | Tables, columns, inline and table constraints, indexes, views, sequences, procedures, triggers (partial) |
| Oracle source | `.pks`, `.pkb`, `.pls` | PL/SQL blocks split on `END;`; parameters and writes are partial |
| Flyway migrations | `V*__*.sql`, `R__*.sql`, any `.sql` under a migration folder | Treated as SQL; version ordering is read from file names, not a history table |
| Liquibase | `.sql`, `.xml` | Raw SQL changesets are read as SQL; XML changelogs are only scanned for SQL text |
| JPA / Hibernate | `.java` | `@Query` JPQL and `value = "...", nativeQuery = true`; entity mapping annotations are read manually, not extracted |
| MyBatis | `.xml` | `<select>`, `<insert>`, `<update>`, `<delete>` bodies |
| JDBC | `.java` | `createNativeQuery("...")` and direct SQL string constants |
| Execution plans | text pasted by the user | Oracle `DBMS_XPLAN`, PostgreSQL `EXPLAIN`, SQL Server plan text, MySQL `EXPLAIN` rows |
| Metadata exports | documented SQL/DDL or text | Only what the export states; no live catalog |

## What is partial

- PL/SQL packages, nested blocks, exception handlers, cursors and dynamic SQL.
- T-SQL control flow and stored procedure bodies.
- MySQL/MariaDB procedure bodies and delimiter handling.
- Advanced DDL: partitioning, tablespaces, storage clauses, generated columns,
  deferrable constraints, `ALTER TABLE` details.
- `CREATE TABLE AS SELECT` (reported, not modeled).
- JPA entity-to-table mapping annotations (`@Entity`, `@Table`, `@Column`),
  `@SecondaryTable`, inheritance strategies and naming strategies. Read the entity
  yourself before claiming a table or column.
- Dynamic query builders (Criteria, QueryDSL, jOOQ) — only literal SQL strings are
  extracted.

`unsupported` in the analysis result lists statements or files that were seen but
not modeled. Report it; do not fill the gap with invented columns.

## What is not supported

- Live database connections, drivers, credentials or connection management.
- Executing SQL, `EXPLAIN`, `EXPLAIN ANALYZE`, procedures or migrations.
- Database statistics, cardinality estimates or timings not present in a supplied
  plan.
- Automatic index creation, data correction or migration application.
- A separate storage engine or index database for this skill.

## Reused OpenBots infrastructure

- Skills registry and agent routing.
- Project authorization and `FileAccess` boundaries.
- File discovery, `grep`, `glob`, `read`.
- Code index and Java parsing for request traces.
- `build_verify` for verification evidence.
- The `diagram-generator` Mermaid workflow.
- `script_execute` only for an independently approved, sandboxed action; never for
  live database access as part of this skill.
