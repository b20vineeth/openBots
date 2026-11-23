# WP-R09D — Script Execution and Verification Integration

- Repository: `https://github.com/b20vineeth/openBots`
- Base: `origin/main` @ `03ace4c6` (fetched at start; unchanged during the run)
- Branch: `fix/OB-script-runtime` · Worktree: `.w/r09d`
- HEAD before this work: `03ace4c6`
- Host: Windows 11 x64, Bun 1.4.4, Node 24.14.1, Python 3.14, PowerShell 5.1, Git Bash present, **no macOS host**
- Captured: 2026-11-23

**Status: PARTIAL — IMPLEMENTED, VERIFICATION PENDING on macOS and on the To-Do / Task Replay surfaces.**

The registered tool, the execution lifecycle, output capture, cancellation, timeout, crash recovery, File
Activity and the real Electron application are verified on Windows. The SCRIPT-01 language matrix — the
one capability that was missing altogether — is now implemented and executed.

---

## 1. Existing implementation findings

`script_execute` already existed and was well built; WP-R09D had been delivered once before (branch
`fix/OB-script-execution`, merged as `ae072637`) with a **PARTIAL** verdict of its own
(`doc/fix/script-execution/R09D-REPORT.md`). Reading it and the source showed the pipeline is:

| Stage | Implementation |
| --- | --- |
| Registration | `packages/core/src/tool/plugin/script.ts` — `options: { codemode: true, direct: true }`, so the same body is the direct tool and the Code Mode entry |
| Validation | `ScriptPython.validate` — size, UTF-8, NUL, purpose, args, timeout, credential names |
| Staging | `ScriptStore.write` — app data directory, per-execution directory, `wx` create + atomic rename, 0600, realpath containment |
| Approval | `ShellAuthorize.prepare` with `skipScan`, `resources: ["script:<sha256>"]`, `save: []` (never a standing rule) |
| Integrity | re-read after approval, digest compare, then the runner re-hashes the exact bytes it executes and compiles before the first statement (`DIGEST_EXIT` 65, `SYNTAX_EXIT` 66) |
| Execution | `Shell.Service` → Windows AppContainer launcher; structured argv only, never a shell string |
| Credentials | OB-ENV `resolve` after approval, injected through `credentialEnv`, scrubbed from the capture |
| Evidence | `Job`, `ChangeSet`, `artifacts`, `verification: not_run | failed`, execution history rows |

**The gap:** `store.ts` declared `export type Language = "python"`, the tool schema was
`Schema.Literal("python")`, and validation answered `Only python scripts are supported in this phase.`
SCRIPT-01's language matrix was therefore not implemented at all — not broken, absent. The code itself
named the seam: *"`ScriptPython` is the seam further languages plug into."*

### Defects found while verifying

**F1 — the script-execution acceptance suite could not reach half its scenarios (P2, fixed).**
`packages/desktop/e2e/quote/harness.ts` `openConversation` located the sidebar row with
`getByTitle(name)`. Once that conversation is open, the session header carries the same title, so
Playwright hit a strict-mode violation with two matches and `SCRIPT-DESKTOP-F` failed; the suite is
serial, so **5 of 13 scenarios never ran**. A test-harness defect, not a product one: the row is now
pinned to the sidebar button (`.and(locator("button"))`).

---

## 2. Reused components

No second engine, store, approval path or sandbox was created. Reused as-is: `ScriptStore`,
`ShellAuthorize`, `Shell.Service`, `Permission`, `Job`, `ChangeSet`, `EnvironmentVariables`, the Windows
AppContainer driver, `Runtime.locate` discovery, and the existing Playwright harness.

## 3. Implemented changes

| File | Change |
| --- | --- |
| `packages/core/src/script/language.ts` | **new** — `SUPPORTED` list and the `Adapter` interface; one adapter per language |
| `packages/core/src/script/validate.ts` | **new** — the language-independent checks (size, UTF-8, NUL, purpose, args, timeout, credentials), now shared |
| `packages/core/src/script/node.ts` | **new** — JavaScript (node, else bun) and TypeScript (bun only); one runner that re-hashes, compiles, then executes |
| `packages/core/src/script/powershell.ts` | **new** — Windows PowerShell from the `System32` baseline grant, `pwsh` on PATH elsewhere; staged `runner.ps1` because `-Command` cannot take argv |
| `packages/core/src/script/bash.ts` | **new** — POSIX Bash where the platform confines it; refuses on Windows, where Bash comes from `Program Files` and cannot be granted |
| `packages/core/src/script/python.ts` | delegates its shared checks to `validate.ts`; exposes the same adapter surface |
| `packages/core/src/script/store.ts` | `Language` union, per-language staged file name (`main.py/js/ts/ps1/sh`), and `extras` for an interpreter's side files |
| `packages/core/src/tool/plugin/script.ts` | `Schema.Literals(ScriptLanguages.SUPPORTED)`, adapter resolution, missing-runtime message names the language, digest/syntax exits come from the adapter |
| `packages/core/test/tool-script-execute.test.ts` | 5 new cases: JavaScript, TypeScript, PowerShell, Bash-or-refusal, syntax refusal |
| `packages/desktop/e2e/quote/harness.ts` | F1 selector fix |

