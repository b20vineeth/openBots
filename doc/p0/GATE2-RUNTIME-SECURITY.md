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

## Windows launcher compatibility (2026-11-22)

The production launcher now starts sandboxed scripts on this host. A script run
previously failed at `env-profile-create` with
`LAUNCHER_INTERNAL: UnauthorizedAccessException`: applying the AppContainer grant
to the execution's scratch tree replaced the host temp root's inherited DACL
without an explicit owner ACE, so the launcher could not create the child's
profile directories. `GrantPath` now keeps the current user's FullControl ACE
for the scratch tree only; the child still receives `Modify` beneath it, and no
external root gains owner rights. The host also precreates the profile
directories before the launcher applies grants.

This is the launcher/runtime ACL fix. The separate Electron installer/dist ACL
(D09) is now corrected too: the NSIS include grants `ALL APPLICATION PACKAGES`
(`S-1-15-2-1`) as well as `S-1-15-2-2`, and `afterPack` grants the unpacked build
the same ACE. Electron 44's installed-directory check requires `S-1-15-2-1`; the
older include only granted `S-1-15-2-2`, which is why a packaged launch stopped
with `install_dir_access.cc`.

The packaged application now reaches its renderer with the hardened preferences.
Its shell still does not become backend-ready on this host, and the NSIS build
itself failed at the compression stage with `error creating mmap`, so the
installer scenario was not executed.

## Verification

| Check | Result |
| --- | --- |
| SCRIPT-DESKTOP-A on the real application | PASS, 18.6 s |
| SCRIPT-RECOVERY-A / B | PASS, 47.2 s / 52.3 s |
| SCRIPT-DESKTOP-H approval denial | PASS, 21.3 s |
| `bun run check` | 34/34, exit 0 |

## Remaining limitations

- Drive-letter exhaustion on hosts with many `subst` mappings is reported, not
  worked around; a host with no free letter cannot run a sandboxed execution.
- D09 installer ACL is corrected in the packaging configuration but the installer
  could not be produced on this host (NSIS `mmap` failure); the installer E2E is
  therefore NOT TESTED.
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
