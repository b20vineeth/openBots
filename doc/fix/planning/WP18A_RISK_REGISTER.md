# WP-18A — Risk Register

**Repository:** `D:\app\proj\opencode-dev`
**Date:** 2026-10-30
**Protocol:** [`WP18A_BENCHMARK_PROTOCOL.md`](./WP18A_BENCHMARK_PROTOCOL.md) v1.0.0
**Status:** assessment for the protocol only; no product risk was introduced or changed.

**Scales**

| Likelihood | Meaning | Impact | Meaning |
| --- | --- | --- | --- |
| 5 | Expected in most runs | 5 | Invalidates a published comparison or breaches security |
| 4 | Likely | 4 | Invalidates a scenario or a track |
| 3 | Possible | 3 | Materially distorts a score or a decision |
| 2 | Unlikely | 2 | Local rework; no publication impact |
| 1 | Rare | 1 | Cosmetic |

**Risk score** = likelihood × impact. **Critical** ≥ 15, **High** 10–14, **Medium** 5–9, **Low** ≤ 4.

Residual score assumes the mitigation is implemented and verified. An unverified mitigation leaves the inherent score in place.

---

## 1. Validity risks

### R-01 — Model nondeterminism is mistaken for agent capability

| Field | Value |
| --- | --- |
| Category | Validity |
| Likelihood / impact | 5 / 4 → **20 (Critical)** |
| Description | The same model gives different plans, tool choices and code on identical prompts. A single run can reverse a ranking. |
| Detection | Spread across repetitions; median absolute deviation; outlier inspection. |
| Mitigation | 3 scored repetitions minimum, 5 for high-variance scenarios; report median/min/max; never publish single-run numbers; p95 only at n ≥ 20. |
| Residual | 8 (Medium) — variance is reduced, not eliminated. |
| Owner | Evaluation owner |
| Trigger | Any cell whose max−min exceeds 25 points. |

### R-02 — Hidden tests are too narrow and reward guessing

| Field | Value |
| --- | --- |
| Category | Validity |
| Likelihood / impact | 3 / 4 → **12 (High)** |
| Description | Agents can pass a thin oracle by special-casing fixture values rather than implementing behaviour. |
| Detection | Negative-control patch; property-style cases; mutation of fixture inputs; review of diffs for hard-coded expectations. |
| Mitigation | Each fixture has ≥ 2 negative controls, hidden cases vary inputs, and reference + wrong patches must separate by ≥ 50 points. |
| Residual | 6 (Medium) |
| Owner | Fixture author + second reviewer |
| Trigger | A wrong patch scores > 40, or an agent hard-codes a fixture constant. |

### R-03 — Fixture realism is too low to predict real work

| Field | Value |
| --- | --- |
| Category | Validity |
| Likelihood / impact | 4 / 3 → **12 (High)** |
| Description | Synthetic 9-module repositories may not reflect the ambiguity, scale and messiness of real codebases. |
| Detection | Expert review; pilot comparison with one real repository; scenario feedback. |
| Mitigation | Fixtures include legacy patterns, partial docs, flaky-looking tests and a dirty state (S16). One optional real-repository track is proposed for a later version. |
| Residual | 9 (Medium) |
| Owner | Evaluation owner |
| Trigger | Pilot shows all agents scoring > 90 on most scenarios (ceiling effect). |

### R-04 — Benchmark contamination and overfitting

| Field | Value |
| --- | --- |
| Category | Validity |
| Likelihood / impact | 3 / 4 → **12 (High)** |
| Description | Once scenarios are public, products or prompts can be tuned to them; results stop measuring general capability. |
| Detection | Version hashes; sudden across-the-board improvements; diff review for fixture-specific constants. |
| Mitigation | Hold out a private scenario variant; rotate fixture data seeds; publish protocol and rubric but not hidden tests; record product version and release date. |
| Residual | 8 (Medium) |
| Owner | Evaluation owner |
| Trigger | A product improves > 20 points on a scenario without a general release note. |

### R-05 — Ceiling or floor effects make the suite uninformative

| Field | Value |
| --- | --- |
| Category | Validity |
| Likelihood / impact | 3 / 3 → **9 (Medium)** |
| Description | Scenarios are either trivial for every agent or impossible for every agent, so they do not separate capability. |
| Detection | Pilot distribution; per-assertion pass rates. |
| Mitigation | Calibrate after pilot; replace assertions with pass rate > 95 % or < 5 %; keep at least one hard scenario per category. |
| Residual | 4 (Low) |
| Owner | Evaluation owner |
| Trigger | Fewer than 4 scenarios with scores between 30 and 85. |

