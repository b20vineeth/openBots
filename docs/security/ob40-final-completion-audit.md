# OB-40 final completion: audit and acceptance evidence

Audit date: 2026-11-07. Host: Windows 11 x64 (non-elevated), repository `D:\app\proj\openbots`, base
`origin/main` = `350f5c4b`. macOS was not available, so every macOS requirement is BLOCKED.

This record contains only executed evidence. Unit tests, mocks and earlier reports are not counted as
hardware or end-to-end confirmation.

## 1. Previous-work integration gate

All six recovery commits are ancestors of `origin/main`, so no re-merge was required:

| Commit | Subject | Integrated |
|---|---|---|
| `4f4e57cb` | fix(core): run Python in the AppContainer from a per-user runtime | yes |
| `73e397ea` | docs(security): record Windows and macOS sandbox validation | yes |
| `5d2acc92` | feat(runtime): discover and validate Python installations | yes |
| `4a2bc6ec` | test(sandbox): verify Python and npm runtime isolation | yes |
| `e9183e4a` | fix(sandbox): resolve npm module lookup inside the AppContainer | yes |
| `1bcf8703` | test(sandbox): certify npm execution inside the AppContainer | yes |

`1bcf8703` reached `main` through PR #15 (`33c6e05b`), which is why the older report's
"pushed but not merged" state no longer applies.

## 2. Windows sandbox execution

Run on this host against the real native launcher, not a stub.

`script/windows-runtime-matrix-test.ps1` — `SUMMARY total=13 passed=13 blocked=0 failed=0`,
`DECISION=PASS_WITH_BLOCKERS`:

| Row | Marker | Verdict |
|---|---|---|
| runtime-cmd | exit 7, working directory honored | PASS |
| runtime-powershell | exit 7 | PASS |
| runtime-node | exit 7 | PASS |
| runtime-bun | exit 7 | PASS |
| runtime-python | exit 7, 36.8 s (DACL propagation over the runtime tree) | PASS |
| runtime-git | `git version 2.56.0.windows.2` | PASS |
| runtime-npm | `11.11.0` | PASS |
| runtime-project-local | project-local marker written | PASS |
| runtime-protected-read-denied | exit 5 | PASS |
| runtime-network-denied | exit 3 | PASS |
| runtime-unauthorized-executable | `CREATE_PROCESS_FAILED` | PASS |
| runtime-package-install-denied | exit 1 (loader refuses outside the granted tree) | PASS |
| runtime-profile-cleanup | `before=56 after=56` | PASS |

This supersedes the earlier "npm is BLOCKED" row: npm now runs inside the container on this host,
and the package-install denial still holds.

`script/windows-appcontainer-acceptance.ps1` — `decision=PASS`:

- workspace read and write inside the authorized root succeed;
- the per-execution temp tree reads and writes;
- a protected sibling directory is refused (`Access is denied`, exit 1) and `protected.escaped=False`;
- a junction into the protected tree is refused and `root.escaped=False`;
- profile create 17 ms, launch 14 ms, job processes 0 after exit, profile delete `OK`.

Security suites, run from `packages/core`: `bun test` over `sandbox`, `sandbox-network`,
`sandbox-lifecycle`, `sandbox-gateway`, `sandbox-request`, `permission-regression`,
`windows-driver`, `windows-runtime`, `file-access-path`, `file-access-escape`, `tool-shell`,
`macos-vm` and `sandbox-ancestor-access` → **218 pass, 0 fail, 66 skip** (142 s). The skips are the
zsh-only shell rows, which cannot run on Windows.

## 3. Windows Electron sandbox end-to-end: BLOCKED

No harness exists for `WIN-E2E-01` … `WIN-E2E-18`. Evidence:

- `packages/app/e2e` contains no sandbox spec and no Electron launcher; it drives the browser surface.
- `packages/desktop` exposes exactly three Electron configs — `test:e2e:browser`, `test:e2e:settings`
  and `test:e2e:onboarding`. The only Electron run recorded for OB-40 is onboarding (`3 passed`,
  2.9 m), which exercises no sandbox path.
- A chat-driven scenario needs a model response, an approval card interaction and a real sandboxed
  spawn inside one test; nothing in the repository can produce that deterministically today.

Reporting these as passing on the strength of `bun test` would be the exact substitution this work
package forbids, so they stay BLOCKED rather than being simulated.

