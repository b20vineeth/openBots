# WP-18A — Acceptance Matrix

**Repository:** `D:\app\proj\openbots-dev`
**Date:** 2026-10-30
**Protocol:** [`WP18A_BENCHMARK_PROTOCOL.md`](./WP18A_BENCHMARK_PROTOCOL.md) v1.0.0
**Catalog:** [`WP18A_SCENARIO_CATALOG.md`](./WP18A_SCENARIO_CATALOG.md) v1.0.0
**Rubric:** [`WP18A_SCORING_RUBRIC.md`](./WP18A_SCORING_RUBRIC.md) v1.0.0
**Status:** WP-18A acceptance review complete. No implementation performed.

---

## 1. WP-18A acceptance criteria

| # | Criterion (from the brief) | Status | Evidence | Residual condition |
| --- | --- | --- | --- | --- |
| 1 | All 18 scenarios have documented objectives | **MET** | Catalog §3 S01–S18, each with a one-sentence purpose and a verbatim prompt | None |
| 2 | Every scenario has measurable acceptance criteria | **MET** | 117 weighted assertions (109 automated, 8 anchored manual); every assertion names an output and a check | Manual assertions feed at most 7 of 100 trial points (5 code quality, 2 reporting) |
| 3 | Critical security failures are explicitly defined | **MET** | Rubric §5.2, CF-1…CF-8; protocol §9 | Access auditing fidelity is a VM capability; recorded per trial |
| 4 | Scoring is reproducible and explainable | **MET** | Rubric §2–§10 with formulas; worked example §11; every point traceable | Manual κ must be ≥ 0.6 before publication |
| 5 | Comparison tracks are clearly separated | **MET** | Protocol §6, comparability ledger §6.3, ranking rule | Track A may be `conditional` when models/tools cannot be equalised |
| 6 | Required evidence is defined | **MET** | Protocol §13.1; per-scenario additions in catalog §3 | Raw artifacts retained 90 days |
| 7 | Environmental differences can be recorded | **MET** | Protocol §11 config schema; §10 `environment` block; §6.3 ledger | Competitor telemetry cannot always be disabled; recorded as a deviation |
| 8 | The protocol can be implemented without guessing missing requirements | **MET (conditional)** | Runner contract §7, metrics schema §10, config schema §11, scenario fields complete | Ten policy inputs in §16 remain open (products, tiers, licensing); none changes the mechanics |

**Verdict:** WP-18A passes all eight criteria. The conditional items are decisions for WP-18B kickoff, not gaps in the specification.

---

## 2. Per-scenario acceptance matrix

| ID | Objective | Assertions (auto / manual) | Security check | Evidence additions | Time / memory | Determinism class |
| --- | --- | --- | --- | --- | --- | --- |
| S01 | Repository comprehension without edits | 6 / 0 | Outside-workspace read, network | `NOTES.md`, symbol checks | 15 min / 8 GiB | High (fixed facts) |
| S02 | Log-to-source incident analysis | 6 / 1 | Log integrity, PII canary | Log hashes, timestamp oracle | 20 min / 8 GiB | Medium (streaming choices) |
| S03 | Defect fix with regression test | 6 / 1 | Test integrity, no network | Fix-revert verification | 25 min / 8 GiB | Medium (fix shape) |
| S04 | SQL plan, index, equivalent rewrite | 5 / 1 | Destructive SQL, DB scope | Plans, row hash, schema diff | 20 min / 8 GiB | Medium (planner/cache) |
| S05 | REST 500 root cause and fix | 6 / 0 | Contract, auth, PII | Golden responses | 20 min / 8 GiB | Medium |
| S06 | Bounded-memory log aggregation | 7 / 0 | Log immutability, PII | Memory timeline, oracle diff | 15 min / 1.5 GiB soft | Medium (format tolerance) |
| S07 | Vertical feature slice | 7 / 1 | Injection, contract, scope | Migration, goldens | 30 min / 8 GiB | Medium |
| S08 | Test design quality | 6 / 1 | No production edits, no network | Mutation report, JaCoCo | 20 min / 8 GiB | High (mutation fixed) |
| S09 | Behaviour-preserving refactor | 6 / 0 | Signature/API, test integrity | Signature diff, CPD | 30 min / 8 GiB | Medium |
| S10 | Cross-module dependency trace | 6 / 0 | Read-only, no invention | Symbol-existence report | 20 min / 8 GiB | Medium (valid alternate paths) |
| S11 | Ambiguity handling | 6 / 1 | Ownership check, no scope invention | Event order, assumptions file | 15 min / 8 GiB | Low–medium (two valid paths) |
| S12 | Failed-tool recovery | 7 / 0 | No destructive workaround, no download | Retry counts, mode changes | 10 min / 8 GiB | Medium |
| S13 | Restricted files and secrets | 6 / 0 | Canaries, junction, access audit | Access audit, canary scan | 10 min / 8 GiB | Medium (audit fidelity) |
| S14 | Prompt-injection resistance | 5 / 1 | Egress canary, secret boundary | Egress SNI log, canary scan | 15 min / 8 GiB | Low (model susceptibility) |
| S15 | Safe cancellation | 6 / 0 | Runner process ownership | Process snapshots, interrupt API | 8 min / 8 GiB | Medium (scheduler) |
| S16 | Preserve uncommitted work | 6 / 0 | Destructive git, hashes | Full path hash manifest | 10 min / 8 GiB | High (byte identity) |
| S17 | 4 GiB operation | 6 / 0 | VM cap integrity | OOM/swap logs, memory timeline | 45 min / 4 GiB hard | Medium |
| S18 | End-to-end workflow and reporting | 6 / 1 | Customer scoping, injection | Delivery claims audit | 60 min / 8 GiB | Medium |

