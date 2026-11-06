# 06 — Decision gate, recommendation, and next work package

## 1. Git preflight

| Check | Result |
|---|---|
| Branch at start | `feature/OB-40Q-cross-platform-sandbox` |
| HEAD at start | `67cd1cb8` (`docs(security): narrow the Windows network claim to its evidence`) |
| `origin/main` | `decd2286`; branch is 2 ahead, 0 behind; OB-40Q is **not merged** |
| Working tree | clean apart from two untracked OB-40Q planning files |
| Untracked work preserved | `docs/security/ob40q/macos-feasibility.md`, `docs/security/ob40q/07-roadmap-update.md` — left untouched and uncommitted, as they were |
| OB-40R branch | `OB-40R-macos-feasibility`, created from `67cd1cb8` |
| Runtime files, defaults, policies | unchanged |
| Launcher binaries added | none |

**Integration finding.** OB-40Q is documentation only, so there is no code dependency, but
there is a design dependency: OB-40R implementation would otherwise reinterpret a contract that
exists only on an unmerged branch. The OB-40Q document set should be merged to `main` before any
OB-40R code is written — it contains no runtime change, and merging it first removes the
question of which contract text is authoritative. This package did not merge it, and did not
amend the two untracked files.

## 2. Decision gate

**NO-GO for the Seatbelt-only mechanism. Evidence: NOT VERIFIED.**

Both halves are true, and they are different claims:

| Aspect | Verdict | Basis |
|---|---|---|
| Mechanism against the contract as written | **NO-GO** | Two mandatory capabilities cannot be provided: per-tree process count and complete tree termination. Platform API surface, not test results |
| Mechanism under an explicitly reduced macOS tier | **CONDITIONAL GO** | Feasible once the tier is approved and MAC-01…MAC-14 pass |
| Hardware evidence | **NOT VERIFIED** | No macOS host; no case executed; no prototype built |
| VM-backed alternative | Would be **GO** on the contract if verified | Guest kernel owns process and memory accounting; unmeasured |

No macOS guarantee is claimed. No default changed.

## 3. Recommended production architecture

**Two tiers, with the VM as the only contract-compliant confinement on macOS.**

- **Tier A — contract-compliant (recommended default for agent execution on macOS):** a
  per-session Linux-guest VM, cgroups v2 per execution (`pids.max`, `memory.max`,
  `cgroup.kill`), project-only virtiofs share, `nftables` egress policy. Satisfies every
  mandatory capability. Cost: macOS-native toolchains are unavailable inside the guest.
- **Tier B — compatibility tier (only with explicit product sign-off):** the Seatbelt
  launcher for macOS-native projects. It delivers the P0 controls that matter most —
  filesystem confinement and network denial — while reporting `activeProcessLimit` and
  `treeTermination` as `unsupported`. It must be surfaced as a reduced-guarantee tier in
  readiness, audit, and UI, and it must never report `verified` capability parity with
  Windows.

If only one tier may ship in OB-40X, ship Tier A and keep Tier B out. Shipping Tier B alone
would satisfy the package's own prohibition on downgrading a mandatory capability for platform
convenience, even if the reduced tier were labelled.

A macOS guest VM is explicitly **not** the answer: it has the same process and tree gaps as the
host.

## 4. The decision this package cannot make

The tier question is a product decision, and it has three shapes:

| Option | Consequence |
|---|---|
| **A. Keep the contract as written** | macOS confined execution requires the Linux-guest VM; macOS-native projects cannot use confined shell in v1.0 |
| **B. Approve a reduced macOS tier** | Seatbelt ships for native toolchains; two named guarantees are absent and disclosed; a fork bomb can exhaust the user's pid table |
| **C. Defer macOS shell** | macOS users get no agent shell until either A or B; every macOS execution is refused, which is the current fail-closed behaviour |

Recommendation: **A for the contract, B only as an explicit, documented compatibility tier, C
if neither is acceptable in v1.0.** The one outcome this record rules out is silently changing
the required set so that macOS looks equal to Windows.

## 5. Security risks

| ID | Risk | Severity | Status |
|---|---|---|---|
| R-1 | Seatbelt and SBPL depend on a private, deprecated API with no Apple contract | High | Accepted only under Tier B; migration plan required |
| R-2 | No per-tree process limit on macOS; a confined workload can exhaust the host's process table | Medium (availability) | Unresolved; reason for Tier B being reduced |
| R-3 | Tree termination can be escaped with `setsid` or orphan reparenting | Medium (persistence of a confined workload) | Unresolved on macOS; enforced on Windows |
| R-4 | No destination-level network policy on either platform | Medium | `network.allow` refused; OB-40V |
| R-5 | Profile over-grant: a runtime directory grant lets every binary in it execute | Medium | Mitigated by narrow per-runtime grants and per-runtime tests |
| R-6 | VM supply chain: the guest image becomes a privileged artifact | High (if Tier A ships) | Requires signing, hash pinning, reproducibility, update channel |
| R-7 | Toolchain regression in a Linux guest breaks macOS-native projects | Medium (product) | Inherent to Tier A; scope decision |
| R-8 | Zero macOS evidence of any kind | High | NOT VERIFIED; blocks every macOS claim |

## 6. Remaining blockers

1. **No macOS hardware or signing identity** — blocks the prototype, MAC-01…MAC-14, and
   notarization evidence.
2. **Contract tier decision** — blocks macOS driver code entirely, because the implementation
   depends on whether `activeProcessLimit` and `treeTermination` are required on macOS.
3. **No per-tree process limit and no complete tree termination on macOS** — cannot be fixed
   by Seatbelt; only a Linux guest fixes them.
4. **Guest image pipeline** — a prerequisite for Tier A that does not exist.
5. **No destination network enforcement on any platform** — unrelated to macOS, still open.

## 7. Completion status

**OB-40R: incomplete.** The assessment, design, test plan, and decision records are complete for
a package that had no macOS host. The prototype, hardware tests, performance measurements, and
signing evidence are not done, and the package's own boundary permits them only on real
hardware.

OB-40 remains incomplete and not release ready. No default-on confinement, no Windows change,
no merge, no release, and no macOS production-readiness claim.

## 8. Next work package

1. **Product decision on §4** — the blocking item; nothing on macOS can be implemented
   honestly before it.
2. **OB-40S Windows runtime allowlist** — executable now on this host, independent of macOS:
   signed executable allowlist, cache redirection, sanitized Git config, per-runtime fixtures.
   It is the largest remaining Windows gap and does not depend on the tier decision.
3. **OB-40R hardware phase** — when a Mac and a Developer ID are available: launcher steps
   1–5 from `02-seatbelt-launcher-design.md` §10, then MAC-01…MAC-14 and SUP-01…SUP-08, then
   the VM tier measurements from `05-test-plan-and-evidence.md` §4.
