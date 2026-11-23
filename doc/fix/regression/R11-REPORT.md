# WP-R11 — Comprehensive Regression and Release Readiness

**Decision: WP-R11 BLOCKED — release NOT READY.**

The package's own prerequisite rule (§23: "Start WP-R11 only after WP-R07, WP-R08 and WP-R10 have passed their
acceptance gates") is not met, and §2 requires reporting BLOCKED rather than bypassing a failed gate. This
document records the prerequisite evidence, and the bounded baseline work that was still legitimate to do:
reproducing the historical regression failures and classifying their current causes.

## 1. Repository and commit information

| Item | Value |
| --- | --- |
| Repository | `openbots-dev` (`b20vineeth/OpenBots`) |
| `origin/main` HEAD | `03ace4c6` — *Merge pull request #159 from b20vineeth/feature/OB-official-extensions* |
| Worktree | `.w/r11` |
| Branch | `docs/OB-r11-regression` (from `origin/main`) |
| Host | Windows 11 x64 (10.0.26100), Bun 1.4.4, 16.88 GB RAM |
| macOS | **not available** |
| Unrelated work | untouched; the other worktrees (`.w/r07p`, `.w/p0v`, `.w/r09f`, `.w/r10`) were left as they were |

## 2. Prerequisite acceptance status

Every row is verified against `origin/main` source in this session, not carried over from a report.

| Gate | Criterion | Status | Evidence on `origin/main` |
| --- | --- | --- | --- |
| Gate A — WP-R07 | Stop persists a durable Queue Hold | **FAILED** | `packages/app/src/session/composer/adapter.ts:44` still `interrupt({ sessionID: id, resume: true })`; `session.queue` still has no client caller |
| Gate A — WP-R07 | Selective rollback | **FAILED** | `packages/protocol/src/groups/session.ts:529` payload is `{ messageID, files: boolean }`; no `paths` |
| Gate A — WP-R07 | Conflict detection, undo after commit, prompt editing, Task Replay | **FAILED** | not implemented; `TODO-E2E-02` still fails on `main` |
| Gate B — WP-R08 | Runtime capability enforcement | **FAILED** | `packages/desktop/src/main/extension/capabilities.ts` does not exist |
| Gate C — WP-R10 | Agent-accessible caller tool | **FAILED** | `grep code_find_callers packages/core/src` → 0 matches |
| Gate C — WP-R10 | JDT LS, code graph, log RCA, test generation | **FAILED** | no source exists |

The fixes for the Stop/hold path and the caller tool exist only on unmerged branches (`fix/OB-lifecycle-p0`
`83a6d12d`, `fix/OB-code-intelligence` `41f1e22d`); `main` does not contain them.

**Consequence:** the Electron workflow matrix, provider matrix, extension matrix, security regression,
performance and stress sections below were **not executed**. They are recorded as NOT TESTED with the reason,
not as passes.

## 3. Regression test matrix

| Area | Status | Note |
| --- | --- | --- |
| Desktop startup/shutdown, project management, window controls | NOT TESTED | blocked: Gate A failed |
| Conversation/task lifecycle (WP-R07) | FAILED at gate | Stop/hold, selective revert, conflicts, undo absent on `main` |
| Multi-agent execution | NOT TESTED | blocked |
| AI providers | NOT TESTED | blocked; no provider credentials were used or claimed |
| Skills, MCP, UTCP | NOT TESTED | blocked |
| Extension management (WP-R08) | FAILED at gate | no capability enforcement on `main` |
| Browser automation | NOT TESTED | blocked; packaged-build suite needs a package build |
| Security sandbox / AppContainer | **PARTIAL** | sandbox suite 114/114 once the launcher is built (§4) |
| Environment and credentials | NOT TESTED | blocked |
| Knowledge Base, Scheduler | NOT TESTED | blocked |
| Code intelligence (WP-R10) | FAILED at gate | caller tool, JDT LS, RCA, test generation absent on `main` |
| SQL and log analysis | PARTIAL | `code_sql_analyze` passes in `tool-code`; no log analysis exists |
| Task Replay, File Activity | NOT TESTED | File Activity passed 5/5 in the earlier gate run; replay has no spec |
| Cross-platform | Windows PARTIAL, macOS BLOCKED | §10 |
| Unit/integration suites | FAILED | core: 4,466 pass / 176 fail; server: 170 tests / 19 fail (§4) |