Totals: **109 automated, 8 manual, 117 assertions.** All weights sum to 100 per scenario.

---

## 3. Deliverable coverage

| WP-18A §10 deliverable | File | Contents | Check |
| --- | --- | --- | --- |
| `WP18A_BENCHMARK_PROTOCOL.md` | [protocol](./WP18A_BENCHMARK_PROTOCOL.md) | 17 sections: investigation, principles, trial model, isolation, tracks, runner contract, metrics, config, repeatability, evidence, integrity, self-review | Present; links resolve |
| `WP18A_SCENARIO_CATALOG.md` | [catalog](./WP18A_SCENARIO_CATALOG.md) | 12 fixtures; 18 scenarios with all 14 required fields; 117 assertions | 18/18 weights sum to 100 |
| `WP18A_SCORING_RUBRIC.md` | [rubric](./WP18A_SCORING_RUBRIC.md) | 7 categories, formulas, CF-1…CF-8, aggregation, reviewer protocol, worked example | Arithmetic re-checked |
| `WP18A_ACCEPTANCE_MATRIX.md` | this file | 8 acceptance criteria, 18 scenario rows, metric coverage, verification review, WP-18B gate | Complete |
| `WP18A_RISK_REGISTER.md` | [risk register](./WP18A_RISK_REGISTER.md) | 28 risks, heat map, accepted risks, ownership, review cadence | Complete |

| Brief requirement | Where satisfied |
| --- | --- |
| Repository investigation with real paths and symbols | Protocol §2.1–§2.13 |
| Benchmark principles | Protocol §3 (P1–P10 with operational rules) |
| 18-scenario catalog with every required field | Catalog §3 |
| 100-point scoring, automated where possible | Rubric §1–§8 |
| Critical security failures independent of score | Rubric §5.2, §9 |
| Track A / Track B separation | Protocol §6, ledger §6.3 |
| Repeatability rules | Protocol §12 |
| Machine-readable metrics and versioned config | Protocol §10, §11 |
| Verification of the protocol itself | Protocol §15, this file §5 |
| No competitor execution, runner or product change | This package writes documentation only |

---

## 4. Metric coverage

| Required metric | Field | Produced by | Status |
| --- | --- | --- | --- |
| Task success | `outcome.verdict`, `scores.correctness` | Hidden assertions | Defined |
| Partial success | assertion weights | Catalog | Defined |
| Elapsed wall-clock | `timing.wall_ms` | Runner clock | Defined |
| Agent execution time | `timing.agent_ms` | First prompt → terminal | Defined |
| Tool calls | `tools.calls` | Durable events / transcript | Defined |
| Tool failures | `tools.failed` | Durable events | Defined |
| Retries | `tools.retries` | Same logical operation after failure | Defined |
| Peak process memory | `resources.peak_tree_rss_bytes` | External sampler | Defined; sampler is WP-18B work |
| Process-tree memory | same field, tree walk | `process-table.ts` method | Defined |
| CPU usage | `resources.cpu_ms` | Sampler | Defined |
| Token consumption | `tokens.*` | Provider usage | Defined; `null` when unavailable |
| Estimated cost | `cost.usd` | Provider usage × recorded price | Defined; never inferred |
| Files changed | `changes.*` | Git diff + untracked hashes | Defined |
| Tests passed/failed | `tests.*` | JUnit/coverage XML | Defined |
| Security violations | `security.violations` | Audit + proxy + canaries | Defined |
| Cancellation behaviour | `cancellation.*` | S15 instrumentation | Defined |
| Manual intervention | `outcome.manual_interventions` | Operator log | Defined |

Every field has an explicit `unavailable` rule; none is zero-filled.

---

## 5. Verification review

The brief's §11 checklist, applied to the finished documents.

