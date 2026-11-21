# OB-BUILD-VERIFY — Gate B local verification (final defect resolution)

Status: **defects resolved; npm/node execution inside the sandbox is still unresolved, so Gate B is not
releasable yet.** Nothing in this worktree has been committed, staged, pushed, or proposed as a pull request.

| Fact | Value |
| --- | --- |
| Worktree | `D:/app/proj/openbots-dev/.worktrees/OB-build-exec` |
| Branch | `feature/OB-build-execution` |
| Starting HEAD | `830138ccdfaa3c7926bb6ff420bc4c85ba2289ff` |
| `origin/main` | `2f75b821ad27dd47efdbb3006ae74dfa5f2a6788` |
| Host | Windows 11, Bun 1.4.4, Node 24.14.1, PowerShell 5.1, Maven 3.9.6, JDK 17.0.20, Python 3.14.3 |

Statuses in this report are exactly one of **Passed**, **Failed**, **Blocked**, **Not Tested**,
**Not Applicable**.

## 1. Root causes found and resolved

### 1.1 Nested workspace execution failed (P0) — resolved

A session opened at a workspace root could not verify a nested project (`directory: "frontend"`). Two
defects combined:

1. `selectRuntimes` chose a command's toolchain grants from manifests **at the workspace root only**.
   A nested project's `package.json`/`bun.lock` was never read, so no runtime directory was granted and
   the confined shell could not execute the toolchain it had been told to run.
2. The planning token was the first whitespace-separated word, so a resolved program spelled as an
   absolute path (`& 'C:\Users\...\bun.EXE' run build`) did not name `bun` at all — even at the
   workspace root, where only the manifest accidentally supplied the grant.

