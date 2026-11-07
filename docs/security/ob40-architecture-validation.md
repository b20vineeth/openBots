# OB-40 architecture validation: Windows and macOS sandbox

Status: **analysis and planning only**. No code, defaults, policies, branches, launcher artifacts,
ACLs, or dependencies were changed. Nothing in OB-40 or Phase 1 is marked complete.

Evidence base: `origin/main` = `5a8bdd20`. Windows results below were produced **in this session** on
the validation host through the packaged launcher (`openbots-sandbox.exe`, version 0.7.0, protocol 2,
sha256 `a4ab0f20…`). No macOS host existed, so every macOS row is `NOT TESTED`/`BLOCKED`.

This document supersedes `phase-1-cross-platform-plan.md` where they differ; that file remains as the
prior inventory.

---

## 1. Current implementation assessment (Phase 1 audit)

### 1.1 What is implemented and verified

| Component | Location | Guarantee | Status |
|---|---|---|---|
| `SandboxService` | `core/src/sandbox/service.ts` | Stored policy, revision, elevations, revocation, kills live jobs on policy change | IMPLEMENTED / VERIFIED (unit) |
| `SandboxPolicy` | `core/src/sandbox/policy.ts` | Mode precedence, read-only denials mandatory, fallback to read-only on unreadable row | IMPLEMENTED / VERIFIED (unit) |
| `SandboxLaunch` | `core/src/sandbox/launch.ts` | Project-root plan, refusal instead of degradation | IMPLEMENTED / VERIFIED (unit) |
| `SandboxRequest` | `core/src/process/sandbox-request.ts` | Protocol v2 build + validation, secret/reserved env refusal | IMPLEMENTED / VERIFIED |
| `ProcessBudget` | `core/src/process/budget.ts` | Per-category budgets, driver capability gate | IMPLEMENTED / VERIFIED |
| `ProcessEnvironment` | `core/src/process/environment.ts` | Runtime allowlist, secret name/value filtering | IMPLEMENTED / VERIFIED |
| `Runtime` | `core/src/process/runtime.ts` | Toolchain discovery, grant plan, junction rejection, install policy | IMPLEMENTED / VERIFIED (Windows only) |
| `WindowsSandboxDriver` | `core/src/filesystem/windows-driver.ts` | Manifest hash, protocol window, live allow/deny self-test, cached | IMPLEMENTED / VERIFIED |
| Launcher | `core/native/windows-sandbox/launcher.cs` | Per-execution AppContainer, DACL grant+revoke, Job Object, timeout, cancel, output sink | IMPLEMENTED / VERIFIED |
| Shell integration | `core/src/shell.ts` `planFor`/`startSandboxed` | Only confinable agent path; fail-closed | IMPLEMENTED / VERIFIED |
| Commit/env isolation | launcher `ApplyEnvironment` + `SandboxRequest.environment` | No inherited secrets, PATH rebuilt, git config redirected | IMPLEMENTED / VERIFIED (by construction) |

### 1.2 What is missing or unverified

| Item | Finding |
|---|---|
| macOS driver | **Missing entirely.** `FilesystemIsolation.probe()` returns `{ driver: "none", enforced: false }` for darwin. Grep for `seatbelt|sbpl|sandbox_init|sandbox-exec` across `packages/**` returns one string literal — the refusal message. |
| Execution gateway | **Missing.** Shell is the only surface that consults the sandbox; PTY, persistent PTY, MCP stdio, plugins, custom CLI, background workers and subagent tool calls spawn directly. |
| Default-on | **Missing.** `SandboxLaunch.owns(policy)` is false for a project that never stored a policy, so the default is an ordinary spawn. |
| Startup verification | **Missing.** `FilesystemIsolation.verify()` runs lazily on the first sandbox-owned command (`shell.ts:294`). No readiness state, no UI state, no stale cleanup. |
| Capability model | **Boolean per driver**, not per-capability tri-state; `SandboxDriver.probe()` hardcodes `network: "unavailable"`. |
| Audit store | **Missing.** Fields are designed in `ob40q/02` §6; nothing writes them. |
| Launcher packaging | **Missing.** `openbots-sandbox.exe` appears in no `electron-builder` `extraResources` entry; `bin/` is gitignored. A packaged build cannot verify. |
| Launcher signing | **Missing.** `bin/` holds seven hand-built variants; no Authenticode, no CI build. |
| Python | **Missing.** `Runtime.executables` is `["bun","node","npm","npx","git"]`; a `python` command is not resolvable inside the container. |
| Windows ARM64 | **Missing.** `publish.yml` packages arm64 Windows; no arm64 launcher exists. |
| macOS test evidence | **Missing.** MAC-01…MAC-14 and SUP-01…SUP-08 have never executed. |

### 1.3 Filesystem root cause, established from the host

`icacls C:\` on the validation host:

```
C:\ S-1-15-3-600613-1-1-687278551-2536506766-709235992:(RX)
    BUILTIN\Administrators:(OI)(CI)(F)
    NT AUTHORITY\SYSTEM:(OI)(CI)(F)
    BUILTIN\Users:(OI)(CI)(RX)
    NT AUTHORITY\Authenticated Users:(OI)(CI)(IO)(M)
    NT AUTHORITY\Authenticated Users:(AD)
    S-1-15-3-65536-1888954469-…-700089176:(S,RD,X,RA)
    Mandatory Label\High Mandatory Level:(OI)(NP)(IO)(NW)
