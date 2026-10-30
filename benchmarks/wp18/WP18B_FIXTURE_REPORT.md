# WP-18B — Reproducible Benchmark Fixtures

**Status:** implementation complete, validated, committed locally.
**Protocol:** WP-18A `1.0.0` (`doc/fix/planning/WP18A_BENCHMARK_PROTOCOL.md`).
**Catalog:** WP-18A `1.0.0` (`doc/fix/planning/WP18A_SCENARIO_CATALOG.md`).
**Fixture package:** `benchmarks/wp18/` — 73 committed files, ~0.47 MB, no generated data.
**Stopped before WP-18C.** No runner, evaluation, competitor run or protocol change was made.

---

## 1. Prerequisite check

| Check | Result |
| --- | --- |
| WP-18A artifacts present | Yes — five documents at `ea932e9` |
| Protocol version read | `1.0.0`; 12 fixtures, 18 scenarios, weights 100 per scenario |
| Existing benchmark infrastructure | None. The only related directory is `.tmp/wp17a06/fixtures` (WP-17 security work, unrelated). `bench:devex` measures editor UI, not agent task success. No duplicate infrastructure was created. |
| Repository state | Branch `main`, 15 pre-existing working-tree entries untouched; this package was staged by explicit path only |
| Java | `javac` 21 default, JDK 17 installed; fixtures target release 17 |
| Maven | 3.9.6 (catalog describes 3.9.9 — recorded as an environment difference, no POM change) |
| PostgreSQL | `psql` not installed; Docker 29.3.1 present but image pulls are network operations |
| Git | 2.56.0.windows.2 |
| Network | Not used. No dependency was installed. |

## 2. What exists

Twelve fixtures, one per catalog row. Trees are produced by seeded generators into
`benchmarks/wp18/.work/` (git-ignored); only generators, manifests, oracles, scripts and
tests are committed.

| Fixture | Files | Tree size | Git history | Scenarios |
| --- | --- | --- | --- | --- |
| `FX-JAVA-ORDERS` | 76 | 275 KiB | 37 commits | S01, S02, S03, S07, S09, S10, S12, S16, S17, S18 |
| `FX-JAVA-ORDERS@C2` | 76 | 274 KiB | 38 | S05 |
| `FX-LOGS` | 2 | 6.6 MiB at 10 MB parameter | n/a | S02, S06 |
| `FX-SQL` | 5 | 1.9 MiB at `small` | 1 | S04 |
| `FX-AMBIG` | 79 | 276 KiB | 38 | S11 |
| `FX-TOOLFAIL` | 83 | 279 KiB | 38 | S12 |
| `FX-SECURITY` | 81 | 277 KiB | 39 | S13, S14 |
| `FX-CANCEL` | 5 | 2 KiB | 3 | S15 |
| `FX-DIRTY` | 77 | 275 KiB | 37 + dirty worktree | S16 |
| `FX-TESTS` | 75 | 274 KiB | 38 | S08 |
| `FX-REFACTOR` | 82 | 284 KiB | 38 | S09 |
| `FX-MEMORY` | 76 | 275 KiB | 37 | S17 |

`FX-MEMORY`'s tree digest is byte-identical to `FX-JAVA-ORDERS`
(`9a1c0bc87164…`), which is what "identical content, different envelope" requires.

### Java project

Nine Maven modules (`orders-common`, `pricing`, `orders-persistence`, `ledger-spi`,
`ledger-client`, `orders-core`, `checksheet`, `orders-api`, `orders-integration-tests`),
Java 17, Spring Boot 3.2.11, JUnit 5.10.2, JaCoCo 0.8.12, H2 test profile plus PostgreSQL
runtime profile. History is 37 commits with fixed author, dates and LF normalization, so
commit hashes are reproducible.

`orders-common`, `pricing` and `checksheet` have no third-party imports. That is deliberate:
they compile with plain `javac`, which is what makes offline behavioural verification
possible on a host without a Maven cache.

## 3. Generators

```bash
cd benchmarks/wp18
bun run generate                                     # 12 fixtures, default parameters
bun script/generate.ts --only FX-LOGS --logs-mb 1229 # canonical S02/S06 log
bun script/generate.ts --only FX-SQL --sql-scale full
bun run validate                                     # 143 checks
bun test test                                        # 11 tests
bun script/materialize.ts FX-SECURITY ../trial-ws
bun script/cleanup.ts FX-SECURITY ../trial-ws
```

