# Phase 1 cross-platform completion: Windows and macOS assessment and plan

Status: **planning artifact**. No code, defaults, policies, branches, or launcher artifacts were
changed by this package. It supersedes `ob40q/07-roadmap-update.md` where the ordering differs, and
it does not contradict `ob40r/06-decision-and-next-package.md` on the macOS contract question.

Evidence base: `origin/main` = `5a8bdd20`. Windows evidence was re-run in this session on the
validation host (see §12). **No macOS host was available**, so every macOS row below is
`NOT RUN`/`UNSUPPORTED`, never inferred from design text.

---

## 1. Git preflight

| Check | Result |
|---|---|
| Branch at start | `main` (no worktree change made) |
| `HEAD` | `5a8bdd20a506e7e78ad26fca106aeb99e07cebd0` |
| `origin/main` after `git fetch --all` | `5a8bdd20a506e7e78ad26fca106aeb99e07cebd0` — identical, 0 ahead / 0 behind |
| Baseline `5a8bdd20` verified | Yes: `Merge remote-tracking branch 'origin/main'`, parent chain contains `3a5f3b41` (merge of PR #3, OB-40S) and `fd11d39e` |
| Working tree | Clean apart from two untracked planning files |
| Untracked work preserved | `docs/security/ob40q/07-roadmap-update.md`, `docs/security/ob40q/macos-feasibility.md` — untouched, uncommitted, as found |
| `origin` | `https://github.com/b20vineeth/openBots.git` |

### Integration finding: the branch convention in `AGENTS.md` does not match this repository

`AGENTS.md` states the default branch is `dev`, that worktrees are based on `origin/dev`, and that
PRs target `dev`. There is **no `dev` branch**, local or remote:

```
git rev-parse origin/dev  → fatal: ambiguous argument 'origin/dev': unknown revision
git branch -a             → main, OB-40R-macos-feasibility, feature/OB-40*, ob-*, project-scalability, zero-opencode-api
origin/HEAD               → origin/main
```

PR #3 was merged into `main`. Until a `dev` branch exists, every branch in §11 is cut from
`origin/main` and targets `main`; this is a documentation/process decision (§7, D-8), not a code
change. No branch was created in this phase.

---

## 2. What exists today, by layer

| Layer | Implementation | Platform-neutral? |
|---|---|---|
| `schema/sandbox.ts` | Modes, 12 capabilities, capability answers, reasons, enforcement | Yes |
| `sandbox/service.ts` | Stored policy, revision, evaluation, session elevations, revocation, execution registry | Yes |
| `sandbox/policy.ts` | Precedence: mode denial → elevation → stored answer → mode default | Yes |
| `sandbox/launch.ts` | Project-root plan, read-only/read-write roots, refusals | Yes |
| `sandbox/capability.ts` | Action/metadata → capability classification | Yes |
| `process/budget.ts` | Per-category budgets, `isolation: "required"` capability check | Yes |
| `process/environment.ts` | Runtime-allowlisted child env, secret-name/value filtering | Yes (allowlist is Windows-biased) |
| `process/sandbox-request.ts` | Protocol-v2 request build/validate | **Windows-shaped** (`.exe`-era reserved names, drive paths) |
| `process/runtime.ts` | Toolchain discovery, grant planning, junction rejection | **Windows-only** (`LOCALAPPDATA`, `ProgramFiles`, `.cmd/.bat`) |
| `filesystem/isolation.ts` | `probe`/`verify`/`require`; **darwin returns `driver: "none"`** | Seam exists, one implementation |
| `filesystem/windows-driver.ts` | Manifest hash, protocol 2, live allow/deny self-test, cached | Windows-only |
| `native/windows-sandbox/launcher.cs` | 945-line C# launcher: per-execution AppContainer, DACL grants + revoke, Job Object (kill-on-close, memory, process count), timeout, cancel file, output sink, JSON result | Windows-only |
| `shell.ts` `planFor`/`startSandboxed` | The **only** agent path that can be confined | Windows-only |
| `pty.ts`, `persistent-pty/daemon.ts` | Direct PTY spawn, full `process.env`, no budget | Unconfined everywhere |
| `mcp/stdio.ts` | `Environment` spawner, env allowlist, no confinement | Unconfined everywhere |
| `environment/exec-defaults.ts`, `workspace.ts` | Plugins / custom CLI via `Environment` spawner | Unconfined everywhere |
| `util/cross-spawn-spawner.ts` | Generic spawner: `taskkill /T` on win32, `kill(-pid)` on POSIX | Tree-kill only, not a sandbox |

Two facts dominate the assessment:

1. **There is no macOS sandbox code of any kind.** `FilesystemIsolation.probe()` hardcodes
   `{ platform: "darwin", driver: "none", enforced: false }`. `SandboxDriver` has exactly one
   implementation, and it delegates to that same probe. Grep for `seatbelt|sbpl|sandbox_init|
   sandbox-exec` across `packages/**` returns one string literal — the refusal message.
2. **There is no execution gateway.** Shell can be confined when a project policy owns
   `shell.execute`; PTY, MCP, plugins, custom CLI and background workers spawn outside any sandbox
   decision, on every platform.

---

## 3. Windows feature completion matrix

Legend: **PASS** verified this session or in committed evidence; **FAIL** known broken;
**NOT RUN** implemented/unimplemented but no OS-level evidence; **UNSUPPORTED** platform cannot.

| Feature | Windows implementation | Windows tests | Release status |
|---|---|---|---|
| ShellTool confined execution | Yes (`Shell.create` → `planFor` → launcher), **opt-in only** | PASS — 29/29 driver/runtime/request tests, real AppContainer runs | PARTIAL — no default-on |
| Bun execution | Yes (runtime allowlist + PATH rebuild) | PASS — `bun --version`, `bun run`, `bun test` under confinement | IMPLEMENTED_VERIFIED |
| Node.js / npm | Yes, in code; blocked in practice | FAIL — machine-wide install `GRANT_FAILED`; per-user install still `EPERM lstat 'C:\'` for scripts/npm | FAIL |
| `git init` (creating `.git`) | Yes, in code | FAIL — cannot create `.git/HEAD`; volume-root read gap | FAIL |
| Existing Git operations | Yes | PASS — status/add/commit/log/diff under confinement | IMPLEMENTED_VERIFIED |
| PTY confinement | **No** — `pty.ts` spawns directly with full env | NOT RUN (no implementation) | PARTIAL/unimplemented |
| Persistent PTY daemon confinement | **No** | NOT RUN | unimplemented |
| MCP stdio confinement | **No** — env allowlist only | NOT RUN | unimplemented |
| Plugin confinement | **No** | NOT RUN | unimplemented |
| Custom CLI confinement | **No** | NOT RUN | unimplemented |
| Subagent containment | Inherits parent tool path only | NOT RUN | unimplemented |
| Agent-launched background processes | Same as shell when policy owns shell; `job`/scheduler callbacks outside | NOT RUN | unimplemented |
| Network restriction | AppContainer without `internetClient`; deny never exercised; no destination filter | NOT RUN — no denial test exists | IMPLEMENTED_UNVERIFIED |
| Startup verification | **No** — `verify()` runs lazily on first sandboxed command (`shell.ts:294`) | NOT RUN | unimplemented |
| Cancellation / tree termination | Yes (cancel file + Job Object kill-on-close) | PASS in committed acceptance evidence; not re-run this session | IMPLEMENTED_VERIFIED |
| Resource limits (memory, process count) | Yes (Job Object) | Capability assertion PASS; OS limit scripts exist but are not in CI | IMPLEMENTED_UNVERIFIED |
| Read-only project denial | Yes | PASS — write/delete denied, file absent | IMPLEMENTED_VERIFIED |
| Outside-project read denial | Yes | PASS — `Access is denied`, marker absent | IMPLEMENTED_VERIFIED |
| Junction / symlink escape | Yes (`Runtime` component inspection + ACL) | PASS — unit test on a real junction | IMPLEMENTED_VERIFIED |
| Credential isolation | Yes — reserved names, secret drop, Git config redirect, no agent socket | PASS by construction; no live credential present to test | IMPLEMENTED_UNVERIFIED |
| Native launcher packaging | **No** — `extraResources` ships only `openbots-cli`, icons, licences | NOT RUN — packaged build has no launcher | FAIL (release blocker) |
| Launcher signing | **No** — `bin/` is gitignored, built ad hoc by hand | NOT RUN | unimplemented |
| Installer / clean install | NSIS config exists (`installer.nsh`) and is exercised by packaging | NOT RUN for sandbox components | PARTIAL |
| Upgrade / uninstall | electron-updater + NSIS | NOT RUN for sandbox components | unimplemented |

---

## 4. macOS feature completion matrix

| Feature | macOS implementation | macOS tests | Release status |
|---|---|---|---|
| ShellTool confined execution | **None** — probe returns `driver: "none"`; policy refuses | NOT RUN | BLOCKED |
| Bun / Node / npm / Git toolchains | **None** — `Runtime` is Windows-only | NOT RUN | BLOCKED |
| PTY confinement | **None** | NOT RUN | BLOCKED |
| MCP / plugin / CLI / background confinement | **None** | NOT RUN | BLOCKED |
| Network restriction | **None** (design only: SBPL `(deny network*)`) | NOT RUN | BLOCKED |
| Startup verification | **None** for darwin | NOT RUN | BLOCKED |
| Cancellation / tree termination | **None** for darwin (POSIX group kill exists in the generic spawner, outside a sandbox) | NOT RUN | BLOCKED |
| Resource limits | **None**; design says per-process rlimit only, no per-tree accounting | NOT RUN | UNSUPPORTED (Seatbelt tier) |
| Credential isolation | **None** for confined execution; `keychain` keystore driver exists for storage | NOT RUN | BLOCKED |
| Sandbox runtime packaging (helper) | **None** — `native/` contains only `windows-sandbox/` | NOT RUN | BLOCKED |
| App signing / notarization pipeline | **Yes** for app + bundled CLI (Developer ID, `notarize: true`, hardened runtime, entitlements, x64 + arm64 jobs) | NOT RUN in this session; pipeline is committed | IMPLEMENTED_UNVERIFIED (app only) |
| Clean install / upgrade / uninstall | dmg + zip targets exist | NOT RUN | PARTIAL |

Shared layers (`schema`, `sandbox/service|policy|launch|capability`, `process/budget`,
`process/environment`) are platform-neutral TypeScript and are the reusable half of the macOS
implementation. The Windows-specific half — `runtime.ts`, `sandbox-request.ts` path rules,
`windows-driver.ts`, `launcher.cs` — has no macOS analogue.

---

## 5. Shared implementation gaps (both platforms)

| ID | Gap | Effect |
|---|---|---|
| G-1 | No `ExecutionGateway`; ~14 distinct spawn sites | Confinement is per-path, not systemic (CV-01/CV-02 fail) |
| G-2 | Sandbox ownership is opt-in (`SandboxLaunch.owns`) | Default `standard` + empty policy = ordinary spawn; OB-40X not started |
| G-3 | No startup verification / readiness states / UI surface | A broken or missing launcher is discovered per command, not at launch |
| G-4 | Capability model is boolean per driver, not tri-state per capability | Cannot express "supported by OS, not implemented by build"; `network` is hardcoded `unavailable` |
| G-5 | No audit record store (fields designed, none written) | CV-05 unimplementable today |
| G-6 | Budget contract demands `activeProcessLimit` + tree termination on every platform | Unsatisfiable on macOS Seatbelt → either refusal or a contract change (D-5) |
| G-7 | `process/sandbox-request.ts` reserved names and path checks are Windows-shaped | Cannot carry a macOS request without rework |
| G-8 | No architecture test banning `spawn`/`node-pty` outside the gateway | No regression guard |
| G-9 | Acceptance scripts use absolute paths (`D:\app\proj\...`), several predate protocol v2, none are in CI | Windows acceptance is manual and partly stale |

---

## 6. Platform-specific blockers

### Windows

| ID | Blocker | Evidence | Consequence |
|---|---|---|---|
| W-1 | Launcher is not packaged or signed | no `openbots-sandbox` reference in `electron-builder.config.ts`; `bin/` gitignored | Shipping build reports `enforced: false`; no confined execution possible for users |
| W-2 | AppContainer cannot read the volume root | `ob40s/02-runtime-fixes.md` §4; Node `EPERM lstat 'C:\'`, `git init` lockfile walk | Node/npm scripts and `git init` blocked; fix requires an elevated, machine-wide ACL (`icacls C:\ /grant *S-1-15-2-1:(RX)`) — an approval decision, not a code change |
| W-3 | Network denial never exercised | ob40s §6 "not tested" | Cannot claim network restriction on the platform that will ship first |
| W-4 | Launcher build is manual and non-reproducible | `bin/` holds 7 hand-built exes; `csc.exe` invoked from scripts | No artifact provenance; manifest hash cannot anchor a supply chain |
| W-5 | ARM64 Windows packaging exists in `publish.yml`; launcher has only an x64 ad hoc build | matrix has `aarch64-pc-windows-msvc` | ARM64 build would carry no usable launcher |

### macOS

| ID | Blocker | Evidence | Consequence |
|---|---|---|---|
| M-1 | No macOS hardware and no Developer ID in this environment | docs/security/ob40r, ob40q | Every macOS security claim is `NOT RUN`; nothing can be accepted |
| M-2 | Seatbelt cannot satisfy the written contract | `ob40r/06` §2–3 | Per-tree process count and complete tree termination are unavailable |
| M-3 | Linux-guest VM satisfies the contract but loses macOS-native toolchains | `ob40r/04` §5 | Xcode, Homebrew, native modules unavailable in the compliant tier |
| M-4 | No toolchain discovery for macOS | `runtime.ts` is Windows-only | Even a working launcher could not grant Homebrew/nvm/system paths |
| M-5 | Notarized helper binary pipeline does not exist | `native/` has only Windows sources | PK-03/PK-04 cannot run |
| M-6 | Destination-level network policy needs a Network Extension | `ob40q/02` §5 | `network.allow` must stay refused |

---

## 7. Required architectural decisions

| ID | Decision | Options | Recommendation |
|---|---|---|---|
| D-1 | macOS isolation tier | A: contract stands → Linux-guest VM. B: reduced Seatbelt tier, disclosed. C: macOS shell refused in v1.0 | **B for v1.0** (filesystem + network deny are the P0 controls; per-tree budget disclosed as absent) **only with** an explicit recorded product sign-off; A remains the v1.x path for contract parity. If the contract may not be reduced, choose C and do not ship macOS shell. |
| D-2 | Windows volume-root grant | (a) elevated one-time `icacls` provisioning, (b) per-user runtime requirement enforced by the installer, (c) grant nothing, refuse | **(b) now, (a) as an installer-provisioned option** — a silent machine-wide ACL change must never happen at runtime |
| D-3 | Gateway ownership | Core `ExecutionGateway` (permitted by the dependency rule) vs per-surface wrappers | **Core gateway**; `TrustedProcess` in a separate module with an import boundary |
| D-4 | Default-on enforcement | flip in the same release vs staged | **Staged**: gateway first (behaviour unchanged), then default read-only, then remove `owns`'s ordinary branch (OB-40X) |
| D-5 | Budget contract | keep `activeProcessLimit` mandatory on all platforms vs per-platform requirement set | **Per-platform requirement set**, recorded in `docs/security/`, with the macOS absence surfaced in readiness — not a silent relaxation |
| D-6 | Network in v1.0 | deny-only vs deny + allow-list | **Deny-only**; `network.allow` refused as `unavailable` until WFP/Network Extension ship |
| D-7 | Launcher distribution | ad hoc binaries vs CI-built, deterministic, signed artifacts with a post-sign hash manifest | **CI-built and signed**, manifest regenerated from the signed binary, verified at startup |
| D-8 | Branch convention | `main` only vs creating `dev` | **Decide before the first work package**; until then branch from and target `main` (the only branch that exists) |

---

## 8. Prioritized implementation work packages

Branch names follow the repository rule (≤3 words, hyphens, no type prefix). All packages are cut
from `origin/main`; dependencies are real, not advisory.

| # | Package | Branch | Depends on | Exit criteria |
|---|---|---|---|---|
| P1 | Ship the Windows launcher: deterministic build, Authenticode signing, `extraResources` next to the packaged exe, post-sign manifest, ARM64 variant | `windows-launcher-ship` | — | Clean install of a packaged build reports `verified`; PK-01/PK-02, SV-01–SV-03 pass; tampering rejected |
| P2 | Execution gateway in Core: `ExecutionRequest`/`Plan`/`Handle`, policy-derived roots, audit record, architecture test banning raw spawn | `sandbox-gateway` | — | Shell routes through it with unchanged behaviour; CV-01/CV-02/CV-05 pass; no direct spawn outside gateway/trusted modules |
| P3 | Route PTY, MCP stdio, plugins, custom CLI, background and subagent spawns through the gateway; PTY stays interactive | `sandbox-surface-routing` | P2 | Each kind produces a plan and a refusal path; CV-01 covers all six; live OS-denial per kind on Windows |
| P4 | Windows runtime completion: Node/npm and `git init` (D-2), network-denial test, limit/cancel/deadline evidence in CI | `windows-runtime-completion` | P1 | Node script, npm, `git init`, NW-01/NW-02 pass under AppContainer; PS-07/PS-08/PS-10 evidenced |
| P5 | macOS confinement driver prototype (Seatbelt launcher per D-1 tier B, or guest agent per D-1 A) on real hardware; MAC-01–MAC-14 | `macos-sandbox-driver` | D-1, P1 (artifact pipeline) | MAC-01–MAC-10, MAC-12 pass on oldest + current supported macOS; readiness `verified` only after them |
| P6 | macOS toolchain grants: replace Windows-only `Runtime` with a platform-split discovery/grant module; Homebrew/nvm/system/system-SDK variants | `sandbox-toolchain-parity` | P5 | Bun/Node/Git/vitest each run confined on macOS; missing grant is a named refusal |
| P7 | Startup verification and readiness (both platforms), stale profile/ACL/temp cleanup, UI state | `sandbox-startup-verify` | P1, P5 | SV-01–SV-07, PK-03/PK-04 pass; broken launcher blocks all execution with a reason |
| P8 | Default-on read-only + ordinary-path removal, suite converted to default-on expectations | `sandbox-default-on` | P2, P3, P4, P6, P7 | CV-03/CV-04/CV-05 pass on Windows and macOS; no unconfined agent process reachable |
| P9 | Network policy enforcement (WFP per AppContainer SID; Network Extension on macOS) | `sandbox-network-policy` | P3 | NW-01–NW-07 pass with OS/filter evidence, or the capability stays `unavailable` and the UI says so |

P1, P2 can start immediately and in parallel. P5 is hardware-gated and cannot be scheduled until a
Mac and Developer ID exist. P8 is the last step and must not be merged before P4–P7 are green.

---

## 9. Cross-platform security verification plan

1. **Promote the matrix into CI.** `docs/security/ob40q/04-test-matrix.md` becomes executable:
   Windows on `blacksmith-4vcpu-windows-2025` as a standard user; macOS on `macos-26` and
   `macos-26-intel` (both already used in `test.yml`). Every case emits an OS error string and a
   machine-readable result.
2. **Kill the skip budget for security cases.** `windows-driver.test.ts` / `windows-runtime.test.ts`
   currently `describe.skipIf(!existsSync(launcher))`, so CI silently skips them because `bin/` is
   gitignored. P1 must build the launcher in CI and fail the job when the security suite reports
   `NOT RUN`.
3. **Two-tier evidence per case.** Application refusal (policy reason code) and OS denial (kernel
   error text) are recorded separately; only the second counts for confinement acceptance.
4. **Fault injection.** Delete/corrupt the launcher and manifest, kill a launcher mid-run, downgrade
   the protocol, then restart and confirm `unavailable` plus a clean sweep (SV-01–SV-07).
5. **Concurrency and revocation.** PS-12/PS-13/PS-14 on both platforms (the OB-40 ACL race is the
   regression to keep).
6. **No-fallback proof.** A test that would only pass through an ordinary spawn must fail once the
   fallback is removed; an architecture test fails the build on a new `spawn`, `Bun.spawn` or
   `node-pty` call outside the gateway/trusted modules.
7. **Credential isolation with a real secret.** A generated canary token in `OPENAI_API_KEY`-shaped
   variables and a live Git credential helper, asserting absence in the child and unreadability of
   the store (CR-01–CR-04).
8. **PTY-specific regression.** Interactive prompt, resize, Ctrl-C, and a background descendant
   (CR-05, PS-03, PS-10) — the historical failure mode is "confined PTY stops being interactive".
9. **macOS notarization path.** `spctl -a -vv`, quarantine-bit first launch, hardened runtime, and
   helper-hash verification on the notarized build (PK-03).

---

## 10. Packaging and release plan

### Windows

1. Build `launcher.cs` in CI with a pinned compiler/SDK, `/deterministic`, recorded toolchain
   version; publish a SHA-256 of the source tree with the artifact.
2. Sign the launcher and the manifest with Azure Trusted Signing (already wired for the app).
   Sign **before** hashing; the manifest carries the hash of the signed binary.
3. Add `openbots-sandbox.exe` + manifest to `extraResources` next to `process.execPath`, which is
   where `launcherCandidates()` already looks, and verify presence in `afterPack`.
4. Produce x64 and arm64 launchers to match the existing `publish.yml` matrix.
5. Verify: clean install on a VM without a dev toolchain → readiness `verified`; upgrade over a
   previous install → stale profiles/ACLs swept; uninstall → no leftover execution state.

### macOS

1. Build the helper (launcher or guest agent) per D-1 for `arm64` and `x64`; ship inside
   `Contents/Resources` with its own entitlements (`entitlements.cli.plist` is the closest existing
   precedent for a nested binary).
2. Developer ID sign the app and the helper; notarize both; staple; hardened runtime on.
3. Ship the SBPL profile (tier B) or the guest image (tier A) as a signed, hash-pinned resource with
   its own update channel; the driver refuses on hash or signature mismatch.
4. Verify: `spctl -a -vv` accepted; quarantine-bit first launch; confinement self-test; upgrade and
   uninstall leave no profile or temp residue.

---

## 11. Git branch and PR plan

| Branch | PR target | Content | Merge order |
|---|---|---|---|
| `windows-launcher-ship` | `main` (see D-8) | P1 build/sign/package + SV/PK cases | 1 |
| `sandbox-gateway` | `main` | P2 gateway, audit skeleton, architecture test | 2 (parallel with 1) |
| `sandbox-surface-routing` | `main` | P3 PTY/MCP/plugin/CLI/background | 3 |
| `windows-runtime-completion` | `main` | P4 Node/npm/git init/network evidence | 3 |
| `macos-sandbox-driver` | `main` | P5 driver + MAC evidence | 4 (hardware-gated) |
| `sandbox-toolchain-parity` | `main` | P6 platform-split runtime discovery | 5 |
| `sandbox-startup-verify` | `main` | P7 readiness + cleanup | 5 |
| `sandbox-default-on` | `main` | P8 default-on + fallback removal | 6 (last, only when the matrix is green) |

Rules for execution: never force-push; one package per branch; each PR carries its own evidence
table; `sandbox-default-on` is not opened until P4–P7 have passing evidence.

---

## 12. Verification performed in this session

Commands (from `packages/core`, Windows 11 x64, non-elevated):

```
bun test test/windows-driver.test.ts test/windows-runtime.test.ts test/sandbox-request.test.ts
→ 29 pass, 0 fail, 80 expect() calls, 6.44 s
```

Cases included: launcher manifest-hash verification with a real allow/deny self-test; fail-closed on
a missing launcher and on a tampered hash; Bun version/TypeScript/`bun test` under AppContainer; Git
read+write in an existing repository; read-only write denial; outside-project read denial;
unapproved-executable denial; junction rejection; runtime install policy.

Not run: the PowerShell acceptance scripts (absolute `D:\app\proj\...` paths, several predating
protocol v2, none wired into CI), the process-limit/tree/cancellation scripts, the network denial
case (no such case exists), and anything macOS.

---

## 13. What remains before OpenBots v1.0

1. D-1 recorded (macOS tier) and a Mac + Developer ID available; P5 executed on hardware.
2. D-2 decided; Node/npm and `git init` green on Windows.
3. P1 shipping a signed launcher inside the installer, with the packaged build reporting `verified`.
4. P2/P3 removing every direct agent-controlled spawn from the build.
5. P4 and P6 green toolchain matrices on both platforms.
6. P7 startup verification with readiness surfaced to the user.
7. Windows network denial measured; `network.allow` refused everywhere (P9 or explicit deferral).
8. P8 default-on with no unrestricted fallback, and the full matrix green in CI on both platforms.
9. macOS signing/notarization of the app **and** the sandbox artifact, clean-install/upgrade/uninstall
   evidence on both platforms.
10. Branch/PR convention (D-8) settled so the work in §11 can actually be opened.

Nothing in Phase 1 can be marked `COMPLETE_VERIFIED` today: no macOS acceptance test has ever run,
the Windows launcher is not in any shipped artifact, and the gateway that §5/CV-01 requires does not
exist.