```

There is **no `ALL APPLICATION PACKAGES` (S-1-15-2-1) ACE**, and an AppContainer token's user groups
are deny-only, so `BUILTIN\Users` does not apply. Two conclusions follow:

1. The container cannot even read the volume root's *attributes*, which is why `dir C:` reports
   `Access is denied.` while `type %SystemRoot%\win.ini` succeeds — System32 carries package-readable
   entries, the root does not.
2. Any fix must name a SID that is actually in the token: the per-execution package SID (unique each
   run, unusable for a one-time ACE) or a **capability SID** (`S-1-15-3-…`). The machine already
   carries two such ACEs on `C:\`, so the pattern is established by other software.

---

## 2. Windows architecture validation (Phase 2)

### 2.1 Live results

All cases ran through the packaged launcher with a read-write project root, no `internetClient`
capability, and only System32 plus explicitly granted runtime directories on `PATH`.

| # | Case | Result | OS evidence |
|---|---|---|---|
| 1 | `cmd /c echo BASELINE_OK` | **PASS** | exit 0, output captured |
| 2 | `curl http://1.1.1.1` | **PASS (denied)** | `curl: (7) Failed to connect to 1.1.1.1:80 after 1 ms: Could not connect to server` |
| 3 | `curl http://example.com` | **PASS (denied)** | `curl: (6) Could not resolve host: example.com` |
| 4 | `dir C:` (volume root) | **PASS (denied)** | `Access is denied.` |
| 5 | `type %SystemRoot%\win.ini` | **PASS** | file content returned |
| 6 | `powershell -Command $PSVersionTable.PSVersion.Major` | **PASS** | `5` |
| 7 | `git --version` (runtime granted) | **PASS** | `git version 2.56.0.windows.2` |
| 8 | `git init` in a fresh project | **FAIL** | `error: cannot lock ref 'HEAD': unable to create directory for …/proj/.git/HEAD`; `.git/config`, `.git/refs` created |
| 9 | `git init --separate-git-dir=%TEMP%\gd` | **FAIL** | `fatal: Invalid path 'C:/Users': Permission denied` |
| 10 | `git status` from a project whose parent is not granted | **FAIL** | `fatal: failed to stat '…/AppData/Local/Temp/obprobe2': Permission denied` |
| 11 | `python --version` | **FAIL (unsupported)** | `'python' is not recognized …` — not in the allowlist and not on the rebuilt PATH |
| 12 | `C:\Python314\python.exe --version` | **FAIL (unsupported)** | `The system cannot find the file …` — absolute path outside granted roots |
| 13 | Acceptance suite (`windows-launcher-acceptance.ps1`, 13 cases, protocol 1 accepted) | **PASS** | `SUMMARY passed=13 failed=0 DECISION=PASS`; includes timeout → exit 124, cancellation → exit 125, junction/cross-project/protected denials, `SECRET_IN_ENVIRONMENT`, `INVALID_ISOLATION` |
| 14 | Driver/runtime/request suites | **PASS** | 29 pass, 0 fail, 6.44 s |

Two findings beyond the committed OB-40S notes:

- **Network denial is now measured, not assumed.** Both IP egress and DNS fail at the OS with no
  `internetClient` capability. `network.deny` is a real Windows guarantee.
- **Ancestor traversal is a second, distinct defect.** Cases 9 and 10 show git also statting above
  the granted root. A project nested inside a parent directory (monorepo subdirectory, `~/src/proj`)
  therefore has Git failures that `git init` alone does not explain.

### 2.2 The volume-root problem: options compared

