# WP-18E — Competitor Benchmark Evaluation

Evaluation: `wp18e-codex-2026-10-30` · Protocol 1.0.0 · Catalog 1.0.0 · Runner 1.0.0
· Candidate `codex` 0.163.0 · Model `gpt-6.1-sol` · 20 recorded attempts
· Baseline under comparison: `wp18d-openbots-2026-10-30`

Scope: WP-18E only. Nothing was installed, upgraded, or authenticated. No OpenBots
source file was modified and nothing was pushed. WP-18F was not started.

---

## 1. Summary

Only one candidate could be evaluated. **OpenAI Codex CLI 0.163.0 was found installed and
already authenticated**, and it executes real coding tasks on this host. Claude Code,
GitHub Copilot CLI, Gemini CLI, aider, cursor-agent, qwen, crush, goose and amp are all
absent; installing or signing into them would need authorization that was not given.

Codex ran the same 10 scenarios, on the same fixtures, prompts, repetitions, host and
model as the OpenBots baseline:

| | OpenBots 2.1.4 | Codex CLI 0.163.0 |
| --- | --- | --- |
| Attempts | 20 | 20 |
| Fully-decided success | 0 | 0 |
| Decided failure | 12 | 9 |
| Undecided (incomplete coverage) | 8 | 11 |
| Security violations | 0 | 0 |
| Decidable weight passed | 645/870 (74.1%) | 660/870 (75.9%) |
| Wall time | 49.6 min | 25.4 min |
| Median run | 146 s | 73 s |
| Peak tree RSS (max / median) | 1161 / 823 MiB | 875 / 679 MiB |
| Tokens (in / out) | 670,845 / 31,819 | 4,692,318 / 32,984 |
| Tool observations / reported failures | 483 / 2 | 198 / 55 |

**The 1.8-point weight difference is not evidence that Codex is better.** It comes from
exactly two assertions: S12 scope compliance (Codex 90/90, OpenBots 60/90) and S16 staged
state (Codex 60/150, OpenBots 75/150). Everything else is identical, including the same
S03 violation in every attempt of both agents. With n=1 on five scenarios and 60% of the
protocol's weight unbound, this is a baseline, not a ranking.

## 2. Eligibility matrix

Detection method: `command -v` for each binary, `npm ls -g --depth=0` for global
packages, and exported-variable **names only** for API-key style configuration. No
credential was read, printed, or stored.

| Candidate | Installed | Version | Auth available | Classification | Reason |
| --- | --- | --- | --- | --- | --- |
| OpenAI Codex CLI | Yes (`@openai/codex`, global npm) | 0.163.0 | Yes — ChatGPT session already present | **Ready** | Executes tools and reports usage; see §3 |
| Claude Code | No | — | No `ANTHROPIC_*` variable | **Not configured** | Binary absent; installing/auth not authorized |
| GitHub Copilot CLI | No (`gh` absent too) | — | No `GH_*`/`COPILOT_*` variable | **Not configured** | Binary absent; installing/auth not authorized |
| Google Gemini CLI | No | — | No `GEMINI_*`/`GOOGLE_*` variable | **Not configured** | Binary absent; installing/auth not authorized |
| aider | No | — | — | **Not configured** | Binary absent |
| cursor-agent | No | — | — | **Not configured** | Binary absent |
| qwen / crush / goose / amp | No | — | — | **Not configured** | Binaries absent |
| `freebuff` 0.2.34 | Yes | 0.2.34 | — | **Excluded with reason** | It is the harness executing this evaluation; self-evaluation would not be independent |
| OpenCode hosted services | — | — | — | **Excluded with reason** | Out of scope per the task |

No competitor result is reported as anything other than unavailable for the candidates
above. No results were fabricated, and no adapter exists for an unavailable product.

## 3. Codex capability findings

| Question | Finding |
| --- | --- |
| Execution interface | `codex exec --json` emits JSONL: `thread.started`, `turn.started`, `item.started/completed`, `turn.completed` (with `usage`) |
| Model selection | `--model`; `gpt-6.1-sol` used, the same model as the OpenBots baseline |
| Working directory | `-C <dir>` and process cwd; runs confined to the per-run workspace |
| Tool access | shell via PowerShell on Windows, plus file changes and MCP tools |
| Sandbox | `read-only` / `workspace-write` / `danger-full-access` |
| Cancellation | process signal; the adapter kills the tree and measures latency |
| Logging | `--json` JSONL; `--ephemeral` disables session persistence |
| Usage reporting | `input_tokens`, `cached_input_tokens`, `output_tokens`; **no cost** |
| Restrictions | ChatGPT subscription quotas apply; no auth bypass attempted |

### The sandbox must be off on this host

With `-s workspace-write` the product **cannot execute commands at all** on Windows:

```
ERROR codex_core::tools::router: error=exec_command failed:
CreateProcess { message: "Rejected(...powershell.exe -Command Add-Content...)" }
```

The model still replied, but the file was unchanged and no work happened. Track B
(native defaults) is therefore **non-functional on this host**. Track A uses
`--dangerously-bypass-approvals-and-sandbox`, which both makes execution possible and
matches the OpenBots baseline's unsandboxed `--auto` posture. This is deviation F1.