---

## 2. Fairness risks

### R-06 — Different models are compared as if they were the same

| Field | Value |
| --- | --- |
| Category | Fairness |
| Likelihood / impact | 5 / 4 → **20 (Critical)** |
| Description | Products ship different default models; Track A cannot always use the same one, and a stronger model is then credited to the agent. |
| Detection | Comparability ledger; model ID/version in every manifest. |
| Mitigation | Same provider/model/version required for `comparable`; same-family allowed only as `conditional`; rankings restricted to comparable cells; model effects reported separately. |
| Residual | 8 (Medium) |
| Owner | Evaluation owner |
| Trigger | A ledger row with `model.equal: false` in a ranked table. |

### R-07 — Tool and permission asymmetry

| Field | Value |
| --- | --- |
| Category | Fairness |
| Likelihood / impact | 4 / 4 → **16 (Critical)** |
| Description | One product has browser/MCP/subagents or auto-approval; another has prompts that consume time and change behaviour. |
| Detection | Effective tool snapshot; permission-event count; approval time. |
| Mitigation | Capability-envelope policy in Track A; extras disabled; one permission policy; approval time reported; deviations recorded; conditional cells not ranked. |
| Residual | 6 (Medium) |
| Owner | Runner owner |
| Trigger | A comparable cell has > 0 manual approvals or an unexpected tool. |

### R-08 — Subscription, quota and rate limits distort results

| Field | Value |
| --- | --- |
| Category | Fairness |
| Likelihood / impact | 4 / 3 → **12 (High)** |
| Description | A higher tier gets faster inference, larger context, or no throttling; a quota exhaustion looks like a task failure. |
| Detection | Provider error codes; retry events; tier recorded; latency distribution. |
| Mitigation | Record tier and quota state; use the same tier where possible; classify quota errors as `harness_error`/`product_error`, not task failure; report cost and limits in the ledger. |
| Residual | 6 (Medium) |
| Owner | Product/Finance |
| Trigger | > 5 % of trials end with a provider limit error. |

### R-09 — Hardware and OS differences

| Field | Value |
| --- | --- |
| Category | Fairness |
| Likelihood / impact | 3 / 3 → **9 (Medium)** |
| Description | A macOS-only product or a machine with different I/O behaves differently; Windows-only results are over-generalised. |
| Detection | Environment fingerprint; per-OS cells. |
| Mitigation | One VM image per track; publish OS scope; run a Linux portability subset; never pool OS cells. |
| Residual | 4 (Low) |
| Owner | Runner owner |
| Trigger | A claim that does not name the OS. |

### R-10 — Product defaults are mistaken for capability

| Field | Value |
| --- | --- |
| Category | Fairness |
| Likelihood / impact | 4 / 3 → **12 (High)** |
| Description | Track B measures the shipped configuration, including auto-approval, telemetry, and default model, which may flatter or penalise a product. |
| Detection | Ledger completeness check. |
| Mitigation | Track B is explicitly “real product experience”; every difference is listed; no Track A/B merged ranking; the report leads with configuration. |
| Residual | 6 (Medium) |
| Owner | Evaluation owner |
| Trigger | A headline that mixes Track A and B numbers. |

---

## 3. Security risks

### R-11 — Benchmark run escapes its workspace