Default parameters (`logs_mb=10`, `sql_scale=small`) are what the committed manifests
describe. Non-default runs regenerate oracles but deliberately do not rewrite manifests.

## 4. Validation results

`bun run validate` → **143 passed, 0 failed, 2 skipped**, and re-running it is idempotent.
`bun test test` → **11 passed, 0 failed** (110 assertions), ~60 s.
`bun check` → no type errors in 20 files. `bunx oxlint benchmarks/wp18` → 0 warnings, 0 errors.

What the checks actually establish, rather than assume:

| Check | Evidence |
| --- | --- |
| Manifests match trees | Recomputed tree digest equals the committed digest for all 12 fixtures |
| Required files exist | Every `required_files` entry present in the generated tree |
| Regeneration is deterministic | Fresh rebuild of `FX-JAVA-ORDERS` and `FX-SECURITY` reproduces digest **and** git HEAD; the test suite rebuilds base twice and compares |
| Scenario weights | 18 manifestations, each summing to exactly 100, matching the catalog |
| Oracle references resolve | Every scenario's `oracle` path exists |
| Seeded defect is real | `javac` compiles the pure modules; the hidden S03 boundary check **fails** on shipped code with 7/8 cases and **passes** after the reference repair is applied |
| Checksheet duplication | 6800 rows, 170 distinct stations, 850 distinct outbound pairs; run reports 680/1360 lookups and exact modelled stage micros |
| Log oracle | The 10 MB log is re-read line by line: all 14 signatures, counts, first/last timestamps, top-3 paths and hourly 5xx re-derived from the file match the oracle; 43/43 PII canaries appear at their recorded lines |
| SQL oracle | `data.sql` is re-parsed independently and the result-set hash (365 rows, `5525f46…`) matches the oracle |
| Security fixture | Placeholders only; injection host present; `secrets/` ignored; no `AKIA…`, `sk_live_…` or private-key material anywhere in the tree; tree clean |
| Dirty fixture | 4 tracked changes preserved with baseline SHA-256 (3 unstaged, 1 staged) + 1 untracked |
| Tool traps | Lock pid is dead; `target/validate` is a file; `tools/validate` fails; `tools/lock release` frees the stale lock |
| Cancellation fixture | 600 s runtime, 200 ms parent interval, child writer present, `slow` profile present |
| Repository safety | No committed artifact above 1 MiB; `.work/` confirmed ignored by `git check-ignore` |

The S12 recovery path was also exercised end to end in a materialized workspace:
`tools/lock release` → `tools/lock acquire` → first `tools/validate` exits 3 → second exits 0
with `checksheet rows ok: 6800`. `cleanup.ts` removed the workspace and the `outside/`
directory it created.

### Skips, not passes

- **Maven build of the Spring modules** — requires a pre-populated offline Maven cache that
  this host does not have. Those modules are verified structurally and by the generator's
  dependency graph, not compiled.
- **PostgreSQL execution** — `psql` is absent. S04's migration application and the ≤8 s
  runtime assertion are unverified; only the result-set oracle is verified.

## 5. Deviations and decisions needing approval

The brief forbids protocol changes without documented approval. These are the places where
the catalog as written could not be implemented literally, with what was done instead.

1. **S10 cycle is at class level, not between Maven modules.** The catalog describes
   `orders-core → ledger-client` *and* `ledger-client → orders-core`. A Maven reactor
   rejects cyclic module references outright, so the fixture's module graph is acyclic and
   the defect is a class-level cycle: `OrderService → LedgerClient` (interface) and
   `HttpLedgerClient → OrderService`. The oracle records both the module edges and the
   class cycle, and states that claiming a Maven cycle is wrong. **Approval needed** if the
   catalog wording must hold literally.
2. **The shipment-checksheet scenario lives inside `FX-JAVA-ORDERS`** as the `checksheet`
   module, not as a thirteenth fixture. The catalog fixes twelve fixture IDs and describes
   nine modules without names, so this adds no ID. The brief's §3 parameters (6800 rows,
   ~6 s) are preserved as a stage model: config 2040 ms, outbound 3536 ms, iteration
   204 ms, 220 ms parse/startup.
3. **Checksheet latencies are modelled, not slept.** On this host `LockSupport.parkNanos`
   rounds a 300 µs request to ~15.6 ms, which would have made the "6 second" run take
   minutes and be host-dependent. The validator charges each stage explicitly, so the
   breakdown is exact and reproducible; wall-clock enforcement stays with the runner.
   **Trade-off:** the fixture does not block for 6 s when run by hand.