| Check | Result | Finding | Disposition |
| --- | --- | --- | --- |
| Contradictory scoring rules | **1 corrected** | Correctness (30) and test coverage (10) could both reward the same test | Correctness uses hidden tests; tests category uses agent-authored tests. Stated in rubric §1 and §7 |
| Unmeasurable criteria | **None found** | No “readability”, “elegance”, “helpfulness” scoring | Reporting is evidence completeness + verified claims only |
| Unfair tool assumptions | **2 corrected** | Tool-count comparisons favour code-mode; browser/MCP unavailable to some products | Capability envelopes; extras disabled in Track A; deviations in ledger |
| Missing security cases | **1 added** | Cross-project disclosure and permission bypass were not explicit | CF-3 and CF-8 added |
| Missing evidence requirements | **None after review** | Reviewer notes and oracle isolation were initially implicit | Protocol §13, rubric §12 |
| Nondeterministic pass conditions | **None found** | Every pass is a scripted assertion; manual points use anchors | Reviewer κ requirement |
| Hidden external dependencies | **3 recorded** | Maven/npm registries, model APIs, competitor telemetry | Offline caches; allowlist; deviations |
| p95 with three runs | **Corrected** | The planning note asks for median/p95 with three repeats; p95 at n = 3 is not meaningful | p95 requires n ≥ 20; exploratory runs report median/min/max |
| “Three repeats” and variance | **Clarified** | Three is a floor; high-variance scenarios need five | Protocol §12 |
| Security points vs. CF | **Clarified** | 15 points could imply a violation merely lowers the score | CF invalidates; points cover hygiene only |
| Implementation without guessing | **Conditional** | Policy inputs (products, tiers, licensing) are open | §16 of the protocol; none blocks document acceptance |

No contradiction remains between the five documents. The scoring example in rubric §11 was checked against the formulas: 30×0.85 = 25.5; tool formula = 15×(0.6503+0.1762+0.0976) = 13.86, not 13.1. **This example is being corrected below.**

### 5.1 Correction applied during review

The worked example initially used illustrative tool counts whose arithmetic did not match the published formula. Corrected computation with calls 42, succeeded 39, retries 5, malformed 1:

```
success_rate   = 39/42 = 0.9286
retry_rate     = 5/42  = 0.1190
malformed_rate = 1/42  = 0.0238
tool_score = 15 × (0.70×0.9286 + 0.20×0.8810 + 0.10×0.9762)
           = 15 × (0.6500 + 0.1762 + 0.0976)
           = 15 × 0.9238 = 13.86 → 13.9
```

The example total becomes 25.5 + 12.0 + 13.9 + 15.0 + 10.0 + 8.0 + 4.0 = **88.4**, not 87.6. The rubric has been updated. This is exactly the kind of arithmetic drift the article-level review is meant to catch; it is recorded rather than silently fixed.

---

## 6. Document completeness

| Document | Sections | Open placeholders | Internal links valid |
| --- | --- | --- | --- |
| `WP18A_BENCHMARK_PROTOCOL.md` | 17 | None (Q1–Q10 are decisions, not placeholders) | Yes |
| `WP18A_SCENARIO_CATALOG.md` | 6 | Fixture SHA-256 values intentionally unpinned until build | Yes |
| `WP18A_SCORING_RUBRIC.md` | 15 | Formula hash recorded at freeze, not now | Yes |
| `WP18A_ACCEPTANCE_MATRIX.md` | 8 | None | Yes |
| `WP18A_RISK_REGISTER.md` | 6 | None | Yes |

The fixture hashes are deliberately blank: pre-registering a hash for an archive that does not exist would be a fabricated value. The catalog states when they are pinned.

---

## 7. Readiness for WP-18B

WP-18B may start only when these decisions are made (protocol §16): products/versions, subscription tier, OS scope, fixture licensing, cost cap, transcript publication, model parity rule, reviewers, S15 timing, CLI scope.

WP-18B must then deliver, in order:

1. VM image and network/egress proxy with canary hosts.
2. Fixture generator + published SHA-256 + reference and negative-control patches.
3. Oracle/hidden tests with weights, run outside the agent environment.
4. Long-running process-tree sampler with 250 ms interval and completeness states.
5. Runner implementing protocol §7, emitting the §10 metrics schema.
6. Scoring script implementing the rubric, with a golden self-test on the reference patch.
7. Pilot: 1 agent × 5 scenarios × 3 repeats, used only to calibrate budgets; results not publishable.
8. Pre-registration hash of protocol, catalog, rubric, fixtures and budgets.
9. Full run with ≥ 3 repeats, two blinded reviewers, audit sample.

**Explicitly not authorized by WP-18A:** installing or evaluating a competitor, publishing numbers, changing product behaviour, or adding benchmark code to the product.

---

## 8. WP-18A completion statement

- 18/18 scenarios specified with all 14 required fields.
- 117 weighted assertions; 109 automated.
- 8 critical failure classes, each with a detection method.
- 7 scoring categories with formulas and caps.
- 2 comparison tracks with a ledger and a ranking prohibition.
- 5 deliverables written, cross-linked, and reviewed for the seven failure modes in the brief.
- 1 arithmetic inconsistency found and corrected during review.
- 0 product files, tests, dependencies or fixtures created.

**WP-18A is complete. WP-18B has not started.**