## 4. Previously reported failure reconciliation

All numbers below are from runs in this session on `origin/main` @ `03ace4c6`.

### 4.1 "176 core test failures"

**Reproduced exactly: 176 failures, 4,466 passes.** The run ended with exit 3 because Bun crashed while
shutting down the file watcher (`panic: Segmentation fault … CYwatcher.node`), after the test results were
already emitted.

Classification of the 176:

| Cause | Count | Class |
| --- | --- | --- |
| Missing `openbots-sandbox.exe` (`launcher_error: ENOENT … uv_spawn`, `launcher unavailable: launcher_missing`) | **94** | Environment configuration (see below) |
| Remote model catalog disabled in this build while the test expects it (`Remote models.opencode.ai catalog sync is disabled in OpenBots.`) | 16 | Test/product expectation mismatch |
| POSIX-only expectations executed on Windows (`resolveExecutable > includes Apple Silicon and Intel Homebrew roots…`, `ignores non-executable files on POSIX`) | 2+ | Test defect (no platform guard) |
| Remaining shell/runner/workspace-path failures attributable to the launcher or to 2 s timeouts | ~64 | Environment configuration, with the launcher as the dominant factor |

**Launcher causation proved, not assumed.** `packages/core/package.json:24` defines
`build:sandbox-launcher` → `script/build-windows-sandbox.ts`, but `bun install` does not run it, so a fresh
worktree has no binary. After building it from `packages/core`:

```
$ bun run build:sandbox-launcher
launcher: .w/r11/packages/core/native/windows-sandbox/bin/openbots-sandbox.exe
$ bun test test/build-run.test.ts test/user-shell.test.ts test/sandbox-*.test.ts
114 pass, 0 fail
```

Those same suites fail without the binary. This is the historical "Missing Windows AppContainer launcher"
failure, and it is an **environment/build-configuration** defect, not a sandbox logic defect.

### 4.2 "19 server test failures"

**Reproduced exactly: 19 failures across 170 tests in 50 files.**

| Cause | Examples | Class |
| --- | --- | --- |
| 2 s timeouts and port binding (`Operation timed out after '2s'`, OAuth callback port 1455/1457) | OAuth callback fallback, session view, permission decisions | Environment timing on this host / possible flake |
| Expected-vs-actual mismatches | agent CRUD, plugin install/uninstall, VCS provider mapping, worktree discovery | Product or test expectation — needs per-case triage |
| Fixture exhaustion (`TestLLM has no response for request 3`) | multi-step API flows | Test defect |

These were not fixed in this pass: they are WP-R11 work, and WP-R11 is blocked at its gate.

### 4.3 Other historical items

| Reported failure | Current status |
| --- | --- |
| Drive resolution failures | NOT TESTED |
| Subprocess execution failures | Reclassified: dominated by the missing launcher (§4.1) |
| Incomplete packaged application verification | NOT TESTED — no package build was run |
| Unverified macOS | **BLOCKED** — no host |

## 5. Defect tracker