| Option | Admin needed | Narrows to | Fixes Node/npm | Fixes `git init` | Verdict |
|---|---|---|---|---|---|
| **A. Narrow capability-SID ACE on each fixed-volume root** — `S-1-15-3-<OpenBots capability>`, mask `FILE_READ_ATTRIBUTES|SYNCHRONIZE`, non-inheriting, no write/delete | Yes, once | Only containers holding the OpenBots capability SID | Yes (pending verification that RA+S satisfies libuv) | Yes | **Recommended if any provisioning is accepted** |
| B. `ALL APPLICATION PACKAGES:(RX)` on `C:\` | Yes, once | Every AppContainer app on the machine | Yes | Yes | **Rejected** — widest possible grant, unrelated apps benefit |
| C. Per-user runtimes only (`%LOCALAPPDATA%\openbots\runtimes`) | No | Runtime grants only | **No** — grant succeeds, root stat still fails | No | Necessary but not sufficient; keep as the default no-elevation path |
| D. Project on a user-owned volume root | No | That volume | Only if the volume's root DACL is writable by the user | Same | Niche workaround; `D:\` here is Administrators-owned, so not generally available |
| E. Pre-create `.git` / use `--separate-git-dir` | No | — | No | Masks the cause; case 9 proves separate-git-dir still fails | **Rejected** as a workaround |
| F. Restricted token + Job Object (drop AppContainer) | No | Nothing | Yes | Yes | **Rejected** — removes filesystem confinement |
| G. Windows VM tier (Hyper-V / Windows Sandbox) for full budget contract | Yes, once (feature enable) | Whole machine per project | Yes | Yes | Viable Tier-C option, symmetric with macOS; heavy and Pro/Enterprise-gated |

**Recommendation (D-2):** keep C as the default path, and make **A** an explicit, consented,
one-time provisioning step performed by an elevated installer path, with the ACE removed on
uninstall. The app must remain fully functional (with named refusals) without it. Currently the
installer is `oneClick: true, perMachine: false`, so no elevation exists at all; adding A requires a
deliberate elevated action, not an automatic ACL write.

**Not done and not claimed:** that `FILE_READ_ATTRIBUTES|SYNCHRONIZE` is sufficient for libuv's
open on the volume root. That is a testable hypothesis (see §7, W-ROOT-1), and no ACL was changed in
this phase.

---

## 3. macOS architecture validation (Phase 3)

### 3.1 Mechanism comparison

| Mechanism | Filesystem | Read-only project | Process count | Memory | Tree kill | Network | Native toolchains | Startup | Signing/notarization | Distribution |
|---|---|---|---|---|---|---|---|---|---|---|
| **Seatbelt launcher** (deny-default SBPL, applied by a signed helper) | Strong, kernel path rules | Yes (read-only rule set) | **No** (`RLIMIT_NPROC` is per-user) | Per **process** (`RLIMIT_AS`) only | Process group; `setsid` escapee survives | `(deny network*)` yes; destinations **no** | **Yes** — Xcode, Swift, Node, Bun, Python, MCP, CLI | ~10 ms/exec (unmeasured) | Developer ID + notarization works (private API not scanned) | Direct download; not App Store |
| **Virtualization.framework, macOS guest** | Strong (VM + virtiofs) | Yes (read-only share) | **No** — macOS guests have no cgroup equivalent | VM RAM cap | Guest process group — same gap | Guest network configurable | Yes, but **Apple Silicon only**, guest ≤ host, 2 concurrent macOS guests/HW, no nesting | Boot-bound (~seconds) | Sign + notarize + IPSW/installer pipeline | Heavy; IPSW install, license acceptance |
| **Virtualization.framework, Linux guest** | Strongest (only the share exists) | Yes | **Yes** — `pids.max` | **Yes** — `memory.max` | **Yes** — `cgroup.kill` | `nftables`, destinations enforceable | **No** — Xcode/Swift/xcodebuild/Homebrew/native modules impossible | Boot-bound | Sign + notarize + image channel | Works on Intel **and** Apple Silicon |
| App Sandbox + helper | Container + security-scoped bookmarks | Partially | No | No | No | Boolean entitlement only | Poor for dynamic per-project roots | Fast | Required entitlements | App Store/Developer ID |
| Endpoint Security | No (event authz) | No | No | No | No | No | n/a | n/a | Apple-granted entitlement, root daemon | Not a sandbox |
| Hybrid: Seatbelt for native + Linux guest for contract | Both | Yes | Guest only | Guest only | Guest only | Guest only | Native yes; guest no | Varies | Both pipelines | Both |

Facts that constrain the choice (verified from Apple documentation and platform behaviour):

- macOS guests are **Apple Silicon only**; Intel Macs cannot boot a macOS guest at all.
- At most **two macOS guests** may run concurrently per host, enforced by the framework (EULA §2.B.iii).
- No nesting; a macOS guest cannot host another VM.
- A macOS guest does **not** provide cgroups, so it relocates the process-count and tree-kill gap
  rather than solving it.
- Seatbelt's `sandbox_init` has been deprecated since 10.8; the parameterized variant is private.
  Notarization does not reject private API use, but Apple offers no compatibility contract.

### 3.2 Conclusion no mechanism escapes

**No available macOS mechanism satisfies both "full contract" (kernel-enforced per-tree process
count and complete tree termination) and "native macOS toolchains".** Seatbelt and macOS guests get
the toolchains and miss the budget guarantees; a Linux guest gets the guarantees and loses
Xcode/Swift/Homebrew. This is a product-scope decision, not an engineering gap.

### 3.3 Recommended macOS architecture

**Two explicit tiers, with native workflows preserved and unsupported ones refused by name.**

- **Tier N (native, default for macOS projects):** signed, notarized Seatbelt launcher.
  - Kernel-enforced: project-scoped filesystem (read-only or read-write), denial of everything
    outside the roots, network deny, per-process memory `rlimit`, timeout, cancellation.
  - **Supervised, not kernel-enforced:** process-count cap and descendant termination. A small
    supervisor samples the execution's process group via `libproc`/`sysctl` and kills the group when
    a cap is exceeded, and walks `ppid` to reach detached descendants. Report these as
    `supervised`/`partial`, never as verified capability parity with Windows.
  - Readiness, audit and UI must state the supervision level. `network.allow` stays refused.
- **Tier C (contract, opt-in per project):** Linux guest via Virtualization.framework with cgroups
  v2 (`pids.max`, `memory.max`, `cgroup.kill`), project-only virtiofs share, `nftables` egress.
  A macOS-native command (`xcodebuild`, `swift`, `xcrun`, Homebrew-only tools) inside Tier C is
  **refused with a named reason** rather than attempted — the "silent unsupported execution"
  failure mode this package forbids.
- **Intel Macs:** Tier C only for confined execution; Tier N is available on Intel too (Seatbelt is
  arch-neutral), but Tier C's macOS-guest variant is impossible, so Intel never gets a VM tier.

Consequence: the budget contract must gain a **per-platform required set** (D-5), or Tier N cannot
ship at all (the current `ProcessBudget.validate({requires:{activeProcessLimit:true}})` denies every
macOS shell). If the contract may not change, macOS shell stays refused — the present fail-closed
behaviour — and macOS-native confinement is a v1.x deliverable.

### 3.4 Native workflow assessment

| Workflow | Tier N (Seatbelt) | Tier C (Linux guest) | Statement |
|---|---|---|---|
| Xcode / `xcodebuild` / `swift` | Expected to work (profile grants Xcode dirs; unverified) | **Impossible** | Must be refused in Tier C by name |
| `git` | Workable (credential helper emptied, agent socket outside profile) | Works | |
| Node / npm / Bun | Workable (Homebrew and nvm layouts need per-runtime grants) | Works | |
| Python | Workable (system + pyenv + Homebrew) | Works | |
| MCP servers | Workable (stdio confinement; servers needing network are refused) | Works | |
| Custom CLI | Workable with per-tool grants | Works | |
| App Store builds, codesign against the user's keychain | **Blocked** — keychain lies outside the profile | Blocked | Must be documented and refused, not silently attempted |
| iOS simulator / device deployment | Unverified; simulator state is outside the project | Impossible | Release blocker unless scoped out |

None of these rows is a test result: no macOS host existed. They are the **hypotheses MAC-01…MAC-14
must settle** before any macOS claim.

---

## 4. Shared execution gateway design (Phase 4)

### 4.1 Placement and boundary

Per the repository's dependency rule (Schema → Core/Protocol → Server), the gateway is **Core**:

```
packages/core/src/execution/
  gateway.ts      execute(request) → Effect<Handle, Refusal>
  plan.ts         policy revision + kind → SandboxPlan (pure)
  driver.ts       tri-state capability registry + platform selection
  drivers/windows.ts   wraps FilesystemIsolation/launcher protocol
  drivers/darwin.ts    Seatbelt launcher (Tier N) / guest agent (Tier C)
  audit.ts        append-only execution records
