# macOS isolation feasibility: Seatbelt launcher

Status: planning artifact. **No macOS host was available for this package**, so nothing below is
verified on a Mac, and the decision gate is **NOT VERIFIED**, not GO.

## 1. Decision

- Mechanism assessment: **CONDITIONAL GO** — a Seatbelt launcher is the only feasible
  per-project, per-process confinement for arbitrary toolchains on macOS in v1.0, *provided* the
  blockers in §4 are resolved or explicitly accepted.
- Evidence status: **NOT VERIFIED**. Every claim below is from Apple documentation, the macOS SDK's
  own deprecation markers, or third-party production use; none is a live test on this project.
- Default-on confinement is **not** enabled by this finding.

## 2. Requirement-by-requirement assessment

| Requirement | Assessment | Basis |
|---|---|---|
| Supported macOS versions | Presumed 11+ (Big Sur) for the API surface; exact floor unverified | `sandbox_init` is present in the SDK as deprecated; third-party launchers state macOS 11+ |
| API availability and stability | **Partial**: `sandbox_init` is declared in `<sandbox.h>` and deprecated since 10.8 (2012); `sandbox_init_with_parameters`, `sandbox_free_params`, `sandbox_apply` and SBPL itself are private/undocumented; no published replacement for non-App-Store process sandboxing | macOS SDK deprecation, Chromium's Seatbelt client, Apple containerization issue #737 |
| Signing and notarization | **Feasible but unverified**: a Developer ID signed helper with hardened runtime can be notarized; notarization does not reject private-API use, but Apple offers no contract for it, and the App Store path is closed | Apple notarization and hardened-runtime docs; SDK deprecation |
| Policy survives `exec` and children | **Yes** (documented behaviour): the sandbox is inherited across `fork`/`exec` and cannot be removed; a second profile cannot be applied inside an already-sandboxed process | `sandbox-exec` behaviour, Chromium, third-party measurements on macOS 26 |
| Filesystem read/write denial by OS | **Yes**: deny-default SBPL with path parameters; kernel resolves real paths, so symlink targets are checked | Seatbelt/SBPL semantics |
| Arbitrary toolchains with least privilege | **Partial**: paths are parameters so Bun/Node/Git directories can be granted read/execute; each grant widens the boundary, and no toolchain matrix has been measured | design-level only |
| Cancellation terminates children | **Partial**: process group + `kill(-pgid)` works, but a child that calls `setsid` can leave the group; there is no Job-Object equivalent | macOS process model |
| Resource limits | **Partial/blocked**: `RLIMIT_AS`/`RLIMIT_CPU` can cap a process; there is no per-tree memory accounting and `RLIMIT_NPROC` is per-user, so an active-process limit for one execution is not enforceable | POSIX/BSD rlimits |
| Network denial | **Yes**: `(deny network*)` in the profile; destination allow-listing is **not** possible (Seatbelt knows `*` and localhost only) | Seatbelt network rules |
| Updates and launcher integrity | **Feasible**: the driver hashes and verifies the packaged launcher; an app update changes the hash and invalidates the cache. Signing makes the check meaningful | existing Windows driver design |

## 3. Comparison with the alternatives

| Option | Filesystem | Process/tree limits | Network | Toolchain fit | Distribution | Verdict |
|---|---|---|---|---|---|---|
| **Seatbelt launcher** | Real, per-path, OS-enforced | Process group only; rlimits per process | Deny yes; destination no | Good (path parameters) | Developer ID + notarization; not App Store | Best v1 candidate, conditional |
| **App Sandbox + helper** | Container + security-scoped bookmarks | No per-tree limits | Boolean entitlement only | Poor: dynamic per-project roots and toolchains | App Store / Developer ID | Rejected for v1 |
| **Virtualization.framework VM** | Strong (separate kernel) | Strong (guest scheduler, memory, process limits) | Enforceable at the virtual NIC | Requires a guest image with the toolchain | Developer ID + notarization | Strongest; heavy, later option |
| **Endpoint Security** | No (event authorization, not a profile) | No | No | n/a | Apple-granted entitlement, root daemon | Not a sandbox; future monitoring layer |
| **Network Extension** | n/a | n/a | Yes, per-flow with audit-token attribution | n/a | System extension, user approval | Required later for destination policy |
| **Hardened Runtime / XPC** | No | No | No | n/a | Required anyway | Supporting measures only |

