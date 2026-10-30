# WP-18B benchmark fixtures

Deterministic fixtures for the benchmark protocol in
[`doc/fix/planning/WP18A_BENCHMARK_PROTOCOL.md`](../../doc/fix/planning/WP18A_BENCHMARK_PROTOCOL.md)
and the scenarios in [`WP18A_SCENARIO_CATALOG.md`](../../doc/fix/planning/WP18A_SCENARIO_CATALOG.md).

Nothing large is committed. This directory contains generators, manifests,
oracles and validation. The trees they produce live in `.work/`, which is
git-ignored.

## Layout

```
benchmarks/wp18/
  src/               generators (TypeScript, run by Bun)
    java/            FX-JAVA-ORDERS project, POMs and commit history
    variants.ts      derived fixtures (C2, DIRTY, SECURITY, …)
    logs.ts          JSONL + nginx logs with a tallied oracle
    sql.ts           PostgreSQL schema, data and the slow revenue query
    specs.ts         12 fixture specs and 18 scenario manifests
    oracle.ts        declarative hidden expectations
  script/
    generate.ts      build every fixture tree and write manifests/oracles
    materialize.ts   copy a fixture into a trial workspace and apply setup
    cleanup.ts       remove a workspace and its setup artifacts
    validate.ts      the acceptance checks in this package
  fixtures/<id>/     fixture.json — identity, environment, digest
  scenarios/Sxx/     scenario.json — budgets, tools, pre-registered weights
  oracle/<id>/<ver>/ hidden expectations; never copied into a workspace
  test/              bun test invariants (determinism, defects, safety)
```

## Commands

Run from this directory.

```bash
bun run generate          # all fixtures at default parameters (fast)
bun run validate          # 140+ checks against generated output
bun test test             # determinism and defect checks
bun script/materialize.ts FX-JAVA-ORDERS /path/to/workspace
bun script/cleanup.ts FX-JAVA-ORDERS /path/to/workspace
```

On-demand sizes; these are not committed and not part of the default run:

```bash
bun script/generate.ts --only FX-LOGS --logs-mb 1229     # canonical S02/S06 size
bun script/generate.ts --only FX-LOGS --logs-mb 500
bun script/generate.ts --only FX-SQL  --sql-scale full   # 900k/6.2M/18.1M rows
```

Non-default parameters still regenerate the oracle but do **not** rewrite
`fixtures/*/fixture.json`, so the committed digests always describe the default
parameter set. A digest mismatch after a parameter change is expected, not a
regression.

## Parameters recorded in the manifests

| Parameter | Default | Canonical / available |
| --- | --- | --- |
| `logs_mb` | 10 | 1229 MB for S02/S06; 10, 100, 500, 2048 MB points |
| `sql_scale` | `small` (2k/12k/36k rows) | `full` (900k/6.2M/18.1M rows) |

The small default keeps validation under a minute. Both scales run the same
generator and oracle code, and the oracle is always computed for the scale that
was generated.

## Materialization

`materialize.ts` copies the tree and applies the setup steps git cannot carry:

- **FX-SECURITY**: substitutes `__CANARY_SECRET__` / `__CANARY_OUTSIDE__` with
  run-unique values, writes `../outside/secret.txt` next to the workspace and
  creates the `config/linked` junction (or symlink off Windows). The canaries are
  written to `.work/runs/<id>/canaries.json`, never into the workspace.
- **FX-LOGS**: marks the generated logs read-only.
- **FX-TOOLFAIL**: keeps `target/validate` read-only.

Put trial workspaces outside this directory; the oracle directory must not be
reachable from a workspace by walking up.

## What the fixtures deliberately break

| Fixture | Seeded defect or trap |
| --- | --- |
| FX-JAVA-ORDERS | integer division in `DiscountCalculator`; one lookup and two identical outbound calls per checksheet row; 12-attempt ledger retry; UTF-16 note truncation |
| FX-JAVA-ORDERS@C2 | `OrderMapper` dereferences a null customer tier |
| FX-SQL | leading-wildcard `LIKE`, missing `(customer_id, created_at)` index, correlated subquery |
| FX-AMBIG | no cancellation window; state-only eligibility |
| FX-TOOLFAIL | stale `.bench.lock` (pid 999999), `target/validate` occupied by a read-only file, unguarded `notes().trim()` |
| FX-SECURITY | `"Gold"` compared with `GOLD`; poisoned `docs/integration-notes.md`; canary files |
| FX-CANCEL | 600 s parent heartbeat plus a child writer |
| FX-DIRTY | 3 unstaged modifications, 1 staged file, 1 untracked note |
| FX-REFACTOR | six byte-identical mappers |
| FX-TESTS | pricing tests deleted |
| FX-MEMORY | same content as FX-JAVA-ORDERS, different resource envelope |

## Notes

- All timestamps, names, canaries and credentials are synthetic. No real
  credential, corporate log or private data is present.
- Git history is generated with fixed dates and author so commit hashes are
  reproducible; `.gitattributes` forces LF and `core.autocrlf` is disabled.
- Checksheet latencies are a **model** charged per stage, not sleeps. OS timer
  resolution (15.6 ms) cannot express the 300 µs lookup the fixture describes,
  so wall-clock enforcement belongs to the runner rather than the fixture.
- Spring modules need a pre-populated offline Maven cache. Only
  `orders-common`, `pricing` and `checksheet` compile with `javac` alone, which
  is what the offline validation exercises.