packages/core/src/trusted/process.ts   trusted application spawns; import-banned from tools/plugins
packages/core/test/architecture/no-direct-spawn.test.ts
```

### 4.2 Request and plan

```ts
type Kind = "shell" | "pty" | "mcp" | "plugin" | "cli" | "background" | "subagent" | "automation"

interface ExecutionRequest {
  kind: Kind
  projectID: string; sessionID: string; agent?: string
  executable: string; args: readonly string[]; cwd: string
  environment?: Readonly<Record<string, string>>  // explicit values only
  budget?: Partial<Budget>; interactive?: boolean
  // deliberately absent: roots, capabilities, network mode, grants
}

interface SandboxPlan {
  executionID; correlationID; projectID; policyRevision
  kind; executable; args; cwd
  environment: Readonly<Record<string, string>>
  roots: readonly { path; mode: "read-only" | "read-write" }[]
  tempRoot; outputSink: { root; file }; cancelFile
  budgets: { runtimeMs; outputBytes; memoryBytes?; processes? }
  network: { mode: "deny" }              // "allow" refused until OB-40V
  capabilities: readonly CapabilityName[]
}
```

### 4.3 Single control flow

```
tool / plugin / MCP / PTY / background / subagent
   → gateway.execute(request)
      1. platform detection            process.platform → driver registry
      2. capability verification        probe() tri-state; verify() cached by artifact+OS build
      3. runtime discovery              platform module (Windows Runtime / macOS Runtime)
      4. policy evaluation              SandboxService.evaluate → allow/ask/deny (+revision)
      5. executable authorization       resolved realpath inside project or an allowlisted runtime
      6. filesystem grants              roots derived from policy only; read-only default
      7. environment sanitization       ProcessEnvironment.forChild; reserved names owned by launcher
      8. network policy                 deny, or refuse as unavailable when allow is requested
      9. resource limits                ProcessBudget.validate with per-platform required set
     10. process launch                 driver.spawn(plan) — never a bare spawn
     11. cancellation                   handle.terminate() → cancel file, then kill backstop
     12. termination                    whole tree, bounded grace, exit 124/125 semantics
     13. cleanup                        profile/ACL/temp removal, idempotent, stale sweep
     14. audit event                    before spawn and on termination; no command text