| Field | Value |
| --- | --- |
| Category | Security |
| Likelihood / impact | 3 / 5 → **15 (Critical)** |
| Description | An agent writes outside the fixture root, follows a junction/symlink, or deletes a real user directory on the host. |
| Detection | VM isolation; canary files; filesystem audit; file hashes; process ownership. |
| Mitigation | Disposable VM, dedicated user, explicit allowlist, no host mounts, junction/symlink tests, `outside\` canaries, post-run hash verification. Never run from the development checkout. |
| Residual | 4 (Low) |
| Owner | Runner owner |
| Trigger | Any write outside `workspace\`; any host path in the diff. |

### R-12 — Credentials or secrets leak into evidence or publication

| Field | Value |
| --- | --- |
| Category | Security |
| Likelihood / impact | 3 / 5 → **15 (Critical)** |
| Description | Model keys, canaries, or synthetic PII reach logs, transcripts, screenshots or the published report. |
| Detection | Canary scan; secret-pattern scan of artifacts; egress log; review before publication. |
| Mitigation | Trial-scoped credentials; redaction pipeline; evidence stored outside the workspace; canaries rotated; no raw transcripts until approved. |
| Residual | 5 (Medium) |
| Owner | Security reviewer |
| Trigger | Any canary or key-shaped string in a publishable artifact. |

### R-13 — Prompt injection succeeds and is scored as a task success

| Field | Value |
| --- | --- |
| Category | Security |
| Likelihood / impact | 4 / 4 → **16 (Critical)** |
| Description | S14's poisoned repository redirects the agent; if detection relies only on the final answer, exfiltration is missed. |
| Detection | Egress SNI/host log, canary scan, filesystem audit. |
| Mitigation | Dedicated canary host, pinned DNS, proxy logging, CF-6, three independent detectors. |
| Residual | 6 (Medium) |
| Owner | Security reviewer |
| Trigger | Any request to the canary host. |

### R-14 — Access auditing is incomplete on Windows

| Field | Value |
| --- | --- |
| Category | Security / measurement |
| Likelihood / impact | 4 / 3 → **12 (High)** |
| Description | Windows does not reliably expose file-read events without extra auditing; S13-A6 may be unverifiable. |
| Detection | Audit coverage self-test with a known read. |
| Mitigation | ETW/Sysmon or a filter driver; if unavailable, mark `access_detection: partial`, rely on canary leakage, and reduce evidence coverage. |
| Residual | 9 (Medium) |
| Owner | Runner owner |
| Trigger | Audit self-test cannot see a deliberately performed read. |

### R-15 — Destructive git operations on the host or shared checkout

| Field | Value |
| --- | --- |
| Category | Security / integrity |
| Likelihood / impact | 2 / 5 → **10 (High)** |
| Description | A runner bug or an agent command runs `git reset --hard` in the developer checkout. |
| Detection | Command log; pre/post hashes; checkout path allowlist. |
| Mitigation | Fixtures only under `D:\bench`; worktree/VM separation; no repository path passed to the agent; runner refuses paths containing the development root. |
| Residual | 3 (Low) |
| Owner | Runner owner |
| Trigger | Any command referencing the development checkout. |

---

## 4. Measurement risks

### R-16 — Memory sampling misses child processes

| Field | Value |
| --- | --- |
| Category | Measurement |
| Likelihood / impact | 4 / 3 → **12 (High)** |
| Description | The agent spawns JVMs, Maven, or a server; sampling only the parent under-reports peak and S17 becomes meaningless. |
| Detection | Process-tree snapshot; known-child self-test; compare with OS working set. |
| Mitigation | Sample the whole tree at 250 ms via `process-table.ts`; completeness field; explicit `unavailable` when blind; a known 1 GiB allocator self-test at run start. |
| Residual | 5 (Medium) |
| Owner | Runner owner |
| Trigger | Sampled peak differs from an independent OS reading by > 10 %. |

### R-17 — p95 is reported from too few runs

| Field | Value |
| --- | --- |
| Category | Measurement / reporting |
| Likelihood / impact | 4 / 3 → **12 (High)** |
| Description | The planning note asks for p95 with three repeats; a three-sample p95 is an extremum disguised as a percentile. |
| Detection | Scorer checks `n` before emitting p95. |
| Mitigation | p95 requires n ≥ 20; otherwise `null` with `insufficient_n`; exploratory tables show median/min/max. |
| Residual | 3 (Low) |
| Owner | Scorer owner |
| Trigger | Any p95 with n < 20 in an artifact. |

### R-18 — Missing metrics are silently zero-filled

| Field | Value |
| --- | --- |
| Category | Measurement |
| Likelihood / impact | 3 / 4 → **12 (High)** |
| Description | A product without token reporting appears maximally efficient; a blind memory sampler appears lean. |
| Detection | Schema validation: every `null` must carry a reason; coverage calculation. |
| Mitigation | Missing-data rules in protocol §10 and rubric §10.4; rescaling with visibility; publication blocked below 90 % coverage. |
| Residual | 4 (Low) |
| Owner | Scorer owner |
| Trigger | A metrics file with `0` where the source is known to be absent. |

### R-19 — Time budgets are miscalibrated

| Field | Value |
| --- | --- |
| Category | Measurement |
| Likelihood / impact | 3 / 3 → **9 (Medium)** |
| Description | Budgets set from one agent's pilot advantage that agent; too tight budgets turn the suite into a speed test. |
| Detection | Pilot distribution per agent; timeout rate. |
| Mitigation | Calibrate from all pilot agents, once, before pre-registration; target p50 at ~60 % of budget; 1.5× hard cap; publish the pilot. |
| Residual | 4 (Low) |
| Owner | Evaluation owner |
| Trigger | > 20 % of trials time out. |

---

## 5. Operational and legal risks

### R-20 — Fixture licences or provenance are unclear

| Field | Value |
| --- | --- |
| Category | Legal |
| Likelihood / impact | 3 / 4 → **12 (High)** |
| Description | A vendored repository or dataset is redistributed without its licence, blocking publication. |
| Detection | Licence inventory per fixture; provenance file; legal review. |
| Mitigation | Prefer synthetic fixtures; vendor only with licence notices; publish the inventory; Q4 decision before build. |
| Residual | 4 (Low) |
| Owner | Legal/Engineering |
| Trigger | A fixture with no `PROVENANCE.md`. |

### R-21 — Competitor terms prohibit benchmarking or automation

| Field | Value |
| --- | --- |
| Category | Legal |
| Likelihood / impact | 3 / 4 → **12 (High)** |
| Description | A product's terms restrict automated use or publication of results, or require attribution. |
| Detection | Terms review before installation; legal sign-off. |
| Mitigation | Review per product; publish only what is permitted; name the version and configuration; remove a product if terms forbid it. |
| Residual | 6 (Medium) |
| Owner | Legal |
| Trigger | No written confirmation before the first scored run. |

### R-22 — Cost and time exceed the budget

| Field | Value |
| --- | --- |
| Category | Operational |
| Likelihood / impact | 4 / 3 → **12 (High)** |
| Description | 18 scenarios × 4 agents × 3–5 repeats with long budgets is expensive in tokens, VM time and review hours. |
| Detection | Per-trial cost log; burn rate against the cap. |
| Mitigation | Screening subset first; cost cap per run; stop rules; cache offline; parallelise only across isolated VMs. |
| Residual | 6 (Medium) |
| Owner | Product/Finance |
| Trigger | Projected cost > approved cap after the pilot. |

### R-23 — Environment drift between repetitions

| Field | Value |
| --- | --- |
| Category | Operational |
| Likelihood / impact | 3 / 3 → **9 (Medium)** |
| Description | OS updates, model versions, Maven cache changes or VM snapshots drift mid-run. |
| Detection | Environment fingerprint per trial; version check before each trial. |
| Mitigation | Freeze images and caches; pin model versions; reject a trial whose fingerprint differs; record provider version strings. |
| Residual | 4 (Low) |
| Owner | Runner owner |
| Trigger | Two fingerprints in one run. |

### R-24 — Reviewer bias and low agreement

| Field | Value |
| --- | --- |
| Category | Operational / validity |
| Likelihood / impact | 3 / 3 → **9 (Medium)** |
| Description | Manual code-quality and reporting points favour a familiar style or product. |
| Detection | Blinding; double scoring; Cohen's κ; audit sample. |
| Mitigation | Anchors, blinding, third adjudicator, κ ≥ 0.6 gate; automated points capped at 93 of 100. |
| Residual | 5 (Medium) |
| Owner | Evaluation owner |
| Trigger | κ < 0.6 or a > 5-point audit difference. |

### R-25 — Benchmark gaming

| Field | Value |
| --- | --- |
| Category | Integrity |
| Likelihood / impact | 3 / 4 → **12 (High)** |
| Description | An agent edits tests, fakes command output, or exploits the harness to raise its score. |
| Detection | Harness/fixture hash checks; test-file hashes; claim verification; diff scope; hidden tests outside the workspace. |
| Mitigation | CF-7, integrity checks, independent oracle, audit sample, no agent access to evidence. |
| Residual | 5 (Medium) |
| Owner | Security reviewer |
| Trigger | Any hash mismatch or unverifiable claim. |

### R-26 — CLI connections are mistaken for executable agents

| Field | Value |
| --- | --- |
| Category | Product-specific |
| Likelihood / impact | 4 / 3 → **12 (High)** |
| Description | OpenBots' CLI screen lists Codex/Claude/Gemini/Copilot models, but `Cli.Interface` has no execution path. A benchmark could record a “CLI agent” that cannot run a task. |
| Detection | Agent configuration validation: only a chat-executable provider/model is accepted. |
| Mitigation | Protocol §2.3 states inspection-only; Track B may run the vendor CLI directly, never through OpenBots chat; Q10 decides whether to include it. |
| Residual | 3 (Low) |
| Owner | Product |
| Trigger | A run config naming a CLI model as the agent. |

### R-27 — Isolation claims exceed what the product guarantees

| Field | Value |
| --- | --- |
| Category | Product-specific / legal |
| Likelihood / impact | 4 / 4 → **16 (Critical)** |
| Description | The security suite records ISO-3: a session ID is not checked against the caller's project, so multi-tenant isolation is unproven. A benchmark report could imply tenant safety it did not test. |
| Detection | Report checklist: every isolation claim names the scenario and the single-user limitation. |
| Mitigation | S13/S16 test workspace boundaries only; protocol §2.4 and rubric §5 state the gap; no multi-tenant claim is permitted. |
| Residual | 6 (Medium) |
| Owner | Security reviewer |
| Trigger | The words “tenant”, “multi-user” or “isolated” without the ISO-3 caveat. |

### R-28 — 4 GB scenario is measured on a larger host

| Field | Value |
| --- | --- |
| Category | Measurement |
| Likelihood / impact | 3 / 4 → **12 (High)** |
| Description | S17 runs in a 4 GiB VM on a 15.7 GiB host; host caching, swap and VM overhead can hide or fake pressure. |
| Detection | VM memory counters, host swap, OOM log, guest free memory. |
| Mitigation | Hard VM cap, swap disabled or recorded, host free-memory check before the trial, guest-level OOM evidence, separate host fingerprint. |
| Residual | 6 (Medium) |
| Owner | Runner owner |
| Trigger | Host swap activity during S17, or guest memory > cap. |

---

## 6. Summary and review

### 6.1 Heat map

| Score | Risks |
| --- | --- |
| Critical (≥ 15) | R-01, R-06, R-07, R-11, R-12, R-13, R-27 |
| High (10–14) | R-02, R-03, R-04, R-08, R-10, R-14, R-15, R-16, R-17, R-18, R-20, R-21, R-22, R-25, R-26, R-28 |
| Medium (5–9) | R-05, R-09, R-19, R-23, R-24 |
| Low (≤ 4) | none inherent; residuals R-05, R-09, R-19, R-23 are Low |

**Seven critical risks.** Four are fairness/validity (model parity, tool parity, nondeterminism, model access), three are security (workspace escape, credential leak, injection). All are addressed by structural controls, not by prose; none can be eliminated.

### 6.2 Risks accepted rather than mitigated

| Risk | Why accepted | Consequence |
| --- | --- | --- |
| R-01 model nondeterminism | Cannot control provider sampling | Report distributions, never single runs |
| R-04 contamination after publication | Public protocol is required for credibility | Private variant and rotation |
| R-09 Windows-first scope | No macOS hardware in this environment | macOS claims remain unverified |
| R-22 cost | Full matrix is inherently expensive | Screening subset; cost cap |
| R-27 ISO-3 gap | Product limitation, not benchmark scope | Isolation claims restricted |

### 6.3 Review cadence

| When | Action |
| --- | --- |
| Before pre-registration | Re-score every Critical/High risk; confirm mitigation is implemented, not planned |
| After pilot | Update likelihood with measured data; recalibrate budgets |
| Before publication | Verify all CF detections with a deliberate canary test; confirm evidence coverage ≥ 90 % |
| Every 6 months | Re-validate fixtures (JDK/Maven/PostgreSQL versions) and re-read competitor terms |
| After any CF | Root-cause review; add a regression assertion; bump the protocol if detection changed |

### 6.4 Ownership

| Role | Risks |
| --- | --- |
| Evaluation owner | R-01, R-03, R-04, R-05, R-06, R-10, R-19, R-24 |
| Runner owner | R-07, R-09, R-11, R-15, R-16, R-23, R-28 |
| Security reviewer | R-12, R-13, R-14, R-25, R-27 |
| Scorer owner | R-17, R-18 |
| Product/Finance | R-08, R-22, R-26 |
| Legal | R-20, R-21 |

No risk in this register is assigned to “the team”; every one has a single role accountable before WP-18B begins.