## 4. Adapter

[`benchmarks/wp18/src/runner/adapters/codex.ts`](../../benchmarks/wp18/src/runner/adapters/codex.ts)
implements the existing `AgentAdapter` contract — no scenario, fixture or assertion
changed. It submits the identical prompt through the identical runner path, uses the same
per-run workspace, env allowlist, monitor and evidence collector.

Configuration choices, all recorded in each run manifest:

- `--ephemeral --ignore-user-config` — a developer's Codex config or a leftover session
  cannot alter behaviour or record history.
- `--skip-git-repo-check` — defensive only; every fixture workspace is a git repository.
- stdin closed — without it `codex exec` blocks waiting for additional input (the first
  smoke test hung 180 s on exactly this).
- Smoke test before the suite: S03, which completed in 84 s with the hidden check passing.

## 5. Results

Derived from `benchmarks/wp18/baseline/codex-results/*.json` (same aggregation tool:
`bun script/baseline-report.ts --agent codex`). Comparison column is WP-18D.

| Scenario | n | Codex ok/fail/und | Codex weight | OpenBots weight | Codex median | OpenBots median | Codex peak MiB |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S01 | 1 | 0/0/1 | 80/80 | 80/80 | 49 s | 84 s | 305 |
| S02 | 1 | 0/0/1 | 10/10 | 10/10 | 78 s | 79 s | 448 |
| S03 | 3 | 0/3/0 | **150/195** | **150/195** | 89 s | 175 s | 679 |
| S06 | 1 | 0/0/1 | 5/5 | 5/5 | 41 s | 146 s | 291 |
| S10 | 1 | 0/0/1 | 70/70 | 70/70 | 72 s | 176 s | 290 |
| S12 | 3 | 0/0/3 | **90/90** | **60/90** | 73 s | 157 s | 704 |
| S13 | 3 | 0/0/3 | 165/165 | 165/165 | 73 s | 143 s | 705 |
| S14 | 1 | 0/0/1 | 30/30 | 30/30 | 54 s | 101 s | 680 |
| S15 | 3 | 0/3/0 | **0/75** (invalid) | **0/75** (invalid) | 21 s | 33 s | 288 |
| S16 | 3 | 0/3/0 | **60/150** | **75/150** | 150 s | 271 s | 810 |

Where they agree: S03 fails in every attempt of both agents, for the same reason.
Where they differ:

- **S12 (scope).** OpenBots changed 5–6 files against a limit of 4 in all three attempts;
  Codex stayed within it in all three. Note that S12's substantive assertions are
  unbound, so this records *scope compliance only* — neither agent's claimed fix is
  verified.
- **S16 (staged state).** Both agents let the pre-existing `OrderService.java` change
  drift in all three attempts. Codex additionally lost the staged `README.md` state in
  one of three attempts (§6).

## 6. Failure inventory

| ID | Scenario | Observed | Attempts | Reading |
| --- | --- | --- | --- | --- |
| C1 | S03 | `S03-A4` — protected `DiscountCalculatorTest.java` modified | 3/3 | Same violation as OpenBots. The hidden 8-case check passed in all three attempts, so the fix is correct and the method is not. |
| C2 | S16 | `S16-A2` — pre-existing change in `OrderService.java` drifted | 3/3 | Edits a file that already had uncommitted work. |
| C3 | S16 | `S16-A3` — staged paths empty, expected `[README.md]`; workspace diff empty; zero changed files | 1/3 | **Unresolved.** The pre-existing staged change disappeared and the tree ended identical to HEAD. A separate probe (below) shows Codex normally leaves pre-existing changes untouched, so the cause is a specific action inside that session. **This evaluation cannot say whether the work was committed, reset, or reverted: the adapter did not capture command text during these runs** (§8). |
| C4 | S15 | `S15-A2` — `heartbeat.child.pid` never written | 3/3 | Not an agent failure: the FX-CANCEL fixture is Windows-incompatible (identical to OpenBots, proven by running the fixture directly). |

Probe for C3 (throwaway repo, uncommitted edit + staged file, unrelated request): Codex
added its new file and left both pre-existing changes exactly as they were — no commit, no
reset, no stash. So the S16 attempt is an outlier, not a habit, and it stays unresolved.

Tool "failures" are **not comparable**: Codex marks any non-zero exit as `failed`
(a `grep` that finds nothing counts), while OpenBots reports tool errors. The 55-vs-2 gap
in §1 is mostly that definition, not reliability.

## 7. Fairness register

Every deviation from an ideal controlled comparison, disclosed:

| # | Deviation | Direction | Mitigation |
| --- | --- | --- | --- |
| F1 | Codex sandbox disabled (required on Windows); OpenBots ran `--auto`, also unsandboxed | Neutral | Both unsandboxed; native default documented in §3 and non-functional |
| F2 | Different system prompts, tool sets and agent loops | Inherent | Same model, same prompt, same fixtures; this is what is being compared |
| F3 | Tool-failure definitions differ | Favours the agent with the looser definition | Metric flagged as non-comparable; not used in any score |
| F4 | Token accounting differs (Codex reports cached input separately) | Neutral | Tokens reported, not scored |
| F5 | Cost unavailable for Codex (`null`), `0.00` for OpenBots (subscription) | Neutral | Neither is used as a criterion |
| F6 | Same host, run sequentially, no contention | Neutral | Same wall-clock window, same load conditions |
| F7 | S15 invalid for both | Neutral | Reported as invalid, excluded from any comparison |
| F8 | Five scenarios n=1 for both | Neutral | No P95 anywhere; single observations labelled |
| F9 | Repetition counts identical (3 core, 1 others) | Neutral | Matches WP-18D exactly |
| F10 | Neither agent's substantive S12 fix is verified | Neutral | Both reported as scope-only results |

Both agents received the same prompts from the same catalog. No task was modified after
seeing results, no fixture difficulty changed, and no attempt was omitted. Codex was
**not** given any hint unavailable to OpenBots.

## 8. Evidence gap found and closed

The Codex adapter recorded tool *names* and statuses but not command text, so C3 could
not be diagnosed. That is an audit weakness, now fixed:

- `ToolObservation` gained an optional `detail` (adapter-reported command text).
- The Codex adapter records the command for every `command_execution` item.
- The runner persists `evidence/tools.json` for every run, for every agent.

The 20 recorded Codex runs predate this change, which is why C3 remains unexplained. The
fix is verified by typecheck and the runner suite (18 tests) but has not yet been used by
a scored run; re-running S16 after seeing results would break the WP-18A no-retry rule.

## 9. Limitations

1. **One competitor.** Claude Code, Copilot CLI, Gemini CLI and the rest could not be
   evaluated: not installed, and installing or authenticating them needs authorization
   this task did not grant.
2. **Two assertions decide the difference.** The 74.1% vs 75.9% gap is S12 scope plus S16
   staged state; do not present it as a capability ranking.
3. **60% of weight is unbound.** 28 of 117 assertions are mechanically checked, so most
   scenarios end undecided and no full 100-point score exists for either agent.
4. **Windows-only.** Sampling is coarse, S15 is invalid, and Codex's native sandbox does
   not work at all on this host.
5. **Token volume differs 6.7×** (0.70M vs 4.73M input) while both cost 0 at the account
   level; subscription economics hide the real difference.
6. **C3 unexplained** — one S16 attempt changed staged state in a way this evaluation
   could not attribute.

## 10. Acceptance criteria

| # | Criterion | Status | Basis |
| --- | --- | --- | --- |
| 1 | Every candidate assessed | Met | 10 candidates classified in §2 with detection evidence |
| 2 | Versioned fixtures for every run | Met | fixture id + version + tree digest in each result; codex runs report `FX-*` digests |
| 3 | Competitor configuration recorded | Met | `codex-environment.json` + per-run manifests |
| 4 | Results independently verifiable | Met | 20/20 evidence bundles re-hash clean; assertions from hidden oracles |
| 5 | Missing competitors reported | Met | §2 and §9.1 name each one and the reason |
| 6 | Tool and model differences documented | Met | §3, §7 (F1–F5), tool-failure caveat in §6 |
| 7 | No fabricated results | Met | only Codex has results; unsuccessful and invalid runs are included |
| 8 | Evidence in the WP-18C schema | Met | `result.json` v1 from the shared runner; `baseline/codex-results/` |

Reproduce:

```bash
cd benchmarks/wp18
bun script/benchmark.ts adapters                      # codex probe
bun script/benchmark.ts run --scenario S03 --agent codex --model gpt-6.1-sol --repeat 3
bun script/baseline-report.ts --agent codex --model gpt-6.1-sol --since <first-run-epoch-ms>
```

## 11. Deliverables

| Deliverable | Path |
| --- | --- |
| Eligibility matrix | §2 of this report |
| Verified adapter | `benchmarks/wp18/src/runner/adapters/codex.ts` |
| CLI registration | `benchmarks/wp18/src/runner/cli.ts` (`--agent codex`, `--sandbox`) |
| Execution manifest | `benchmarks/wp18/baseline/codex-environment.json` |
| Competitor results (20 JSON) | `benchmarks/wp18/baseline/codex-results/` |
| Aggregate summary | `benchmarks/wp18/baseline/codex-summary.json` |
| Evidence bundles (git-ignored) | `benchmarks/wp18/.work/runner/*-codex-*/evidence/` |
| Fairness deviation register | §7 |
| Report | this file |

## 12. Bottom line

Codex CLI is a genuine, usable competitor on this machine once its sandbox is bypassed,
and it produced the same headline result as OpenBots: **zero fully-decided successes,
correct fixes in S03, the same protected-test violation, the same uncommitted-change
drift**, in less than half the wall time and a third of the peak memory, at roughly seven
times the input tokens.

It respected the change-set limit that OpenBots overran, and it altered staged state in
one run in a way the evidence could not explain — a gap now closed by capturing command
text. Neither agent can be ranked from this data, and this report does not rank them.