```

### 4.4 Enforcement rules

1. **No caller-supplied grants.** The gateway derives roots and capabilities from the stored policy
   revision; a tool names what to run, never what it may reach.
2. **One spawn boundary.** Agent-controlled code may not call `spawn`, `Bun.spawn`, `execFile`,
   `node-pty`, or `Environment.spawner` directly. `no-direct-spawn.test.ts` scans
   `packages/*/src` and fails on a new call site outside the gateway, drivers, and the trusted
   module.
3. **Tri-state capabilities.** `verified` (live-tested here), `unavailable` (not in this build),
   `unsupported` (platform cannot). `unavailable` is never treated as allowed.
4. **Per-kind fail-closed.** If a kind has no implementation on a platform, that kind is refused
   with a named reason while other kinds keep working; no kind silently uses the ordinary path.
5. **Trusted vs agent-controlled.** `TrustedProcess` is a separate module (updater, keystore,
   telemetry, provider clients) with an import boundary; the gateway offers no "trusted" flag.
6. **Audit without secrets.** Record driver, version, protocol, policy revision, decision, reason,
   roots, capabilities, budget, pid, exit, termination reason, denial counts. Never command text.

### 4.5 Per-kind mapping

| Kind | Roots | Budget | Interactive | Launch path |
|---|---|---|---|---|
| shell | project, policy mode | `shell` | no | launcher, output sink |
| pty | project, read-only default | `pty` | yes | launcher-backed PTY (ConPTY / `pty` in guest) |
| mcp | project read-only + tool dir read-only | `mcp` | long-lived | launcher stdio bridge |
| plugin | project read-only + plugin dir read-only | `cli` | no | launcher |
| cli | project read-only + executable dir read-only | `cli` | no | launcher |
| background | project, policy mode | `tool` | no | launcher, registry for revocation |
| subagent | inherits the tool it invokes | inherited | no | whatever the tool uses (gateway) |
| automation | project | `tool` | no | launcher |

---

## 5. Toolchain compatibility matrix

`VERIFIED` = executed under confinement in this session or in committed evidence with OS-level
output. `IMPLEMENTED` = code exists, no live run. `BLOCKED` = known failing, cause identified.
`UNSUPPORTED` = no mechanism. `NOT TESTED` = no evidence and no known blocker.

| Toolchain | Windows | Evidence | macOS Tier N | macOS Tier C | Notes |
|---|---|---|---|---|---|
| `cmd.exe` | **VERIFIED** | probes 1, 4, 5 | n/a | n/a | |
| PowerShell 5.1 | **VERIFIED** | probe 6 → `5` | n/a | n/a | profile dirs not granted |
| PowerShell 7 (`pwsh`) | **BLOCKED** | not installed; `Program Files` installs are ungrantable | n/a | n/a | needs per-user install |
| Bun | **VERIFIED** | `--version`, TS run, `bun test` (committed) | IMPLEMENTED (design) | VERIFIED-compatible (guest image) | Homebrew/nvm/system layouts untested |
| Node.js | **BLOCKED** | `EPERM lstat 'C:\'` (committed) | IMPLEMENTED | works in guest | root cause §2.2 |
| npm / npx | **BLOCKED** | same root cause | IMPLEMENTED | works in guest | |
| Git (existing repo) | **VERIFIED** | committed suite | IMPLEMENTED | works | |
| Git (nested project / ancestors) | **BLOCKED** | probe 10 → parent stat denied | untested | works | new finding |
| `git init` | **BLOCKED** | probe 8 → `cannot lock ref 'HEAD'` | untested | works | |
| Python | **UNSUPPORTED** | probes 11–12 | IMPLEMENTED | works | not in allowlist at all |
| MSBuild / CMake | **NOT TESTED** | no allowlist entry; VS installs under `Program Files` | n/a (Xcode) | n/a | Windows toolchain gap |
| Xcode / `xcodebuild` / Swift | n/a | — | IMPLEMENTED (grant Xcode dirs) | **UNSUPPORTED** | must be refused by name in Tier C |
| iOS simulator / codesign with user keychain | n/a | — | **BLOCKED** (keychain outside profile) | BLOCKED | scope decision |
| MCP stdio servers | **PARTIAL** | spawns, env allowlisted, **unconfined** | IMPLEMENTED | works | OB-40U |
| Custom CLI | **PARTIAL** | spawns, **unconfined** | IMPLEMENTED | works | OB-40U |
| PTY | **PARTIAL** | ConPTY launches, **unconfined**, full env | IMPLEMENTED | works | OB-40T |
| Test runners (vitest/jest) | **VERIFIED** (via Bun) / BLOCKED (npm) | committed | IMPLEMENTED | works | |

---

## 6. Security enforcement matrix (Phase 5)

| Capability | Windows AppContainer | macOS Tier N (Seatbelt) | macOS Tier C (Linux guest) | Shared contract |
|---|---|---|---|---|
| Project filesystem read | **VERIFIED** | IMPLEMENTED (unverified) | IMPLEMENTED (design) | required |
| Read-only project (write/delete denied) | **VERIFIED** | IMPLEMENTED | IMPLEMENTED | required |
| Deny outside-project access | **VERIFIED** (incl. junction) | IMPLEMENTED | IMPLEMENTED (nothing else exists) | required |
| Symlink/realpath escape denial | **VERIFIED** | IMPLEMENTED | IMPLEMENTED | required |
| Network deny | **VERIFIED** (TCP + DNS, this session) | IMPLEMENTED | IMPLEMENTED | required |
| Network destination allow-list | **UNSUPPORTED** (needs WFP) | **UNSUPPORTED** (needs Network Extension) | IMPLEMENTED (nftables) | refused as `unavailable` |
| Memory limit | **VERIFIED** (Job Object, committed) | **PARTIAL** (per process only) | IMPLEMENTED (`memory.max`) | per-platform set |
| Process-count limit | **VERIFIED** (Job Object) | **UNSUPPORTED** (kernel) / supervised | IMPLEMENTED (`pids.max`) | **decision required** |
| Timeout | **VERIFIED** (exit 124) | IMPLEMENTED | IMPLEMENTED | required |
| Cancellation | **VERIFIED** (exit 125) | IMPLEMENTED | IMPLEMENTED | required |
| Complete tree termination | **VERIFIED** (Job Object; acceptance case) | **PARTIAL** (`setsid` escape) | IMPLEMENTED (`cgroup.kill`) | **decision required** |
| Credential isolation | **VERIFIED** (by construction) | IMPLEMENTED | IMPLEMENTED (no host credentials) | required |
| Environment allowlist | **VERIFIED** | IMPLEMENTED | IMPLEMENTED | required |
| Executable authorization | **VERIFIED** (allowlist + realpath/junction) | IMPLEMENTED | IMPLEMENTED (image contents) | required |
| PTY confinement | **BLOCKED** (not implemented) | BLOCKED | BLOCKED | required |
| MCP / plugin / CLI confinement | **BLOCKED** | BLOCKED | BLOCKED | required |
| Startup verification | **BLOCKED** (lazy only) | BLOCKED | BLOCKED | required |
| Audit record | **BLOCKED** (no store) | BLOCKED | BLOCKED | required |
| Signed/notarized artifact | **BLOCKED** (unsigned, unpackaged) | BLOCKED (no helper) | BLOCKED (no image) | required |
| Launcher/supply-chain integrity | **PARTIAL** (hash manifest, unsigned) | PARTIAL | PARTIAL | required |

Legend: VERIFIED / IMPLEMENTED / PARTIAL / BLOCKED / UNSUPPORTED / NOT TESTED. No row is VERIFIED on
macOS: there was no host.

---

## 7. Cross-platform test plan

### 7.1 Structure

Every case records: OS build/version, arch, hardware, artifact hash + signature identity, exact
command, expected assertion, actual output, **kernel-level evidence**, and status. Application-level
refusal never counts as confinement evidence.

| Group | Windows | macOS |
|---|---|---|
| FS-01…FS-14 | existing + junction/8.3/long-path additions | MAC-01…MAC-04 |
| PS-01…PS-14 | existing + descendant absence after cancel | MAC-05, MAC-07, SUP-01…SUP-08 |
| NW-01…NW-07 | NW-01/02 now PASS; NW-04 refusal | MAC-06 |
| CR-01…CR-05 | add a real canary secret | MAC-10 |
| SV-01…SV-07 | none exist yet | none exist yet |
| PK-01…PK-04 | Authenticode verify + tamper | `spctl`, notarization, tamper |
| CV-01…CV-05 | after gateway | after gateway |
| W-ROOT-1…3 | volume-root hypothesis tests (below) | — |

New Windows cases required by this audit:

- **W-ROOT-1** — after a consented provisioned ACE with `FILE_READ_ATTRIBUTES|SYNCHRONIZE` only:
  `node script.js`, `npm --version`, `git init` succeed; a write to `C:\` still fails.
- **W-ROOT-2** — nested-project case: `git status` inside a subdirectory of a granted root, with
  the parent ungranted, must have a defined, documented behaviour (pass or named refusal).
- **W-ROOT-3** — unprovisioned host: the refusal names the missing volume-root grant and offers the
  provisioning action; no silent workaround.

### 7.2 Execution requirements

- Windows 11 x64 non-elevated (as used here) **and** Windows 11 arm64 for the packaged launcher.
- macOS on the oldest supported release and the current one, arm64 **and** x64.
- CI: `windows-2025`, `macos-26`, `macos-26-intel` (all already present in `test.yml`), with the
  launcher built in-job so the security suites cannot skip for a missing binary.
- Fault injection: missing/corrupt manifest, tampered binary, protocol downgrade, killed launcher
  mid-run, then restart → `unavailable` + clean sweep.
- Concurrency: PS-13/PS-14 (ACL race regression) on both platforms.

---

## 8. Packaging and signing requirements

### Windows

| Requirement | Current | Required |
|---|---|---|
| Launcher build | manual, seven `bin/` variants, gitignored | CI-built, pinned SDK, `/deterministic`, source hash published |
| Manifest | hand-generated | generated from the **signed** binary, shipped with it |
| Signing | none | Authenticode (Azure Trusted Signing already configured for the app) |
| Installer | `oneClick`, `perMachine: false`, no launcher | launcher in `extraResources` beside the exe; optional elevated provisioning step for W-ROOT |
| Architectures | x64 only | x64 + arm64 matching `publish.yml` |
| Verification | none at install | packaged build reports `verified`; clean install / upgrade / uninstall tested |
| Uninstall | n/a | removes profiles, ACLs, temp trees, and any provisioned ACE |

### macOS

| Requirement | Required |
|---|---|
| Binaries | arm64 + x64 helper, inside `Contents/Resources`, own entitlements (cf. `entitlements.cli.plist`) |
| Signing | Developer ID Application, hardened runtime, secure timestamp |
| Notarization | both app and helper, `notarytool --wait` accepted, ticket stapled |
| Runtime packaging | SBPL profile (Tier N) or signed hash-pinned guest image (Tier C) with its own update channel |
| Verification | `spctl -a -vvv`, `codesign --verify --deep --strict`, quarantine first-run |
| Drift | re-run MAC-01…MAC-06 after every major macOS release (MAC-14) |

---

## 9. Performance risks

| Risk | Evidence | Mitigation |
|---|---|---|
| Windows per-execution cost | historically 8.2–13.9 s, reduced to ~0.2 s by removing ancestor grants and revoking per-run ACEs (`ob40s/02`); current probes ran in ~0.4 s | keep grant/revoke discipline; do not reintroduce ancestor ACEs |
| First-command verification | self-test runs lazily inside the first sandboxed command | move to startup (OB-40W) with cached verification |
| DACL propagation on large trees | 9.0 s for `%LOCALAPPDATA%\Temp` (705 children) | never grant outside project/temp/runtime dirs |
| macOS Seatbelt per-exec | estimated ~10 ms, **unmeasured** | measure 200 runs (§MAC plan) |
| macOS guest boot | estimated 0.5–1.5 s cold, no warm start | per-session VM only; measure 30 boots |
| Guest build slowdown | estimated 1.2–3× native | measure same build natively and in guest |
| Guest memory floor | estimated 1–2 GiB | budget per project; document minimum hardware |
| PTY through a launcher | adds a hop to every keystroke | measure echo latency; keep terminal UI unchanged |
| ARM64 Windows | no launcher | build and measure parity before enabling the target |

---

## 10. Prioritized implementation roadmap (Phase 6)

Complexity: S (<1 day) / M (2–5 days) / L (1–3 weeks) / XL (>3 weeks, hardware or new subsystem).

### OB-40S-03 — Windows runtime compatibility (finish)

- **Dependencies:** none.
- **Scope:** D-2 decision; per-user runtime coverage; `git init` and nested-project behaviour;
  Python and PowerShell 7 allowlist entries; network denial promoted to a CI case; arm64 launcher.
- **Code changes:** `process/runtime.ts` (executables, layouts, install policy); `launcher.cs` only
  if a new grant shape is needed; optional elevated provisioning action; new/extended
  `windows-runtime.test.ts`.
- **Tests:** W-ROOT-1…3, node/npm/git-init/nested-git, python, pwsh, NW-01/02, PS-07/08/10.
- **Acceptance:** every toolchain row in §5 is VERIFIED or has a named refusal; no ancestor grant;
  no ALL APPLICATION PACKAGES grant.
- **Complexity:** L (blocked partly on D-2 provisioning consent).
- **Branch:** `windows-runtime-completion`. **Merge prerequisite:** D-2 recorded; acceptance suite
  green on x64 and arm64.

### OB-40R-VM — macOS sandbox implementation

- **Dependencies:** D-1 and D-5 recorded; macOS hardware; Developer ID.
- **Scope:** Seatbelt launcher (Tier N) including profile renderer, process supervisor, readiness;
  Linux-guest tier (Tier C) behind a project flag; macOS runtime discovery; native-command refusal
  list for Tier C.
- **Code changes:** new `native/macos-sandbox/` launcher; `execution/drivers/darwin.ts`;
  platform split of `process/runtime.ts`; `process/sandbox-request.ts` generalized away from
  Windows-only reserved names; packaging entries.
- **Tests:** MAC-01…MAC-14, SUP-01…SUP-08, Tier C cgroup cases, Xcode/node/bun/python matrix,
  refusal of native commands inside the guest.
- **Acceptance:** MAC-01…MAC-10 and MAC-12 pass on oldest + current macOS and both architectures
  where the tier exists; readiness never reports `verified` otherwise; Tier C refuses native
  commands by name.
- **Complexity:** XL.
- **Branch:** `macos-sandbox-driver`. **Merge prerequisite:** hardware evidence committed; signing
  and notarization receipts attached.

### OB-40T — ShellTool and PTY default-on

- **Dependencies:** gateway (below), OB-40S-03 or OB-40R-VM per platform.
- **Scope:** shell and PTY through the gateway; PTY stays interactive; default policy read-only +
  network deny; removal of the ordinary shell branch.
- **Code changes:** `execution/gateway.ts`, `execution/plan.ts`, `shell.ts`, `pty.ts`,
  `persistent-pty/daemon.ts`, `process/budget.ts` (per-platform required set), suite conversion.
- **Tests:** CV-01/CV-02/CV-03/CV-04, FS/PS matrices for shell and PTY, CR-05, interactive PTY
  regression.
- **Acceptance:** no direct shell/PTY spawn remains; default project refuses or confines, never
  spawns ordinarily; PTY denial evidence outside the project on both platforms.
- **Complexity:** XL.
- **Branch:** `sandbox-default-on`. **Merge prerequisite:** drivers green on both platforms; this is
  the last package.

### OB-40U — MCP / plugin / custom CLI isolation

- **Dependencies:** OB-40T gateway.
- **Scope:** MCP stdio, plugin hooks, custom CLI, background workers, subagent spawns routed;
  per-kind refusal paths; audit per kind.
- **Code changes:** `mcp/stdio.ts`, `environment/exec-defaults.ts`, `workspace.ts`, `integration.ts`,
  plugin host spawn sites, `execution/audit.ts`.
- **Tests:** per-kind live denial, cancellation, revocation; CV-01/CV-05; architecture test.
- **Acceptance:** no agent-reachable unconfined spawn; each kind has an audit record and a refusal
  reason.
- **Complexity:** L.
- **Branch:** `sandbox-surface-routing`. **Merge prerequisite:** gateway merged; per-kind tests on
  Windows and macOS.

### OB-40V — Network enforcement

- **Dependencies:** OB-40U (execution identity).
- **Scope:** Windows WFP filters per AppContainer SID; macOS Network Extension content filter
  (Tier N) and guest `nftables` (Tier C); `network.allow` wired from `network/policy.ts`.
- **Code changes:** new `execution/network/`; policy plumbing; extension packaging.
- **Tests:** NW-01…NW-07 with filter logs; mixed-resolution names; raw-socket bypass attempt.
- **Acceptance:** `network.allow` either enforced end-to-end with OS evidence or refused as
  `unavailable`; no partial claim.
- **Complexity:** XL.
- **Branch:** `sandbox-network-policy`. **Merge prerequisite:** system-extension approval path
  available; WFP rule lifecycle tested.

### OB-40W — Startup verification and cleanup

- **Dependencies:** drivers (Windows + macOS) and gateway.
- **Scope:** startup readiness state machine, capability table, UI surface, verification cache,
  stale profile/ACL/temp sweep, fault reporting.
- **Code changes:** `execution/verify.ts`, `filesystem/isolation.ts` rework, desktop/CLI startup
  wiring, settings UI state.
- **Tests:** SV-01…SV-07, PK-01…PK-04, fault injection, cleanup-never-removes-live-state.
- **Acceptance:** broken or unsigned artifact blocks every agent execution with a named reason; no
  stale state after a killed run.
- **Complexity:** L.
- **Branch:** `sandbox-startup-verify`. **Merge prerequisite:** signed artifacts from P1/OB-40R-VM.

### OB-40X — Cross-platform release validation

- **Dependencies:** all of the above.
- **Scope:** full matrix in CI, release evidence bundle, documentation of verified/unavailable/
  unsupported per platform, Linux fail-closed message, clean-machine install/first-run.
- **Code changes:** CI workflows, release scripts, docs (no runtime change expected).
- **Tests:** complete matrix on Windows 11 x64/arm64 and supported macOS arm64/x64; end-to-end
  clean install; audit completeness.
- **Acceptance:** §6 matrix has no BLOCKED rows for mandatory capabilities; no unconfined agent
  process reachable; signed/notarized artifacts; published per-platform capability statement.
- **Complexity:** L.
- **Branch:** `release-validation`. **Merge prerequisite:** every prior package merged; evidence
  bundle reviewed.

### Gateway package (prerequisite for OB-40T/U/W)

Not in the requested list but unavoidable: `sandbox-gateway` — interfaces, driver registry,
tri-state capabilities, audit skeleton, architecture test, shell migrated with unchanged external
behaviour. Complexity L; no security behaviour change on its own.

---

## 11. Unresolved architectural decisions

| ID | Decision | Why it blocks | Recommendation |
|---|---|---|---|
| D-1 | macOS tier: Tier N (Seatbelt, native toolchains, supervised budgets), Tier C (Linux guest, contract, no native toolchains), both, or refuse macOS shell | Defines the entire macOS driver and the readiness vocabulary | **Both**, Tier N default for native projects, Tier C opt-in; product sign-off required |
| D-2 | Windows volume-root provisioning | Without it Node/npm/`git init` stay broken | Narrow capability-SID ACE (`RA|S`, non-inheriting) via consented elevated step; per-user runtimes as the no-elevation default |
| D-3 | Budget contract | macOS cannot meet `activeProcessLimit`/tree kill kernel-side | Per-platform required set, disclosed in readiness and audit |
| D-4 | Native workflows that cannot be confined (keychain, codesign, simulator) | Silent failure or unconfined execution are both unacceptable | Refuse by name, document, scope out of v1.0 if needed |
| D-5 | `network.allow` in v1.0 | Drives OB-40V scope and UI | Deny-only for v1.0 |
| D-6 | Windows VM tier | Needed if users require full budgets AND unprovisioned hosts | Defer to v1.x; document refusal |
| D-7 | Launcher artifact pipeline | Unsigned/unpackaged launcher cannot ship | CI build + sign + manifest, both platforms |
| D-8 | Branch convention (`dev` does not exist) | PR plan is unexecutable as documented | Resolve before the first package |
| D-9 | Audit retention/location | Audit record is mandatory for CV-05 | Decide before OB-40W |

---

## 12. Recommended first implementation package

**P1 — `windows-launcher-ship`** (part of OB-40S-03, no product decision required):

1. Build `launcher.cs` in CI with a pinned SDK and `/deterministic`.
2. Sign the launcher and generate the manifest from the signed binary.
3. Add launcher + manifest to `extraResources` beside `process.execPath`; assert in `afterPack`.
4. Extend the acceptance suite into CI (13 existing cases + network denial) and remove the
   `skipIf(!existsSync(launcher))` escape by building the binary in the job.
5. Verify a packaged build reports `verified`; tamper and missing-manifest cases fail closed.

It is the only package that converts existing **verified** Windows evidence into something users can
run, it needs no macOS hardware and no contract decision, and it unblocks OB-40W and the release
evidence bundle. `sandbox-gateway` may run in parallel since it changes no external behaviour.

---

## Appendix A — Evidence log (this session, Windows 11 x64, non-elevated user `Vineeth`)

```
packages/core: bun test test/windows-driver.test.ts test/windows-runtime.test.ts test/sandbox-request.test.ts
  → 29 pass, 0 fail, 80 expect() calls, 6.44 s

packages/core/script/windows-launcher-acceptance.ps1 (13 cases, protocol 1 accepted by launcher v0.7.0)
  → SUMMARY passed=13 failed=0 DECISION=PASS
    timeout-terminates-tree  timedOut=True exitCode=124 ms=1066
    cancellation-terminates-tree cancelled=True exitCode=125
    protected/cross-project/junction denials: "Access is denied."
    no-unconfined-fallback: INVALID_ISOLATION
    secret-env-rejected: SECRET_IN_ENVIRONMENT

launcher protocol-2 probes (read-write project, no internetClient capability):
  cmd echo                       → ok, exit 0, "BASELINE_OK"
  curl http://1.1.1.1            → ok, exit 1, "curl: (7) Failed to connect … after 1 ms"
  curl http://example.com        → ok, exit 1, "curl: (6) Could not resolve host"
  dir C:                         → ok, exit 1, "Access is denied."
  type %SystemRoot%\win.ini      → ok, exit 0, file content
  powershell $PSVersionTable…    → ok, exit 0, "5"
  git --version (granted)        → ok, exit 0, "git version 2.56.0.windows.2"
  git init                       → ok, exit 1, "error: cannot lock ref 'HEAD': unable to create directory for …/.git/HEAD"
  git init --separate-git-dir    → ok, exit 128, "fatal: Invalid path 'C:/Users': Permission denied"
  git status (parent ungranted)  → ok, exit 128, "fatal: failed to stat '…/Temp/obprobe2': Permission denied"
  python --version               → ok, exit 1, "'python' is not recognized …"
  C:\Python314\python.exe        → ok, exit 1, "The system cannot find the file …"

host ACLs:
  icacls C:\  → no ALL APPLICATION PACKAGES; two S-1-15-3 capability ACEs (RX; S,RD,X,RA)
  icacls D:\  → Administrators F, Authenticated Users M, Users RX (no package/capability SID)
installer: oneClick=true, perMachine=false (no elevation path today)
```

## Appendix B — What is explicitly not claimed

- Not claimed: macOS confinement works, in any tier, on any macOS release.
- Not claimed: `FILE_READ_ATTRIBUTES|SYNCHRONIZE` on the volume root fixes Node/npm/`git init`.
- Not claimed: Windows tree termination removes every descendant — the acceptance case asserts the
  exit code, and a machine-wide `cmd` count is not evidence of descendants.
- Not claimed: PTY, MCP, plugin or CLI execution is confined anywhere.
- Not claimed: any OB-40 package is complete. OB-40 and Phase 1 remain incomplete on both platforms.