## 4. Historical ACL audit (read-only, nothing modified)

Method: every directory in the repository tree (excluding `node_modules`, `.git`, `.tmp`, `doc`,
`dist`, `out`), the repository root, the user profile root and the profile root's direct children —
1,280 paths — were read with `Get-Acl` and filtered to AppContainer SIDs (`S-1-15-2-*`). Each SID was
then attributed by deriving it from the OpenBots profile names. Raw descriptors are in
`.tmp/ob40-audit/` (local, uncommitted).

Result: **9 ACEs across 4 distinct SIDs**, all four attributed to OpenBots-owned profile names —
none were unattributable.

| Path | Profile | Rights | Inherited |
|---|---|---|---|
| repository root | `openbots.job.ad205732…` | ExecuteFile, Synchronize | no |
| repository root | `openbots.project.9b54034f…` | ExecuteFile | no |
| repository root | `openbots.project.ccc9f50a…` | ExecuteFile, Synchronize | no |
| user profile root | `openbots.project.9b54034f…` | ExecuteFile, Synchronize | no |
| `%USERPROFILE%\AppData` | `openbots.project.9b54034f…` | ExecuteFile, Synchronize | no |
| `%USERPROFILE%\.antigravity` | `openbots.job.80d952e5…` | Modify, Synchronize | yes |
| `%USERPROFILE%\.antigravity-ide` | `openbots.job.80d952e5…` | Modify, Synchronize | yes |
| `%USERPROFILE%\.aws` | `openbots.job.80d952e5…` | Modify, Synchronize | yes |
| `%USERPROFILE%\.biome` | `openbots.job.80d952e5…` | Modify, Synchronize | yes |

The earlier count of three was the repository tree only; the profile tree adds six.

**Finding (P1):** a stale execution SID still inherits `Modify` over `%USERPROFILE%\.aws` and three
other dot-directories. This is residue of the pre-OB-40H recursive broad-root grant that
`docs/security/ob40h-safe-grants.md` replaced with a bounded two-ACE shape; the code no longer
creates it, but the entries remain until revoked.

**Source of the inherited entries (resolved):** `C:\` and `C:\Users` carry no AppContainer SID at
all, and the profile root above them holds only the non-inheriting `ExecuteFile` entry. The four
`Modify` entries are therefore *orphaned inherited* ACEs: whatever produced them is gone from every
ancestor, so nothing upstream can be corrected and they persist until each child's own DACL is
rewritten. Cleanup is per child, not a single fix at a parent.

No process is running under any of these SIDs at audit time (no `openbots-sandbox` process). That is
a point-in-time check and is revalidated immediately before any write.

Cleanup is withheld pending explicit approval. Rollback material: `.tmp/ob40-audit/acl-backup.json`
holds the SDDL and owner of every affected path.

## 5. OpenBots AppContainer profiles

| Measurement | Count |
|---|---|
| Prior report | 56 |
| Current storage directories named `openbots.*` | 70 |
| Distinct derived SIDs | 70 |
| SIDs without an OpenBots profile name | 0 |

The growth is from later work packages that created profiles the earlier audit did not see. Both the
`openbots.job.*` per-execution profiles and the legacy `openbots.project.*` profiles are present.
The matrix's own reconciliation row reports `before=56 after=56` because it counts only
`openbots.job.*` entries at that moment.

Deletion is withheld pending explicit approval. Limitation: profile creation timestamps were not
captured reliably in this pass, so the 48-hour "orphan" threshold is not independently asserted
here; the supported removal path remains `DeleteAppContainerProfile` by exact name, which the
launcher already uses on every exit path and in `--cleanup`.

## 6. macOS

Host is Windows; no macOS hardware or runner is reachable from this machine.

| Requirement | Status |
|---|---|
| MAC-01 … MAC-14 on hardware | BLOCKED — no macOS host |
| SUP-01 … SUP-08 on hardware | BLOCKED — no macOS host |
| `test/macos-vm.test.ts` (host-independent) | PASS, part of the 218 |

No macOS confinement claim is made, and the driver was not modified.

## 7. Verdict

`OB-40 = INCOMPLETE`. The Windows execution and isolation evidence is real and green; three
requirements are not: the Electron sandbox E2E suite does not exist, both historical cleanups await
approval, and macOS hardware verification is impossible here.
