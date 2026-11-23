# WP-R11 Integration Matrix

**Candidate:** `b20vineeth/openBots` @ `6810d83012dd5ed8a38dc45279c9ff1ccf51c1d7` (`origin/main`,
*Merge pull request #165 from b20vineeth/docs/OB-r13-release*), integration branch `fix/OB-r11-closure`,
worktree `.worktrees/OB-r11-closure`. Captured 2026-11-23.

Unlike the previous WP-R11 report (written at `03ace4c6`), this matrix is checked against `origin/main`
source after the WP-R07/WP-R08/WP-R10 branches merged.

## 1. Branch and merge status

| Branch | Remote tip | Ancestor of `origin/main` |
| --- | --- | --- |
| `fix/OB-lifecycle-p0` | `e1c2a638` | **yes** |
| `fix/OB-code-intelligence` | `41f1e22d` | **yes** |
| `feature/OB-release-regression` | `dfe42c82` | **yes** |
| `docs/OB-r11-regression` | `77829b23` | **yes** |
| `docs/OB-r13-release` | `30f63069` | **yes** |
| `fix/OB-queue-hold` | `19d964ee` | **yes** |
| `feature/OB-extension-sdk` | `bf1a7c7f` | **yes** |

All historically reported feature branches are already on `main`; there is no unmerged lifecycle,
extension or intelligence branch left to integrate. Nothing was merged by this work package.

## 2. Matrix

| Work package | Requirement | Main status | Source on `main` | Verification in this pass |
| --- | --- | --- | --- | --- |
| WP-R07 A1 | Stop persists a durable hold; queued work does not restart | **Implemented** | `packages/protocol/src/groups/session.ts:353` (`held`), `packages/app/src/session/composer/adapter.ts` (queue hold, then `interrupt({ resume: false })`), `packages/core/src/session/execution.ts:181,277`, `session/projector.ts:1140`, `session/sql.ts:78` | `bun test test/session-execution.test.ts -t held` → **1 pass** ("keeps a held conversation paused across restart recovery") |
| WP-R07 A2 | Resume from a verified checkpoint | **Partial** | checkpoint transport exists (`session-checkpoint-transport.ts`) | not exercised end to end; **NOT TESTED** |
| WP-R07 A3 | Edit the original prompt in the composer | **Implemented (UI)** | `packages/app/src/session/composer/queue.ts` | **NOT TESTED** (no Electron interaction run) |
| WP-R07 A4 | Cancel running/queued tasks, persist terminal status | **Partial** | `session.queue` hold + interrupt; cancellation of script/agent children not re-verified | ripgrep cancellation 10/10 pass (tool-level only) |
| WP-R07 A5 | Selective revert with paths, undo | **Implemented** | `packages/protocol/src/groups/session.ts:531-532` (`files`, `paths`), `composer/queue.ts` (revert/undo toasts) | `bun test test/session-revert.test.ts` → **2 pass** (selective paths; rename undo) |
| WP-R07 A6 | Crash recovery of durable queue | **Partial** | held state persists; execution claim recovery exists | 1 hold-across-restart test passes; queue-content crash run **NOT TESTED** |
| WP-R08 B1 | Capability declaration, grant/deny, revocation, **runtime** enforcement | **FAILED** | `packages/desktop/src/main/extension/capabilities.ts` exists and is unit-tested, but **no non-test module imports it**; `manager.ts` installs with `enabled: true` and never records approval | `bun test src/main/extension` → 69 pass; enforcement wiring absent |
| WP-R08 B2 | Capability journal (identity, decision, grant/revoke, timestamp) | **Partial** | `capabilities.ts` (`grant`, `revoke`, `audit`, `history`, `serialize`/`load` fail-closed) | 8 capability unit cases pass; not persisted by the host |
| WP-R08 B3 | Common services SDK | **Implemented (SDK surface)** | `packages/gui-extensions/src/sdk/main.ts`; host `packages/desktop/src/main/extension/host.ts` | storage/lifecycle/manifest suites pass; privileged-call authorization **NOT TESTED** |
| WP-R08 B4 | Lifecycle: install, enable/disable, activate, failure isolation, uninstall, restart | **Implemented** | `extension/lifecycle.ts`, `manager.ts`, `archive.ts` | `lifecycle`/`manager`/`manifest`/`storage` suites pass (69 total) |
| WP-R08 B5 | Context orchestration (auto retrieval, slash, `@`, isolation) | **Partial** | capability selection + context pipeline | capability-selection tests pass; extension context providers **NOT TESTED** |
| WP-R10 C1 | Code indexing, Tree-sitter, incremental, SQLite, isolation | **Implemented** | `packages/core/src/code-index.ts`, `code-index/*` | `code-index` + `code-references` tests pass |
| WP-R10 C2 | `code_find_callers` | **Implemented** | `packages/core/src/builtin-agent.ts`, `tool/plugin/code.ts:462`, `CodeIndex.findCallers` | `bun test test/code-callers.test.ts` → 4 pass |
| WP-R10 C3 | Java/Spring intelligence, JDT LS | **Partial / absent** | index-level symbols, `code_find_spring_endpoints`; **no JDT LS adapter** (`grep jdt` → only a logo asset) | endpoint discovery not run on a real repo |
| WP-R10 C4 | SQL and log intelligence | **Partial** | `code_sql_analyze` (`tool/plugin/code.ts:976`); **no log/stack-trace analysis tool** | SQL tool not executed against a schema; log RCA absent |
| WP-R10 C5 | Built-in skill/tool integration | **Implemented (tool registry)** | built-in tool plugins; `tool-skill.test.ts` | `tool-skill` → 2 pass |
| WP-R11 | Regression acceptance | **BLOCKED** | this tree | see `R11-REPORT.md` |

## 3. Requirements the brief assumes are complete but are not

- **WP-R08 runtime capability enforcement** is the single largest gap. The journal module exists, is
  well-tested, and fails closed on a corrupt file, but the desktop host never consults it. Any installed
  extension can invoke every privileged host operation regardless of its manifest or any approval.
  A manifest's `permissions` are currently display-only (`manager.installed()` returns them).
- **WP-R10** is partial by its own report (`doc/fix/intelligence/R10-REPORT.md`): no Eclipse JDT LS,
  no persisted code graph, no log/stack-trace RCA, no module dependency graph.
- **WP-R07 A2/A6** checkpoint-resume and queue-crash recovery are implemented in infrastructure but were
  not exercised by a reproducible end-to-end run in this pass.

## 4. Evidence

- Focused suites and counts: `TEST-RESULTS.md`.
- Baseline failure extracts: `evidence/2026-11-23/core-baseline-failures.txt` and
  `evidence/2026-11-23/server-baseline-failures.txt`.
- `bun run check`: `evidence/2026-11-23/check-tail.txt` (34/34 tasks, exit 0).
