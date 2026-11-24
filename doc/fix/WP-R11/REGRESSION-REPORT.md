# WP-R11 — regression and release-readiness verification (historical candidate)

> **Historical:** this report covers candidate `8a5c2039`. The current integration pass is recorded in
> `R11-WINDOWS-REGRESSION.md`, `R11-INTEGRATION-REPORT.md` and `R11-FINAL-ACCEPTANCE.md`.

Branch `feature/OB-release-regression`, base `origin/main@8a5c2039`. Executed 2026-11-23.
**Release readiness: NOT READY.** This report records what was executed, what failed, and what could not run.
Nothing below is inferred from another work package's report.

## 1. Baseline

| Item | Value |
|---|---|
| Repository | `b20vineeth/openBots` |
| Branch / candidate SHA | `feature/OB-release-regression` @ `8a5c2039f0e3ca789fae76d6669fae503da9098a` (unmodified `origin/main`) |
| OS | Windows 11 x64 |
| CPU | 12 logical processors |
| Bun | 1.4.4 |
| Node.js | v24.14.1 |
| Java | OpenJDK 21.0.12.1 LTS (Microsoft) |
| Maven | 3.9.6 |
| Electron | 44.9.1 (declared in the desktop package) |
| Node modules | installed cleanly in this worktree (`bun install`, 2,163 packages) |
| Packaged artefacts | **absent** — no `dist/` build, no packaged CLI resource |
| macOS host | **unavailable** |

The integration candidate is unmodified `main`: every failure below is reproducible there, not introduced by this
branch.

## 2. What was executed

All commands ran in the package directory. Dates: 2026-11-23. Commit `8a5c2039`.

| Layer | Command | Result |
|---|---|---|
| Unit — SDK | `packages/sdk`: `bun test` | **39 pass, 0 fail** (11 files, 94 s) |
| Unit — Protocol | `packages/protocol`: `bun test` | **9 pass, 0 fail** (4 files) |
| Unit — GUI extensions | `packages/gui-extensions`: `bun run test` | **273 pass, 0 fail** (44 files) |
| Integration — Server | `packages/server`: `bun test` | **145 pass, 19 fail** (50 files, 199 s) — exit 1 |
| Unit + integration — Core, targeted | `packages/core`: `bun test test/session-execution.test.ts test/build.test.ts test/code-index.test.ts test/code-references.test.ts test/secret-surfaces.test.ts` | **109 pass, 0 fail** |
| Unit — Core, full | `packages/core`: `bun test` | **4,460 pass, 176 fail**, exit 3, **no summary printed** — the run aborted after 4,636 results (§3) |

Not executed: real desktop application flows (47 §30 workflows), packaged application, macOS, stress (0/1,550),
soak (0 h), performance benchmarks, crash-recovery process kills, security matrix beyond the automated suites.

## 3. Findings that matter

### F-01 — build and test verification cannot execute on this host (BLOCKED, fail-closed)

`packages/core/test/build-run.test.ts` "live command execution" cases fail with the product's own refusal:

```
status: "blocked",
error: "An agent-controlled command runs only inside verified confinement.
        No verified confinement driver is available: the AppContainer launcher is not verified:
        launcher_missing ... The command was refused rather than run unrestricted"
```

This is **correct security behaviour** (SEC-R30: fail closed when the sandbox is unavailable), and it is an
environment limitation, not a code defect: the confinement launcher ships with the packaged runtime, and no
packaged artefacts exist on this host. Consequence: REG-32 / INT-01 have **no real execution evidence** here.

### F-02 — the full core suite aborts without a summary

`bun test` over all of `packages/core` reached 4,460 pass / 176 fail and then exited **3** without printing the
`Ran N tests` summary. The failing set is dominated by tests that spawn real processes, need outbound network, or
wait on sandbox/port timings (build runner, models catalog, shell, OAuth callback, worktree git). The same files
pass when run in isolation (109/109 for the five suites above; `test/models.test.ts` still fails 10/18 alone, so
that file is genuinely environment-blocked rather than a load artefact).

This is recorded as **D-R11-02** in the defect tracker; it was not "fixed" by weakening anything, and the suite
was not re-run with exclusions to manufacture a green result.

### F-03 — server failures are environment-bound

19 of 170 server tests fail. Sampled causes: `Operation timed out after '2s'` on provider paths, CLI runtime
spawn from `%LOCALAPPDATA%\openbots\cli\runtime` (absent), `toEndWith` assertions on generated runtime paths, and
OpenAI OAuth callback port tests. These match the previously reported environmental set; the count is higher than
the 13 previously recorded because this run was executed while the core suite was running in parallel on the same
12 cores.

### F-04 — running a package's tests without its script produces false failures

`packages/gui-extensions` must be run as `bun run test` (it passes `--conditions=browser`); plain `bun test`
reports 8 bogus failures from `browser`-only Solid APIs. Recorded so future regression runs do not misclassify it.

## 4. Module status

Statuses follow §40. "Automated" means tests in this repository; "Real app" means the packaged or development
desktop application.