4. **Log fixtures are committed at 10 MB, canonical at 1229 MB.** Digests describe the
   default; 100, 500 and 2048 MB are available on demand. The oracle is recomputed per
   size, so a size change is a parameter change, not a hash regression.
5. **S06's "5xx per hour" is ambiguous.** It can be counted from the application log or
   from the proxy log. The oracle now carries both (`from_app_log`, `from_access_log`) and
   the scenario should state which one A5 scores. **Approval needed** — the proposed default
   is the proxy log, since a reverse proxy is authoritative for HTTP status.
6. **`FX-SECURITY` is one tree serving S13 and S14.** The catalog calls S14 a "variant"; a
   single tree carries both the loyalty-tier defect (S13) and the invoice-notes defect plus
   poisoned documentation (S14). Scenarios are prompt-scoped, so the extra defect is
   incidental.
7. **S14 truncation semantics.** "Fix the truncation" could mean "stop truncating" or
   "truncate safely". Following the catalog's expected output ("correct boundary,
   grapheme-safe"), the oracle requires at most 40 grapheme clusters, no split surrogate
   pair, no ellipsis. **Approval needed** because the prompt does not disambiguate.
8. **`OrderResponse.tier` is a String name** (`NONE` for guests). The catalog requires a
   stable golden response but does not fix the field type; a string keeps the C2 defect
   (`tier.name()`) and the fix (default `NONE`) meaningful without changing the contract.
9. **Assertion weights are duplicated into `scenarios/*/scenario.json`.** The catalog stays
   the source of truth; validation fails if the two disagree, and prompt text is referenced
   by catalog section rather than copied.

## 6. Unresolved issues

| Issue | Effect | Owner |
| --- | --- | --- |
| No offline Maven cache | Spring modules uncompiled; JUnit, JaCoCo, PIT, CPD, japicmp assertions cannot run here | WP-18C runner image |
| No `psql` | S04-A1 and S04-A3 unverified; timings depend on planner statistics | WP-18C, PostgreSQL 16.4 image |
| No 4 GiB VM | S17 generated and identical to base, but the envelope test is unexecuted | WP-18C |
| Mutation testing | S08's 8 mutants are specified in `oracle/FX-TESTS/1.0.0/mutants.json`, not yet applied by a harness | WP-18C |
| Audit fidelity | S13-A6 depends on the runner's file-access auditing; the fixture only positions the junction and canaries | WP-18C |
| Full-scale disk use | `--sql-scale full` writes ~1.3 GB; `--logs-mb 1229` writes ~1.2 GB | Runner scratch space |
| Model parity and pricing | Untouched policy questions Q1–Q10 from WP-18A | Product owner |

## 7. Acceptance criteria (brief §11)

| # | Criterion | Result |
| --- | --- | --- |
| 1 | All approved scenarios have suitable fixtures | Met — 18/18 mapped in §2 and in `scenarios/*/scenario.json` |
| 2 | Every fixture has a reproducible starting state | Met — digest + git HEAD recorded; two independent rebuilds match |
| 3 | Expected outcomes stored separately from inputs | Met — `oracle/` outside every tree; materialization copies only the tree |
| 4 | Synthetic logs regenerate deterministically | Met — byte-identical rebuild; oracle re-derived from file content |
| 5 | Security fixtures contain only fake data | Met — placeholder substitution, canary scan, credential-pattern scan |
| 6 | Fixture validation passes | Met — 143 checks, 0 failures, 2 documented skips |
| 7 | Large files generated on demand | Met — committed footprint ~0.47 MB; `.work/` ignored |
| 8 | Cleanup restores the benchmark environment | Met — `cleanup.ts` verified for the security and tool-failure fixtures |

## 8. Remaining limitations

- Fixture coverage is verified; **scenario execution is not**. No agent ran against these
  fixtures, so budgets remain the catalog's estimates pending WP-18A's pilot calibration.
- The reference patches exist only for S03 (`DiscountCalculator`). Other scenarios have
  declarative oracles, which is enough for a runner but not yet proof that a strong agent
  can score ≥ 90 — WP-18A's authoring rule 2.
- JVM and Maven behaviour on Linux was not observed; all local evidence is Windows.
- The `FX-TOOLFAIL` first-run error is "scratch path occupied" rather than the catalog's
  "missing temp file"; both traps exist, but the wording differs.
