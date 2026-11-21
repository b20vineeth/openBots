# Gate 2 — runtime security

Branch `fix/OB-p0-gate2-runtime-security`, worktree `.worktrees/OB-p0-gate2`, based on
`origin/main` at `b4431e4d` (merge of PR #125). Host: Windows 11, Bun 1.4.4.
`IMPLEMENTED` is not `VERIFIED`; every verified row names the command that produced it.

## 1. Repository reconciliation (Stage A)

### 1.1 Finding: the sandbox ledger was never missing from `main`

The audit claim "the Windows sandbox contains no cross-process drive ledger" is **false for
`origin/main`**. The ledger exists, is wired into the launcher path, and has tests that pass.

The claim is explainable: the **primary checkout of this repository is not on `main`**. It is on
`fix/OB-project-folder-icons` at `92914f67`, which predates the drive-ledger commits. In that tree
`packages/core/src/shell/drive.ts` does not exist, so any audit that inspects the root worktree
concludes the implementation is absent.

### 1.2 Evidence

| Check | Command | Result |
| --- | --- | --- |
| Checkout actually in use | `git status -b` (repo root) | `## fix/OB-project-folder-icons...origin/fix/OB-project-folder-icons` at `92914f67` |
| Reported main | `git rev-parse origin/main` after `git fetch --all --prune` | `b4431e4d823f6e1c6fa172287f77099c6ac26c23` |
| Ancestry of every cited commit | `git merge-base --is-ancestor <c> origin/main` | `5282f82c` in, `6cc58e26` in, `894b47e9` in, `daef092d` in, `b4431e4d` in; `19f0198a` **not** in (Gate 1 branch only) |
| Ledger file present in `main` | `ls packages/core/src/shell/drive.ts` in the Gate 2 worktree | present, 18,810 bytes at `b4431e4d` |
| Ledger tests present | `ls packages/core/test/sandbox-drive*.test.ts` | `sandbox-drive.test.ts` (315 lines), `sandbox-drive-integration.test.ts` (183 lines) |
| Production wiring | `grep -rn "shell/drive" packages/ --include=*.ts` | `packages/core/src/shell/sandbox.ts` imports `SandboxDrive` |
| Ledger history | `git log --oneline --follow -- packages/core/src/shell/drive.ts` | `c72ad6e1` (introduced) → `5282f82c` → `894b47e9` → `8667d273` (this pass) |
| Ever deleted? | `git log --diff-filter=D -- packages/core/src/shell/drive.ts` | **empty** — no commit removed it |
| Did PR #125 change the sandbox? | `git diff --stat daef092d b4431e4d -- packages/core/src/shell packages/core/test` | one file: `packages/core/test/config/migration.test.ts` — **no sandbox change** |
| Tests pass on `b4431e4d` | `bun test test/sandbox-drive.test.ts` | 15 pass, 0 fail (before this pass) |

### 1.3 Root cause

1. No commit removed or replaced the ledger; `git log --diff-filter=D` is empty for `drive.ts`.
2. Merge conflict resolution did not discard it: PR #125 does not touch `packages/core/src/shell` at
   all, and PR #124 (`daef092d`) is the merge that *brought it in*.
3. The implementation is not in another module — `SandboxShell.mapWorkingDirectory` and
   `SandboxShell.reconcile` call `SandboxDrive.acquire` / `SandboxDrive.reconcile` directly.
4. Tests were not removed or disconnected; both files exist and the unit suite passes.
5. The only real cause is **the wrong tree being inspected**: the root checkout is 50+ commits behind
   `origin/main` and predates the ledger.

Consequence: there is nothing to recover from history. No cherry-pick was made, and no newer security
correction was overwritten. This pass instead closed the one genuine gap the audit's *description*
implies (see §3).

### 1.4 Ancestry note

`19f0198a` (Gate 1 HEAD, branch `fix/OB-gate1-verification`, PR #126) is **not** an ancestor of
`origin/main`. Gate 1 is therefore still unmerged; Gate 2 must not be accepted on it. This branch is
based on `origin/main` as instructed and contains no Gate 1 acceptance work.

## 2. Runtime availability architecture (§7, §8, §9)

### 2.1 What already exists and must not be duplicated

| Requirement | Existing implementation |
| --- | --- |
| Shared, read-only capability projection | `packages/core/src/capability.ts` — `CapabilityCatalog.project()` |
| Registered vs available vs authorized | `Capability.Info.availability`, `.permission.state`, `.executable`, `.loadable` |
| MCP connectivity | `outage()` over `Mcp.Service.servers()` status; `serverState()` |
| UTCP / OpenAPI availability | `utcpStates`, `openapiStates`, `openapiState()` |
| Permission scoping | `Permission.evaluate(...)` per tool/skill/agent |
| Project scoping | `Projection.projectID` over OpenAPI/UTCP connections |
| Delegation targets | agent capabilities with `Permission.evaluate("subagent", id, …)` |
| Tool definition generation | `Tool.Service.snapshot(permissions)` → `SessionContext.select` |
| Automatic routing | `AgentSelection.select` (ranks only registered, non-hidden agents) |
| Delegation authorization | `packages/core/src/delegation.ts` — depth limit and allow-list |

`CapabilityCatalog` is the "shared runtime capability availability service" the gate describes: it
already separates **registered** (registry list) from **available** (source state + permission) and
from **authorized** (permission state), and one failing source cannot take the projection down
(`attempt()`).

### 2.2 Gaps that remain (not implemented in this pass)

- Plugin enablement is not part of the projection; disabled plugins are absent because their tools are
  unregistered, but the *reason* is not reported.
- Provider and model availability are resolved per step (`SessionContext.resolveModel`) but are not
  projected as capability availability, so a UI cannot show "Provider Unavailable" from the catalog.
- Skill dependencies are not evaluated; only permission and `autoinvoke` are.
- Availability is projected at step start, not revalidated immediately before a tool executes.
- `AgentManagement` screens have no availability states (`Partially Available`, `Configuration
  Required`, `Provider Unavailable`, `Runtime Unavailable`, `Permission Required`).
- Stale tool-definition rejection is not implemented as a distinct check.

These are **NOT STARTED**, not silently satisfied by the existing catalog.

## 3. Windows sandbox ledger integrity (§11)

### 3.1 Guarantees already present at `b4431e4d`

- Letters are never taken from an existing mapping; an occupied letter is skipped.
- `subst` retargeting is detected by comparing the resolved mapping target after creation.
- Release only removes a mapping that still resolves to this execution's directory.
- Reclamation requires `ownership === "dead"`: a live pid, an unidentifiable pid, a reused pid whose
  start time does not match, and an unreadable ledger record are all retained.
- Ledger writes are atomic (`write` to `.tmp`, then `rename`).
- Malformed records are carried forward unchanged instead of discarded.
- Ledger read-modify-write is serialized with an atomic `mkdir` lock that is stolen when stale.
- A directory-shaped leftover (`openbots-tool-` + `mkdtemp` suffix) whose directory is gone is
  reclaimed.

### 3.2 The gap this pass closed

Allocation was **not** a transaction:

1. `acquire()` mapped the letter first and persisted the ledger record afterwards (`remember`).
2. `remember` swallowed write failures, and the lease was returned anyway — a **fail-open** path that
   could expose a drive with no ownership record.
3. The lock taken around the ledger write did not cover the check-then-map window, and the lenient
   lock path proceeded without the lock after the timeout. Two processes could observe the same free
   letter and `subst` would retarget one of them.
4. `reconcile()` unmapped a reclaimed drive but left the letter in the process-wide `live` set, so the
   letter stayed blocked for the rest of the process's life.

### 3.3 Correction

`SandboxDrive.acquire` now performs one transaction while holding a **strict** ledger lock:

1. Re-read the drive table under the lock and refuse if the letter became occupied.
2. Persist `{ drive, directory, pid, startedAt, processStart, state: "allocating" }` — the intent.
3. Create the mapping.
4. Verify the mapping resolves to this directory; if not, it is somebody else's and is left alone.
5. Replace the intent with the completed ownership record (no `state`).
6. Release the lock and only then return the lease.

Failure handling:

- Intent cannot be written → `unavailable`, nothing is mapped (no untracked mapping).
- Mapping fails or does not verify → intent cleared, the next letter is tried.
- Completion cannot be written → the mapping this call created is removed and `unavailable` is
  returned (rollback, not fail-open).
- Lock cannot be taken within 3 s → `unavailable`; allocation never proceeds unlocked.

`reconcile` now uses the same strict lock: if it cannot serialize, it releases nothing and reports
`released: []`, because removing a drive another instance is recording is worse than leaving a letter
until the next start. Interrupted allocations (`state: "allocating"`) are reconciled by the same
ownership rules, so a crash between intent and mapping leaves a named claim, and a dead owner
authorizes removal only after the mapping target is re-verified.

`sandbox.ts` maps the new outcome to its `unavailable` reason, so a launcher request fails closed with
an accurate explanation instead of running at an unconfined path.

### 3.4 Interruption matrix

| Interrupted at | Ledger state | Recovery outcome |
| --- | --- | --- |
| Before intent write | no record, no mapping | nothing to reconcile |
| After intent, before mapping | `allocating` record, no mapping | record dropped on next pass (no mapping to match) |
| After mapping, before completion | `allocating` record + mapping | dead owner → re-verify target, unmap; live owner → retained |
| After completion, before release | completed record + mapping | dead owner → unmap; live owner → retained |
| During completion write | atomic rename leaves old or new file | either intent or completed record; neither authorizes removal of another owner's drive |
| During release | record removed first | mapping may remain; next pass sees no record and a gone directory, reclaims |

## 4. Verification ledger

| Check | Command | Result |
| --- | --- | --- |
| Ledger unit suite | `bun test test/sandbox-drive.test.ts` (core) | **20 pass, 0 fail**, 67 assertions, 3.4 s |
| Real-process ledger concurrency | `bun test test/sandbox-drive-integration.test.ts -t "ledger across real processes"` | **2 pass, 0 fail**, 13 assertions |
| Core typecheck | `bun run typecheck` (core) | **0 errors**, 2,117 files across 2 projects |
| `subst`-backed crash suite | `bun test test/sandbox-drive-integration.test.ts` | **BLOCKED** — 2 fail, all 14 letters M:–Z: occupied on this host (§4.1) |

New tests added:

- intent exists while the mapping is created, and the completion record replaces it before the lease
  is returned;
- an unwritable ledger produces `unavailable` and **no** mapping;
- a held lock makes allocation decline after the bounded wait, with no mapping;
- an `allocating` record from a dead process is reclaimed after target re-verification;
- an `allocating` record from a live owner is retained;
- two real Bun processes allocating simultaneously take distinct letters, leave no intent behind, and
  recovery releases only the dead owner's drive;
- recovery releases every mapping once no owner is alive.

Negative evidence: the new tests were observed failing before the correction. The transaction-order
test was written first and failed against the old order, and the strict-lock test failed with
`released: []` until the `live`-set defect was fixed in the source.

### 4.1 Environmental blocker: host drive table exhausted

```
$ subst
M:\: => D:\   N:\: => D:\   O:\: => D:\   P:\: => D:\   Q:\: => D:\
R:\: => D:\   S:\: => D:\   T:\: => D:\   U:\: => D:\   V:\: => D:\
W:\: => C:\Users\Vineeth\AppData\Local\Temp\openbots-core-test-MwbRVX
X:\: => C:\Users\Vineeth\AppData\Local\Temp\openbots-core-test-h7elCe
Y:\: => C:\Users\Vineeth\AppData\Local\Temp\openbots-core-test-92UbXU
Z:\: => C:\Users\Vineeth\AppData\Local\Temp\openbots-core-test-NYOBiL

$ cat "$TEMP/openbots-sandbox-drives.json"
[]
```

- The ten `M:`–`V:` mappings are the residual state already recorded in the consolidated tracker §6.
  They carry **no** ledger evidence, so ownership cannot be established and they were not touched.
- The four `W:`–`Z:` mappings target directories that **no longer exist** (`GONE` for all four). They
  are leaked test leftovers from a suite that maps a real drive for `openbots-core-test-*` locations,
  which `abandoned()` does not recognise because it only matches `openbots-tool-`.
- `subst W: /d` returns `Drive already SUBSTed` and does not remove them; a PowerShell
  `Remove-PSDrive` probe hung and was abandoned rather than forced. They were therefore left in place.

Effect: no letter is free, so the two `subst`-backed tests cannot run on this host. They are correct
and were previously verified here (the tracker records 1 pass / 581 ms for the crash test); the
failure is environmental, not a regression. The always-on real-process suite in §4 covers the same
transaction, lock and ownership rules without needing a free letter.

Known product gap this exposed: `abandoned()` does not recognise the `openbots-core-test-` prefix, so
a crashed test run leaks those letters permanently. Widening it is a product decision and was not made
in this pass.

## 5. Not done in this pass

| Section | Status | Reason |
| --- | --- | --- |
| §4 Gate 1 desktop acceptance (12 scenarios, screenshots, packaged run) | **NOT DONE** | Requires driving the packaged Electron app with isolated fixtures; not attempted here. Gate 1 remains unaccepted. |
| §5 migration UI coverage (Web, TUI, CLI) and translations | **NOT DONE** | No migration prompt exists in any client yet (Gate 1 blocker 1). |
| §6 application E2E stall (549 tests) | **NOT DONE** | No suite run attempted; no diagnostic evidence gathered. |
| §7/§8/§9 availability service, execution revalidation, dynamic filtering | **NOT DONE** | Existing catalog inventoried (§2); gaps listed and left untouched. |
| §10 Agent availability UI | **NOT DONE** | Depends on §7. |
| §12 real Windows concurrency matrix beyond the transaction | **PARTIAL** | Two real processes + crash recovery verified; termination mid-mapping, disk-write failure, pool exhaustion, retargeting are covered by unit tests only. |
| §13 project authorization and revocation | **NOT DONE** | Not investigated. |
| §14 packaged launcher integrity | **NOT DONE** | No packaged artifact on this host (tracker A3). |
| §15 credential and provider security | **NOT DONE** | Not investigated. |
| §16 shell / search / unit regression failures | **NOT DONE** | Not investigated. |
| §17 execution evidence (D-06) | **NOT DONE** | Not re-verified. |
| §18 security regression tests | **PARTIAL** | Sandbox negative controls exist; the other listed controls are not written. |
| §19 `bun run verify:local --all` | **NOT RUN** | See the full-check result recorded below. |
| §24 PR creation for Gate 2 | **BLOCKED** | `gh` is not installed on this host. The branch is committed; pushing and PR creation need the CLI or the web UI. |

## 6. Gate decisions

- **Gate 2: NOT ACCEPTED.** The sandbox ledger is present and now transactional, but availability
  validation, dynamic tool filtering, authorization revocation, launcher packaging and the security
  regression suite are not implemented.
- **Gate 1: NOT ACCEPTED, unchanged.** No desktop acceptance evidence was produced in this pass, and
  `19f0198a` is still outside `origin/main`.