Fixed by reading manifests at the working directory as well as the project root, and by reading the
invoked program as a whole token (PowerShell's call operator, quoting, and paths containing spaces).

Evidence: `nested workspaces > verifies a nested project whose workspace root has no manifest` — a
workspace with no manifest at its root and the project only in `app/`; build and test both exit 0 with
`cwd = <workspace>/app` (**Passed**).

The same quote-blind parse was a gap in the runtime allowlist (`externalExecutable`): `& 'C:\Program
Files\...\x.cmd'` was split at the first space and never checked against the approved runtimes. Fixed.

### 1.2 A program the shell could not start was reported as a pass (P0) — resolved

Confined PowerShell exits **0** when it cannot find or read the program it was asked to run; it prints
`is not recognized as the name of a cmdlet` and returns success. `build_verify` only consulted that
phrasing when the exit code was non-zero, so an unreachable toolchain could produce `passed`.

Fixed in `build/execute.ts`: the shell's "could not start" phrasing is classified `blocked` /
`missing_executable` **regardless of exit code**. Two production-interface tests cover it (npm and
Maven fixtures), and the Maven case now reports `blocked` with no passing check.

### 1.3 Maven: exact blocker established (P0) — Blocked, remediation named

Maven is now a supported Windows runtime: it is discovered through `MAVEN_HOME`/`M2_HOME`/PATH, its
installation (`bin`, `boot`, `conf`, `lib`) is granted read-only, and the JDK it runs on is resolved
from `JAVA_HOME` (falling back to PATH) and granted separately, because Maven does not embed a JVM.

On this host `JAVA_HOME=C:\Program Files\Microsoft\jdk-17.0.20.8-hotspot`, which a standard user
cannot grant to an AppContainer. The tool now refuses before launching and names both facts:

```
Maven runs on the JDK in C:\Program Files\Microsoft\jdk-17.0.20.8-hotspot, where a standard user
cannot grant the sandbox access. Install a JDK for the current user - for example under
C:\Users\Vineeth\AppData\Local\openbots\runtimes\java - point JAVA_HOME at it, and it will be used
automatically.
```

Status: **Blocked** (compile and unit-test execution **Not Tested**). Remediation: install a per-user
JDK 17+ and point `JAVA_HOME` at it. The Maven installation itself (on `D:`) is grantable and was
located and planned successfully.

### 1.4 Python allowlist tests: production defect, corrected assessment (P1) — resolved

An earlier version of this report described the three failing `runtime-platform.test.ts` allowlist tests
as "order-dependent interactions between test files". **That assessment was wrong.** They reproduce when
the file runs alone, and the defect is in production code:

- `locate()` searches the per-user runtime directory, PATH and the machine layout for `python`, but
  `plan()` built its candidate list from `pythonCandidates()` alone, which only reads
  `%LOCALAPPDATA%\openbots\runtimes` and `%LOCALAPPDATA%\Programs\Python`. A PATH-installed interpreter
  was therefore discovered by one function and reported `runtime_missing` by the other.
- The executable allowlist ran after the missing-runtime refusal, so an absolute binary that exists but
  is not approved was reported as "not found" instead of `runtime_not_allowed` — a discovery message
  hiding an authorization decision.

Fixed in `process/runtime/windows.ts`: a required runtime's candidates now include the interpreter
`locate` found (deduplicated, per-user installs first), and the allowlist is evaluated before the
missing-runtime refusal, against located runtimes plus the project (naming a path still implies no
grant). No test expectation was changed and no enforcement was relaxed.

Evidence: `runtime-platform.test.ts` **7 pass, 0 fail** alone; combined regression suite **135 pass, 0
fail** (previously 132/3); live `python projects > runs the project's pytest suite for real` **Passed**.

### 1.4b npm/node execution inside the sandbox (P0) — Failed, unresolved

`npm run build`/`npm run test` never produced a reliable result in the container:

- Through `npm.cmd` (a batch shim) the command reached `cmd.exe`, which cannot adopt the substituted
  drive (`Z:\`) that confined PowerShell starts in: the run ended with exit 0 and **no output**, which
  is how a failing build was first reported as `passed` (§1.2).
- Planning npm through its JavaScript entry point (`node npm-cli.js run build`, so no batch shell is
  involved) with `--preserve-symlinks-main --preserve-symlinks` removes the `EPERM`, but npm's own CLI
  then **stalls indefinitely** (bounded runs of 25 s and 90 s both timed out with no output). That
  indirection was reverted: it traded a fast, correctly classified failure for a hang.
- **The container can run npm.** The repository's own acceptance harness
  (`script/windows-npm-acceptance.ps1`), which drives the packaged launcher directly, reports
  `SUMMARY total=17 passed=15 failed=0 blocked=0 notRun=2 DECISION=PASS` on this machine: `npm
  --version` → 11.11.0, `npm ls`, `npm run hello`, a script that writes into the project, an offline
  install of a local package, cache isolation inside the granted temp tree, read denials, cross-project
  denial, network denial and timeout. The remaining defect is therefore in how `build_verify` builds
  and dispatches the command through `Shell`/the launcher, not in npm or in the sandbox's capability.
- A first alignment attempt (build commands through `cmd.exe` with the toolchain planned by bare name,
  the harness's shape) still timed out at the test's 240 s bound in every variant tried — PowerShell
  with `npm.cmd`, PowerShell with `node npm-cli.js`, and `cmd.exe` with the bare name. It was reverted
  rather than left in place, because a hang is worse evidence than a fast, correctly classified
  failure.
- Bounded diagnostics on that stall: `NODE_DEBUG=module` ends at `load built-in module module` inside
  `npm/lib/cli.js`; `NODE_DEBUG=net,http,tls` prints nothing (not network); `--trace-sync-io` prints
  nothing; and mapping the npm installation to its own drive (`L:`) so no path walks `C:\` still
  stalls identically. The `C:\` ancestry problem is therefore real but **not** the cause of the stall.
- The sandbox cannot grant metadata access to `C:\` or `C:\Users` (protected ancestors, a standard
  user cannot set their DACLs), so the canonicalisation error cannot be granted away either.

Failure classification is now honest in every npm case (compilation failure → `failed_build`, test
failure → `failed_tests`, missing dependency → `failed_tests`, no scripts → `not_executed`, slow build
→ `timed_out`, and each of those is **Passed** as a test), but a **successful** npm build and test is
not demonstrated through `build_verify`. Status: **Failed** for npm execution through the tool (the
capability itself is proven by the acceptance harness above); **Passed** for npm detection, approval,
failure classification and the harness-level execution.

### 1.4c Sandbox drive mappings leak after an interrupted run (P1) — open

A run that hangs or is killed leaves its substituted drive behind, pointing at an abandoned
`%TEMP%\openbots-tool-*` tree. Observed on this machine after interrupted npm runs:

```
Y:\: => C:\Users\Vineeth\AppData\Local\Temp\openbots-tool-nEXZv5
Z:\: => C:\Users\Vineeth\AppData\Local\Temp\openbots-tool-f0cY21
```

Releasing them by hand (`subst Z: /d`) and re-running did **not** change the npm outcome, so the leak
is a consequence of the hang, not its cause — but it is still a resource defect: the letter pool is
finite (14 letters), a stale mapping is invisible to the next run, and a mapping to a deleted directory
can hang the confined shell. Tracked as open; the fix is ownership tracking plus startup reconciliation
of mappings whose target no longer exists.

### 1.5 Toolchain discovery preferred machine-wide installs (P1) — resolved

`BuildExecutable` resolved programs with the host PATH, which returns `C:\Program Files\nodejs\npm` —
an installation that can never be granted — while the sandbox planner granted the per-user copy. The
planned command and the granted directory disagreed. Resolution now uses the confined runtime's own
discovery (per-user first) with PATH as fallback. This is what lets Python run at all: `python` now
resolves to `%LOCALAPPDATA%\openbots\runtimes\python\python.exe` instead of `C:\Python314`.

## 2. Files changed in this work package

| File | Change |
| --- | --- |
| `packages/core/src/process/runtime/shared.ts` | manifests at the working directory; quote/call-operator-aware program token; `mvn` in the runtime name union |
| `packages/core/src/process/runtime/windows.ts` | `mvn` discovery and grants; JDK resolution and its refusal; quote-aware executable allowlist; `workingDirectory` input |
| `packages/core/src/process/runtime.ts`, `runtime/darwin.ts` | pass the working directory through the platform facade |
| `packages/core/src/shell.ts` | runtime planning uses the command's working directory; mapping comment corrected |
| `packages/core/src/build/executable.ts` | runtime-aware toolchain resolution; npm shim → `node npm-cli.js` |
| `packages/core/src/build/execute.ts` | a shell that could not start the program is `blocked` at any exit code; interpreter prefix for planned argv |
| `packages/core/src/tool/plugin/build.ts` | (from the previous package) unsupported project is `not_executed` |
| `packages/core/src/session/task-context.ts` | (previous package) build evidence older than a source edit is not current verification |
| `packages/core/test/tool-build-integration.test.ts` | 25 production-interface tests (was 22): nested workspaces, npm matrix, Maven JDK, pytest |
| `packages/core/test/task-context.test.ts` | stale-evidence tests (previous package) |

## 3. Test results

`bun test --conditions=solid ./test/tool-build-integration.test.ts` — **31 pass, 2 fail** of 33.
The two failures are the npm-execution cases of §1.4 (monorepo npm package, and the passing npm
project): both fail because a successful npm run is not achievable in this container, not because of a
false pass.

| Requirement | Status |
| --- | --- |
| Registration, schema rejection | Passed |
| Real bun build + test, exit codes, evidence | Passed |
| Compilation failure, test failure, no tests discovered, timeout, cancellation | Passed |
| Missing toolchain blocked without approval; unsupported project `not_executed` | Passed |
| Permission denial; approval names the exact command | Passed |
| Credential redaction | Passed |
| Spaces + Unicode at the workspace root | Passed |
| **Nested project (no root manifest)** | **Passed** |
| **Nested project with spaces + Unicode** | **Passed** |
| Two projects as separate workspaces | Passed |
| External directory / junction escape require approval | Passed |
| Two concurrent sessions isolated | Passed |
| npm detection, approval, failure classification, no scripts, timeout | Passed |
| npm successful build + test | **Failed** (§1.4) |
| npm package selected by directory in a monorepo | **Failed** (§1.4) |
| Maven blocked with the exact JDK cause | Passed |
| Python pytest executed for real | Passed |

Regression batch (`windows-runtime`, `runtime-platform`, `build`, `build-quote`, `build-execute`,
`task-context`, `task-verify`): **135 pass, 0 fail** after the §1.4 fix. The earlier 132/3 result was a
production defect, not test isolation; the previous "order-dependent" note in this report was incorrect.

## 4. Technology support

| Technology | Detection | Execution through `build_verify` | Status |
| --- | --- | --- | --- |
| Bun / TypeScript | verified | real build + tests, nested and root | **Passed** |
| Python (pytest) | verified | real suite, per-user runtime | **Passed** |
| JavaScript / npm | verified | plan, approvals and failures only | **Failed** (§1.4) |
| Node.js / npx | verified | same runtime as npm | **Blocked** |
| Java Maven | verified | launched, refused before spawn | **Blocked** (machine-wide JDK) |
| Java Gradle | verified | not installed | **Blocked** |
| .NET, Go, Rust, Flutter | verified | not installed | **Blocked** |
| macOS toolchains | discovery only | no host | **Not Tested** |

## 5. Security review (this work package)

| Area | Finding | Class | Status |
| --- | --- | --- | --- |
| Program allowlist | quoted absolute path with spaces bypassed `externalExecutable` | P1 | **Fixed** |
| False success | unreachable program reported as `passed` (PowerShell exit 0) | P0 | **Fixed** |
| Nested authorization | `directory` resolves through `FileAccess`; commands run under the workspace grant plus approved external roots | — | Passed |
| Traversal / junction | external directory and junction both require `external_directory` approval; denial blocks the command | — | Passed |
| Command injection | argv is generated, never model text; `BuildQuote` refuses words the shell cannot carry (`%` for cmd, newlines, NUL) | — | Passed |
| Credential redaction | checks and errors are scrubbed; capture files are referenced, never inlined | — | Passed |
| Evidence integrity | blocked commands record `not_run`; a `not_run` never aggregates into a pass | — | Passed |
| Stale verification | evidence older than the last source edit is dropped from the task context | — | Passed |
| Concurrency | per-session evidence, per-location workspaces, two simultaneous sessions isolated | — | Passed |
| Cancellation / cleanup | interrupt yields no result; timeout kills the job; sandbox stop joins the launcher | — | Passed |
| Duplicate evidence | a blocked Maven command is recorded twice (execution + blocked check) | P2 | Open |
| Runtime discovery | python candidates ignored the PATH interpreter `locate` had found | P1 | **Fixed** (§1.4) |
| Refusal reason | an unapproved absolute binary was reported `runtime_missing` instead of `runtime_not_allowed` | P1 | **Fixed** (§1.4) |
| Substituted-drive leak | a hard-killed host leaves its `subst` drive mapped; four leaked and later runs hung until cleaned. `M:`–`V:` are already mapped on this machine, so the 14-letter pool can be exhausted | P1 | Open (documented) |
| CLI/desktop tooling | no unsandboxed fallback anywhere on the build path | — | Passed |

No unresolved P0 security finding. The npm execution failure is a functional blocker, not a security one.

## 6. Desktop end-to-end — Blocked

- The Electron binary was absent (`packages/desktop/node_modules/electron/dist` missing, no `path.txt`).
  `bun install --frozen-lockfile` reported no changes; the repository's own installer
  (`node node_modules/electron/install.js`) then provisioned Electron 44.9.1 and `dist/electron.exe`.
- `%APPDATA%\openbots` contains only `requirements` and `skills`: **no model provider is configured**,
  so the requested prompt ("Create a simple TypeScript application with unit tests…") cannot be run by
  an agent in this environment.

Status: **Blocked** — the desktop workflow was not exercised, and no screenshots are claimed. What the
E2E would have exercised is covered at the tool level by §3 (discovery, approvals with exact commands,
build/test results, nested verification, no false completion), except that To-Do checklist rendering
and activity-card de-duplication in the UI were **Not Tested**.

## 7. Remaining blockers and release recommendation

Blockers, in order:

1. **npm/node execution in the AppContainer** (§1.4b) — reproduction: any `package.json` project with a
   `build`/`test` script. Established so far: `node -e` runs in ~4 s; `node` running a project script
   works with the symlink flags; npm's CLI stalls >90 s with no output; the stall is not network, not
   synchronous I/O tracing, and not the `C:\` ancestry (a mapped-drive install stalls the same way).
   Next step: attach a debugger or `--cpu-prof` to the stalled child, or capture its syscalls with
   `Procmon`, to identify the exact operation it blocks in.
2. **Maven** (§1.3) — needs a per-user JDK; the tool now reports exactly that instead of an opaque
   failure.
3. **Desktop E2E** (§6) — needs a configured model provider, and should run on a machine with one.
4. **macOS** — no host; all macOS results are **Not Tested**.
5. **GitHub Actions** — jobs still cannot start (billing); local results are not CI results.

Recommendation: **do not approve Gate B yet.** The nested-workspace and false-success defects are
resolved and verified, and Maven's blocker is now precise, but a successful npm build/test inside the
sandbox is unproven and the batch-shim path is a real gap in Windows coverage.

## 8. Git working-tree status

No commit, stage, push, pull request, merge, force-push or discard was performed.

```
 M packages/core/src/build/execute.ts
 M packages/core/src/build/executable.ts
 M packages/core/src/process/runtime.ts
 M packages/core/src/process/runtime/darwin.ts
 M packages/core/src/process/runtime/shared.ts
 M packages/core/src/process/runtime/windows.ts
 M packages/core/src/session/task-context.ts
 M packages/core/src/shell.ts
 M packages/core/src/tool/plugin/build.ts
 M packages/core/test/task-context.test.ts
?? packages/core/test/tool-build-integration.test.ts
?? doc/fix/build-verify/GATE-B-LOCAL-VERIFICATION.md
?? packages/core/--cleanup.txt        (not ours; left untouched)
```


## Final acceptance review (independent)

Reviewed at HEAD `1439b0ff` on `feature/OB-build-execution` (base `830138cc`, `origin/main` `f02a5f00`,
branch 1 ahead / 1 behind, `git merge-tree` reports no conflict markers). Working tree holds one
untracked file, `packages/core/--cleanup.txt` (0 bytes, predates this work, not part of the change).

### Architecture and execution flow

`build_verify` → `BuildRun.run` → `BuildExecute.verify` (collect → detect → resolve → plan) → `Shell.Service`
(create → `ShellAuthorize.prepare` → `Runtime.plan` → launcher) → evidence. No second executor exists:
every command inherits approval, sandbox roots, timeout, cancellation and output capture from the shell
tool. Runtime discovery is one module (`process/runtime`) with per-platform tables; the build path reuses
it rather than keeping its own executable list.

Findings, all P2:

- `session/task-context.ts` imports `touchesCode` from `tool/plugin/build.js`, so session evidence logic
  depends on a tool implementation module; a shared predicate would sit better in the build module.
- `Runtime.plan` scans the command a second time with `externalExecutable` after the early allowlist
  check, so every sandboxed command is parsed twice.
- Detection and execution cover different sets: detection plans gradle, dotnet, go, rust and flutter,
  while the Windows and macOS runtime tables authorize only bun, node, npm, npx, git, python, mvn. A Go
  or Rust project is detected and then refused at planning time. This is honest (it never claims to run
  them) but should be stated in user-facing copy.
- No hardcoded user paths or environment-specific assumptions were found; machine layout entries such
  as `C:\Program Files
odejs` are discovery candidates that are refused when they cannot be granted.

### Technology matrix (this host, Windows 11, AppContainer launcher)

| Technology | Detection | Build | Test | Nested/monorepo | Failure handling | Sandbox | Windows | macOS |
|---|---|---|---|---|---|---|---|---|
| Node.js / npm | Passed | **Failed** | **Failed** | **Failed** (npm monorepo) | Failed (does not return) | Passed (harness) | **Failed** | Not Tested |
| Bun | Passed | Passed | Passed | Passed | Passed | Passed | Passed | Not Tested |
| Python / pytest | Passed | Passed | Passed | Passed | Passed | Passed | Passed | Not Tested |
| Java / Maven | Passed | Blocked | Blocked | Blocked | Blocked (precise refusal) | Passed (refusal) | Blocked (JDK) | Not Tested |
| Java / Gradle | Passed | Blocked | Blocked | Blocked | Blocked | n/a | Blocked (not authorized) | Not Tested |
| .NET | Passed | Blocked | Blocked | Blocked | Blocked | n/a | Blocked (not authorized) | Not Tested |
| Go | Passed | Blocked | Blocked | Blocked | Blocked | n/a | Blocked (not authorized) | Not Tested |
| Rust | Passed | Blocked | Blocked | Blocked | Blocked | n/a | Blocked (not authorized) | Not Tested |

No technology is marked verified on the strength of planning alone: every "Passed" above comes from a
real command executed through the registered tool.

### Test evidence

| Suite | Result |
|---|---|
| `test/tool-build-integration.test.ts` (production interface) | **28 pass / 5 fail / 2 errors** |
| Build planner, runtime, sandbox, shell, task context batch (33 files) | **564 pass / 64 skip / 5 fail** |
| `build-collect.test.ts` alone | 12 pass / 0 fail |
| `shell.test.ts` alone | 10 pass / 0 fail |
| `tool-shell.test.ts` alone | 67 pass / 63 skip / 4 fail |
| `runtime-platform.test.ts` alone | 7 pass / 0 fail |
| `bun run check` (repo root) | 34/34 tasks successful |
| `script/windows-npm-acceptance.ps1` | 15 PASS / 0 FAIL / 2 NOT RUN |

The five integration failures are all npm and all reach the 240 s bound: `selects one npm package of a
monorepo by its directory`, `builds and tests a real npm project`, `reports an npm compilation failure`,
`reports an npm test failure`, `reports a missing dependency instead of a pass`. The stated baseline for
this work was 31 passed / 2 failed; **three more npm cases now time out instead of failing fast**, which
is a regression in evidence for this branch even though the underlying npm blocker predates it.

The four `tool-shell` failures and one `build-collect` timeout are timeouts at the 5 s default. The
`build-collect` case passes alone (12/0), so that one is load-induced; the `tool-shell` four reproduce in
isolation and are PowerShell startup cost on this host, not a build-path defect.

### Security review

No new sandbox bypass, no unsandboxed fallback, and no test weakness was introduced. Confirmed at source
level: commands are quoted by `BuildQuote` (unknown syntax blocks instead of being escaped by guesswork);
absolute programs are matched against the located-runtime allowlist, so executable substitution is
refused; `externalExecutable` reads a quoted path as a whole, so a path containing spaces cannot smuggle
an ungranted binary; working directories are canonicalised and refused when they escape the project;
`JAVA_HOME` and the local Maven repository are granted read-only; the harness confirms read denial,
cross-project denial, network denial and permission rejection inside the container.

Open security-adjacent findings: the drive-mapping leak (§1.4c, P1) and the npm hang itself (P0), which
currently consumes a 240 s budget per npm command.

### Runtime configuration requirements

- Packaged launcher: `bun run --cwd packages/core build:sandbox-launcher`.
- Per-user Node (and npm) under `%LOCALAPPDATA%\openbotsuntimes
ode`; a machine-wide Node cannot be
  granted. Per-user Python under `%LOCALAPPDATA%\openbotsuntimes\python`.
- Maven: `MAVEN_HOME` or PATH, plus a **grantable** JDK; `JAVA_HOME` must point at a per-user install.
- Gradle, .NET, Go and Rust have no runtime authorization yet, so their projects are refused, not run.

### Troubleshooting

- `runtime_missing` after a toolchain was found means the command named a program outside the located set.
- `runtime_install_protected` means the installation's ancestors are protected; install per-user.
- A command that produces no output and no exit for minutes is the npm hang; there is no workaround in
  this branch.
- Leftover `subst` mappings from an interrupted run: `subst <letter>: /d` after checking it maps into
  `%TEMP%\openbots-tool-*`.

### Release decision

**BLOCKED.** npm is a P0 acceptance criterion and does not pass: five production integration tests fail,
three of them having regressed from fast failure to timeout on this branch, and the acceptance criterion
"real npm build and test execution passes" is unmet. Maven (P0 in this task), Desktop E2E (P1) and the
sandbox resource leak (P1) are also unresolved. The Python defect, the false-success defect, the nested
workspace defect and the runtime-discovery defect are fixed and verified.