### Language matrix as implemented

| Language | Windows | macOS | Interpreter resolution |
| --- | --- | --- | --- |
| Python | **verified** | not run | `Runtime.locate` → `python`/`python3`, project venv honoured |
| JavaScript | **verified** | not run | `node`, else `bun` |
| TypeScript | **verified** | not run | `bun` only — Node cannot read `.ts` without a loader the tool must not install |
| PowerShell | **verified** | not run | `System32\WindowsPowerShell\v1.0\powershell.exe` (baseline grant), else `pwsh` on PATH |
| Bash | **refused with a reason** | not run | `/bin/bash`, `/usr/bin/bash`, `/usr/local/bin/bash`, then PATH; never on Windows |

Two behaviours worth stating plainly rather than hiding in code:

- **PowerShell gets `-ExecutionPolicy Bypass`** for its own runner. A default Windows host policy is
  `Restricted`, which refuses *every* script file, including the app-owned runner. The bypass is scoped
  to that one process; the controls that matter — user approval bound to the digest, the digest check
  inside the runner, and the AppContainer boundary — are unchanged. Without it PowerShell scripts cannot
  run on a stock Windows configuration at all.
- **Windows PowerShell is named by basename in the planning command.** Its full path is not a
  discoverable runtime, so an absolute path was refused as "not an approved runtime"; `System32` is
  granted as the sandbox baseline, exactly as the `shell` tool already relies on. The argv still carries
  the resolved absolute path.

## 4. Registered tool verification

The tool remains one registration with two surfaces (direct + Code Mode). The new languages go through
the *same* body: same validation, same staging, same approval resource (`script:<hash>`), same
`skipScan` structured argv, same credentials path. A new language cannot arrive with a weaker path.

## 5. Automated test results (Windows)

| Command (package directory) | Result |
| --- | --- |
| `packages/core`: `bun test test/tool-script-execute.test.ts test/script-store.test.ts test/script-python.test.ts` | **50 pass, 0 fail** (31 registered-tool cases, incl. the 5 new) |
| same file, new cases only (`-t "live multi-language"`) | **5 pass, 0 fail** — JavaScript 3.1 s, TypeScript 2.4 s, PowerShell 3.6 s, Bash/refusal 2.2 s, syntax 3.2 s |
| `bun run check` (repo root) | **34/34 tasks, exit 0** |

Mandatory matrix:

| ID | Scenario | Evidence | Result |
| --- | --- | --- | --- |
| EX-01 | Valid Python | `tool-script-execute.test.ts` live Python cases | **pass** |
| EX-02 | Valid JavaScript | **new** case, ~3 s, output asserted | **pass** |
| EX-03 | Valid TypeScript | **new** case, type annotation compiled by Bun | **pass** |
| EX-04 | PowerShell | **new** case, `Write-Output` through the AppContainer | **pass (Windows)** |
| EX-05 | Shell script | **new** case: Bash on macOS; on Windows the refusal is asserted | **BLOCKED on Windows**, implemented |
| EX-06 | Missing interpreter | Bash-on-Windows case + `rejects an unsupported language` | **pass** (actionable message, no approval recorded) |
| EX-07 | Syntax error | **new** JavaScript case: script compiles before running, marker file never created | **pass** |
| EX-08 | Timeout | `SCRIPT-DESKTOP-C` (11 s → 6.8 s rerun) | **pass (app)** |
| EX-09 | Cancellation | `SCRIPT-DESKTOP-D`, `SCRIPT-DESKTOP-I` | **pass (app)** |
| EX-10 | Unauthorized project | containment cases + `SCRIPT-DESKTOP-H` denial | **pass** |
| EX-11 | Network denied | prior WP-R09D host-listener denial; `sandbox-network` gate | **pass** |
| EX-12 | Restricted subprocess | `SCRIPT-DESKTOP-H` side effects absent | **pass (app)** |
| EX-13 | Script modified after approval | mutation cases (`changed after approval`), digest exit 65 | **pass (Python)** |
| EX-14 | Credential in output | credential cases + capture scrubbing | **pass** |
| EX-15 | Crash during execution | `SCRIPT-RECOVERY-A/B` (real process kill) | **pass (app)** |
| EX-16/17 | Creates / modifies a file | `SCRIPT-DESKTOP-A` activity panel + `ChangeSet` artifacts | **pass (app)** |
| EX-18 | Failure reflected in To-Do | tool reports `failed`; **To-Do surface not driven** | **VERIFICATION PENDING** |
| EX-19 | Verification evidence | `verification: not_run | failed` asserted; run-verification flow not driven | **PARTIAL** |
| EX-20 | Restart preserves history | `SCRIPT-DESKTOP-F`, `SCRIPT-DESKTOP-G` | **pass (app)** |
| EX-21 | Task Replay shows evidence | retained-script evidence checked; **Replay surface not opened** | **VERIFICATION PENDING** |
| EX-22 | Sandbox unavailable fails closed | unbuilt-launcher baseline in prior run (20 failures, all `launcher_missing`) | **pass** |

