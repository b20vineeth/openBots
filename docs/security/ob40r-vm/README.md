# OB-40R-VM: macOS sandbox prototype, toolchain validation, driver integration

Status: **PROTOTYPE IMPLEMENTED, NO macOS EVIDENCE.** Host: Windows 11 x64. No macOS hardware, no
Developer ID, and no Xcode were available, so no case in this package ran on a Mac. The portable
driver, its policy translation, and its manifest pinning are implemented and unit-tested here; the
Virtualization.framework helper and the guest agent are reviewed source that has never been
compiled or executed.

Branch: `feature/OB-40R-VM-macos-sandbox`, cut from `origin/main` = `5a8bdd20`.

## 1. Git baseline

| Check | Result |
|---|---|
| Branch at start | `feature/OB-40S-03-runtime-compatibility` (that package's commit `708278de`, pushed, unmerged) |
| `main` / `origin/main` | `5a8bdd20` — identical before and after, verified with `git rev-parse main origin/main` |
| This branch | `feature/OB-40R-VM-macos-sandbox`, created from `origin/main` (not from OB-40S-03) |
| Unrelated work preserved | the two untracked OB-40Q planning docs and two analysis docs are untouched and uncommitted |
| Reset / clean / rebase / force-push | none |

Integration note: OB-40S-03 moved runtime discovery into platform modules on its own unmerged
branch. This package's guest-runtime mapping is written against the current `Runtime` API on `main`
and does not depend on that branch; when both merge, the macOS half of that dispatcher (`darwin.ts`,
which refuses every plan) is the natural place to declare image runtimes.

## 2. Selected architecture

**Per-session Linux guest under Virtualization.framework, cgroups v2 per execution.** This is the
architecture OB-40R already selected on evidence and this package does not revisit the Seatbelt
decision.

| Mandatory capability | Enforcement point | Status |
|---|---|---|
| Project-scoped filesystem | one `VZSharedDirectory` share, mounted at `/project`; nothing else from the host exists in the guest | implemented, unverified |
| Read-only policy | `VZSharedDirectory(url:readOnly: true)` + `mode` in the request | implemented, unverified |
| Outside-root denial | structural: the path is absent, not denied by a rule | implemented, unverified |
| Network restrictions | no `VZNetworkDeviceConfiguration` at all, plus `nftables` drop in the guest | implemented, unverified |
| Memory limit | `memory.max` + `memory.swap.max` + `memory.oom.group` per execution cgroup | implemented, unverified |
| Process limit | `pids.max` per execution cgroup | implemented, unverified |
| Cancellation | host cancel file → helper → `cgroup.kill` | implemented, unverified |
| Complete tree termination | `cgroup.kill` (no `setsid` escape) | implemented, unverified |
| Runtime authorization | absolute path inside the shared root, or a bare name in the image runtime set | implemented, tested |
| Credential isolation | sanitised environment, no host keychain/agent socket in the guest | implemented, tested (env only) |

Why not a macOS guest: macOS guests have no cgroup equivalent, so `pids.max` and `cgroup.kill` do not
exist there; the contract gap would simply move inside the VM. Why not Seatbelt: unchanged from
OB-40R — no per-tree process limit and no complete tree kill.

## 3. Files changed

| File | Change |
|---|---|
| `packages/core/src/filesystem/macos-vm.ts` | New driver: manifest + helper-hash + guest-image pinning, capability reporting from the guest's own self-test, request translation, spawn/cancel/cleanup, fail-closed reasons |
| `packages/core/src/filesystem/isolation.ts` | `Driver` gains `macos-vm`; `probe()` reports it only after verification; `verify()` dispatches by platform and returns a platform-neutral result |
| `packages/core/test/macos-vm.test.ts` | 13 portable cases: pinning, protocol, translation, read-only mount, runtime resolution, native-toolchain refusal, environment filtering, cleanup |
| `packages/core/native/macos-vm/host/openbots-vm-helper.swift` | Host helper source (UNVERIFIED — never compiled) |
| `packages/core/native/macos-vm/guest/agent.sh` | Guest enforcement agent (UNVERIFIED — never executed) |
| `packages/core/native/macos-vm/README.md` | Build, signing, image pinning, and the list of what is missing |

Windows behaviour, protocols, policies, defaults, and launcher artifacts are unchanged. Nothing
executes outside a sandbox on any platform: on macOS without a verified helper, `probe()` reports
`enforced: false` and the policy layer refuses confined execution exactly as before.

## 4. Prototype capabilities

| Required operation | Implementation | Verified by execution |
|---|---|---|
| `probe` | reports `macos-vm` only with a verified helper, else `none` plus the reason | unit-tested (both branches via injection-free `current()`) |
| `verify` | helper hash vs manifest, protocol 1, pinned `guestImageSha256`, guest self-test that must observe `pidsMax`/`memoryMax`/`cgroupKill`/`networkDeny` | unit-tested for every refusal path |
| `prepare` | absolute-path and root-containment checks, executable translation, cgroup budget, sanitised env, output/cancel files | unit-tested |
| `spawn` | helper on stdin/stdout, strict response validation (`driver`, `confinementVerified`, `executionId`, exit code) | **not executed** |
| `terminate` | cancel file then helper kill backstop; helper stops the VM on exit | **not executed** |
| `cleanup` | removes the capture and cancel files, idempotent | unit-tested |

Capabilities are never assumed: they come from the guest's self-test observation, so a guest that
cannot demonstrate `cgroup.kill` reports `treeTermination: false` and the policy layer denies the
shell required set rather than downgrading it.

## 5. Supported toolchains

Inside the guest (image-provided, resolvable by bare name): `bun`, `node`, `npm`, `npx`, `git`,
`python3`, `zsh`, `bash`. Commands are authorised by absolute project path or by that set; anything
else is refused with `runtime_not_allowed`.

macOS-native: **BLOCKED.** A Linux guest cannot execute macOS binaries, and Rosetta in a guest runs
x86_64 *Linux* binaries, not macOS ones. The driver refuses `xcodebuild`, `xcrun`, `xcode-select`,
`swift`, `swiftc`, `clang`, `clang++` and `codesign` by name (`native_toolchain_denied`) so the
failure is a named refusal rather than a confusing in-guest error.

## 6. Unsupported native workflows

Xcode builds, `xcodebuild test`, Swift package builds, codesigning, notarization, Homebrew-installed
macOS binaries, macOS SDK headers, and any project whose dependencies are macOS-native frameworks.
There is no verified confinement for these on macOS, so they are refused rather than run as host
processes. This is the product decision recorded in OB-40R §4 and it is still open: either those
workflows are unavailable on macOS in v1.0, or a reduced-guarantee native tier is explicitly
approved.

## 7. Security test matrix

Every macOS case is **NOT RUN**. No case in this file was executed, and no result below is
confinement evidence.

| ID | Case | Status |
|---|---|---|
| VM-01 | Authorised project read | NOT RUN |
| VM-02 | Authorised project write | NOT RUN |
| VM-03 | Read-only policy write denial | NOT RUN |
| VM-04 | Outside-project read denial | NOT RUN |
| VM-05 | Symlink escape denial (in-share link to an absent host path) | NOT RUN |
| VM-06 | Network denial (connect and DNS) | NOT RUN |
| VM-07 | Process-limit enforcement (`pids.max` → `EAGAIN`) | NOT RUN |
| VM-08 | Memory-limit enforcement (`memory.max` → OOM kill) | NOT RUN |
| VM-09 | Timeout | NOT RUN |
| VM-10 | Cancellation | NOT RUN |
| VM-11 | Process-tree termination (`cgroup.kill`, `setsid` escapee) | NOT RUN |
| VM-12 | Credential isolation | NOT RUN (portable env filtering only) |
| VM-13 | Cleanup (guest stopped, overlay discarded, temp removed) | NOT RUN |
| VM-14 | Repeated startup/shutdown (30 cycles) | NOT RUN |
| VM-15 | Concurrent executions (two projects, isolated cgroups) | NOT RUN |
| VM-16 | Tampered helper / unpinned image fails closed | NOT RUN on hardware (unit-tested here) |

Executed on this host instead:

```
packages/core: bun test test/macos-vm.test.ts test/windows-driver.test.ts \
                       test/sandbox-request.test.ts test/budget.test.ts test/windows-runtime.test.ts
→ 42 pass, 0 fail, 119 expect() calls, 6.09 s
bun run typecheck → no type errors in 1,923 files across 2 projects
oxlint → 0 warnings, 0 errors
```

## 8. Performance results

**NOT MEASURED.** No macOS host, so no guest boot, no command startup, no memory or CPU overhead, no
concurrency, and no cleanup timing exist. The estimates in `ob40r/04-virtualization-alternative.md`
§4 stand unconfirmed and must not be quoted as measurements.

Safe guest reuse: the design is one VM per **session**, with one cgroup per execution and a fresh
overlay discarded on session end. Reuse within a session keeps project state; reuse across projects
is refused by construction because a guest is created with exactly one share, so a second project
means a second VM. Whether reuse survives a crashed execution is untested, and the helper is
specified to stop the VM rather than hand a contaminated guest to the next command.

## 9. Packaging feasibility

| Aspect | Assessment |
|---|---|
| Guest image size | not built; a minimal Linux + Bun/Node/Git/Python image is estimated at 300–800 MiB, unmeasured |
| Image update strategy | manifest-pinned digest, reviewed rebuild, no automatic download; a new image is a new release artifact |
| Apple Silicon | required for Virtualization.framework guests in practice; untested |
| Intel Mac | Virtualization.framework exists, but no Rosetta-in-guest path and weaker support; would be a separate decision |
| Helper signing | Developer ID Application + hardened runtime + `com.apple.security.virtualization` entitlement; untested |
| Notarization | required before any readiness claim; no submission exists |
| Entitlement scope | helper only; the Electron app must not need the virtualization entitlement |
| Installer | helper, guest image and manifest are `extraResources` next to the app; the app itself remains unsigned today, which blocks packaged verification on both platforms |
| Upgrade / uninstall | image and helper are replaced together; no machine-wide state, no ACLs, no services, no kernel extensions |

No release readiness is claimed: there is no signed, notarized application test.

## 10. Remaining blockers

1. **No macOS hardware** — blocks every VM-0x case, all performance figures, and any macOS claim.
2. **No Developer ID / notarization identity** — blocks signing evidence and Gatekeeper testing.
3. **Helper and agent are unimplemented beyond design** — `GuestSession`, image hashing, and the
   vsock framing loop do not exist yet; the helper as committed does not compile.
4. **Native macOS toolchains have no confinement** — Xcode/Swift/codesign workflows are refused;
   the product decision (drop them, or approve a reduced native tier) is open.
5. **Project dependencies cannot be installed in the guest** — `npm install`/`bun install` need
   egress and destination policy does not exist; dependencies must be baked into the image or
   already present in the project.
6. **No shell integration on macOS** — `Shell.startSandboxed` is still Windows-shaped (it reads
   `WindowsSandboxDriver.current()` and `Runtime.plan`); routing it through the platform driver is
   the next structural change, and it needs the OB-40S-03 platform runtime work.
7. **No destination-level network policy** on either platform (OB-40V).

## 11. Commit and PR status

One commit on `feature/OB-40R-VM-macos-sandbox`, pushed for review. **Not merged**: the mandatory
acceptance gates require macOS hardware, and this package's completion rule forbids completion on a
prototype. No PR is open — `gh` is unavailable on this host; the compare link is in the push output.

## 12. Recommended next work package

**OB-40R-VM-HW: hardware phase.** On an Apple Silicon Mac with a Developer ID: implement
`GuestSession` and image hashing, build and sign the helper, boot the pinned guest, run VM-01…VM-16
and the performance plan, then record the capability block the driver reports as verified. Until
that evidence exists, nothing about macOS confinement should be treated as working.

The alternative next step, if hardware stays unavailable, is the **product decision** on native
macOS workflows (drop them in v1.0, or approve a reduced native tier), because it determines
whether any macOS-native code path may exist at all.