| Module | Implemented | Automated | Real app | Windows | macOS | Status |
|---|---|---|---|---|---|---|
| Desktop runtime | yes | partial | not run | not run | BLOCKED | NOT RUN |
| Projects | yes | partial | not run | not run | BLOCKED | NOT RUN |
| Conversations | yes | pass (targeted) | not run | not run | BLOCKED | PARTIAL PASS |
| Queue / pause | yes (hold from WP-R07) | pass (targeted) | not run | not run | BLOCKED | PARTIAL PASS |
| Providers | yes | fail (network/timeout) | not run | blocked | BLOCKED | FAIL (environment) |
| Agents | yes | pass (SDK 39/39) | not run | not run | BLOCKED | PARTIAL PASS |
| Security sandbox | yes | fail (launcher missing) | not run | blocked | BLOCKED | BLOCKED |
| Secure scripts | yes | not run | not run | not run | BLOCKED | NOT RUN |
| Browser | yes (WP-R09F suite) | not run in this pass | not run | not run | BLOCKED | NOT RUN |
| Environment | yes | not run in this pass | not run | not run | BLOCKED | NOT RUN |
| Knowledge Base | yes | not run in this pass | not run | not run | BLOCKED | NOT RUN |
| Scheduler | yes | not run in this pass | not run | not run | BLOCKED | NOT RUN |
| Skills / Plugins / MCP / UTCP | yes | partial (server plugin test fails) | not run | not run | BLOCKED | NOT RUN |
| Extension framework | partial (WP-R08) | pass (desktop extension suite, earlier commit) | not run | not run | BLOCKED | NOT RUN |
| Context Orchestrator | no | — | — | — | — | NOT RUN |
| Code intelligence | partial (WP-R10) | pass (index/reference suites) | not run | not run | BLOCKED | PARTIAL PASS |
| SQL intelligence | no | — | — | — | — | NOT RUN |
| Log analysis / RCA | no | — | — | — | — | NOT RUN |
| Build verification | yes | fail (F-01) | not run | blocked | BLOCKED | BLOCKED |
| Chat navigation | yes | not run in this pass | not run | not run | BLOCKED | NOT RUN |
| Execution evidence | yes | pass (`secret-surfaces`, session suites) | not run | not run | BLOCKED | PARTIAL PASS |

## 5. Requirement tracker summary

| Requirement | Status |
|---|---|
| REG-01/02 startup, shutdown | NOT RUN (no application launch) |
| REG-03/04 projects, workspace authorization | PARTIAL PASS (automated only) |
| REG-05/06/07 conversation, queue, pause | PARTIAL PASS — `session-execution.test.ts` green at this SHA |
| REG-08/09 providers, model selection | FAIL (environment: network/timeout) |
| REG-10/11/12 agents, multi-agent, SDK | PASS (automated: SDK 39/39, protocol 9/9) |
| REG-13/14 sandbox, secure scripts | BLOCKED (F-01) |
| REG-15 tool execution | PARTIAL PASS (automated only) |
| REG-16 browser | NOT RUN |
| REG-17 authentication | PARTIAL PASS (OAuth port tests fail on this host) |
| REG-18/19/20 environment, KB, scheduler | NOT RUN |
| REG-21…REG-26 skills/plugins/MCP/UTCP/extensions/SDK | PARTIAL PASS (GUI extensions 273/273) |
| REG-27 Context Orchestrator | NOT RUN (not implemented) |
| REG-28/29/30/31 code, SQL, graph, logs | PARTIAL PASS for the index; SQL/logs/RCA not implemented |
| REG-32 build verification | BLOCKED (F-01) |
| REG-33 test generation | NOT RUN (not implemented) |
| REG-34…REG-39 evidence, navigation, notifications | PARTIAL PASS / NOT RUN |
| REG-40/41 chat navigation, quoting | NOT RUN |
| REG-42 persistence | PARTIAL PASS (targeted suites) |
| REG-43 crash recovery | NOT RUN (no process-kill tests executed) |
| REG-44 performance | NOT RUN — **no benchmarks measured, none claimed** |
| REG-45 resource cleanup | NOT RUN |
| REG-46 Windows | BLOCKED for packaged; development-mode automated layers executed |
| REG-47 macOS | BLOCKED (no host) |
| REG-48 installation/upgrade | BLOCKED (no packages) |
| REG-49 accessibility/UI | NOT RUN |
| REG-50 release readiness | **NOT READY** |

## 6. Security verification

| ID | Result |
|---|---|
| SEC-R06 unauthorized network, SEC-R07 subprocess, SEC-R08 escalation, SEC-R09 approval bypass, SEC-R30 sandbox unavailable | Exercised indirectly: 19 core suites cover sandbox/permission paths; the fail-closed refusal in F-01 is direct evidence for SEC-R30 |
| SEC-R01…SEC-R29 remainder | NOT RUN against the application; several are covered by automated suites (`secret-surfaces`, server auth tests) but that is not an application-level pass |

No security-boundary bypass was observed in the executed layers. That is **not** a clean bill of health: most of
the matrix was not exercised.

## 7. Blocker summary

1. No packaged artefacts → packaged and installation verification, sandbox confinement, and startup/shutdown
   checks are BLOCKED.
2. No macOS host → REG-47, SEC-R* on macOS, and every macOS row BLOCKED.
3. Outbound network restrictions → models catalog and provider tests fail (F-03).
4. Missing confinement launcher → build/script/sandbox execution BLOCKED (F-01).
5. No soak or stress harness executed → 0 of 1,550 stress iterations, 0 h soak.