| ID | Severity | Module | Expected | Actual | Root cause | Fix | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| D1 | P0 (release) | packaging / sandbox | A fresh `bun install` leaves the app able to spawn the sandboxed launcher | `openbots-sandbox.exe` absent; ~94 core tests fail; sandbox unusable | `build:sandbox-launcher` lives only in `packages/core/package.json` and nothing runs it during install or packaging | none yet — needs an install/postinstall or packaging step | OPEN |
| D2 | P1 | core test infra | The suite exits cleanly | Bun segfaults in `CYwatcher.node` on shutdown (exit 3) | native watcher teardown race in Bun 1.4.4 | none | OPEN |
| D3 | P1 | models | Catalog behaviour and its tests agree | 16 tests expect a remote catalog that the build disables | product switched to local-only catalog; tests not updated | none | OPEN |
| D4 | P2 | core tests | Platform-specific expectations are skipped off their platform | POSIX/Homebrew assertions run on Windows and fail | missing platform guard | none | OPEN |
| D5 | P0 | lifecycle/extensions/intelligence | Gates A–C pass on `main` | all three fail (§2) | fixes exist only on unmerged branches | branches pushed, not merged | OPEN |

## 6. Source changes

None. This package is blocked at its prerequisite, so no product code was modified; the only artefact is
this report. Building the launcher in `.w/r11` produced an untracked binary under
`packages/core/native/windows-sandbox/bin/`, which is ignored by the repository.

## 7. Test commands and results

| Command | Directory | Exit | Result |
| --- | --- | --- | --- |
| `bun install --frozen-lockfile` | `.w/r11` | 0 | 2,163 packages |
| `bun test` (full core suite) | `packages/core` | 3 | **4,466 pass, 176 fail**, then Bun segfault |
| `bun test` (full server suite) | `packages/server` | 1 | **19 fail**, 170 tests, 50 files |
| `bun run build:sandbox-launcher` | `packages/core` | 0 | launcher + manifest + sha256 produced |
| `bun test test/build-run.test.ts test/user-shell.test.ts test/sandbox-*.test.ts` | `packages/core` | 0 | **114 pass, 0 fail** |

Not run, because the gate failed: `bun run check` on this branch, Electron Playwright suites, provider
matrices, extension fixtures, security negative tests, performance/stress measurements, packaging smoke
tests.

## 8. Electron screenshots

None. No Electron workflow was executed in this package, so no evidence was captured, and none is claimed.

## 9. Security verification

- Positive: the sandbox suites (ancestor-access, launcher quoting, output encoding, fail-closed network
  policy) pass **114/114** once the launcher exists, so enforcement itself is intact.
- Defect: without a built launcher the enforcement cannot start at all (D1), which is a release blocker for
  any packaged build that forgets the step.
- Not executed: filesystem boundary violations, symlink/traversal, prompt injection, extension privilege
  escalation, credential exposure. Blocked with the rest of WP-R11.

## 10. Windows and macOS verification

- **Windows 11 x64 (10.0.26100):** development-run unit/integration evidence only (§4, §7). No packaged build,
  no Electron workflow, no AppContainer end-to-end run beyond the sandbox unit suites.
- **macOS:** **BLOCKED** — no host available. Compatibility is not inferred from Windows.

## 11. Performance measurements

None. No measurement was taken, so no startup, memory, indexing or stress numbers are reported. Inventing
them would defeat the purpose of the section.

## 12. Remaining issues

P0: D5 (gates A–C), D1 (launcher never built by install/packaging).
P1: D2 (Bun shutdown segfault), D3 (catalog expectation drift), 19 server failures triaged per case.
P2: D4 (platform guards).

## 13. Release readiness decision

**BLOCKED / NOT READY.** WP-R11 cannot be marked VERIFIED — indeed it cannot be started — while WP-R07,
WP-R08 and WP-R10 fail their gates on `main`. Even if those gates passed, D1 and the 19 server failures would
have to be resolved before a release statement.

Minimum path to unblock: merge `fix/OB-lifecycle-p0` and `fix/OB-code-intelligence`, finish the remaining
Gate A items (conflict detection, undo, prompt editing, Stop→hold Electron workflow), wire and merge the
extension capability journal, make the launcher build part of install/packaging, then run the WP-R11 matrix
with real Electron evidence.

## 14. Commit SHA and PR status

Branch `docs/OB-r11-regression`, commit recorded on push. No pull request was opened: a blocked verification
report is not a release candidate.