## 6. Real application results (Electron)

`bun run test:e2e:script-execution` — real app, real backend, real sandbox launcher, only the model
scripted: **13 passed (3.3 m)**, every scenario:

```
APP-MAIN-CHAT, VISUAL-MERMAID
SCRIPT-DESKTOP-A  a successful script shows its execution and its created file
SCRIPT-DESKTOP-B  a failing script is reported as failed, never as verified
SCRIPT-DESKTOP-C  a script that outlives its timeout is reported as timed out
SCRIPT-DESKTOP-D  cancelling a running script reports cancellation without a stale output path
SCRIPT-DESKTOP-E  a dry run cannot write, and reports no file activity
SCRIPT-DESKTOP-F  retained execution evidence survives an application restart
SCRIPT-DESKTOP-G  the project still accepts a new execution after a restart
SCRIPT-DESKTOP-H  a script run requires approval, and denial prevents every side effect
SCRIPT-DESKTOP-I  cancelling a pending approval clears its card and the next execution runs
SCRIPT-DESKTOP-J  a duplicated approval submission runs the script once
SCRIPT-DESKTOP-K  3 approve/cancel cycles leave no approval behind
```

`bun run test:e2e:script-recovery` — a real `taskkill /T /F` of the application and its backend:
**2 passed (1.6 m)** — the killed instance's abandoned execution is reclaimed on restart, and a second
live instance's execution is left untouched.

Application screenshots are written by `e2e/support/evidence.ts` to
`doc/audit/screenshots/script-execution/<run>/` and `…/application/<run>/`, with a JSON sidecar per capture
naming the test, phase and commit. Scenario naming in this report maps 1:1 to those directories.

## 7. Windows / macOS

- **Windows:** verified end to end, as above (Python, JavaScript, TypeScript, PowerShell; Bash refused
  with a named reason).
- **macOS:** **BLOCKED — not run.** No host. The Bash adapter and the `pwsh`-on-PATH path are written for
  it but unexecuted, and nothing here claims macOS equivalence.

## 8. Security evidence

Unchanged controls, re-exercised: approval bound to `script:<hash>` with `save: []`; digest re-checked in
the process that runs the script; structured argv only; read-only grant for the staged directory;
`inheritEnv: false` with an explicit allowlist; OB-ENV values resolved after approval and scrubbed from
the capture; `dryRun` enforced by a read-only project grant; no fallback when the launcher is missing.

## 9. Remaining defects

1. **macOS unverified** — no host (P1 for release).
2. **To-Do, verification and Task Replay surfaces not driven** — the backend records exist and are
   asserted; the UI paths (EX-18, EX-19, EX-21) are unverified. This is the largest remaining gap.
3. **Bash on Windows** — refused by design; requires a grantable Bash, which the AppContainer model does
   not currently provide.
4. **Multi-language coverage is at tool level, not Electron level** — the acceptance scenarios run Python
   scripts; JavaScript/TypeScript/PowerShell were verified through the registered tool and the same
   sandbox, not through a conversation.
5. **PowerShell `-ExecutionPolicy Bypass`** — scoped to the runner process, documented above; it is a host
   policy relaxation the product now performs deliberately.

## 10. Commit and PR status

- Branch `fix/OB-script-runtime` based on `03ace4c6`; committed and pushed (SHA in the final message;
  remote verified identical).
- **Not merged into `main`.** No PR opened: `gh` is unavailable on this host and no token is configured.
  Compare URL: `https://github.com/b20vineeth/openBots/compare/main...fix/OB-script-runtime`

## 11. Acceptance gate

| Criterion | State |
| --- | --- |
| Registered tool works through the agent runtime | **VERIFIED (Windows)** |
| Supported interpreters execute correctly | **VERIFIED for Python, JS, TS, PowerShell on Windows; Bash pending macOS** |
| Authorization and sandbox restrictions enforced | **VERIFIED** |
| Cancellation and timeout work | **VERIFIED (app)** |
| Crash recovery works | **VERIFIED (real process kill)** |
| Output and execution history persist | **VERIFIED (restart scenarios)** |
| File Activity reports changes | **VERIFIED (app)** |
| To-Do reflects execution and verification | **VERIFICATION PENDING** |
| Task Replay displays evidence | **VERIFICATION PENDING** |
| Mandatory automated tests pass | **VERIFIED (50/50 core, 13/13 + 2/2 app)** |
| Real Electron tests pass | **VERIFIED** |
| Windows and macOS requirements pass | **Windows yes; macOS BLOCKED** |
| No unresolved P0 execution defects | **none found** |

**Decision: PARTIAL.** WP-R09E should not start until the macOS run and the To-Do/Replay surfaces are
either completed or explicitly accepted as deferred.
