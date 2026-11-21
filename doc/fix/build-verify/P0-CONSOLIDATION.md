# P0 consolidation — corrected defect tracker and root causes

Status: **npm execution is fixed and verified on Windows. Gate B remains BLOCKED** on Maven, macOS and
Desktop E2E. Statuses below are measured, not inferred from a passing unit test.

Corrections to the previous revision of this document are marked. The earlier revision claimed the
drive lifecycle was resolved and left npm "open"; both were wrong in the ways §1 and §3 record.

## 1. Corrected defect tracker

| ID | Defect | Corrected status | Evidence |
| --- | --- | --- | --- |
| D-01 | npm execution through `build_verify` | **FAILED → now PASSED (Windows)** | 7/7 npm integration tests pass; root cause in §3 |
| D-02 | Sandbox drive recovery | **PARTIALLY VERIFIED** | Allocation, ownership and release are tested; success, failure and timeout runs leave no mapping. Crash, forced kill and concurrent-process recovery are **unit-tested only**, not integration-tested |
| D-03 | Launcher provenance | **DEVELOPMENT VERIFIED** | Manifest records `sourceDigest`; a stale artifact is refused in a source checkout. Packaged behaviour is **not verified** |
| D-04 | OpenBots branding | **PARTIALLY VERIFIED** | Default identity and user agent fixed and tested. Other application-owned legacy identifiers remain (§5) |
| D-05 | Gate B | **BLOCKED** | Maven blocked on the machine-wide JDK; macOS not tested; Desktop E2E blocked on provider configuration |
| D-06 | Duplicate blocked-command evidence | **NOT STARTED** | — |
| D-07 | Desktop context compaction | **NOT STARTED** | — |
| D-08 | Script execution (Phase E) | **NOT STARTED** (architecture only) | — |

A passing unit test does not establish production execution success: D-02 is exactly that case, and the
timeout that leaked `Z:` happened with a green allocator suite.

## 2. Root cause of the npm stall (confirmed)

The stall was **not** npm, not the sandbox, not the substituted drive, and not a timeout budget. It was
the **length of the sandbox scratch path**.

`Shell.Service` created each execution's scratch directory at
`<global data>/shell/<sha>/sandbox/<id>` — about 150 characters before npm added anything. npm places
its cache (`npm_config_cache`) below that directory and writes per-request temporary entries inside
`_cacache`, which pushed the paths past the platform limit. Inside the container the command then stopped
making progress silently: no output, no error, until the launcher's deadline.

### Evidence

Driving the packaged launcher directly (`script/npm-diagnostic.ps1`, added by this work), each row
changing one variable:

| Row | Shape | Result |
| --- | --- | --- |
| `cmd-npm-version--flags` | `cmd /c npm --version`, real cwd, `NODE_OPTIONS` set | OK, 1.6 s, `11.11.0` |
| `cmd-npm-version--no-flags` | same, no `NODE_OPTIONS` | FAIL, `EPERM: lstat 'C:\'` |
| `cmd-npm-run-build--flags` | `cmd /c npm run build` | OK, 1.7 s, `BUILT_OK` |
| `cmd-npm-run-build--no-flags` | same, no `NODE_OPTIONS` | FAIL, `EPERM: lstat 'C:\'` |
| `node-npm-cli-build--flags` | structured `node npm-cli.js run build` | OK, 1.4 s |
| `cmd-npm-run-build--subst` | same as row 3 from a substituted drive root | OK, 1.8 s |
| `node-npm-cli-build--subst` | structured, from a substituted drive root | OK, 1.5 s |
| `node-test-discovery--flags` | `node --test` | **stall** (deadline) |
| `node-test-isolation-none` | `node --test --test-isolation=none` | OK, 1.3 s, 1 pass |
| `node-spawn-child` | `spawnSync(node, …)` from node | **stall** |
| `node-spawn-async-inherit` | `spawn(node, …)` from node | OK, 1.3 s, `exit=0` |
| `powershell-node-build--subst` | PowerShell starting Node from `Z:\` | OK, 2.0 s |
| `powershell-cmd-npm--subst` | PowerShell starting `npm.cmd` from `Z:\` | OK, 2.2 s |

The launcher-level shapes all work, so replaying the **production request verbatim** isolated the
remainder. Only one variable mattered:

| Replay | Change | Result |
| --- | --- | --- |
| verbatim production request | — | **stall**, empty capture, 3 processes, `timeout` |
| reduced environment (6 keys) | environment | still stall |
| only the project root granted | grants | still stall |
| without decision/capabilities/cancel-file/budget | request metadata | still stall |
| capture and scratch under a **short** path | path length | **OK, 1.6 s, `npm-built`** |
| capture and scratch under a **155-character** path | path length | **stall** |

Two independent secondary findings came out of the same matrix:

- `node --test` cannot isolate a test file in a child process inside the container (`spawnSync` of a
  Node child deadlocks; asynchronous `spawn` works). The runtime now passes `--test-isolation=none`, so a
  project's own `node --test` script finishes unchanged.
- Node cannot canonicalise a module path whose ancestors the AppContainer cannot read, which is why
  `NODE_OPTIONS=--preserve-symlinks-main --preserve-symlinks` is required for every Node-family
  executable, not only npm.

## 3. Production fix

`packages/core/src/shell.ts`:

- the per-execution scratch directory is `%TEMP%\ob-sbx-<execution id>` instead of a path under the
  global data tree, keeping npm's cache and temporary entries well inside the path limit;
- the scratch tree is removed when the execution settles — success, failure, timeout or cancellation —
  which also closes the "abandoned `openbots-tool-*` and `ob-sbx-*` trees" leak.

`packages/core/src/process/runtime/windows.ts`:

- `NODE_OPTIONS` carries the two symlink-preserving flags and `--test-isolation=none`, for `node`, `npm`
  and `npx`. Confinement is unchanged: the operating system still checks every path the process opens,
  and the network stays denied.

No timeout was raised, no test expectation was changed, no grant was widened, and nothing runs outside
the sandbox.

## 4. Verification (Windows, this host)

| Check | Command | Result |
| --- | --- | --- |
| npm production integration | `bun test test/tool-build-integration.test.ts -t "npm projects"` | **Pass** — 6 pass, 0 fail, exit 0, 2.2–7.7 s per case (previously 240 s stall) |
| npm monorepo selection | `-t "selects one npm package of a monorepo by its directory"` | **Pass** — 7.4 s |
| Nested unicode project | `-t "verifies a nested project at a path with spaces and unicode"` | **Pass** — 4.7 s |
| Drive mappings after the runs | `subst` | **Clean** — no `W:`–`Z:` left behind |
| Launcher diagnostic | `script/npm-diagnostic.ps1` | **PASS** for every supported shape; 12 expected failures documented above |
| Affected unit tests | `bun test test/app.test.ts test/sandbox-drive.test.ts test/sandbox-lifecycle.test.ts` | **Pass** — 18 pass, 0 fail |
| Package typecheck | `bun run typecheck` | **Pass** — 0 errors, 2110 files |

## 5. Remaining known limitations

- **Branding (D-04).** The default `User-Agent` and `x-openbots-client` are OpenBots, with a regression
  test. The namespace migration has since run: configuration discovery reads `openbots.json(c)` and
  `.openbots` (with `opencode.json(c)`, project `.opencode`, the legacy system directory and
  `ai.opencode.managed` still read below them), test roots are `openbots-core-test-*`, plans live in
  `~/.openbots/plan`, and the global skill watch is `~/.config/openbots` with `~/.config/opencode`
  kept as a read-only migration source. Still legacy: the git snapshot artifacts
  (`opencode.gitconfig`, `index.opencode-*`, `.opencode-probe`, `opencode-pack.lock`) and the
  `x-opencode-session` header.
- **Drive recovery (D-02).** Crash, forced-kill and two-process concurrency are covered by the allocator
  suite against an injected drive table, and `test/sandbox-drive-integration.test.ts` now covers a real
  process: an allocating instance is killed with SIGKILL, its substitution survives, and a second
  instance releases the letter and leaves an empty ledger. Two-process concurrent allocation is still
  covered by the injected table only.
- **Launcher provenance (D-03).** Verified in a source checkout. A packaged application ships no
  launcher source, so it records and compares nothing — that path is unverified, not proven safe.
- **Maven (D-05).** `JAVA_HOME` is `C:\Program Files\Microsoft\jdk-17.0.20.8-hotspot`, which a standard
  user cannot grant to an AppContainer. A per-user JDK 17+ is required; **installing one needs your
  approval.** Proposed plan: Eclipse Temurin 17 LTS (or Microsoft OpenJDK 17) from the vendor's official
  page with the published SHA-256, installed to `%LOCALAPPDATA%\openbots\runtimes\java`, `JAVA_HOME`
  pointed at it, ~300 MB. No machine-wide policy was changed.
- **macOS.** Not tested anywhere in this work; no host was available. Nothing here is claimed for it.
- **Desktop E2E.** Blocked: no model provider configured.
- **Duplicate evidence (D-06), compaction (D-07), script execution (D-08).** Not started.

## 6. CI and merge protection

PR #114 merged while `packages/core/test/app.test.ts` was failing on `main`, so mandatory verification
did not gate the merge. GitHub Actions cannot start jobs on this repository (billing), so required
checks currently prove nothing regardless of branch protection. No repository setting was changed.

Recommended release gate: `check` and `test` required on `main`; CI must run the npm and Python
integration groups on Windows; and a release is only READY when every mandatory group reports zero
failures and zero unverified cases — an unverified group is BLOCKED, never PASSED.

## 7. Release readiness

**Not ready.** npm execution now passes on Windows with a measured root cause and no timeout change.
Gate B stays blocked by Maven, macOS and Desktop E2E, and three P1/P2 workstreams are not started.
