# Dialect playbook

Detection is syntax-based and can be wrong on thin input. These are the behaviors
to check before asserting that a statement is correct or portable. The analyzer
models tokens, not a live catalog.

## Oracle (priority)

- `VARCHAR2`, `NUMBER`, `DATE` (date **and** time), `NVL`, `ROWNUM`, `SYSDATE`,
  `DUAL`, `CONNECT BY`, `MERGE`, sequences and `IDENTIFIED BY` are markers.
- An empty string is stored as `NULL`. `'' IS NULL` is true.
- Unquoted identifiers fold to upper case; quoted identifiers are case-sensitive.
  `"orders"` and `orders` can be different objects.
- DDL commits implicitly and cannot be rolled back as part of a transaction.
- `MERGE` is the usual upsert; `INSERT ... ON CONFLICT` is not Oracle.
- Pagination is `ROWNUM`, `FETCH FIRST n ROWS ONLY` (12c+), or a window function.
- `DATE` arithmetic is in days. `TRUNC(date)` removes the time; a plain equality
  against a `DATE` column includes the time component.
- PL/SQL is split on `END;`; nested blocks and `EXECUTE IMMEDIATE` are only
  partially modeled.
- Read plans from `DBMS_XPLAN.DISPLAY` text; `TABLE ACCESS FULL` is a full scan.

## PostgreSQL

- Markers: `::type`, `SERIAL`, `RETURNING`, `ILIKE`, `JSONB`, `$1`, `ON CONFLICT`,
  `LANGUAGE plpgsql`.
- Identifiers fold to lower case unless quoted. `public.orders` and `"Orders"`
  differ.
- `NULL` and `''` are distinct. `= NULL` is never true.
- DDL is transactional, but `CREATE INDEX CONCURRENTLY` cannot run in a
  transaction block.
- `EXPLAIN (ANALYZE, BUFFERS)` executes the statement. Read only what the user
  supplied; never run it.
- `Seq Scan` is a full scan; `Index Scan`, `Index Only Scan` and `Bitmap Heap Scan`
  are index access paths.
- Pagination: `LIMIT/OFFSET`. Large offsets are still a performance risk.

## Microsoft SQL Server

- Markers: `[dbo].[Table]`, `NVARCHAR`, `IDENTITY(1,1)`, `TOP n`, `@variable`,
  `GO` on its own line.
- `GO` is a client batch separator, not T-SQL. A batch error can skip later
  statements.
- `IDENTITY` gaps are normal; do not treat them as lost rows.
- Implicit conversion from `NVARCHAR` to `VARCHAR` (or a different length) can
  make a predicate non-sargable and can change comparison semantics.
- `MERGE` has well-known concurrency pitfalls; review the join and the `WHEN`
  branches.
- Pagination: `OFFSET ... FETCH NEXT`, or `ROW_NUMBER()`.
- Plan text: `Table Scan`, `Clustered Index Scan`, `Index Seek`, `Hash Match`,
  `Nested Loops`.

## MySQL and MariaDB

- Markers: backticks, `AUTO_INCREMENT`, `ENGINE=`, `UNSIGNED`, `IFNULL`,
  `LIMIT n, m`.
- Backticks quote identifiers; `ANSI_QUOTES` changes the meaning of double quotes.
- `utf8mb4` is the safe character set; `utf8` is not full Unicode.
- DDL commits implicitly. Some `ALTER TABLE` operations copy/rebuild the table and
  hold locks.
- `ON DUPLICATE KEY UPDATE` is the upsert; `REPLACE` deletes then inserts and can
  fire delete triggers.
- MariaDB and MySQL diverge on some JSON, window and optimizer features. Detect
  the server from project evidence, not from the word "MySQL".
- `EXPLAIN` output with `type: ALL` is a full scan; `Using filesort` and
  `Using temporary` are sort/aggregation risks.

## SQLite

- Markers: `PRAGMA`, `AUTOINCREMENT`, `WITHOUT ROWID`.
- Dynamic typing: a column's declared type is an affinity, not a guarantee.
  `INTEGER PRIMARY KEY` is the rowid alias.
- Foreign keys are enforced only with `PRAGMA foreign_keys = ON` on each
  connection.
- `ALTER TABLE` supports a limited set of operations; table rebuilds are common.
- Dates are stored as text, real or integer by convention, not as a native type.
- `EXPLAIN QUERY PLAN` describes the access path; it is not a cost estimate.

## Cross-dialect checks

- Quoting and identifier case.
- `NULL` semantics and `NOT IN` with `NULL`.
- Date/time precision and time zone.
- Implicit conversion and collation.
- Upsert syntax.
- Pagination and deterministic ordering.
- Transactional DDL and implicit commits.
- Locking level and lock timeout behavior.

When the dialect is `unknown` or confidence is `low`, say so and ask for the
database, a DDL excerpt, or a plan. Do not silently pick the most familiar
dialect.
