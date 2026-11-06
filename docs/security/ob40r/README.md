# OB-40R: macOS sandbox feasibility, resource isolation, driver prototype

Status: **NO-GO for the Seatbelt-only design against the current isolation contract; all
hardware evidence NOT VERIFIED.** Host: Windows 11 x64 (MINGW64). No macOS hardware was
available in this package, so no MAC-01…MAC-14 case ran and no prototype was built, per the
package boundary: a prototype may be implemented only when the required macOS hardware and
test environment are available.

Base: `feature/OB-40Q-cross-platform-sandbox` at `67cd1cb8` (OB-40Q is documentation only and
is not merged). Branch: `OB-40R-macos-feasibility`. This package is documentation only: no
runtime code, defaults, policies, Windows behaviour, or launcher artifacts changed.

## Decision in one paragraph

A Seatbelt launcher provides genuine kernel-enforced filesystem and network denial, and that is
what OB-40P's two P0 findings need. It cannot provide two capabilities that the shipped shell
path requires unconditionally: a per-tree active-process limit (Windows Job Objects have one;
macOS has no equivalent) and _complete_ process-tree termination (macOS process groups can be
left with `setsid`, and a reparented orphan has no subreaper to catch it). Because the package
forbids downgrading a mandatory capability for platform convenience, the mechanism fails the
contract as written. The only macOS architecture that enforces the full set is a VM-backed
executor whose guest kernel owns the workload's process and memory accounting — a Linux guest
with cgroups v2 — and that costs macOS-native toolchains. The contract decision that resolves
this is a product decision, recorded in `06-decision-and-next-package.md`, not an engineering
convenience.

## Deliverables

| # | Deliverable | Where |
|---|---|---|
| 1 | Git preflight and branch integration finding | [06-decision-and-next-package.md](./06-decision-and-next-package.md) §1 |
| 2 | Resource isolation contract assessment | [01-resource-isolation-contract.md](./01-resource-isolation-contract.md) |
| 3 | Seatbelt launcher feasibility and implementation design | [02-seatbelt-launcher-design.md](./02-seatbelt-launcher-design.md) |
| 4 | Process supervision findings | [03-process-supervision.md](./03-process-supervision.md) |
| 5 | Virtualization.framework comparison and practicality | [04-virtualization-alternative.md](./04-virtualization-alternative.md) |
| 6 | Hardware-backed test plan and evidence record | [05-test-plan-and-evidence.md](./05-test-plan-and-evidence.md) |
| 7 | Decision gate, risks, recommendation, next package | [06-decision-and-next-package.md](./06-decision-and-next-package.md) |

## Relationship to OB-40Q

OB-40Q designed the driver contract, gateway, test matrix, and roadmap. OB-40R measures the
macOS half of that design against the code that exists today and finds the contract to be
Windows-shaped. Three OB-40Q statements are superseded here:

1. `03-platforms.md` and `macos-feasibility.md` describe the macOS `memoryLimit` gap as
   "per-process only" versus a tree guarantee. The Windows launcher also enforces
   `JOB_OBJECT_LIMIT_PROCESS_MEMORY`, which is per process. Memory is a semantics question, not
   a parity gap; the real gap is process count and tree termination.
2. `macos-feasibility.md` recorded the mechanism as CONDITIONAL GO. Assessed against the
   required set that `shell.ts` actually passes to `ProcessBudget.validate`, the mechanism is
   NO-GO on two named capabilities (`01-resource-isolation-contract.md` §3).
3. The roadmap's "Seatbelt now, VM later" ordering is inverted: the VM is the only
   contract-compliant macOS option, so it is a v1.0 scope decision, not a later hardening step.

## What is and is not claimed

- Claimed: the contract gap is real, named, and reproducible from source and platform
  documentation; no amount of testing on a Mac can make a process group a Job Object.
- Not claimed: that any macOS case passed, that notarization succeeds for this project's
  launcher, that a profile renders correctly for Bun/Node/Git, or that a VM meets its
  performance targets. Those are **NOT VERIFIED** and listed in
  `05-test-plan-and-evidence.md`.
- Not claimed: macOS production readiness, default-on confinement, or OB-40 completion.
