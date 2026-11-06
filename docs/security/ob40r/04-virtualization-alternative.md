# 04 — Virtualization.framework alternative

Assessment of a VM-backed executor as the contract-compliant macOS architecture. No
measurement was taken: no macOS host, so every performance figure below is a stated estimate
with the method that would replace it.

## 1. Why it is being considered at all

The only mechanism that can enforce the full mandatory set is one where the guest kernel owns
the workload's process and memory accounting. On Apple hardware that means
Virtualization.framework with a guest whose kernel provides those controls.

Two guest choices, and the difference is decisive:

| Guest | Process-count limit | Tree termination | Toolchain fit |
|---|---|---|---|
| **Linux** (cgroups v2) | `pids.max` per cgroup, kernel-enforced | `cgroup.kill` kills the whole cgroup, no escape | Linux toolchains; Bun/Node/Python/Go/Rust work; **Xcode, Homebrew, macOS-native modules do not** |
| **macOS** (Apple Silicon hosts) | none — macOS guests have no cgroup equivalent | process group, same gap as the host | native macOS toolchains |

A macOS guest does **not** solve the contract problem; it relocates it. Only a Linux guest does,
and only by giving up macOS toolchains. This is the central product trade-off of the package.

## 2. Reference design (Linux guest)

- One VM per session, not per command: boot cost is amortized; commands run through a small
  guest agent over a vsock (`VZVirtioSocketDeviceConfiguration`).
- Disk: read-only base image (hash-pinned, shipped or downloaded with a signature), plus a
  per-session writable overlay that is discarded on end.
- Filesystem: `VZVirtioFileSystemDeviceConfiguration` share of the project only. Read-only
  policy mounts the share read-only (`VZSharedDirectory(readOnly: true)`); read-write policy
  mounts it writable. Nothing else from the host is visible, so "outside the project" is
  unrepresentable rather than denied — stronger than a path profile.
- Network: one virtio-net device with NAT (or a host-side filter), plus `nftables` in the
  guest. Deny is the default egress policy; destination allow-lists become enforceable inside
  the guest, which is what Seatbelt cannot do.
- Execution: the guest agent creates a cgroup per execution with `pids.max`, `memory.max`,
  `memory.swap.max`, and `pids.events`; runs the command inside it; on cancel or timeout writes
  `cgroup.kill`. Kernel-enforced, not polled.
- Environment: the agent receives the allowlisted environment; the guest has no host
  credentials, no SSH agent socket, no keychain.

## 3. Capability mapping

| Mandatory capability | Mechanism | Class |
|---|---|---|
| Memory isolation | `memory.max` + `memory.swap.max` per execution cgroup | kernel-enforced (needs measurement of guest overhead) |
| Process-count limit | `pids.max` per cgroup; `fork` returns `EAGAIN` at the limit | kernel-enforced |
| Timeout | agent timer, then `cgroup.kill` | enforced |
| Cancellation | `cgroup.kill` | enforced |
| Complete tree termination | `cgroup.kill` — every task in the cgroup, including `setsid` escapees | kernel-enforced |
| Filesystem confinement | only the project share exists; read-only mount for read-only policy | kernel-enforced |
| Credential isolation | no host credential store, no agent socket, sanitized env | enforced by construction |
| Network denial | no default route / `nftables` drop | kernel-enforced in guest |
| Policy revocation | kill the cgroup, discard the overlay | enforced |

This is the only macOS-hosted option that can report every mandatory capability without
weakening the contract.

## 4. Performance: NOT MEASURED

No figure below is a measurement. They are planning estimates, and the report says so.

| Metric | Estimate | How it must be measured |
|---|---|---|
| Cold VM boot (minimal Linux, direct kernel boot) | 0.5–1.5 s | 30 boots, median and p95, `VZVirtualMachine.start` to agent ready |
| Warm start (snapshot/restore) | not supported by the framework for this shape; assume cold | confirm; if restore is unavailable, per-session boot is the cost model |
| Per-command overhead inside a running VM | 10–40 ms | vsock round trip + cgroup create, 200 runs |
| Guest memory floor | 1–2 GiB reserved | smallest guest that runs Bun + `node_modules` + a test suite |
| Disk per session | 2–8 GiB base + overlay growth | measured after a real install/build |
| virtiofs throughput, project read | hundreds of MB/s | `fio`/`dd` through the share, 1 GiB file |
| Build-time regression vs native | 1.2–3× (estimate, wide) | same project built natively and in the guest |

The first three decide whether per-command VM use is tolerable; if warm start is unavailable,
the per-session model is the only practical one.

## 5. Practicality for OpenBots v1.0

| Question | Assessment |
|---|---|
| Does it satisfy the contract? | Yes, with a Linux guest |
| Does it preserve the core coding experience? | **Only for cross-platform projects.** macOS-native work (Xcode, Homebrew, native node modules, macOS SDKs) cannot run in a Linux guest |
| Is the cost acceptable? | Per session, plausibly; per command, only if boot is under ~1 s. Not measured |
| Hardware floor | Apple Silicon; Intel Macs have Virtualization.framework but no Rosetta-in-guest path and weaker support |
| Distribution | Developer ID + notarization; guest image is a separate signed artifact with its own update channel |
| Supply chain | The image becomes a privileged artifact: hash pinning, signature, reproducible build, and an update mechanism are required before shipping |

Verdict: **practical as the contract-compliant tier, not practical as a universal replacement
for native execution on macOS.** A macOS user working on a macOS-native project in a Linux
guest would lose the thing OpenBots is for.

## 6. Risks

1. Guest image supply chain and update integrity become security-critical.
2. Startup and memory cost change the product's feel; unmeasured.
3. virtiofs semantics (permissions, `mmap`, file watching, case sensitivity) can break
   toolchains; needs its own compatibility matrix.
4. Rosetta in a Linux guest runs x86_64 _Linux_ binaries; it does not make macOS binaries work.
5. Nested virtualization is unavailable, so a guest cannot host another sandbox.
6. Apple documents limits on concurrent macOS guests; a Linux guest per session still costs
   memory that must be budgeted per project.

## 7. Comparison with the Seatbelt launcher

| | Seatbelt launcher | Linux-guest VM |
|---|---|---|
| Filesystem | strong (kernel path rules) | stronger (nothing else exists) |
| Process count | unsupported | enforced |
| Complete tree kill | unsupported | enforced |
| Network deny | enforced | enforced |
| Network destination policy | unsupported | enforceable in guest |
| macOS toolchains | yes | no |
| Per-command overhead | ~10 ms (estimate) | boot-bound |
| Private API | yes | no |
| Distribution | Developer ID + notarization | Developer ID + notarization + image channel |

The pair is complementary, not redundant: Seatbelt is the only option that keeps macOS-native
toolchains working, and the VM is the only option that satisfies the contract.