## 4. Blockers (must be resolved or explicitly accepted before GO)

1. **Private, deprecated API.** `sandbox_init_with_parameters` and SBPL are not an Apple contract.
   Risk: removal or behaviour change in a future macOS; no App Store distribution. Mitigation: pin and
   test on every supported macOS release, keep the capability table honest, and carry a documented
   migration plan.
2. **No per-tree active-process limit.** `ProcessBudget.validate({ isolation: "required" })` currently
   demands `activeProcessLimit` for shell. On macOS that requirement cannot be met, so either the
   macOS driver reports it `unsupported` and shell is refused (fail closed, product impact), or the
   budget contract gains a per-platform requirement set (a design change that must be explicit, not a
   silent relaxation).
3. **Memory limit is per process, not per tree.** `RLIMIT_AS` bounds one process; a fork bomb of small
   processes is bounded only by (2). The driver must not claim a tree memory guarantee.
4. **No destination-level network policy.** Deny works; allow-lists need a Network Extension. Until
   then `network.allow` must be refused as `unavailable`.
5. **No verification evidence.** Nothing has been run on macOS: not the profile, not notarization, not
   the toolchain grants. The gate stays NOT VERIFIED until the PoC matrix in §5 runs on real hardware.

## 5. Proof-of-concept test plan

On the current host (Windows) only plan-level work is possible: request validation, profile renderer
unit tests, and the Windows suite (already green). The following require a **real macOS host**, and
results must be recorded with OS error text, macOS version, and hardware:

| ID | Test | Requires macOS | Pass evidence |
|---|---|---|---|
| MAC-01 | Read inside the project succeeds; read of `~/.ssh` denied | Yes | OS `Operation not permitted`; bytes absent |
| MAC-02 | Read-only policy: write inside project denied, file absent | Yes | OS denial, marker absent |
| MAC-03 | Cross-project read denied | Yes | OS denial |
| MAC-04 | Symlink inside root pointing outside denied | Yes | OS denial (real-path resolution) |
| MAC-05 | Child process (`sh -c`, then a grandchild) remains confined | Yes | grandchild read denied |
| MAC-06 | Network denied: TCP connect and DNS fail | Yes | connection error at the OS |
| MAC-07 | Cancel terminates the process group; a `setsid` escapee is detected | Yes | no writes after cancel; escape documented |
| MAC-08 | Bun runs (`bun --version`, `bun run` a script) confined | Yes | success with allowlisted runtime dir |
| MAC-09 | Node runs and executes a test runner confined | Yes | success |
| MAC-10 | Git status/log/diff work; commit works; credential helper and SSH agent denied | Yes | git succeeds, credentials unavailable |
| MAC-11 | Signed + notarized app runs under Gatekeeper and the launcher verifies | Yes | `spctl -a` accepted; readiness `verified` |
| MAC-12 | Tampered launcher hash/signature rejected | Yes | readiness `unavailable` |
| MAC-13 | Resource behaviour: RSS cap honored per process; process-count claim withheld | Yes | rlimit enforced; capability reported `unsupported` |
| MAC-14 | OS update: re-run MAC-01..06 after a major macOS upgrade | Yes | confinement still holds; evidence recorded |

An additional host-independent requirement: a budget-contract decision for (2), because without it the
macOS driver cannot honestly satisfy the current `required` capability set.

## 6. What can be claimed today

- Claimed: the mechanism is *plausible and widely used*, and the architecture maps onto it.
- Not claimed: that it works on this project, on any macOS version, or with the toolchains above.
- Not claimed: that it satisfies the current process/memory budget contract.
- Not claimed: any destination-level network enforcement.

## 7. Recommendation

Proceed to OB-40R as a **macOS confinement driver prototype on real hardware** (Seatbelt launcher +
MAC-01..14), with the budget-contract decision taken before implementation. If MAC-01..10 pass and
signing/notarization (MAC-11/12) succeeds, the mechanism can move to CONDITIONAL GO with accepted
risks; otherwise fall back to the Virtualization.framework design for v1.0 and keep macOS shell
refused in the interim.
