# Gate 2 — Sandbox Runtime Security and Drive Ownership

Status: implementation complete on `fix/OB-gate2-ledger`; two integration cases are
infrastructure-blocked on this host. Not merged.

## Defect (OB-D08)

Sandbox drive allocation mapped a letter and only then wrote its ledger record. A
failed ledger write still left the mapping exposed, so a crash could leave an
executable mapping no ledger owned, and recovery could only guess from directory
shape whether a letter was safe to reclaim. A stale entry in the process-wide
lease set could also keep a reclaimed letter unusable.

## Correction

`packages/core/src/shell/drive.ts` (`fix(core): make sandbox drive allocation a
recoverable transaction`, `59dd2dc3`):

- Allocation runs as a transaction under a strict cross-process lock: persist the
  intent, map the letter, verify the mapping names this directory, record the
  owner, then hand the drive to the caller.
- A letter whose mapping cannot be recorded is never handed out; allocation
  declines instead of proceeding when the lock cannot be taken.
- Recovery verifies ownership from the ledger and clears the reclaimed letter from
  the process-wide lease set, so a stale entry no longer blocks reuse.
- Unknown or user-owned mappings are never removed. Letters W:–Z: on this host
  point at deleted temporary directories, and `subst <letter> /d` hangs; those
  mappings were left untouched rather than deleted.

Execution-time project authorization is unchanged: the sandbox still mounts only
the authorized project directory, and the containment test asserts that access
outside it fails.

## Verification

| Command | Result |
| --- | --- |
| `bun typecheck` (packages/core) | pass — 2,126 files, 0 errors |
| `bun test --conditions=solid ./test/shell/sandbox-drive.test.ts` | 20 pass, 0 fail |
| sandbox integration suite | 2 pass, 2 fail — drive-letter exhaustion (M:–Z: all mapped) |

The two failing integration cases are blocked by the host: every sandbox drive
letter is already mapped, two of them to deleted temporary directories whose
`subst` mappings cannot be removed without hanging. They are recorded as
infrastructure-blocked, not passed. Removing user-owned mappings to free letters
would violate the rule against deleting unknown mappings.

## Remaining limitations

- Drive-letter exhaustion on hosts with many `subst` mappings is reported, not
  worked around; a host with no free letter cannot run a sandboxed execution.
- macOS execution is NOT TESTED (no macOS host available).

## 2026-11-22 gate-closure pass

`subst` still shows the fourteen mappings (M:–V: → `D:\`, W:–Z: → old
`openbots-core-test-*` directories) while the ledger is `[]`. They are not attributable to
OpenBots from recorded evidence, so none was removed and the pool remains exhausted.

The sandbox cannot execute on this host at all: Smart App Control refuses the unsigned
launcher (`launcher_blocked`, direct start exits 126). Confinement, containment, network and
launcher acceptance are therefore **BLOCKED**, not passed. The refusal path itself was
verified: the command is rejected and there is no unrestricted fallback.

See `doc/audit/security/GATE-CLOSURE-REPORT.md` for the acceptance matrix.
